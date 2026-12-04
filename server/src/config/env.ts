/**
 * Environment configuration with runtime validation.
 * The server fails fast on startup if any required variable is missing or invalid.
 * Import `env` from here instead of accessing process.env directly.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import dotenv from 'dotenv';

const envPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

export function parseFrontendOrigins(rawValue: string): string[] {
  const entries = rawValue
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new Error('FRONTEND_URL must contain at least one valid origin URL');
  }

  return Array.from(
    new Set(
      entries.map((entry) => {
        const parsedUrl = new URL(entry);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
          throw new Error(`Unsupported FRONTEND_URL protocol: ${parsedUrl.protocol}`);
        }
        return parsedUrl.origin;
      }),
    ),
  );
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (value) => /^mongodb(?:\+srv)?:\/\//i.test(value),
      'MONGODB_URI must use the mongodb:// or mongodb+srv:// scheme',
    ),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES: z.string().regex(/^\d+[smhd]$/).default('15m'),
  JWT_REFRESH_EXPIRES: z.string().regex(/^\d+[smhd]$/).default('7d'),
  UNIVERSITY_EMAIL_DOMAIN: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i)
    .default('ginirpolytechnic.edu.et'),
  INITIAL_ADMIN_EMAIL_EXCEPTION: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase())
    .optional(),
  STUDENT_REGISTRATION_START: z.coerce.date().optional(),
  STUDENT_REGISTRATION_END: z.coerce.date().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  FRONTEND_URL: z
    .string()
    .default('http://localhost:5173')
    .superRefine((value, ctx) => {
      try {
        parseFrontendOrigins(value);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid FRONTEND_URL',
        });
      }
    }),
  AGENDA_DB_COLLECTION: z.string().default('scheduled_jobs'),
  EMAIL_PROVIDER: z.enum(['auto', 'resend', 'smtp']).default('auto'),
  EMAIL_FROM: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(3).max(254).optional(),
  ),
  RESEND_API_KEY: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1).optional(),
  ),
  SMTP_HOST: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1).optional(),
  ),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .preprocess((val) => val === true || val === 'true', z.boolean())
    .default(false),
  SMTP_USER: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(1).optional(),
  ),
  SMTP_PASS: z.preprocess(
    (val) => (typeof val === 'string' && val.length === 0 ? undefined : val),
    z.string().min(1).optional(),
  ),
  PASSWORD_RESET_BASE_URL: z
    .string()
    .trim()
    .default('https://online-exam-management-system-ttfs.vercel.app')
    .superRefine((value, ctx) => {
      try {
        const url = new URL(value);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'PASSWORD_RESET_BASE_URL must use http:// or https://',
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'PASSWORD_RESET_BASE_URL must be a valid URL',
        });
      }
    }),
  PASSWORD_RESET_EXPIRES_MINUTES: z.coerce.number().int().min(15).max(30).default(20),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌  Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (
  (parsed.data.STUDENT_REGISTRATION_START && !parsed.data.STUDENT_REGISTRATION_END) ||
  (!parsed.data.STUDENT_REGISTRATION_START && parsed.data.STUDENT_REGISTRATION_END) ||
  (parsed.data.STUDENT_REGISTRATION_START &&
    parsed.data.STUDENT_REGISTRATION_END &&
    parsed.data.STUDENT_REGISTRATION_START >= parsed.data.STUDENT_REGISTRATION_END)
) {
  console.error('Set both student registration dates, with the end date after the start date.');
  process.exit(1);
}

export const env = parsed.data;
