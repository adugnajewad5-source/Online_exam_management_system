/**
 * Authentication state store (Zustand).
 *
 * Holds the access token in memory only — never in localStorage.
 * Components read `user` and `accessToken` from here.
 * Call `setAuth` after a successful login or token refresh.
 * Call `clearAuth` on logout or session expiry.
 */
import { create } from 'zustand';
import { UserRole, JwtPayload, ProfilePhotoDto } from '@exam-system/shared';
import { setAccessToken } from '../lib/axios';
import { queryClient } from '../lib/queryClient';

export interface AuthUser {
  id: string;
  role: UserRole;
  tokenVersion: number;
  name?: string;
  email?: string;
  status?: string;
  applicationStatus?: string;
  studentFid?: string;
  profilePhoto?: ProfilePhotoDto;
  createdAt?: string;
}

interface AuthUserProfileInput {
  name?: string;
  email?: string;
  status?: string;
  applicationStatus?: string;
  studentFid?: string;
  role?: UserRole;
  profilePhoto?: ProfilePhotoDto;
  createdAt?: string;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  setAuth: (token: string, userProfile?: AuthUserProfileInput) => boolean;
  updateProfilePhoto: (
    profilePhoto: ProfilePhotoDto | undefined,
    expectedUserId?: string,
  ) => boolean;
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

  setAuth: (token: string, userProfile?: AuthUserProfileInput) => {
    const payload = decodePayload(token);
    if (
      !payload ||
      typeof payload.sub !== 'string' ||
      !Object.values(UserRole).includes(payload.role as UserRole) ||
      typeof payload.tokenVersion !== 'number'
    ) return false;

    setAccessToken(token); // update Axios interceptor
    queryClient.clear(); // Purge all cached queries from any previous account

    set({
      accessToken: token,
      isAuthenticated: true,
      user: {
        id: payload.sub,
        role: payload.role as UserRole,
        tokenVersion: payload.tokenVersion,
        name: userProfile?.name,
        email: userProfile?.email,
        status: userProfile?.status,
        applicationStatus: userProfile?.applicationStatus,
        studentFid: userProfile?.studentFid,
        profilePhoto: userProfile?.profilePhoto,
        createdAt: userProfile?.createdAt,
      },
    });
    return true;
  },

  updateProfilePhoto: (profilePhoto: ProfilePhotoDto | undefined, expectedUserId?: string) => {
    let applied = false;
    set((state) => {
      if (!state.user) return state;
      if (expectedUserId !== undefined && state.user.id !== expectedUserId) {
        return state;
      }
      applied = true;
      return {
        user: {
          ...state.user,
          profilePhoto,
        },
      };
    });
    return applied;
  },

  clearAuth: () => {
    setAccessToken(null); // clear Axios interceptor
    queryClient.clear(); // Purge all cached queries immediately
    set({ user: null, accessToken: null, isAuthenticated: false });
  },
}));

// Listen for the event dispatched by the Axios interceptor on refresh failure
if (typeof window !== 'undefined') {
  window.addEventListener('auth:logout', () => {
    useAuthStore.getState().clearAuth();
  });
}
