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

  it('marks the applications and teachers services as connected', () => {
    const connected = adminSections.filter((section) => section.available);
    expect(connected).toHaveLength(2);
    expect(connected.map((section) => section.key)).toEqual([
      'applications',
      'teachers',
    ]);
    expect(connected[0]).toMatchObject({
      key: 'applications',
      endpoint: '/users/students/pending',
    });
    expect(connected[1]).toMatchObject({
      key: 'teachers',
      endpoint: '/users/teachers',
    });
    expect(
      adminSections.filter((section) => !section.available).map((section) => section.key),
    ).toEqual(['courses', 'exams', 'grading', 'results']);
  });
});
