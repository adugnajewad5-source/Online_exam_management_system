import {
  QuestionBankItemStatus,
  type QuestionBankItemDto,
} from '@exam-system/shared';

export interface AdminQuestionBankFilterState {
  courseId?: string;
  statusFilter?: string;
  typeFilter?: string;
  difficultyFilter?: string;
  tag?: string;
  searchQuery?: string;
  page?: number;
  limit?: number;
}

export interface AdminQuestionBankMetrics {
  pageCount: number;
  activeCount: number;
  archivedCount: number;
  uniqueCourses: number;
  uniqueAuthors: number;
  totalUsage: number;
}

export interface QuestionAuditInfo {
  authorDisplay: string;
  modifierDisplay: string;
  versionDisplay: string;
  usageDisplay: string;
}

/**
 * Builds the exact query parameter record expected by GET /api/question-bank.
 * Sanitizes bounded pagination, trims search text (max 100 chars), and ignores 'all' defaults.
 */
export function buildAdminQuestionBankQueryParams(
  filters: AdminQuestionBankFilterState,
): Record<string, string> {
  const params: Record<string, string> = {
    page: String(Math.max(1, filters.page ?? 1)),
    limit: String(Math.min(100, Math.max(1, filters.limit ?? 20))),
  };

  if (filters.courseId && filters.courseId !== 'all') {
    params.courseId = filters.courseId.trim();
  }

  if (filters.statusFilter && filters.statusFilter !== 'all') {
    params.status = filters.statusFilter.trim();
  }

  if (filters.typeFilter && filters.typeFilter !== 'all') {
    params.type = filters.typeFilter.trim();
  }

  if (filters.difficultyFilter && filters.difficultyFilter !== 'all') {
    params.difficulty = filters.difficultyFilter.trim();
  }

  if (filters.tag && filters.tag.trim() && filters.tag !== 'all') {
    params.tag = filters.tag.trim().toLowerCase();
  }

  if (filters.searchQuery) {
    const trimmed = filters.searchQuery.trim().slice(0, 100);
    if (trimmed) {
      params.search = trimmed;
    }
  }

  return params;
}

/**
 * Computes human-readable display boundaries for Question Bank pagination.
 */
export function computeQuestionBankPaginationRange(
  page: number,
  limit: number,
  total: number,
): { start: number; end: number } {
  if (total <= 0) {
    return { start: 0, end: 0 };
  }
  const start = (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);
  return { start, end };
}

/**
 * Aggregates statistics for question items rendered on the current administrative page.
 */
export function calculateAdminQuestionBankMetrics(
  items: QuestionBankItemDto[],
): AdminQuestionBankMetrics {
  let activeCount = 0;
  let archivedCount = 0;
  let totalUsage = 0;
  const courses = new Set<string>();
  const authors = new Set<string>();

  for (const item of items) {
    if (item.status === QuestionBankItemStatus.ACTIVE) {
      activeCount += 1;
    } else if (item.status === QuestionBankItemStatus.ARCHIVED) {
      archivedCount += 1;
    }

    totalUsage += item.usageCount ?? 0;

    if (item.courseId) {
      courses.add(item.courseId);
    }
    if (item.authorTeacherId) {
      authors.add(item.authorTeacherId);
    }
  }

  return {
    pageCount: items.length,
    activeCount,
    archivedCount,
    uniqueCourses: courses.size,
    uniqueAuthors: authors.size,
    totalUsage,
  };
}

/**
 * Formats user-facing audit, modification, and provenance information for an item.
 */
export function formatQuestionAuditInfo(item: QuestionBankItemDto): QuestionAuditInfo {
  const authorDisplay = item.authorName ? item.authorName : 'Faculty Member';
  const modifierDisplay = item.lastModifiedByName
    ? `Modified by ${item.lastModifiedByName}`
    : 'Original version';
  const versionDisplay = `v${item.version}`;

  let usageDisplay = 'Unused in examinations';
  if (item.usageCount === 1) {
    usageDisplay = 'Used in 1 examination';
  } else if (item.usageCount > 1) {
    usageDisplay = `Used in ${item.usageCount} examinations`;
  }

  return {
    authorDisplay,
    modifierDisplay,
    versionDisplay,
    usageDisplay,
  };
}

/**
 * Returns CSS badge class for Admin Question Bank status pill.
 */
export function getAdminQuestionStatusBadgeClass(status: QuestionBankItemStatus | string): string {
  switch (status) {
    case QuestionBankItemStatus.ACTIVE:
      return 'admin-status-pill admin-status-pill--active';
    case QuestionBankItemStatus.ARCHIVED:
      return 'admin-status-pill admin-status-pill--archived';
    default:
      return 'admin-status-pill';
  }
}

/**
 * Returns human-readable label for Admin Question Bank status pill.
 */
export function getAdminQuestionStatusLabel(status: QuestionBankItemStatus | string): string {
  switch (status) {
    case QuestionBankItemStatus.ACTIVE:
      return 'Active';
    case QuestionBankItemStatus.ARCHIVED:
      return 'Archived';
    default:
      return String(status);
  }
}

/**
 * Formats user-facing feedback banner message following admin actions.
 */
export function formatAdminQuestionActionFeedback(result: {
  action: 'delete' | 'archive' | 'update';
  isArchived?: boolean;
  message?: string;
}): string {
  if (result.action === 'delete') {
    if (result.isArchived) {
      return (
        result.message ||
        'Question has historical examination references and was archived instead of permanently deleted.'
      );
    }
    return result.message || 'Question permanently deleted from the institution question bank.';
  }

  if (result.action === 'archive') {
    return result.message || 'Question successfully archived.';
  }

  return result.message || 'Question updated successfully.';
}

