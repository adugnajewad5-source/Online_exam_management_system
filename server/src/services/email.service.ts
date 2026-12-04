import nodemailer from 'nodemailer';
import { UserRole } from '@exam-system/shared';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../middleware/errorHandler';

export interface OutboundEmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailSendResult {
  provider: 'resend' | 'smtp' | 'test';
  messageId?: string | undefined;
}

type TestEmailSender = (payload: OutboundEmailPayload) => Promise<EmailSendResult | void>;

let testEmailSender: TestEmailSender | null = null;

export function setEmailTransportForTesting(sender: TestEmailSender | null): void {
  if (env.NODE_ENV !== 'test') {
    throw new Error('Test email transport override is only allowed in test environment');
  }
  testEmailSender = sender;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveConfiguredProvider(): 'resend' | 'smtp' | null {
  const from = env.EMAIL_FROM?.trim();
  if (!from) return null;

  const hasResend = Boolean(env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(env.SMTP_HOST?.trim() && env.SMTP_USER?.trim() && env.SMTP_PASS);

  if (env.EMAIL_PROVIDER === 'resend') {
    return hasResend ? 'resend' : null;
  }
  if (env.EMAIL_PROVIDER === 'smtp') {
    return hasSmtp ? 'smtp' : null;
  }

  if (hasResend) return 'resend';
  if (hasSmtp) return 'smtp';
  return null;
}

export function isEmailServiceConfigured(): boolean {
  if (env.NODE_ENV === 'test' && testEmailSender) {
    return true;
  }
  return resolveConfiguredProvider() !== null;
}

export function buildPasswordResetLink(rawToken: string): string {
  const url = new URL('/reset-password', env.PASSWORD_RESET_BASE_URL);
  url.searchParams.set('token', rawToken);
  return url.toString();
}

async function sendViaResend(payload: OutboundEmailPayload): Promise<EmailSendResult> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    throw new AppError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery service is not configured. Please configure RESEND_API_KEY and EMAIL_FROM.',
    );
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    }),
  });

  if (!response.ok) {
    let providerCode = `HTTP_${response.status}`;
    try {
      const errorBody = (await response.json()) as { name?: string };
      if (errorBody?.name) providerCode = errorBody.name;
    } catch {
      // Ignore unparseable body to avoid logging unsafe strings
    }
    logger.error('Resend email delivery failed', { status: response.status, providerCode });
    throw new AppError(
      502,
      'EMAIL_DELIVERY_FAILED',
      'Unable to send the password reset email right now. Please try again later.',
    );
  }

  const data = (await response.json()) as { id?: string };
  return {
    provider: 'resend',
    ...(data.id ? { messageId: data.id } : {}),
  };
}

async function sendViaSmtp(payload: OutboundEmailPayload): Promise<EmailSendResult> {
  const from = env.EMAIL_FROM?.trim();
  const host = env.SMTP_HOST?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS;

  if (!from || !host || !user || !pass) {
    throw new AppError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery service is not configured. Please configure SMTP credentials and EMAIL_FROM.',
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE || env.SMTP_PORT === 465,
    auth: {
      user,
      pass,
    },
  });

  try {
    const info = await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });
    return { provider: 'smtp', messageId: info.messageId };
  } catch (err) {
    logger.error('SMTP email delivery failed', {
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    throw new AppError(
      502,
      'EMAIL_DELIVERY_FAILED',
      'Unable to send the password reset email right now. Please try again later.',
    );
  }
}

export async function sendEmail(payload: OutboundEmailPayload): Promise<EmailSendResult> {
  if (env.NODE_ENV === 'test' && testEmailSender) {
    const result = await testEmailSender(payload);
    return result ?? { provider: 'test' };
  }

  const provider = resolveConfiguredProvider();
  if (!provider) {
    throw new AppError(
      503,
      'EMAIL_NOT_CONFIGURED',
      'Email delivery service is not configured on the backend server.',
    );
  }

  if (provider === 'resend') {
    return sendViaResend(payload);
  }

  return sendViaSmtp(payload);
}

function getRoleDisplayLabel(role: string): string {
  switch (role) {
    case UserRole.STUDENT:
      return 'Student';
    case UserRole.TEACHER:
      return 'Teacher';
    case UserRole.ADMIN:
      return 'Administrator';
    default:
      return 'Account';
  }
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  role: string;
  resetUrl: string;
  expiresMinutes: number;
  initiatedBy: 'admin' | 'self';
}): Promise<EmailSendResult> {
  const roleLabel = getRoleDisplayLabel(params.role);
  const initiationLine =
    params.initiatedBy === 'admin'
      ? 'An institutional administrator initiated a password reset request for your Ginir Polytechnic College account.'
      : 'You requested a password reset for your Ginir Polytechnic College administrator account.';

  const text = [
    `Hello ${params.name},`,
    '',
    initiationLine,
    '',
    `Use the single-use secure link below to choose a new password for your ${roleLabel} account:`,
    params.resetUrl,
    '',
    `This link expires in ${params.expiresMinutes} minutes and can only be used once.`,
    'If you did not expect this request, contact your college administrator immediately.',
    '',
    'Ginir Polytechnic College — Online Exam Management System',
  ].join('\n');

  const safeName = escapeHtml(params.name);
  const safeRoleLabel = escapeHtml(roleLabel);
  const safeInitiationLine = escapeHtml(initiationLine);
  const safeResetUrl = escapeHtml(params.resetUrl);

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <h2 style="margin: 0 0 12px; color: #0f2447; font-size: 20px;">Password Reset Request</h2>
      <p style="margin: 0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin: 0 0 16px;">${safeInitiationLine}</p>
      <p style="margin: 0 0 20px;">Click the button below to set a new password for your <strong>${safeRoleLabel}</strong> account:</p>
      <p style="margin: 0 0 24px;">
        <a href="${safeResetUrl}" style="display: inline-block; background-color: #0f2447; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 8px;">Reset Password</a>
      </p>
      <p style="margin: 0 0 8px; font-size: 13px; color: #475569;">If the button does not work, copy and paste this link into your browser:</p>
      <p style="margin: 0 0 16px; font-size: 12px; color: #0f766e; word-break: break-all;">${safeResetUrl}</p>
      <p style="margin: 0 0 8px; font-size: 13px; color: #334155;"><strong>Important:</strong> This single-use link expires in ${params.expiresMinutes} minutes.</p>
      <p style="margin: 0; font-size: 12px; color: #64748b;">If you did not expect this request, please contact your college administrator immediately.</p>
    </div>
  `.trim();

  return sendEmail({
    to: params.to,
    subject: 'Password Reset — Ginir Polytechnic College Online Exam System',
    text,
    html,
  });
}

export async function sendPasswordChangedNotificationEmail(params: {
  to: string;
  name: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtml(params.name);

  const text = [
    `Hello ${params.name},`,
    '',
    'Your password for the Ginir Polytechnic College Online Exam Management System has been changed successfully.',
    'All previous signed-in sessions have been revoked for your security.',
    '',
    'If you did not perform this change, contact your college administrator immediately.',
    '',
    'Ginir Polytechnic College — Online Exam Management System',
  ].join('\n');

  const html = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <h2 style="margin: 0 0 12px; color: #0f2447; font-size: 20px;">Password Changed</h2>
      <p style="margin: 0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin: 0 0 12px;">Your password for the Ginir Polytechnic College Online Exam Management System has been changed successfully.</p>
      <p style="margin: 0 0 16px;">All previous signed-in sessions have been revoked for your security.</p>
      <p style="margin: 0; font-size: 12px; color: #64748b;">If you did not perform this change, please contact your college administrator immediately.</p>
    </div>
  `.trim();

  return sendEmail({
    to: params.to,
    subject: 'Security Notice: Your Password Was Changed — Ginir Polytechnic College',
    text,
    html,
  });
}
