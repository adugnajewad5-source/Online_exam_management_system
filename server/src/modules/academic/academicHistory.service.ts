import mongoose from 'mongoose';
import {
  type StudentCumulativeAcademicHistoryDto,
  type StudentAcademicHistoryYearDto,
  type StudentAcademicHistoryTermDto,
  type StudentAcademicHistoryCourseDto,
  type StudentAcademicHistoryExamResultDto,
  EnrollmentStatus,
  ExamStatus,
  SessionStatus,
  UserRole,
  UserStatus,
  ApplicationStatus,
} from '@exam-system/shared';
import { User } from '../auth/user.model';
import { Enrollment } from './enrollment.model';
import { Exam, type ExamStatusHistoryRecord } from '../exams/exam.model';
import { Question, type QuestionDocument } from '../exams/question.model';
import { ExamSession, type ExamSessionDocument } from '../exams/examSession.model';
import { calculateExamSessionTotals } from '../exams/autoGrading.service';
import { calculateLetterGrade } from '../exams/pdfGenerator';
import { forbidden, notFound, unauthorized } from '../../middleware/errorHandler';

/**
 * Extracts the publication timestamp from exam status history.
 */
function extractPublicationDate(statusHistory?: ExamStatusHistoryRecord[], fallbackDate?: Date): string {
  const publicationEntry = (statusHistory || [])
    .filter(
      (h) =>
        h.fromStatus === ExamStatus.GRADING_COMPLETE &&
        h.toStatus === ExamStatus.PUBLISHED,
    )
    .sort((a, b) => {
      const bTime = b.changedAt ? new Date(b.changedAt).getTime() : 0;
      const aTime = a.changedAt ? new Date(a.changedAt).getTime() : 0;
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    })[0];

  if (publicationEntry && publicationEntry.changedAt) {
    return new Date(publicationEntry.changedAt).toISOString();
  }
  return fallbackDate ? new Date(fallbackDate).toISOString() : new Date().toISOString();
}

/**
 * Derives an academic year label (e.g. "2026/2027") from term name, code, or start date.
 */
export function deriveAcademicYear(term: { name?: string; code?: string; startDate?: Date }): string {
  if (term.name) {
    const matchRange = term.name.match(/\b(20\d{2})[-/](20\d{2})\b/);
    if (matchRange) return `${matchRange[1]}/${matchRange[2]}`;
    const matchSingle = term.name.match(/\b(20\d{2})\b/);
    if (matchSingle) return `${matchSingle[1]}/${Number(matchSingle[1]) + 1}`;
  }
  if (term.code) {
    const matchRange = term.code.match(/\b(20\d{2})[-/](20\d{2})\b/);
    if (matchRange) return `${matchRange[1]}/${matchRange[2]}`;
    const matchSingle = term.code.match(/\b(20\d{2})\b/);
    if (matchSingle) return `${matchSingle[1]}/${Number(matchSingle[1]) + 1}`;
  }
  if (term.startDate) {
    const d = new Date(term.startDate);
    const y = d.getFullYear();
    const m = d.getMonth(); // 0-indexed, month 7 = August, 8 = September
    return m >= 7 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
  }
  return 'Current Academic Year';
}

/**
 * Retrieves the comprehensive cumulative academic history for an authenticated student.
 * Never exposes another student's records or unapproved results.
 */
export async function getStudentCumulativeAcademicHistory(
  userId: string,
): Promise<StudentCumulativeAcademicHistoryDto> {
  if (!mongoose.isValidObjectId(userId)) {
    throw unauthorized('Student account session is invalid');
  }

  const studentId = new mongoose.Types.ObjectId(userId);
  const student = await User.findById(studentId);

  if (
    !student ||
    student.role !== UserRole.STUDENT ||
    student.status !== UserStatus.ACTIVE ||
    student.applicationStatus !== ApplicationStatus.APPROVED
  ) {
    throw forbidden('Student account is not active or approved');
  }

  // 1. Fetch all student enrollments (enrolled, completed, withdrawn) with populated class, course, and term
  const enrollments = await Enrollment.find({ studentId })
    .populate<{
      classId: {
        _id: mongoose.Types.ObjectId;
        sectionCode: string;
        capacity: number;
        enrolledCount: number;
        courseId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          title: string;
          department?: string;
          creditHours?: number;
        } | null;
        termId: {
          _id: mongoose.Types.ObjectId;
          code: string;
          name: string;
          startDate: Date;
          endDate: Date;
          isCurrent: boolean;
        } | null;
      } | null;
    }>({
      path: 'classId',
      populate: [
        { path: 'courseId', select: 'code title department creditHours' },
        { path: 'termId', select: 'code name startDate endDate isCurrent' },
      ],
    })
    .sort({ enrolledAt: -1, createdAt: -1 });

  // 2. Fetch student's completed/expired sessions for published exams
  const studentSessions = await ExamSession.find({
    studentId,
    status: { $in: [SessionStatus.SUBMITTED, SessionStatus.EXPIRED] },
  }).sort({ submittedAt: -1, createdAt: -1 });

  const sessionMap = new Map<string, ExamSessionDocument>();
  for (const sessionDoc of studentSessions) {
    const eId = sessionDoc.examId.toString();
    if (!sessionMap.has(eId)) {
      sessionMap.set(eId, sessionDoc);
    }
  }

  const satExamIds = Array.from(sessionMap.keys());
  const publishedExams = satExamIds.length > 0
    ? await Exam.find({
        _id: { $in: satExamIds },
        status: ExamStatus.PUBLISHED,
      })
        .populate<{
          classId: { _id: mongoose.Types.ObjectId; sectionCode: string } | null;
        }>('classId', 'sectionCode')
        .populate<{
          courseId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            title: string;
            department?: string;
            creditHours?: number;
          } | null;
        }>('courseId', 'code title department creditHours')
        .populate<{
          termId: {
            _id: mongoose.Types.ObjectId;
            code: string;
            name: string;
            startDate: Date;
            endDate: Date;
            isCurrent: boolean;
          } | null;
        }>('termId', 'code name startDate endDate isCurrent')
        .sort({ availableFrom: -1, createdAt: -1 })
    : [];

  // Fetch questions for published exams
  const publishedExamIds = publishedExams.map((e) => e._id);
  const questions = publishedExamIds.length > 0
    ? await Question.find({ examId: { $in: publishedExamIds } }).sort({ order: 1 })
    : [];

  const questionsByExamId = new Map<string, QuestionDocument[]>();
  for (const q of questions) {
    const eId = q.examId.toString();
    const list = questionsByExamId.get(eId) || [];
    list.push(q);
    questionsByExamId.set(eId, list);
  }

  // Pre-calculate published exam results mapped by courseId
  // key: `${courseId}_${classSectionCode}`
  const examResultsByCourseKey = new Map<string, StudentAcademicHistoryExamResultDto[]>();
  let totalPublishedExams = 0;
  let totalPassedExams = 0;
  let sumPercentage = 0;

  for (const exam of publishedExams) {
    const examIdStr = exam._id.toString();
    const session = sessionMap.get(examIdStr);
    if (!session) continue;

    const examQuestions = questionsByExamId.get(examIdStr) || [];
    const totals = calculateExamSessionTotals(examQuestions, session.answers, exam.passingMarks);

    // If session has integrity errors or is not fully graded, omit from published history scorecard
    if (totals.hasIntegrityErrors || !totals.isFullyGraded) {
      continue;
    }

    const percentage = totals.percentage ?? 0;
    const letterGrade = calculateLetterGrade(percentage);
    const publishedAt = extractPublicationDate(exam.statusHistory, exam.updatedAt);

    const examResultDto: StudentAcademicHistoryExamResultDto = {
      examId: exam.id,
      examTitle: exam.title,
      examType: exam.type,
      totalScore: totals.totalScore ?? 0,
      totalPossibleMarks: totals.totalPossibleMarks ?? exam.totalMarks ?? 0,
      percentage,
      letterGrade,
      passed: totals.passed,
      passingMarks: exam.passingMarks ?? null,
      publishedAt,
      submittedAt: (session.submittedAt || session.startedAt).toISOString(),
    };

    totalPublishedExams++;
    if (totals.passed === true) {
      totalPassedExams++;
    }
    sumPercentage += percentage;

    const courseIdStr = exam.courseId?._id?.toString() || '';
    const sectionStr = exam.classId?.sectionCode || '';
    const courseKey = `${courseIdStr}_${sectionStr}`;

    const list = examResultsByCourseKey.get(courseKey) || [];
    list.push(examResultDto);
    examResultsByCourseKey.set(courseKey, list);
  }

  // 3. Build hierarchical data: Years -> Terms -> Courses
  // Term map key: termId
  interface TermAggregator {
    termId: string;
    termCode: string;
    termName: string;
    startDate?: string | undefined;
    endDate?: string | undefined;
    isCurrent: boolean;
    academicYear: string;
    coursesMap: Map<string, StudentAcademicHistoryCourseDto>;
  }

  const termsMap = new Map<string, TermAggregator>();

  // Process enrollments first to ensure all registered courses are represented
  for (const enrollment of enrollments) {
    const cls = enrollment.classId;
    if (!cls || !cls.termId || !cls.courseId) continue;

    const term = cls.termId;
    const course = cls.courseId;
    const termIdStr = term._id.toString();

    let termAgg = termsMap.get(termIdStr);
    if (!termAgg) {
      const acadYear = deriveAcademicYear({
        name: term.name,
        code: term.code,
        startDate: term.startDate,
      });
      termAgg = {
        termId: termIdStr,
        termCode: term.code,
        termName: term.name,
        startDate: term.startDate ? new Date(term.startDate).toISOString() : undefined,
        endDate: term.endDate ? new Date(term.endDate).toISOString() : undefined,
        isCurrent: Boolean(term.isCurrent),
        academicYear: acadYear,
        coursesMap: new Map(),
      };
      termsMap.set(termIdStr, termAgg);
    }
    const currentTermAgg: TermAggregator = termAgg;

    const courseIdStr = course._id.toString();
    const courseKey = `${courseIdStr}_${cls.sectionCode}`;

    if (!currentTermAgg.coursesMap.has(courseKey)) {
      const matchingExamResults = examResultsByCourseKey.get(courseKey) || [];
      const courseEarned = matchingExamResults.reduce((acc, r) => acc + r.totalScore, 0);
      const coursePossible = matchingExamResults.reduce((acc, r) => acc + r.totalPossibleMarks, 0);
      const overallPercentage =
        coursePossible > 0 ? Math.round((courseEarned / coursePossible) * 10000) / 100 : null;
      const overallLetterGrade =
        overallPercentage !== null ? calculateLetterGrade(overallPercentage) : 'N/A';

      currentTermAgg.coursesMap.set(courseKey, {
        courseId: courseIdStr,
        courseCode: course.code,
        courseTitle: course.title,
        department: course.department,
        creditHours: course.creditHours,
        sectionCode: cls.sectionCode,
        enrollmentStatus: enrollment.status,
        enrolledAt: enrollment.enrolledAt ? new Date(enrollment.enrolledAt).toISOString() : undefined,
        completedAt: enrollment.completedAt ? new Date(enrollment.completedAt).toISOString() : undefined,
        withdrawnAt: enrollment.withdrawnAt ? new Date(enrollment.withdrawnAt).toISOString() : undefined,
        publishedExams: matchingExamResults,
        examsCount: matchingExamResults.length,
        totalEarnedScore: courseEarned,
        totalPossibleScore: coursePossible,
        overallPercentage,
        overallLetterGrade,
      });
    }
  }

  // Also include any published exams whose classes might not be in enrollments query
  for (const exam of publishedExams) {
    if (!exam.termId || !exam.courseId) continue;

    const term = exam.termId;
    const course = exam.courseId;
    const termIdStr = term._id.toString();

    let termAgg = termsMap.get(termIdStr);
    if (!termAgg) {
      const acadYear = deriveAcademicYear({
        name: term.name,
        code: term.code,
        startDate: term.startDate,
      });
      termAgg = {
        termId: termIdStr,
        termCode: term.code,
        termName: term.name,
        startDate: term.startDate ? new Date(term.startDate).toISOString() : undefined,
        endDate: term.endDate ? new Date(term.endDate).toISOString() : undefined,
        isCurrent: Boolean(term.isCurrent),
        academicYear: acadYear,
        coursesMap: new Map(),
      };
      termsMap.set(termIdStr, termAgg);
    }
    const currentTermAgg: TermAggregator = termAgg;

    const courseIdStr = course._id.toString();
    const sectionCode = exam.classId?.sectionCode || 'A';
    const courseKey = `${courseIdStr}_${sectionCode}`;

    if (!currentTermAgg.coursesMap.has(courseKey)) {
      const matchingExamResults = examResultsByCourseKey.get(courseKey) || [];
      const courseEarned = matchingExamResults.reduce((acc, r) => acc + r.totalScore, 0);
      const coursePossible = matchingExamResults.reduce((acc, r) => acc + r.totalPossibleMarks, 0);
      const overallPercentage =
        coursePossible > 0 ? Math.round((courseEarned / coursePossible) * 10000) / 100 : null;
      const overallLetterGrade =
        overallPercentage !== null ? calculateLetterGrade(overallPercentage) : 'N/A';

      currentTermAgg.coursesMap.set(courseKey, {
        courseId: courseIdStr,
        courseCode: course.code,
        courseTitle: course.title,
        department: course.department,
        creditHours: course.creditHours,
        sectionCode,
        enrollmentStatus: EnrollmentStatus.COMPLETED,
        publishedExams: matchingExamResults,
        examsCount: matchingExamResults.length,
        totalEarnedScore: courseEarned,
        totalPossibleScore: coursePossible,
        overallPercentage,
        overallLetterGrade,
      });
    }
  }

  // 4. Group terms into Academic Years
  const yearsMap = new Map<string, StudentAcademicHistoryTermDto[]>();

  for (const termAgg of termsMap.values()) {
    const coursesList = Array.from(termAgg.coursesMap.values()).sort((a, b) =>
      a.courseCode.localeCompare(b.courseCode),
    );

    const termDto: StudentAcademicHistoryTermDto = {
      termId: termAgg.termId,
      termCode: termAgg.termCode,
      termName: termAgg.termName,
      startDate: termAgg.startDate,
      endDate: termAgg.endDate,
      isCurrent: termAgg.isCurrent,
      courses: coursesList,
      termExamsCount: coursesList.reduce((acc, c) => acc + c.examsCount, 0),
    };

    const yList = yearsMap.get(termAgg.academicYear) || [];
    yList.push(termDto);
    yearsMap.set(termAgg.academicYear, yList);
  }

  // Sort terms inside each year: current term first, then by startDate descending
  for (const terms of yearsMap.values()) {
    terms.sort((a, b) => {
      if (a.isCurrent && !b.isCurrent) return -1;
      if (!a.isCurrent && b.isCurrent) return 1;
      const aTime = a.startDate ? new Date(a.startDate).getTime() : 0;
      const bTime = b.startDate ? new Date(b.startDate).getTime() : 0;
      return bTime - aTime;
    });
  }

  // Sort academic years descending
  const sortedYearKeys = Array.from(yearsMap.keys()).sort((a, b) => b.localeCompare(a));
  const years: StudentAcademicHistoryYearDto[] = sortedYearKeys.map((acadYear) => ({
    academicYear: acadYear,
    terms: yearsMap.get(acadYear) || [],
  }));

  const cumulativeAveragePercentage =
    totalPublishedExams > 0 ? Math.round((sumPercentage / totalPublishedExams) * 100) / 100 : null;

  let totalCoursesEnrolled = 0;
  for (const y of years) {
    for (const t of y.terms) {
      totalCoursesEnrolled += t.courses.length;
    }
  }

  return {
    studentId: student._id.toString(),
    studentName: student.name,
    studentEmail: student.email,
    studentFid: student.studentFid || undefined,
    totalAcademicYears: years.length,
    totalTerms: termsMap.size,
    totalCoursesEnrolled,
    totalPublishedExams,
    totalPassedExams,
    cumulativeAveragePercentage,
    gpa: {
      status: 'UNAVAILABLE',
      value: null,
      notice: 'Official institutional GPA calculation is unavailable pending registry policy configuration.',
    },
    years,
  };
}
