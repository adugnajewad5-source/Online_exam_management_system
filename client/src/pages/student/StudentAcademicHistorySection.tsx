import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  type ApiSuccess,
  type StudentCumulativeAcademicHistoryDto,
  EnrollmentStatus,
} from '@exam-system/shared';
import { apiClient } from '../../lib/axios';
import { ContentState } from '../../components/ui/ContentState';
import {
  getStudentEnrollmentBadgeClass,
  getStudentEnrollmentStatusLabel,
  getStudentResultBadgeClass,
  getStudentResultStatusLabel,
} from './studentDashboard.utils';

interface StudentAcademicHistorySectionProps {
  onViewResultSlip?: (examId: string) => void;
}

export function StudentAcademicHistorySection({
  onViewResultSlip,
}: StudentAcademicHistorySectionProps) {
  const historyQuery = useQuery({
    queryKey: ['student', 'academic-history'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<StudentCumulativeAcademicHistoryDto>>(
        '/exams/student/academic-history',
      );
      return data.data;
    },
  });

  const { data: history, isPending, isError, refetch } = historyQuery;

  return (
    <section
      className="student-section-panel"
      aria-labelledby="student-academic-history-heading"
      id="student-academic-history"
    >
      <div className="student-section-panel__header">
        <div>
          <h2 id="student-academic-history-heading">Cumulative Academic History</h2>
          <p>
            Official comprehensive record of coursework, academic terms, and published examination assessments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 shadow-xs flex items-center gap-1.5 cursor-pointer"
          title="Refresh academic history"
        >
          🔄 Refresh
        </button>
      </div>

      {isPending && (
        <ContentState
          kind="loading"
          title="Loading cumulative academic history..."
          message="Aggregating published results and records across your academic years and terms."
        />
      )}

      {isError && (
        <ContentState
          kind="error"
          title="Unable to load academic history"
          message="Failed to retrieve your historical academic records. Please verify your connection or try again."
          onRetry={() => void refetch()}
          actionLabel="Retry"
        />
      )}

      {!isPending && !isError && history && (
        <>
          {history.years.length === 0 && history.totalCoursesEnrolled === 0 ? (
            <ContentState
              kind="empty"
              title="No academic history records found"
              message="You have no registered academic years, course enrollments, or published examination results on record."
            />
          ) : (
            <div className="space-y-6">
              {/* Summary Metrics Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="student-metric-card">
                  <span className="student-metric-card__label">Academic Scope</span>
                  <span className="student-metric-card__value">
                    {history.totalAcademicYears} Year{history.totalAcademicYears === 1 ? '' : 's'}
                  </span>
                  <span className="student-metric-card__subtext">
                    {history.totalTerms} Term{history.totalTerms === 1 ? '' : 's'} • {history.totalCoursesEnrolled} Course{history.totalCoursesEnrolled === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="student-metric-card">
                  <span className="student-metric-card__label">Published Assessments</span>
                  <span className="student-metric-card__value">
                    {history.totalPublishedExams} Exam{history.totalPublishedExams === 1 ? '' : 's'}
                  </span>
                  <span className="student-metric-card__subtext">
                    {history.totalPassedExams} Passed Assessment{history.totalPassedExams === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="student-metric-card">
                  <span className="student-metric-card__label">Cumulative Average</span>
                  <span className="student-metric-card__value">
                    {history.cumulativeAveragePercentage !== null
                      ? `${history.cumulativeAveragePercentage}%`
                      : '—'}
                  </span>
                  <span className="student-metric-card__subtext">
                    Mean across published assessments
                  </span>
                </div>

                <div className="student-metric-card">
                  <span className="student-metric-card__label">Cumulative GPA</span>
                  <span className="student-metric-card__value text-gray-400">
                    Unavailable
                  </span>
                  <span className="student-metric-card__subtext" title={history.gpa.notice}>
                    Awaiting institutional GPA policy
                  </span>
                </div>
              </div>

              {/* Grouped Academic Years & Terms */}
              <div className="space-y-8">
                {history.years.map((yearGroup) => (
                  <div
                    key={yearGroup.academicYear}
                    className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-2xs"
                  >
                    {/* Academic Year Header Banner */}
                    <div className="bg-slate-800 text-white px-5 py-3.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="text-lg">🏛️</span>
                        <h3 className="text-base font-bold tracking-wide">
                          Academic Year: {yearGroup.academicYear}
                        </h3>
                      </div>
                      <span className="text-xs text-slate-300 font-medium">
                        {yearGroup.terms.length} Academic Term{yearGroup.terms.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {/* Terms Container */}
                    <div className="p-5 space-y-6 bg-slate-50/50">
                      {yearGroup.terms.map((term) => (
                        <div
                          key={term.termId}
                          className="border border-gray-200 rounded-lg bg-white overflow-hidden shadow-2xs"
                        >
                          {/* Term Header */}
                          <div className="bg-gray-100/80 px-4 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-gray-900 text-sm">
                                {term.termName}
                              </span>
                              <span className="text-xs text-gray-500 font-mono">
                                ({term.termCode})
                              </span>
                              {term.isCurrent && (
                                <span className="student-status-badge student-status-badge--active text-[10px]">
                                  Current Term
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-gray-500">
                              {term.courses.length} Registered Course{term.courses.length === 1 ? '' : 's'} • {term.termExamsCount} Assessment{term.termExamsCount === 1 ? '' : 's'}
                            </span>
                          </div>

                          {/* Term Courses */}
                          <div className="p-4 space-y-4">
                            {term.courses.length === 0 ? (
                              <p className="text-xs text-gray-500 italic py-2">
                                No course registrations on record for this academic term.
                              </p>
                            ) : (
                              term.courses.map((course) => (
                                <div
                                  key={`${course.courseId}_${course.sectionCode}`}
                                  className="border border-gray-200 rounded-lg p-3.5 bg-white space-y-3"
                                >
                                  {/* Course Metadata Row */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <strong className="text-sm text-indigo-900 font-bold">
                                          {course.courseCode}
                                        </strong>
                                        <span className="text-sm font-semibold text-gray-800">
                                          {course.courseTitle}
                                        </span>
                                        {course.sectionCode && (
                                          <span className="student-section-badge text-[10px]">
                                            Sec {course.sectionCode}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-gray-500 mt-0.5 flex gap-3">
                                        {course.department && <span>Dept: {course.department}</span>}
                                        {course.creditHours && <span>Credits: {course.creditHours}</span>}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <span className={getStudentEnrollmentBadgeClass(course.enrollmentStatus)}>
                                        {getStudentEnrollmentStatusLabel(course.enrollmentStatus)}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Published Exams Table */}
                                  {course.publishedExams.length > 0 ? (
                                    <div className="student-table-wrap">
                                      <table className="student-table text-xs">
                                        <thead>
                                          <tr>
                                            <th scope="col">Assessment Title</th>
                                            <th scope="col">Type</th>
                                            <th scope="col" className="text-right">Score</th>
                                            <th scope="col" className="text-center">Grade</th>
                                            <th scope="col" className="text-center">Outcome</th>
                                            <th scope="col">Published Date</th>
                                            {onViewResultSlip && (
                                              <th scope="col" className="text-right">Slip</th>
                                            )}
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {course.publishedExams.map((exam) => (
                                            <tr key={exam.examId}>
                                              <td className="font-semibold text-gray-900">
                                                {exam.examTitle}
                                              </td>
                                              <td className="text-gray-600 uppercase text-[10px]">
                                                {exam.examType}
                                              </td>
                                              <td className="text-right font-medium">
                                                <strong>{exam.totalScore}</strong> / {exam.totalPossibleMarks}{' '}
                                                <span className="text-blue-600 font-semibold text-[11px]">
                                                  ({exam.percentage}%)
                                                </span>
                                              </td>
                                              <td className="text-center">
                                                <span
                                                  className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                                                    exam.letterGrade === 'A'
                                                      ? 'bg-emerald-100 text-emerald-800'
                                                      : exam.letterGrade === 'B'
                                                      ? 'bg-blue-100 text-blue-800'
                                                      : exam.letterGrade === 'C'
                                                      ? 'bg-amber-100 text-amber-800'
                                                      : exam.letterGrade === 'D'
                                                      ? 'bg-orange-100 text-orange-800'
                                                      : 'bg-rose-100 text-rose-800'
                                                  }`}
                                                >
                                                  {exam.letterGrade}
                                                </span>
                                              </td>
                                              <td className="text-center">
                                                {exam.passed !== null ? (
                                                  <span className={getStudentResultBadgeClass(exam.passed)}>
                                                    {getStudentResultStatusLabel(exam.passed)}
                                                  </span>
                                                ) : (
                                                  <span className="text-gray-400">—</span>
                                                )}
                                              </td>
                                              <td className="text-gray-600 text-[11px]">
                                                {new Date(exam.publishedAt).toLocaleDateString()}
                                              </td>
                                              {onViewResultSlip && (
                                                <td className="text-right">
                                                  <button
                                                    type="button"
                                                    onClick={() => onViewResultSlip(exam.examId)}
                                                    className="text-indigo-600 hover:text-indigo-800 font-semibold text-[11px] underline"
                                                  >
                                                    Result Slip
                                                  </button>
                                                </td>
                                              )}
                                            </tr>
                                          ))}
                                        </tbody>
                                        <tfoot>
                                          <tr className="bg-gray-50/80 font-semibold text-gray-800">
                                            <td colSpan={2} className="text-right text-gray-600">
                                              Course Subtotal:
                                            </td>
                                            <td className="text-right">
                                              {course.totalEarnedScore} / {course.totalPossibleScore}{' '}
                                              {course.overallPercentage !== null && (
                                                <span className="text-indigo-700 font-bold">
                                                  ({course.overallPercentage}%)
                                                </span>
                                              )}
                                            </td>
                                            <td className="text-center">
                                              <span className="font-bold text-indigo-900">
                                                {course.overallLetterGrade}
                                              </span>
                                            </td>
                                            <td colSpan={onViewResultSlip ? 3 : 2} />
                                          </tr>
                                        </tfoot>
                                      </table>
                                    </div>
                                  ) : (
                                    <div className="p-2.5 bg-gray-50 rounded text-xs text-gray-500 italic">
                                      No published examination results recorded for this course offering yet.
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
