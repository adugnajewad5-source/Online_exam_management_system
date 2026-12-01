import React from 'react';
import type { PublicAuditLogDto } from '@exam-system/shared';

interface AuditDetailModalProps {
  log: PublicAuditLogDto | null;
  onClose: () => void;
}

export function AuditDetailModal({ log, onClose }: AuditDetailModalProps) {
  if (!log) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-detail-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <span className="px-2.5 py-0.5 rounded text-xs font-bold tracking-wide uppercase bg-indigo-100 text-indigo-800">
              {log.category}
            </span>
            <h3 id="audit-detail-title" className="text-base font-semibold text-slate-800">
              {log.action}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200 transition"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 text-sm">
          {/* Metadata Grid */}
          <div className="grid grid-cols-2 gap-4 p-4 bg-slate-50 rounded-lg border border-slate-100">
            <div>
              <span className="text-xs font-medium text-slate-500 block">Record ID</span>
              <span className="font-mono text-xs text-slate-800 break-all">{log.id}</span>
            </div>
            <div>
              <span className="text-xs font-medium text-slate-500 block">Timestamp (UTC)</span>
              <span className="text-xs text-slate-800 font-medium">
                {new Date(log.createdAt).toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'medium',
                })}
              </span>
            </div>
            <div>
              <span className="text-xs font-medium text-slate-500 block">Actor</span>
              <span className="text-xs text-slate-800">
                <span className="font-semibold uppercase tracking-wider text-[10px] bg-slate-200 px-1.5 py-0.5 rounded mr-1">
                  {log.actor.type}
                </span>
                {log.actor.role} {log.actor.id ? `(${log.actor.id})` : ''}
              </span>
            </div>
            <div>
              <span className="text-xs font-medium text-slate-500 block">Target</span>
              <span className="text-xs text-slate-800 font-mono">
                {log.target ? `${log.target.type}:${log.target.id}` : 'None'}
              </span>
            </div>
          </div>

          {/* Details JSON */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Action-Specific Details
              </span>
              <span className="text-[11px] font-medium text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                Strict Zero-PII Payload
              </span>
            </div>
            <pre className="p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto max-h-64 shadow-inner">
              {JSON.stringify(log.details, null, 2)}
            </pre>
          </div>

          {/* Governance Notice */}
          <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-800 text-xs flex items-start space-x-2">
            <span className="text-amber-600 font-bold" aria-hidden="true">ℹ</span>
            <span>
              Application-level append-only audit record. Database-level immutability is not guaranteed.
              Instituted with zero IP address, email, or credentials collection.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition shadow-sm"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
