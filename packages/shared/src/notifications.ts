/**
 * In-App Notification Shared Types and Contracts.
 * Pure TypeScript interfaces and types for client and server communication.
 * ZERO runtime dependencies (no Zod in shared contracts).
 */
import { NotificationType } from './statuses';

export { NotificationType };

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
}

export interface NotificationListResponseDto {
  items: NotificationDto[];
  total: number;
  unreadCount: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface NotificationUnreadCountDto {
  count: number;
  unreadCount: number;
}

export interface NotificationQueryParams {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}
