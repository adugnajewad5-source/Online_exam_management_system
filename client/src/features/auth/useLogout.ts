import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/axios';
import { useAuthStore } from '../../store/authStore';

export function useLogout() {
  const navigate = useNavigate();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [error, setError] = useState('');

  async function logout(): Promise<void> {
    setIsLoggingOut(true);
    setError('');
    try {
      await apiClient.post('/auth/logout');
      clearAuth();
      navigate('/login', { replace: true });
    } catch {
      setError('Could not securely sign out. Check your connection and try again.');
    } finally {
      setIsLoggingOut(false);
    }
  }

  return { logout, isLoggingOut, error };
}
