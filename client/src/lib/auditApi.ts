import { apiClient } from './axios';
import type { PublicAuditLogDto, AuditAction, AuditCategory } from '@exam-system/shared';

export interface AuditQueryParams {
  page?: number;
  limit?: number;
  action?: AuditAction;
  category?: AuditCategory;
  startDate?: string;
  endDate?: string;
  actorId?: string;
  targetId?: string;
}

export interface AuditLogsResponse {
  items: PublicAuditLogDto[];
  total: number;
  page: number;
  limit: number;
}

export async function fetchAuditLogs(params: AuditQueryParams = {}): Promise<AuditLogsResponse> {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.action) query.set('action', params.action);
  if (params.category) query.set('category', params.category);
  if (params.startDate) query.set('startDate', params.startDate);
  if (params.endDate) query.set('endDate', params.endDate);
  if (params.actorId) query.set('actorId', params.actorId);
  if (params.targetId) query.set('targetId', params.targetId);

  const url = `/audit${query.toString() ? `?${query.toString()}` : ''}`;
  const response = await apiClient.get<{ success: boolean; data: AuditLogsResponse }>(url);
  return response.data.data;
}

export async function fetchAuditLogById(id: string): Promise<PublicAuditLogDto> {
  const response = await apiClient.get<{ success: boolean; data: PublicAuditLogDto }>(`/audit/${id}`);
  return response.data.data;
}
