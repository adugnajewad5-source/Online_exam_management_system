import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  type ApiSuccess,
  type ExamAnalyticsDto,
  type QuestionAccuracyMetric,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';

interface TeacherExamAnalyticsViewProps {
  examId: string;
  examTitle: string;
  totalMarks: number;
}

export function TeacherExamAnalyticsView({
  examId,
  examTitle,
  totalMarks,
}: TeacherExamAnalyticsViewProps) {
  const analyticsQuery = useQuery({
    queryKey: ['teacher', 'exam-analytics', examId],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<ExamAnalyticsDto>>(
        `/exams/${examId}/analytics`,
      );
      return data.data;
    },
    enabled: Boolean(examId),
  });

  const { data: analytics, isLoading, isError, error, refetch, isFetching } = analyticsQuery;

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-gray-500">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600 mb-4" />
        <p className="text-base font-medium text-gray-700">Loading class performance analytics...</p>
        <p className="text-xs text-gray-400 mt-1">Aggregating grading totals and statistical distributions...</p>
      </div>
    );
  }

  if (isError) {
    const errorMsg =
      (error as any)?.response?.data?.error?.message ||
      (error as any)?.response?.data?.message ||
      'Failed to load class performance analytics.';
    return (
      <div className="p-8 text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-rose-100 text-rose-600 mb-3">
          ⚠️
        </div>
        <h3 className="text-base font-semibold text-gray-900 mb-1">Analytics Unavailable</h3>
        <p className="text-sm text-rose-600 max-w-md mx-auto mb-4">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-xs"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!analytics) return null;

  const hasGradedSubmissions = analytics.gradedSubmissionsCount > 0;

  return (
    <div className="space-y-6 pb-6">
      {/* Top Header / Refresh Bar */}
      <div className="flex items-center justify-between border-b border-gray-100 pb-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Class Performance Analytics</h2>
          <p className="text-xs text-gray-500">
            {examTitle} • {totalMarks} Total Possible Points
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          title="Refresh analytics data"
        >
          🔄 {isFetching ? 'Updating…' : 'Refresh'}
        </button>
      </div>

      {/* Empty / Ungraded State Warning */}
      {!hasGradedSubmissions && (
        <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl text-amber-900">
          <div className="flex items-start gap-3">
            <span className="text-2xl">⏳</span>
            <div>
              <h3 className="text-sm font-bold">No Graded Submissions Available Yet</h3>
              <p className="text-xs text-amber-800 mt-1">
                Performance analytics, score distributions, and question accuracies will populate automatically
                as student sittings are evaluated and finalized.
              </p>
              <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium text-amber-900">
                <span>Enrolled Students: <strong>{analytics.enrolledStudentsCount}</strong></span>
                <span>Submissions Received: <strong>{analytics.totalSubmissionsCount}</strong></span>
                <span>Pending Grading: <strong>{analytics.pendingSubmissionsCount}</strong></span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Summary KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Submissions */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Graded Submissions
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900">
              {analytics.gradedSubmissionsCount}
            </span>
            <span className="text-xs text-gray-500">/ {analytics.totalSubmissionsCount} submitted</span>
          </div>
          <div className="mt-1 text-xs text-gray-500 flex justify-between">
            <span>Enrolled: {analytics.enrolledStudentsCount}</span>
            {analytics.pendingSubmissionsCount > 0 ? (
              <span className="text-amber-600 font-medium">Pending: {analytics.pendingSubmissionsCount}</span>
            ) : (
              <span className="text-emerald-600 font-medium">All Graded</span>
            )}
          </div>
        </div>

        {/* Card 2: Mean & Median Score */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Average Score (Mean)
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900">
              {hasGradedSubmissions ? `${analytics.scoreStats.mean}` : '—'}
            </span>
            <span className="text-xs text-gray-500">/ {totalMarks} pts</span>
          </div>
          <div className="mt-1 text-xs text-gray-600">
            {hasGradedSubmissions ? (
              <>
                <span className="font-semibold text-indigo-600">{analytics.percentageStats.mean}% avg</span>
                {' • '}
                <span>Median: {analytics.percentageStats.median}% ({analytics.scoreStats.median} pts)</span>
              </>
            ) : (
              <span className="text-gray-400">Awaiting graded submissions</span>
            )}
          </div>
        </div>

        {/* Card 3: Standard Deviation & Spread */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Score Dispersion (Std Dev)
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-gray-900">
              {hasGradedSubmissions ? `σ = ${analytics.scoreStats.standardDeviation}` : '—'}
            </span>
            <span className="text-xs text-gray-500">pts</span>
          </div>
          <div className="mt-1 text-xs text-gray-600">
            {hasGradedSubmissions ? (
              <span>
                Spread: {analytics.percentageStats.standardDeviation}% • High: {analytics.scoreStats.highest} • Low: {analytics.scoreStats.lowest}
              </span>
            ) : (
              <span className="text-gray-400">Awaiting graded submissions</span>
            )}
          </div>
        </div>

        {/* Card 4: Passing Threshold & Pass Rate */}
        <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-xs">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Pass Rate
          </span>
          {analytics.passingThreshold.configured ? (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-emerald-600">
                  {analytics.passingThreshold.passRate}%
                </span>
                <span className="text-xs text-gray-500">pass rate</span>
              </div>
              <div className="mt-1 text-xs text-gray-600">
                <span>{analytics.passingThreshold.passedCount} passed, {analytics.passingThreshold.failedCount} failed</span>
                {' • '}
                <span className="text-gray-500 font-medium">Pass Mark: {analytics.passingThreshold.passingMarks} pts</span>
              </div>
            </>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-base font-semibold text-gray-400">
                  Not Configured
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-400">
                Passing threshold is not defined for this examination.
              </p>
            </>
          )}
        </div>
      </div>

      {/* Score Distribution Section */}
      {hasGradedSubmissions && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Histogram Bands */}
          <div className="lg:col-span-2 bg-white border border-gray-200 rounded-xl p-5 shadow-xs">
            <h3 className="text-sm font-bold text-gray-900 mb-3">
              Score Distribution (Percentage Bands)
            </h3>
            <div className="space-y-3">
              {analytics.scoreDistribution.map((bucket) => (
                <div key={bucket.range} className="flex items-center gap-3 text-xs">
                  <span className="w-16 font-semibold text-gray-700 text-right">{bucket.range}</span>
                  <div className="flex-1 h-5 bg-gray-100 rounded-md overflow-hidden relative">
                    <div
                      className="h-full bg-indigo-500 transition-all duration-300 rounded-md"
                      style={{ width: `${bucket.percentage}%` }}
                    />
                    <span className="absolute inset-y-0 right-2 flex items-center text-[10px] font-semibold text-gray-600">
                      {bucket.count > 0 ? `${bucket.count} (${bucket.percentage}%)` : ''}
                    </span>
                  </div>
                  <span className="w-12 text-gray-500 text-right">{bucket.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Letter Grade Breakdown */}
          <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-gray-900 mb-3">
                Letter Grade Breakdown
              </h3>
              <div className="space-y-2.5">
                {analytics.letterGradeDistribution.map((lg) => {
                  const badgeColor =
                    lg.grade === 'A'
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : lg.grade === 'B'
                      ? 'bg-blue-100 text-blue-800 border-blue-200'
                      : lg.grade === 'C'
                      ? 'bg-amber-100 text-amber-800 border-amber-200'
                      : lg.grade === 'D'
                      ? 'bg-orange-100 text-orange-800 border-orange-200'
                      : 'bg-rose-100 text-rose-800 border-rose-200';

                  return (
                    <div
                      key={lg.grade}
                      className="flex items-center justify-between p-2 rounded-lg bg-gray-50 border border-gray-100 text-xs"
                    >
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-md font-bold text-xs border ${badgeColor}`}
                      >
                        {lg.grade}
                      </span>
                      <span className="font-semibold text-gray-800">
                        {lg.count} students
                      </span>
                      <span className="text-gray-500 font-medium">
                        {lg.percentage}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-gray-400 mt-4 text-center">
              Based on standard institutional scale (A: 90%+, B: 80%+, C: 70%+, D: 60%+, F: &lt;60%)
            </p>
          </div>
        </div>
      )}

      {/* Hardest Questions Focus Callout */}
      {hasGradedSubmissions && analytics.hardestQuestions.length > 0 && (
        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-rose-600 text-base">⚠️</span>
            <h3 className="text-sm font-bold text-rose-900">
              Most Difficult Questions (Lowest Accuracy)
            </h3>
            <span className="text-xs text-rose-600 ml-auto">
              Focus review area for teacher and students
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {analytics.hardestQuestions.slice(0, 3).map((q) => (
              <div
                key={q.questionId}
                className="bg-white border border-rose-200/80 rounded-lg p-3 shadow-xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-gray-800">
                      Question #{q.order}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        q.accuracyPercentage < 50
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {q.accuracyPercentage}% Accuracy
                    </span>
                  </div>
                  <p className="text-xs text-gray-700 line-clamp-2 mb-2" title={q.prompt}>
                    {q.prompt}
                  </p>
                </div>
                <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                  <span>{q.points} pts • {q.difficulty}</span>
                  <span>Avg: {q.averageMarksAwarded} / {q.points}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Question Accuracy Table */}
      <div className="bg-white border border-gray-200 rounded-xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 bg-gray-50/80">
          <h3 className="text-sm font-bold text-gray-900">
            Question-by-Question Performance Breakdown
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Aggregated accuracy, attempts, and credit distribution across all graded submissions.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/50 text-gray-600 uppercase font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">#</th>
                <th className="py-2.5 px-3">Question Prompt</th>
                <th className="py-2.5 px-3 w-28">Type / Diff</th>
                <th className="py-2.5 px-3 w-16 text-right">Points</th>
                <th className="py-2.5 px-3 w-24 text-center">Attempts</th>
                <th className="py-2.5 px-3 w-36 text-center">Credit Breakdown</th>
                <th className="py-2.5 px-3 w-24 text-right">Avg Score</th>
                <th className="py-2.5 px-3 w-28 text-center">Accuracy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-800">
              {analytics.questionMetrics.map((q: QuestionAccuracyMetric) => {
                const accuracyColor =
                  q.accuracyPercentage >= 75
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : q.accuracyPercentage >= 50
                    ? 'text-amber-700 bg-amber-50 border-amber-200'
                    : 'text-rose-700 bg-rose-50 border-rose-200';

                return (
                  <tr key={q.questionId} className="hover:bg-gray-50/60 transition-colors">
                    <td className="py-3 px-3 text-center font-bold text-gray-500">
                      #{q.order}
                    </td>
                    <td className="py-3 px-3">
                      <p className="line-clamp-2 max-w-md font-medium text-gray-900" title={q.prompt}>
                        {q.prompt}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-700 mr-1">
                        {q.type}
                      </span>
                      <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">
                        {q.difficulty}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-medium text-gray-700">
                      {q.points}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span className="font-semibold text-gray-900">{q.attemptsCount}</span>
                      {q.unansweredCount > 0 && (
                        <span className="text-gray-400 block text-[10px]">
                          ({q.unansweredCount} unans)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-[11px]">
                        <span className="text-emerald-700 font-semibold" title="Full Credit">
                          ✓ {q.fullCreditCount}
                        </span>
                        <span className="text-amber-700 font-medium" title="Partial Credit">
                          ~ {q.partialCreditCount}
                        </span>
                        <span className="text-rose-700 font-medium" title="Zero Credit">
                          ✗ {q.zeroCreditCount}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-gray-900">
                      {q.averageMarksAwarded} / {q.points}
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-bold text-xs border ${accuracyColor}`}
                      >
                        {q.accuracyPercentage}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
