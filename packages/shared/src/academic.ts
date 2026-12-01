import { AcademicStatus, EnrollmentStatus, UserStatus } from './statuses';
import type { ProfilePhotoSummaryDto } from './api';

export interface AcademicTermDto {
  id: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  status: AcademicStatus;
  createdAt: string;
}

export interface CourseDto {
  id: string;
  code: string;
  title: string;
  department: string;
  creditHours: number;
  status: AcademicStatus;
  createdAt: string;
}

export interface ClassDto {
  id: string;
  courseId: string;
  termId: string;
  sectionCode: string;
  teacherId: string;
  capacity: number;
  enrolledCount?: number;
  status: AcademicStatus;
  createdAt: string;
  course?: {
    id: string;
    code: string;
    title: string;
    department?: string;
    creditHours?: number;
  };
  term?: {
    id: string;
    code: string;
    name: string;
    isCurrent?: boolean;
    startDate?: string;
    endDate?: string;
  };
  teacher?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface TeacherSummaryDto {
  id: string;
  name: string;
  email: string;
  status: UserStatus;
  createdAt: string;
  assignedClassCount: number;
  profilePhoto?: ProfilePhotoSummaryDto | undefined;
}

export interface CreateClassDto {
  courseId: string;
  termId: string;
  sectionCode: string;
  teacherId: string;
  capacity: number;
}

export interface UpdateClassDto {
  sectionCode?: string;
  teacherId?: string;
  capacity?: number;
  status?: AcademicStatus;
}

export interface EnrollmentHistoryEntryDto {
  from: EnrollmentStatus | null;
  to: EnrollmentStatus;
  changedAt: string;
  reason?: string;
}

export interface EnrollmentDto {
  id: string;
  classId: string;
  studentId: string;
  status: EnrollmentStatus;
  enrolledAt: string;
  withdrawnAt?: string;
  completedAt?: string;
  student?: {
    id: string;
    name: string;
    email: string;
    studentFid?: string;
    profilePhoto?: ProfilePhotoSummaryDto | undefined;
  };
  class?: {
    id: string;
    sectionCode: string;
    capacity: number;
    enrolledCount: number;
    courseCode?: string;
    courseTitle?: string;
    department?: string;
    termCode?: string;
    termName?: string;
  };
  history?: EnrollmentHistoryEntryDto[];
}

export interface EnrollStudentDto {
  classId: string;
  studentId: string;
}

export interface UpdateEnrollmentStatusDto {
  status: EnrollmentStatus;
  reason?: string;
}

export interface EligibleStudentDto {
  id: string;
  name: string;
  email: string;
  studentFid?: string;
  status: string;
  createdAt: string;
}

// ── Student Cumulative Academic History Contracts (Stage 8 — Task 7) ────────

export interface StudentAcademicHistoryExamResultDto {
  examId: string;
  examTitle: string;
  examType: string;
  totalScore: number;
  totalPossibleMarks: number;
  percentage: number;
  letterGrade: string;
  passed: boolean | null;
  passingMarks?: number | null | undefined;
  publishedAt: string;
  submittedAt?: string | undefined;
}

export interface StudentAcademicHistoryCourseDto {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  department?: string | undefined;
  creditHours?: number | undefined;
  sectionCode?: string | undefined;
  enrollmentStatus: EnrollmentStatus;
  enrolledAt?: string | undefined;
  completedAt?: string | undefined;
  withdrawnAt?: string | undefined;
  publishedExams: StudentAcademicHistoryExamResultDto[];
  examsCount: number;
  totalEarnedScore: number;
  totalPossibleScore: number;
  overallPercentage: number | null;
  overallLetterGrade: string;
}

export interface StudentAcademicHistoryTermDto {
  termId: string;
  termCode: string;
  termName: string;
  startDate?: string | undefined;
  endDate?: string | undefined;
  isCurrent: boolean;
  courses: StudentAcademicHistoryCourseDto[];
  termExamsCount: number;
}

export interface StudentAcademicHistoryYearDto {
  academicYear: string;
  terms: StudentAcademicHistoryTermDto[];
}

export interface StudentCumulativeAcademicHistoryDto {
  studentId: string;
  studentName: string;
  studentEmail: string;
  studentFid?: string | undefined;
  totalAcademicYears: number;
  totalTerms: number;
  totalCoursesEnrolled: number;
  totalPublishedExams: number;
  totalPassedExams: number;
  cumulativeAveragePercentage: number | null;
  gpa: {
    status: 'UNAVAILABLE';
    value: null;
    notice: string;
  };
  years: StudentAcademicHistoryYearDto[];
}
