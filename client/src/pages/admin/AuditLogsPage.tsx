import React, { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import type { PublicAuditLogDto } from '@exam-system/shared';
import { fetchAuditLogs, type AuditQueryParams, type AuditLogsResponse } from '../../lib/auditApi';
import { AuditFilterBar } from '../../components/admin/AuditFilterBar';
import { AuditDetailModal } from '../../components/admin/AuditDetailModal';

const DEFAULT_FILTERS: AuditQueryParams = {
  page: 1,
  limit: 20,
};

export default function AuditLogsPage() {
  const [filters, setFilters] = useState<AuditQueryParams>(DEFAULT_FILTERS);
  const [selectedLog, setSelectedLog] = useState<PublicAuditLogDto | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<AuditLogsResponse>({
    queryKey: ['audit-logs', filters],
    queryFn: () => fetchAuditLogs(filters),
    placeholderData: keepPreviousData,
  });

  const totalPages = data ? Math.ceil(data.total / (filters.limit || 20)) : 1;
  const currentPage = filters.page || 1;

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setFilters((prev) => ({ ...prev, page: newPage }));
    }
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  const getCategoryBadgeClass = (category: string) => {
    switch (category) {
      case 'SECURITY':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      case 'AUTH':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'USER':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'EXAM':
      case 'SESSION':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'GRADING':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  return (
    <div className="audit-logs-page p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Audit Logs
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Application-level append-only compliance audit trail. Zero-PII privacy preserved.
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center px-3.5 py-1.5 border border-slate-300 rounded-md text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 shadow-sm transition"
        >
          ↻ Refresh Logs
        </button>
      </div>

      {/* Filter Bar */}
      <AuditFilterBar
        filters={filters}
        onChange={setFilters}
        onReset={handleResetFilters}
      />

      {/* Content Area */}
      {isLoading ? (
        <div className="bg-white rounded-lg border border-slate-200 p-12 text-center shadow-sm">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-indigo-500 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600 mt-3">Loading audit records...</p>
        </div>
      ) : isError ? (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-6 text-center text-rose-800 shadow-sm">
          <p className="font-semibold text-sm">Failed to retrieve audit logs</p>
          <p className="text-xs text-rose-600 mt-1">
            {error instanceof Error ? error.message : 'An unexpected error occurred while fetching audit logs.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-3 inline-flex items-center px-3 py-1.5 border border-rose-300 rounded text-xs font-semibold text-rose-700 bg-white hover:bg-rose-100 transition"
          >
            Retry
          </button>
        </div>
      ) : data?.items.length === 0 ? (
        <div className="bg-white rounded-lg border border-slate-200 p-12 text-center text-slate-500 shadow-sm">
          <p className="text-base font-medium text-slate-700">No audit logs found</p>
          <p className="text-xs mt-1 text-slate-400">
            No audit records match the current filter criteria.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-4 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            Clear Filters
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.items.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap font-mono">
                      {new Date(log.createdAt).toLocaleString(undefined, {
                        dateStyle: 'short',
                        timeStyle: 'medium',
                      })}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold tracking-wide border ${getCategoryBadgeClass(
                          log.category,
                        )}`}
                      >
                        {log.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-semibold text-xs text-slate-800">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span className="font-semibold text-slate-700">{log.actor.role}</span>
                      {log.actor.id && (
                        <span className="font-mono text-slate-400 text-[11px] ml-1">
                          #{log.actor.id.slice(-6)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap font-mono text-[11px]">
                      {log.target ? `${log.target.type}#${log.target.id.slice(-6)}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 hover:underline px-2 py-1 rounded"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              Showing <span className="font-semibold">{(currentPage - 1) * (filters.limit || 20) + 1}</span> to{' '}
              <span className="font-semibold">
                {Math.min(currentPage * (filters.limit || 20), data?.total || 0)}
              </span>{' '}
              of <span className="font-semibold">{data?.total || 0}</span> events
            </div>
            <div className="flex items-center space-x-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => handlePageChange(currentPage - 1)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Previous
              </button>
              <span className="px-3 py-1 font-medium text-slate-700">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => handlePageChange(currentPage + 1)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white font-medium hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      <AuditDetailModal
        log={selectedLog}
        onClose={() => setSelectedLog(null)}
      />
    </div>
  );
}
