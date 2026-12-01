import { calculateLetterGrade } from './pdfGenerator';

/**
 * Defends against CSV / Spreadsheet Formula Injection (CWE-1236).
 * If a cell value starts with '=', '+', '-', '@', '\t', or '\r',
 * prepend an apostrophe (') so spreadsheet software renders it as text
 * rather than evaluating it as an executable formula.
 * Also escapes double quotes and wraps values containing quotes, commas, or newlines in quotes.
 */
export function sanitizeCsvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);

  // Formula injection defense (CWE-1236)
  // Check if raw value begins with formula triggers before whitespace manipulation
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  } else {
    str = str.trim();
  }

  // Quote escaping and wrapping
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

export interface GradebookRowData {
  studentName: string;
  studentFid: string;
  studentEmail: string;
  submissionType: string;
  totalMarks: number | null;
  totalPossibleMarks: number | null;
  percentage: number | null;
  passed: boolean | null;
  status: string;
}

export function buildExamGradebookCsv(rows: GradebookRowData[]): string {
  const headers = [
    'Student Name',
    'FID',
    'University Email',
    'Submission Type',
    'Total Marks',
    'Percentage',
    'Letter Grade',
    'Status',
  ];

  const headerLine = headers.map(sanitizeCsvField).join(',');

  const dataLines = rows.map((row) => {
    const marksDisplay =
      row.totalMarks !== null && row.totalPossibleMarks !== null
        ? `${row.totalMarks} / ${row.totalPossibleMarks}`
        : row.totalMarks !== null
        ? String(row.totalMarks)
        : 'N/A';

    const percentageDisplay =
      row.percentage !== null && row.percentage !== undefined
        ? `${row.percentage.toFixed(2)}%`
        : 'N/A';

    const letterGrade = calculateLetterGrade(row.percentage);

    const statusDisplay =
      row.passed === true
        ? 'PASSED'
        : row.passed === false
        ? 'FAILED'
        : row.status.toUpperCase();

    return [
      sanitizeCsvField(row.studentName),
      sanitizeCsvField(row.studentFid),
      sanitizeCsvField(row.studentEmail),
      sanitizeCsvField(row.submissionType),
      sanitizeCsvField(marksDisplay),
      sanitizeCsvField(percentageDisplay),
      sanitizeCsvField(letterGrade),
      sanitizeCsvField(statusDisplay),
    ].join(',');
  });

  return [headerLine, ...dataLines].join('\r\n');
}
