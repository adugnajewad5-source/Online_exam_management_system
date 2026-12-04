import axios from 'axios';
import type {
  AdminResetPasswordRequestDto,
  AdminResetPasswordResponseDto,
  AdminStudentAccountDto,
  ApiSuccess,
  ForgotPasswordResponseDto,
  PasswordResetValidationDto,
  ResetPasswordResponseDto,
} from '@exam-system/shared';
import { apiClient } from './axios';

export async function fetchAdminStudents(params: {
  search?: string;
  status?: string;
}): Promise<AdminStudentAccountDto[]> {
  const query = new URLSearchParams();
  if (params.search?.trim()) {
    query.set('search', params.search.trim());
  }
  if (params.status && params.status !== 'all') {
    query.set('status', params.status);
  }
  const suffix = query.toString();
  const { data } = await apiClient.get<ApiSuccess<{ items: AdminStudentAccountDto[] }>>(
    `/users/students${suffix ? `?${suffix}` : ''}`,
  );
  return data.data.items;
}

export async function initiateAdminPasswordReset(
  userId: string,
  payload: AdminResetPasswordRequestDto,
): Promise<AdminResetPasswordResponseDto> {
  const { data } = await apiClient.post<ApiSuccess<AdminResetPasswordResponseDto>>(
    `/users/accounts/${userId}/password-reset`,
    payload,
  );
  return data.data;
}

export async function requestSelfServicePasswordReset(
  email: string,
): Promise<ForgotPasswordResponseDto> {
  const { data } = await apiClient.post<ApiSuccess<ForgotPasswordResponseDto>>(
    '/auth/forgot-password',
    { email },
  );
  return data.data;
}

export async function validatePasswordResetToken(
  token: string,
): Promise<PasswordResetValidationDto> {
  const { data } = await apiClient.get<ApiSuccess<PasswordResetValidationDto>>(
    `/auth/reset-password/validate?token=${encodeURIComponent(token)}`,
  );
  return data.data;
}

export async function submitNewPasswordWithToken(payload: {
  token: string;
  newPassword: string;
}): Promise<ResetPasswordResponseDto> {
  const { data } = await apiClient.post<ApiSuccess<ResetPasswordResponseDto>>(
    '/auth/reset-password',
    payload,
  );
  return data.data;
}

export function extractApiErrorMessage(
  error: unknown,
  fallback = 'An unexpected error occurred. Please try again.',
): { code?: string; message: string } {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === undefined) {
      return {
        message: 'Unable to reach the server. Check your connection and try again.',
      };
    }
    const body = error.response.data as
      | { error?: { code?: unknown; message?: unknown } }
      | undefined;
    const code = typeof body?.error?.code === 'string' ? body.error.code : undefined;
    const message =
      typeof body?.error?.message === 'string' && body.error.message.trim().length > 0
        ? body.error.message
        : fallback;
    return { ...(code ? { code } : {}), message };
  }
  return { message: fallback };
}
