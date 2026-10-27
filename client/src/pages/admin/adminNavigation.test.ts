import { describe, expect, it } from 'vitest';
import { adminSections } from './adminNavigation';

describe('admin navigation', () => {
  it('provides unique routes for each overview area', () => {
    expect(adminSections.map((section) => section.key)).toEqual([
      'applications',
      'teachers',
      'courses',
      'exams',
      'grading',
      'results',
    ]);
    expect(new Set(adminSections.map((section) => section.path)).size).toBe(
      adminSections.length,
    );
  });

  it('only marks the existing pending-applications service as connected', () => {
    const connected = adminSections.filter((section) => section.available);
    expect(connected).toHaveLength(1);
    expect(connected[0]).toMatchObject({
      key: 'applications',
      endpoint: '/users/students/pending',
    });
    expect(
      adminSections.filter((section) => !section.available).map((section) => section.key),
    ).toEqual(['teachers', 'courses', 'exams', 'grading', 'results']);
  });
});
