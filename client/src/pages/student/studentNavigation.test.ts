import { describe, expect, it } from 'vitest';
import { studentSections, getStudentSection } from './studentNavigation';

describe('studentNavigation', () => {
  it('defines all required vertical sections for the student portal', () => {
    const keys = studentSections.map((s) => s.key);
    expect(keys).toContain('profile');
    expect(keys).toContain('courses');
    expect(keys).toContain('exams');
    expect(keys).toContain('results');
    expect(keys).toContain('history');
    expect(keys).toContain('result-slips');
    expect(keys).toContain('notifications');
    expect(keys).toContain('settings');
  });

  it('provides unique paths for all student sections', () => {
    const paths = studentSections.map((s) => s.path);
    expect(new Set(paths).size).toBe(studentSections.length);
    paths.forEach((p) => {
      expect(p.startsWith('/student/')).toBe(true);
    });
  });

  it('marks all student sections as connected and available', () => {
    studentSections.forEach((section) => {
      expect(section.available).toBe(true);
      expect(section.endpoint).toBeDefined();
      expect(section.description.length).toBeGreaterThan(10);
    });
  });

  it('getStudentSection retrieves sections by key or returns undefined', () => {
    expect(getStudentSection('courses')?.label).toBe('My enrolled courses');
    expect(getStudentSection('exams')?.label).toBe('Examinations');
    expect(getStudentSection('results')?.label).toBe('Grades & results');
    expect(getStudentSection('history')?.label).toBe('Academic history');
    expect(getStudentSection('result-slips')?.label).toBe('Result slips');
    expect(getStudentSection('unknown-section')).toBeUndefined();
    expect(getStudentSection(undefined)).toBeUndefined();
  });
});
