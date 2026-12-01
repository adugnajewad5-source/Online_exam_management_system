/**
 * Notifications Client API.
 * Provides typed methods for communicating with the notifications backend endpoints.
 */
import { apiClient } from './axios';
import type {
  NotificationDto,
  NotificationListResponseDto,
  NotificationUnreadCountDto,
  NotificationQueryParams,
} from '@exam-system/shared';

export async function fetchNotifications(
  params: NotificationQueryParams = {},
): Promise<NotificationListResponseDto> {
  const query = new URLSearchParams();
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.unreadOnly !== undefined) query.set('unreadOnly', String(params.unreadOnly));

  const url = `/notifications${query.toString() ? `?${query.toString()}` : ''}`;
  const response = await apiClient.get<{ success: boolean; data: NotificationListResponseDto }>(url);
  return response.data.data;
}

export async function fetchUnreadCount(): Promise<number> {
  const response = await apiClient.get<{ success: boolean; data: NotificationUnreadCountDto }>(
    '/notifications/unread-count',
  );
  return response.data.data.unreadCount;
}

export async function markNotificationAsRead(id: string): Promise<NotificationDto> {
  const response = await apiClient.patch<{ success: boolean; data: NotificationDto }>(
    `/notifications/${id}/read`,
  );
  return response.data.data;
}

export async function markAllNotificationsAsRead(): Promise<{ modifiedCount: number }> {
  const response = await apiClient.patch<{ success: boolean; data: { modifiedCount: number } }>(
    '/notifications/read-all',
  );
  return response.data.data;
}
