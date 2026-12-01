/**
 * Utility functions and formatting helpers for the Teacher Portal.
 */
import type { ClassDto } from '@exam-system/shared';

export function getTeacherInitials(name?: string): string {
  if (!name || !name.trim()) return 'T';
  const parts = name.trim().split(/\s+/);
  const first = parts[0];
  if (!first) return 'T';
  if (parts.length === 1) {
    return first.charAt(0).toUpperCase();
  }
  const last = parts[parts.length - 1];
  return (first.charAt(0) + (last ? last.charAt(0) : '')).toUpperCase();
}

export function formatTeacherRole(role?: string): string {
  if (!role) return 'Faculty Member';
  const clean = role.trim().toLowerCase();
  if (clean === 'teacher') return 'Faculty Member';
  if (clean === 'admin') return 'Administrator';
  if (clean === 'student') return 'Student';
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export function getTeacherStatusLabel(role?: string): string {
  if (!role) return 'Active Faculty';
  return `Verified ${formatTeacherRole(role)}`;
}

export function filterTeacherClasses(items: ClassDto[], query: string): ClassDto[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return items;
  return items.filter((item) => {
    const courseCode = item.course?.code?.toLowerCase() ?? '';
    const courseTitle = item.course?.title?.toLowerCase() ?? '';
    const sectionCode = item.sectionCode.toLowerCase();
    const termName = item.term?.name?.toLowerCase() ?? '';
    const dept = item.course?.department?.toLowerCase() ?? '';
    return (
      courseCode.includes(clean) ||
      courseTitle.includes(clean) ||
      sectionCode.includes(clean) ||
      termName.includes(clean) ||
      dept.includes(clean)
    );
  });
}

export function formatCreditHours(credits?: number): string {
  if (typeof credits !== 'number' || Number.isNaN(credits)) return '—';
  return `${credits} cr`;
}

export function formatSectionCapacity(capacity?: number): string {
  if (typeof capacity !== 'number' || Number.isNaN(capacity)) return '—';
  return `${capacity} students`;
}

export function formatOccupancy(enrolledCount?: number, capacity?: number): string {
  const enrolled =
    typeof enrolledCount === 'number' && !Number.isNaN(enrolledCount)
      ? enrolledCount
      : 0;
  if (typeof capacity !== 'number' || Number.isNaN(capacity) || capacity <= 0) {
    return `${enrolled} enrolled`;
  }
  return `${enrolled} / ${capacity} enrolled`;
}

