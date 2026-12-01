import React from 'react';
import { AuditCategory, AuditAction, actionCategoryMap } from '@exam-system/shared';
import type { AuditQueryParams } from '../../lib/auditApi';

interface AuditFilterBarProps {
  filters: AuditQueryParams;
  onChange: (updated: AuditQueryParams) => void;
  onReset: () => void;
}

export function AuditFilterBar({ filters, onChange, onReset }: AuditFilterBarProps) {
  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const category = (e.target.value as AuditCategory) || undefined;
    onChange({
      ...filters,
      category,
      action: undefined, // Clear action when category changes
      page: 1,
    });
  };

  const handleActionChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const action = (e.target.value as AuditAction) || undefined;
    onChange({
      ...filters,
      action,
      page: 1,
    });
  };

  const handleTextChange = (field: 'actorId' | 'targetId', value: string) => {
    onChange({
      ...filters,
      [field]: value.trim() || undefined,
      page: 1,
    });
  };

  const handleDateChange = (field: 'startDate' | 'endDate', value: string) => {
    onChange({
      ...filters,
      [field]: value ? new Date(value).toISOString() : undefined,
      page: 1,
    });
  };

  const availableActions = Object.values(AuditAction).filter((action) => {
    if (!filters.category) return true;
    return actionCategoryMap[action] === filters.category;
  });

  return (
    <div className="audit-filter-bar bg-white p-4 rounded-lg border border-slate-200 shadow-sm mb-6 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {/* Category */}
        <div>
          <label htmlFor="audit-filter-category" className="block text-xs font-semibold text-slate-600 mb-1">
            Category
          </label>
          <select
            id="audit-filter-category"
            value={filters.category || ''}
            onChange={handleCategoryChange}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          >
            <option value="">All Categories</option>
            {Object.values(AuditCategory).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {/* Action */}
        <div>
          <label htmlFor="audit-filter-action" className="block text-xs font-semibold text-slate-600 mb-1">
            Action
          </label>
          <select
            id="audit-filter-action"
            value={filters.action || ''}
            onChange={handleActionChange}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          >
            <option value="">All Actions</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        {/* Actor ID */}
        <div>
          <label htmlFor="audit-filter-actor" className="block text-xs font-semibold text-slate-600 mb-1">
            Actor ID
          </label>
          <input
            id="audit-filter-actor"
            type="text"
            placeholder="Search actor ID..."
            value={filters.actorId || ''}
            onChange={(e) => handleTextChange('actorId', e.target.value)}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          />
        </div>

        {/* Target ID */}
        <div>
          <label htmlFor="audit-filter-target" className="block text-xs font-semibold text-slate-600 mb-1">
            Target ID
          </label>
          <input
            id="audit-filter-target"
            type="text"
            placeholder="Search target ID..."
            value={filters.targetId || ''}
            onChange={(e) => handleTextChange('targetId', e.target.value)}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          />
        </div>

        {/* Start Date */}
        <div>
          <label htmlFor="audit-filter-start-date" className="block text-xs font-semibold text-slate-600 mb-1">
            From Date
          </label>
          <input
            id="audit-filter-start-date"
            type="date"
            value={filters.startDate ? filters.startDate.split('T')[0] : ''}
            onChange={(e) => handleDateChange('startDate', e.target.value)}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          />
        </div>

        {/* End Date */}
        <div>
          <label htmlFor="audit-filter-end-date" className="block text-xs font-semibold text-slate-600 mb-1">
            To Date
          </label>
          <input
            id="audit-filter-end-date"
            type="date"
            value={filters.endDate ? filters.endDate.split('T')[0] : ''}
            onChange={(e) => handleDateChange('endDate', e.target.value)}
            className="w-full text-sm rounded border-slate-300 py-1.5 px-2 bg-slate-50 focus:bg-white focus:border-indigo-500"
          />
        </div>
      </div>

      <div className="flex justify-between items-center pt-2 border-t border-slate-100">
        <span className="text-xs text-slate-500 font-medium">
          Zero-PII compliant query scope: All logs exclude email, IP, and personal identifiers.
        </span>
        <button
          type="button"
          onClick={onReset}
          className="text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded transition"
        >
          Reset Filters
        </button>
      </div>
    </div>
  );
}
