import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ExamStatus,
  type ExamDto,
  type ApiSuccess,
  type ExamGradingRosterResponseDto,
  type SubmitGradingResponseDto,
} from '@exam-system/shared';
import { apiClient } from '../../../lib/axios';
import {
  calculateRosterGradingProgress,
  getGradingStatusBadge,
  isExamReadyForGradingCompletion,
} from './teacherGrading.utils';
import { StudentGradingDrawer } from './StudentGradingDrawer';
import { TeacherExamAnalyticsView } from './TeacherExamAnalyticsView';

interface TeacherGradingModalProps {
  isOpen: boolean;
  exam: ExamDto | null;
  onClose: () => void;
  onStatusChanged?: (newStatus: ExamStatus) => void;
}

export function TeacherGradingModal({
  isOpen,
  exam,
  onClose,
  onStatusChanged,
}: TeacherGradingModalProps) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'pending' | 'graded' | 'flagged'>('all');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [activeTab, setActiveTab] = useState<'roster' | 'analytics'>('roster');

  useEffect(() => {
    if (isOpen) {
      setActiveTab('roster');
    }
  }, [isOpen, exam?.id]);

  const handleExportCsv = async () => {
    if (!exam) return;
    setIsExportingCsv(true);
    setNotification(null);
    try {
      const response = await apiClient.get(`/exams/${exam.id}/export-grades?format=csv`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeTitle = (exam.title || 'gradebook').replace(/[^a-zA-Z0-9_-]/g, '_');
      link.setAttribute('download', `gradebook-${safeTitle}-${exam.id}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setNotification({
        type: 'success',
        message: 'Examination gradebook CSV successfully downloaded.',
      });
    } catch {
      setNotification({
        type: 'error',
        message: 'Failed to export gradebook CSV. Grading must be completed or published.',
      });
    } finally {
      setIsExportingCsv(false);
    }
  };

  // Keyboard accessibility: Escape to close modal (only if drawer and confirm modal are closed)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !selectedSessionId && !confirmSubmitOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, selectedSessionId, confirmSubmitOpen, onClose]);

  // Query roster
  const rosterQuery = useQuery({
    queryKey: ['teacher', 'grading-roster', exam?.id],
    queryFn: async () => {
      if (!exam) return null;
      const { data } = await apiClient.get<ApiSuccess<ExamGradingRosterResponseDto>>(
        `/exams/${exam.id}/grading-roster`,
      );
      return data.data;
    },
    enabled: isOpen && Boolean(exam?.id),
  });

  const rosterData = rosterQuery.data;
  const items = useMemo(() => rosterData?.items ?? [], [rosterData?.items]);

  // Filtered roster items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchesSearch =
        !q ||
        item.studentName.toLowerCase().includes(q) ||
        item.studentFid.toLowerCase().includes(q);

      if (!matchesSearch) return false;

      if (filterType === 'pending') {
        return item.pendingSubjectiveCount > 0;
      }
      if (filterType === 'graded') {
        return item.isFullyGraded;
      }
      if (filterType === 'flagged') {
        return Boolean(item.hasIntegrityErrors);
      }

      return true;
    });
  }, [items, searchQuery, filterType]);

  const progress = useMemo(() => calculateRosterGradingProgress(items), [items]);

  const canSubmitForPublication = useMemo(() => {
    if (!exam) return false;
    return isExamReadyForGradingCompletion(exam.status, items);
  }, [exam, items]);

  const submitGradingMutation = useMutation({
    mutationFn: async () => {
      if (!exam) throw new Error('No examination selected');
      const { data } = await apiClient.post<ApiSuccess<SubmitGradingResponseDto>>(
        `/exams/${exam.id}/submit-grading`,
      );
      return data.data;
    },
    onSuccess: (data) => {
      setConfirmSubmitOpen(false);
      setNotification({
        type: 'success',
        message: 'Grading completed successfully! Examination status has transitioned to GRADING_COMPLETE.',
      });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'grading-roster', exam?.id] });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'exams'] });
      onStatusChanged?.(data.status);
    },
    onError: (err: any) => {
      setConfirmSubmitOpen(false);
      const message =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        'Failed to finalize grading for publication.';
      setNotification({
        type: 'error',
        message,
      });
    },
  });

  if (!isOpen || !exam) return null;

  const isReadOnly = exam.status === ExamStatus.PUBLISHED;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="grading-modal-title"
      >
        <div className="bg-white rounded-xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[90vh]">
          {/* Modal Header */}
          <div className="px-6 py-5 border-b border-gray-200 flex items-center justify-between bg-gray-50/80">
            <div>
              <div className="flex items-center gap-2">
                <h1 id="grading-modal-title" className="text-xl font-bold text-gray-900">
                  Manual Grading & Assessment Roster
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-200 text-gray-800">
                  {exam.status}
                </span>
              </div>
              <p className="text-sm text-gray-600 mt-0.5">
                {exam.title} • {exam.totalMarks} Total Points
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 p-2 rounded-lg hover:bg-gray-100 transition-colors"
              aria-label="Close grading modal"
            >
              ✕
            </button>
          </div>

          {/* Mode Navigation Tabs */}
          <div className="flex border-b border-gray-200 bg-gray-50/70 px-6 gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('roster')}
              className={`py-2.5 px-4 text-xs sm:text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'roster'
                  ? 'border-indigo-600 text-indigo-600 bg-white rounded-t-lg shadow-2xs'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
              }`}
            >
              <span>📋</span> Grading Roster
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`py-2.5 px-4 text-xs sm:text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'analytics'
                  ? 'border-indigo-600 text-indigo-600 bg-white rounded-t-lg shadow-2xs'
                  : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
              }`}
            >
              <span>📊</span> Performance Analytics
            </button>
          </div>

          {/* Notification Banner */}
          {notification && (
            <div
              className={`px-6 py-3 border-b text-sm font-medium flex items-center justify-between ${
                notification.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{notification.message}</span>
              <button
                type="button"
                onClick={() => setNotification(null)}
                className="text-gray-400 hover:text-gray-600 ml-4"
              >
                ✕
              </button>
            </div>
          )}

          {activeTab === 'analytics' ? (
            <div className="flex-1 overflow-y-auto p-6">
              <TeacherExamAnalyticsView
                examId={exam.id}
                examTitle={exam.title}
                totalMarks={exam.totalMarks}
              />
            </div>
          ) : (
            <>
              {/* Grading Progress Section */}
              <div className="px-6 py-4 bg-white border-b border-gray-100 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[280px]">
              <div className="flex items-center justify-between text-xs font-semibold text-gray-700 mb-1.5">
                <span>Roster Grading Progress</span>
                <span>
                  {progress.fullyGradedStudents} of {progress.totalStudents} students graded ({progress.completionPercentage}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    progress.completionPercentage === 100 ? 'bg-emerald-500' : 'bg-indigo-600'
                  }`}
                  style={{ width: `${progress.completionPercentage}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              {(exam.status === ExamStatus.GRADING_COMPLETE || exam.status === ExamStatus.PUBLISHED) && (
                <button
                  type="button"
                  disabled={isExportingCsv}
                  onClick={handleExportCsv}
                  className="px-3.5 py-2 text-sm font-semibold rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  title="Export finalized examination gradebook to CSV"
                >
                  {isExportingCsv ? 'Exporting…' : '📥 Export CSV'}
                </button>
              )}
              {exam.status === ExamStatus.CLOSED && (
                <button
                  type="button"
                  disabled={!canSubmitForPublication || submitGradingMutation.isPending}
                  onClick={() => setConfirmSubmitOpen(true)}
                  className={`px-4 py-2 text-sm font-semibold rounded-lg shadow-xs transition-colors flex items-center gap-2 ${
                    canSubmitForPublication
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed border border-gray-200'
                  }`}
                  title={
                    canSubmitForPublication
                      ? 'Submit completed grading for publication'
                      : progress.totalPendingSubjective > 0
                      ? `Cannot complete: ${progress.totalPendingSubjective} subjective questions remain ungraded`
                      : 'All student sittings must be completed and graded'
                  }
                >
                  🚀 Submit for Publication
                </button>
              )}
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="px-6 py-3 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <input
                type="search"
                placeholder="Search by student FID or name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-3 py-1.5 text-sm bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
              />
            </div>

            <div className="flex items-center gap-2 text-xs font-medium text-gray-700">
              <span>Filter:</span>
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  filterType === 'all'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('pending')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  filterType === 'pending'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Pending ({items.filter((i) => i.pendingSubjectiveCount > 0).length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('graded')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  filterType === 'graded'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Graded ({items.filter((i) => i.isFullyGraded).length})
              </button>
              <button
                type="button"
                onClick={() => setFilterType('flagged')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  filterType === 'flagged'
                    ? 'bg-rose-600 text-white'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                Flagged ({items.filter((i) => Boolean(i.hasIntegrityErrors)).length})
              </button>
            </div>
          </div>

          {/* Roster Table Content */}
          <div className="flex-1 overflow-y-auto p-6">
            {rosterQuery.isLoading && (
              <div className="flex flex-col items-center justify-center py-16 text-gray-500">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mb-3" />
                <p className="text-sm">Loading examination grading roster...</p>
              </div>
            )}

            {rosterQuery.isError && (
              <div className="rounded-md bg-rose-50 p-4 border border-rose-200 text-rose-800 text-sm">
                <p className="font-semibold">Unable to load grading roster</p>
                <p className="mt-1">
                  {(rosterQuery.error as any)?.response?.data?.error?.message ||
                    (rosterQuery.error as any)?.message ||
                    'An unexpected error occurred.'}
                </p>
              </div>
            )}

            {rosterQuery.isSuccess && items.length === 0 && (
              <div className="text-center py-16 text-gray-500">
                <p className="text-base font-semibold">No student sittings recorded</p>
                <p className="text-sm mt-1 text-gray-400">
                  No students have participated in this examination sitting session yet.
                </p>
              </div>
            )}

            {rosterQuery.isSuccess && items.length > 0 && filteredItems.length === 0 && (
              <div className="text-center py-12 text-gray-500">
                <p className="text-sm">No student sittings match your search filter criteria.</p>
              </div>
            )}

            {filteredItems.length > 0 && (
              <div className="overflow-x-auto border border-gray-200 rounded-lg">
                <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
                  <thead className="bg-gray-50 text-xs font-semibold text-gray-600 uppercase tracking-wider">
                    <tr>
                      <th scope="col" className="px-4 py-3">Student FID</th>
                      <th scope="col" className="px-4 py-3">Student Name</th>
                      <th scope="col" className="px-4 py-3 text-center">Auto-Graded Objective</th>
                      <th scope="col" className="px-4 py-3 text-center">Subjective Status</th>
                      <th scope="col" className="px-4 py-3 text-center">Integrity Status</th>
                      <th scope="col" className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {filteredItems.map((item) => {
                      const badge = getGradingStatusBadge(item);

                      return (
                        <tr key={item.sessionId} className="hover:bg-gray-50/70 transition-colors">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-gray-700">
                            {item.studentFid}
                          </td>
                          <td className="px-4 py-3 font-medium text-gray-900">
                            {item.studentName}
                          </td>
                          <td className="px-4 py-3 text-center font-semibold text-gray-700">
                            {item.objectiveScore} pts
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className={badge.className}>
                              <span className="status-dot" aria-hidden="true" />
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="flex flex-col items-center gap-1">
                              {item.hasIntegrityErrors ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-rose-100 text-rose-800">
                                  ⚠️ Flagged
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-800">
                                  ✓ Verified
                                </span>
                              )}
                              {item.activityCount !== undefined && item.activityCount > 0 ? (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200"
                                  title={`${item.activityCount} browser focus/tab switch events recorded during examination`}
                                >
                                  👁️ {item.activityCount} activity event{item.activityCount === 1 ? '' : 's'}
                                </span>
                              ) : (
                                <span className="text-[11px] text-gray-400">
                                  0 events
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedSessionId(item.sessionId)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                                item.isFullyGraded
                                  ? 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                              }`}
                            >
                              {item.isFullyGraded ? 'Review / Edit' : 'Grade Sitting ✏️'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

          {/* Modal Footer */}
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
            <span className="text-xs text-gray-500">
              Student privacy protected: Student email addresses are withheld from the grading interface.
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Finalizing Grading */}
      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-md w-full space-y-4">
            <h3 className="text-lg font-bold text-gray-900">
              Submit Grading for Publication?
            </h3>
            <p className="text-sm text-gray-600">
              This will transition the examination to <strong>GRADING_COMPLETE</strong>. All subjective questions across all {progress.totalStudents} student sittings have been verified as fully graded.
            </p>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              ⚠️ Once finalized, student results can be published by the administration or released according to the exam settings.
            </div>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                disabled={submitGradingMutation.isPending}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => submitGradingMutation.mutate()}
                disabled={submitGradingMutation.isPending}
                className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2"
              >
                {submitGradingMutation.isPending ? 'Finalizing...' : 'Confirm & Complete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Grading Drawer */}
      <StudentGradingDrawer
        isOpen={Boolean(selectedSessionId)}
        sessionId={selectedSessionId}
        examTitle={exam.title}
        isReadOnly={isReadOnly}
        onClose={() => setSelectedSessionId(null)}
        onGradeSaved={() => {
          void queryClient.invalidateQueries({
            queryKey: ['teacher', 'grading-roster', exam.id],
          });
        }}
      />
    </>
  );
}
