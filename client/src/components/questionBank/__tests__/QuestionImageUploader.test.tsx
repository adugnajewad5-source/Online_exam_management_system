import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { QuestionImageUploader } from '../QuestionImageUploader';
import { QuestionRenderer } from '../../exam/QuestionRenderer';
import { QuestionType, QuestionDifficulty, type StudentQuestionDto } from '@exam-system/shared';

function cleanHtml(html: string): string {
  return html.replace(/<!--.*?-->/g, '');
}

describe('QuestionImageUploader Component', () => {
  const sampleImage = {
    url: 'https://res.cloudinary.com/test-cloud/image/upload/v123456/binary-tree.png',
    publicId: 'exam-system/question-bank/binary-tree',
    filename: 'binary-tree.png',
    format: 'png',
    sizeBytes: 15420,
    width: 640,
    height: 480,
    altText: 'Binary search tree structure with 7 nodes',
  };

  it('renders upload dropzone when no image is attached', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionImageUploader
        courseId="course-123"
        image={null}
        onChange={vi.fn()}
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('Question Image / Diagram');
    expect(html).toContain('Click to upload diagram or drag and drop image here');
    expect(html).toContain('PNG, JPEG, WebP, GIF up to 5MB');
    expect(html).toContain('SVG is strictly rejected for security');
    expect(html).toContain('Select Image File');
  });

  it('renders preview card with image, filename, format, and alt text input when image is present', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionImageUploader
        courseId="course-123"
        image={sampleImage}
        onChange={vi.fn()}
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('binary-tree.png');
    expect(html).toContain('Format: PNG');
    expect(html).toContain('640 × 480px');
    expect(html).toContain('15.1 KB');
    expect(html).toContain('Binary search tree structure with 7 nodes');
    expect(html).toContain('Replace Image');
    expect(html).toContain('Remove Image');
    expect(html).toContain('https://res.cloudinary.com/test-cloud/image/upload/v123456/binary-tree.png');
  });

  it('applies disabled styling when disabled prop is true', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionImageUploader
        courseId="course-123"
        image={null}
        onChange={vi.fn()}
        disabled={true}
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('qb-image-uploader__dropzone--disabled');
  });
});

describe('QuestionRenderer with Question Diagram Image', () => {
  const sampleQuestionWithImage: StudentQuestionDto = {
    id: 'q-101',
    order: 1,
    type: QuestionType.MCQ_SINGLE,
    prompt: 'Which node in the diagram below represents the root of the tree?',
    points: 2,
    difficulty: QuestionDifficulty.EASY,
    options: [
      { id: 'opt-a', text: 'Node A' },
      { id: 'opt-b', text: 'Node B' },
    ],
    image: {
      url: 'https://res.cloudinary.com/test-cloud/image/upload/v123456/tree-diagram.png',
      altText: 'Binary tree diagram with root labeled A',
      width: 500,
      height: 300,
    },
  };

  it('renders image below prompt in the examination sitting interface', () => {
    const rawHtml = ReactDOMServer.renderToString(
      <QuestionRenderer
        question={sampleQuestionWithImage}
        questionNumber={1}
        totalQuestions={10}
        value={null}
        isFlagged={false}
        onAnswerChange={vi.fn()}
        onClearAnswer={vi.fn()}
        onToggleFlag={vi.fn()}
      />,
    );
    const html = cleanHtml(rawHtml);

    expect(html).toContain('Which node in the diagram below represents the root of the tree?');
    expect(html).toContain('exam-renderer__image-wrap');
    expect(html).toContain('https://res.cloudinary.com/test-cloud/image/upload/v123456/tree-diagram.png');
    expect(html).toContain('Binary tree diagram with root labeled A');
  });
});
