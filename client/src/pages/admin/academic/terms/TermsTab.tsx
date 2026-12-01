import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  AcademicStatus,
  type AcademicTermDto,
  type ApiSuccess,
} from '@exam-system/shared';
import { ContentState } from '../../../../components/ui/ContentState';
import { apiClient } from '../../../../lib/axios';
import { CreateTermModal } from './CreateTermModal';
import { EditTermModal } from './EditTermModal';
import {
  filterTerms,
  formatTermDateRange,
  getAcademicStatusBadgeClass,
  getAcademicStatusLabel,
} from '../academicManagement.utils';

export function TermsTab() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AcademicTermDto | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const termsQuery = useQuery({
    queryKey: ['admin', 'terms'],
    queryFn: async () => {
      const { data } = await apiClient.get<ApiSuccess<{ items: AcademicTermDto[] }>>(
        '/academic/terms',
      );
      return data.data.items;
    },
  });

  const setCurrentMutation = useMutation({
    mutationFn: async (term: AcademicTermDto) => {
      const { data } = await apiClient.patch<ApiSuccess<AcademicTermDto>>(
        `/academic/terms/${term.id}`,
        { isCurrent: true },
      );
      return data.data;
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'terms'] });
      setFeedback({
        type: 'success',
        message: `"${updated.name}" is now the current academic term.`,
      });
    },
    onError: (err) => {
      let message = 'Failed to set current academic term.';
      if (axios.isAxiosError(err)) {
        message = (err.response?.data as { error?: { message?: string } })?.error?.message ?? message;
      }
      setFeedback({ type: 'error', message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (term: AcademicTermDto) => {
      const { data } = await apiClient.delete<ApiSuccess<{ id: string }>>(
        `/academic/terms/${term.id}`,
      );
      return { ...data, termName: term.name };
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'terms'] });
      setFeedback({
        type: 'success',
        message: `Academic term "${result.termName}" deleted successfully.`,
      });
    },
    onError: (err) => {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 409) {
          setFeedback({
            type: 'error',
            message:
              'Cannot delete this academic term because class sections reference it. You can edit the term and set its status to "Archived" instead.',
          });
          return;
        }
        const message =
          (err.response?.data as { error?: { message?: string } })?.error?.message ??
          'Failed to delete academic term.';
        setFeedback({ type: 'error', message });
        return;
      }
      setFeedback({ type: 'error', message: 'An unexpected network error occurred.' });
    },
  });

  const allTerms = termsQuery.data ?? [];
  const filteredTerms = filterTerms(allTerms, searchQuery, statusFilter);

  return (
    <>
      <div className="admin-toolbar" role="region" aria-label="Academic terms directory controls">
        <div className="admin-toolbar__filters">
          <label htmlFor="term-search" className="sr-only">
            Search academic terms
          </label>
          <input
            id="term-search"
            type="search"
            className="admin-search-input"
            placeholder="Search by code or name…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <label htmlFor="term-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="term-status-filter"
            className="admin-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value={AcademicStatus.ACTIVE}>Active</option>
            <option value={AcademicStatus.ARCHIVED}>Archived</option>
          </select>
        </div>

        <button
          type="button"
          className="admin-btn-primary"
          onClick={() => setIsCreateOpen(true)}
        >
          + Add Academic Term
        </button>
      </div>

      {feedback && (
        <div
          className={`admin-feedback-banner admin-feedback-banner--${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
          style={{ marginTop: '16px' }}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            className="admin-feedback-banner__close"
            aria-label="Dismiss notification"
            onClick={() => setFeedback(null)}
          >
            ×
          </button>
        </div>
      )}

      {termsQuery.isPending && (
        <ContentState
          kind="loading"
          title="Loading academic terms"
          message="Fetching terms from the academic service."
        />
      )}

      {termsQuery.isError && (
        <ContentState
          kind="error"
          title="Could not load academic terms"
          message="Check your connection and administrator session, then try again."
          onRetry={() => void termsQuery.refetch()}
        />
      )}

      {termsQuery.isSuccess && allTerms.length === 0 && (
        <ContentState
          kind="empty"
          title="No academic terms configured"
          message="There are currently no academic terms. Use '+ Add Academic Term' above to define the first term."
        />
      )}

      {termsQuery.isSuccess && allTerms.length > 0 && filteredTerms.length === 0 && (
        <ContentState
          kind="empty"
          title="No matching academic terms"
          message="No terms matched your search and filter criteria. Try adjusting your query."
        />
      )}

      {termsQuery.isSuccess && filteredTerms.length > 0 && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <caption className="admin-table__caption">
              Configured academic terms and schedule ranges ({filteredTerms.length} shown)
            </caption>
            <thead>
              <tr>
                <th scope="col">Term Code</th>
                <th scope="col">Term Name</th>
                <th scope="col">Duration</th>
                <th scope="col">Current</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTerms.map((term) => (
                <tr key={term.id}>
                  <td className="admin-table__primary">{term.code}</td>
                  <td>{term.name}</td>
                  <td>{formatTermDateRange(term.startDate, term.endDate)}</td>
                  <td>
                    {term.isCurrent ? (
                      <span className="admin-current-badge">
                        <span className="status-dot" aria-hidden="true" />
                        Current
                      </span>
                    ) : (
                      <span className="admin-table__muted">—</span>
                    )}
                  </td>
                  <td>
                    <span className={getAcademicStatusBadgeClass(term.status)}>
                      <span className="status-dot" aria-hidden="true" />
                      {getAcademicStatusLabel(term.status)}
                    </span>
                  </td>
                  <td>
                    <div className="admin-table__actions">
                      {!term.isCurrent && term.status === AcademicStatus.ACTIVE && (
                        <button
                          type="button"
                          className="admin-btn-action admin-btn-action--set-current"
                          onClick={() => setCurrentMutation.mutate(term)}
                          disabled={setCurrentMutation.isPending}
                          aria-label={`Set ${term.name} as current term`}
                        >
                          Set Current
                        </button>
                      )}
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--edit"
                        onClick={() => setEditTarget(term)}
                        aria-label={`Edit ${term.name}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="admin-btn-action admin-btn-action--delete"
                        onClick={() => {
                          if (window.confirm(`Are you sure you want to delete term "${term.name}" (${term.code})?`)) {
                            deleteMutation.mutate(term);
                          }
                        }}
                        disabled={deleteMutation.isPending}
                        aria-label={`Delete ${term.name}`}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CreateTermModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(termName) => {
          setFeedback({
            type: 'success',
            message: `Academic term "${termName}" was successfully created.`,
          });
        }}
      />

      <EditTermModal
        term={editTarget}
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        onSuccess={(termName) => {
          setFeedback({
            type: 'success',
            message: `Academic term "${termName}" was successfully updated.`,
          });
        }}
      />
    </>
  );
}
