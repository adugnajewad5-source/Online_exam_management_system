import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QuestionBankImportModal } from '../QuestionBankImportModal';

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('QuestionBankImportModal Component', () => {
  const sampleCourses = [
    { id: 'course-1', code: 'CS101', title: 'Intro to CS' },
    { id: 'course-2', code: 'MATH201', title: 'Calculus II' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when isOpen is false', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionBankImportModal
        isOpen={false}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        availableCourses={sampleCourses}
      />,
    );
    expect(rawHtml).toBe('');
  });

  it('renders modal dialog with course selector, template download buttons, and file input when open', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionBankImportModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        availableCourses={sampleCourses}
        defaultCourseId="course-1"
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('Bulk Import Questions (CSV / JSON)');
    expect(html).toContain('Target Course:');
    expect(html).toContain('CS101 — Intro to CS');
    expect(html).toContain('MATH201 — Calculus II');
    expect(html).toContain('Download CSV Template');
    expect(html).toContain('Download JSON Template');
    expect(html).toContain('Select File (.csv or .json):');
    expect(html).toContain('Preview &amp; Validate');
  });

  it('displays single assigned course in non-editable display when only one course is available', () => {
    const singleCourse = [{ id: 'course-single', code: 'ENG101', title: 'Composition' }];
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionBankImportModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        availableCourses={singleCourse}
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('ENG101 — Composition');
    expect(html).not.toContain('<select id="import-course-select"');
  });
});
