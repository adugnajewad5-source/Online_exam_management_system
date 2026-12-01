import { describe, expect, it } from 'vitest';
import { teacherSections, getTeacherSection } from './teacherNavigation';

describe('teacherNavigation', () => {
  it('defines all required vertical sections for the teacher portal', () => {
    const keys = teacherSections.map((s) => s.key);
    expect(keys).toContain('profile');
    expect(keys).toContain('courses');
    expect(keys).toContain('students');
    expect(keys).toContain('exams');
    expect(keys).toContain('question-bank');
    expect(keys).toContain('grading');
    expect(keys).toContain('analytics');
    expect(keys).toContain('notifications');
    expect(keys).toContain('settings');
  });

  it('provides unique paths for all teacher sections', () => {
    const paths = teacherSections.map((s) => s.path);
    expect(new Set(paths).size).toBe(teacherSections.length);
    paths.forEach((p) => {
      expect(p.startsWith('/teacher/')).toBe(true);
    });
  });

  it('marks all teacher sections as connected and available', () => {
    teacherSections.forEach((section) => {
      expect(section.available).toBe(true);
      expect(section.endpoint).toBeDefined();
      expect(section.description.length).toBeGreaterThan(10);
    });
  });

  it('getTeacherSection retrieves sections by key or returns undefined', () => {
    expect(getTeacherSection('courses')?.label).toBe('My courses');
    expect(getTeacherSection('exams')?.label).toBe('Examinations');
    expect(getTeacherSection('grading')?.label).toBe('Grading & submissions');
    expect(getTeacherSection('analytics')?.label).toBe('Performance analytics');
    expect(getTeacherSection('unknown-section')).toBeUndefined();
    expect(getTeacherSection(undefined)).toBeUndefined();
  });
});
