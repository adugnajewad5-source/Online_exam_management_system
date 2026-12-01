import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/axios';
import { queryClient } from '../../lib/queryClient';
import { useAuthStore } from '../../store/authStore';

export async function performLogout(
  api = apiClient,
  onClear = useAuthStore.getState().clearAuth,
  queryCache = queryClient,
  onNavigate?: (path: string, options?: { replace?: boolean }) => void,
): Promise<void> {
  try {
    await api.post('/auth/logout');
  } catch {
    // Best-effort remote notification; local session clearance must always proceed
  } finally {
    onClear();
    queryCache.clear();
    onNavigate?.('/login', { replace: true });
  }
}

export function useLogout() {
  const navigate = useNavigate();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState('');

  async function logout(): Promise<void> {
    setIsLoggingOut(true);
    setError('');
    try {
      await performLogout(apiClient, clearAuth, queryClient, navigate);
    } catch {
      setError('Could not securely sign out. Check your connection and try again.');
    } finally {
      setIsLoggingOut(false);
    }
  }

  return { logout, isLoggingOut, error };
}
