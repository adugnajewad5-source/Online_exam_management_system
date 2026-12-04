/**
 * Shared API response shapes.
 * The server always responds with one of these envelopes.
 * The client can rely on this structure for error handling and data access.
 */

/** Standard success response */
export interface ApiSuccess<T = unknown> {
  success: true;
  data: T;
  message?: string;
}

/** Standard error response */
export interface ApiError {
  success: false;
  error: {
    code: string;      // e.g. "VALIDATION_ERROR", "NOT_FOUND", "FORBIDDEN"
    message: string;   // Human-readable description
    details?: unknown; // Zod validation issues or additional context
  };
}

export type ApiResponse<T = unknown> = ApiSuccess<T> | ApiError;

/** Paginated list wrapper */
export interface PaginatedData<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** JWT access token payload — what the server encodes and the client decodes */
export interface JwtPayload {
  sub: string;           // userId
  role: string;          // UserRole value
  tokenVersion: number;
  iat?: number;
  exp?: number;
}

/** Authenticated password change request */
export interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
}

/** Authenticated password change response */
export interface ChangePasswordResponseDto {
  message: string;
}

/** Minimal profile photo summary exposed in directory and roster listings */
export interface ProfilePhotoSummaryDto {
  url: string;
}

/** User profile photo attachment */
export interface ProfilePhotoDto {
  url: string;
  publicId: string;
  format?: string | undefined;
  sizeBytes?: number | undefined;
  width?: number | undefined;
  height?: number | undefined;
  uploadedAt: string;
}

/** Upload profile photo request input */
export interface UploadProfilePhotoDto {
  dataUri: string;
  filename?: string | undefined;
}

/** Sanitized user profile returned by /auth/me and auth responses */
export interface UserProfileDto {
  id: string;
  name: string;
  email: string;
  role: string;
  status?: string | undefined;
  applicationStatus?: string | undefined;
  studentFid?: string | undefined;
  profilePhoto?: ProfilePhotoDto | undefined;
  createdAt?: string | undefined;
}

/** Student application record returned to administrators */
export interface StudentApplicationSummaryDto {
  id: string;
  name: string;
  email: string;
  status: string;
  applicationStatus: string;
  studentFid?: string | undefined;
  createdAt: string;
  updatedAt: string;
}

export interface StudentApplicationsResponseDto {
  items: StudentApplicationSummaryDto[];
  counts: {
    all: number;
    pending: number;
    approved: number;
    rejected: number;
  };
}

/** Student user directory item returned for Admin User Management */
export interface AdminStudentAccountDto {
  id: string;
  name: string;
  email: string;
  status: string;
  applicationStatus?: string | undefined;
  studentFid?: string | undefined;
  profilePhoto?: ProfilePhotoSummaryDto | undefined;
  createdAt: string;
}

/** Request payload for Admin-initiated password reset */
export interface AdminResetPasswordRequestDto {
  confirmedIdentity: true;
  verifiedEmail: string;
  verificationMethod: 'student_fid_and_email' | 'institutional_email_and_id' | 'in_person_id_verified';
}

/** Response returned when Admin initiates a password reset email */
export interface AdminResetPasswordResponseDto {
  targetUserId: string;
  targetRole: string;
  expiresAt: string;
  emailSent: true;
  message: string;
}

/** Response returned when validating a public password reset token */
export interface PasswordResetValidationDto {
  valid: true;
  expiresAt: string;
  role: string;
  maskedEmail: string;
}

/** Public response for self-service forgot-password requests */
export interface ForgotPasswordResponseDto {
  message: string;
}

/** Public response after resetting password with a valid token */
export interface ResetPasswordResponseDto {
  message: string;
}

