import type { ApiSuccess, RegistrationPortalStatusDto } from '@exam-system/shared';
import { apiClient } from './axios';

export async function fetchPublicRegistrationPortalStatus(): Promise<RegistrationPortalStatusDto> {
  const { data } = await apiClient.get<ApiSuccess<RegistrationPortalStatusDto>>(
    '/auth/registration-portal',
  );
  return data.data;
}

export async function fetchAdminRegistrationPortalStatus(): Promise<RegistrationPortalStatusDto> {
  const { data } = await apiClient.get<ApiSuccess<RegistrationPortalStatusDto>>(
    '/users/registration-portal',
  );
  return data.data;
}

export async function updateAdminRegistrationPortalStatus(
  isOpen: boolean,
): Promise<{ portal: RegistrationPortalStatusDto; message?: string | undefined }> {
  const { data } = await apiClient.patch<ApiSuccess<RegistrationPortalStatusDto>>(
    '/users/registration-portal',
    { isOpen },
  );
  return {
    portal: data.data,
    message: data.message,
  };
}
