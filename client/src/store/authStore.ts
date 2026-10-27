/**
 * Authentication state store (Zustand).
 *
 * Holds the access token in memory only — never in localStorage.
 * Components read `user` and `accessToken` from here.
 * Call `setAuth` after a successful login or token refresh.
 * Call `clearAuth` on logout or session expiry.
 */
import { create } from 'zustand';
import { UserRole, JwtPayload } from '@exam-system/shared';
import { setAccessToken } from '../lib/axios';

interface AuthUser {
  id: string;
  role: UserRole;
  tokenVersion: number;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  setAuth: (token: string) => boolean;
  clearAuth: () => void;
}

/** Decode the payload of a JWT without verifying the signature.
 *  Signature verification happens on the server; this is display-only. */
function decodePayload(token: string): JwtPayload | null {
  try {
    const encoded = token.split('.')[1];
    if (!encoded) return null;
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as JwtPayload;
  } catch {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,

  setAuth: (token: string) => {
    const payload = decodePayload(token);
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !Object.values(UserRole).includes(payload.role as UserRole) ||
      typeof payload.tokenVersion !== 'number'
    ) return false;

    setAccessToken(token); // update Axios interceptor

    set({
      accessToken: token,
      isAuthenticated: true,
      user: {
        id: payload.sub,
        role: payload.role as UserRole,
        tokenVersion: payload.tokenVersion,
      },
    });
    return true;
  },

  clearAuth: () => {
    setAccessToken(null); // clear Axios interceptor
    set({ user: null, accessToken: null, isAuthenticated: false });
  },
}));

// Listen for the event dispatched by the Axios interceptor on refresh failure
window.addEventListener('auth:logout', () => {
  useAuthStore.getState().clearAuth();
});
