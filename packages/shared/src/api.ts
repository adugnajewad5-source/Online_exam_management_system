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
