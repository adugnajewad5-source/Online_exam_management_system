/**
 * Shared types for Student Registration Portal management.
 * Pure TypeScript definitions with zero runtime dependencies.
 */

export type RegistrationPortalState = 'OPEN' | 'CLOSED';

export interface RegistrationPortalStatusDto {
  isOpen: boolean;
  status: RegistrationPortalState;
  updatedAt?: string | undefined;
}

export interface UpdateRegistrationPortalStatusDto {
  isOpen: boolean;
}
