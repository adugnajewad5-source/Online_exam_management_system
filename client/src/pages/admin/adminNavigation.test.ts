import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AdminFeatureCard } from '../../components/admin/AdminFeatureCard';
import { adminAllSections, adminSections } from './adminNavigation';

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

  it('marks all overview services as connected', () => {
    const connected = adminSections.filter((section) => section.available);
    expect(connected).toHaveLength(6);
    expect(connected.map((section) => section.key)).toEqual([
      'applications',
      'teachers',
      'courses',
      'exams',
      'grading',
      'results',
    ]);
    expect(connected[0]).toMatchObject({
      key: 'applications',
      endpoint: '/users/students/pending',
    });
    expect(connected[1]).toMatchObject({
      key: 'teachers',
      endpoint: '/users/teachers',
    });
    expect(connected[2]).toMatchObject({
      key: 'courses',
      endpoint: '/academic/courses',
    });
    expect(connected[3]).toMatchObject({
      key: 'exams',
      endpoint: '/exams/admin/oversight',
    });
    expect(connected[4]).toMatchObject({
      key: 'grading',
      endpoint: '/exams/admin/oversight?status=grading_complete',
    });
    expect(connected[5]).toMatchObject({
      key: 'results',
      endpoint: '/exams/admin/oversight?status=grading_complete',
    });
    expect(
      adminSections.filter((section) => !section.available).map((section) => section.key),
    ).toEqual([]);
  });

  it('renders section-specific CTA link labels on AdminFeatureCard for every admin section', () => {
    const expectedLabels: Record<string, string> = {
      applications: 'View applications',
      teachers: 'View teachers',
      courses: 'View courses',
      exams: 'View exams',
      grading: 'View grading',
      results: 'View results',
      users: 'Manage users',
      'registration-portal': 'Manage portal',
      'question-bank': 'View question bank',
      'audit-logs': 'View audit logs',
    };

    for (const section of adminAllSections) {
      const html = ReactDOMServer.renderToString(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(AdminFeatureCard, {
            section,
            detail: section.description,
            statusLabel: 'Connected',
          }),
        ),
      );
      expect(html).toContain(expectedLabels[section.key]);
    }
  });
});
