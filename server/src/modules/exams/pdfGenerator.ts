export interface ResultSlipPdfData {
  studentName: string;
  studentFid: string;
  studentEmail: string;
  courseCode: string;
  courseTitle: string;
  examTitle: string;
  termName: string;
  termCode: string;
  sectionCode: string;
  totalScore: number;
  totalPossibleMarks: number;
  percentage: number;
  passed: boolean;
  passingMarks?: number | undefined;
  letterGrade: string;
  publishedAt: string;
  submittedAt?: string | undefined;
  submissionType?: string | undefined;
}

/**
 * Standard letter grade mapping from percentage score.
 */
export function calculateLetterGrade(percentage: number | null | undefined): string {
  if (percentage === null || percentage === undefined || Number.isNaN(percentage)) {
    return 'N/A';
  }
  if (percentage >= 90) return 'A';
  if (percentage >= 80) return 'B';
  if (percentage >= 70) return 'C';
  if (percentage >= 60) return 'D';
  return 'F';
}

function escapePdfText(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates an official, standards-compliant PDF 1.4 document buffer
 * for an authorized student result slip without external dependencies.
 */
export function generateResultSlipPdf(data: ResultSlipPdfData): Buffer {
  // Page geometry: US Letter (612 x 792 pt), margins 40 pt
  const commands: string[] = [];

  // Helper for drawing rectangles
  const drawRect = (x: number, y: number, w: number, h: number, fill = false, stroke = true) => {
    commands.push(`${x} ${y} ${w} ${h} re`);
    if (fill && stroke) commands.push('b');
    else if (fill) commands.push('f');
    else if (stroke) commands.push('s');
  };

  // Helper for text
  const addText = (
    text: string,
    x: number,
    y: number,
    font = 'F1',
    size = 10,
    r = 0,
    g = 0,
    b = 0,
  ) => {
    const escaped = escapePdfText(text);
    commands.push(
      `BT /${font} ${size} Tf ${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} rg 1 0 0 1 ${x} ${y} Tm (${escaped}) Tj ET`,
    );
  };

  // Helper for horizontal line
  const drawLine = (x1: number, y1: number, x2: number, y2: number, r = 0.8, g = 0.8, b = 0.8) => {
    commands.push(`${r.toFixed(2)} ${g.toFixed(2)} ${b.toFixed(2)} RG 1 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // 1. Top Header Banner
  commands.push('0.07 0.12 0.28 rg'); // Navy fill
  drawRect(40, 700, 532, 52, true, false);
  addText('ONLINE EXAMINATION MANAGEMENT SYSTEM', 56, 730, 'F2', 13, 1, 1, 1);
  addText('Official Student Examination Result Slip', 56, 712, 'F1', 10, 0.75, 0.82, 0.95);

  // 2. Document Title & Official Badge
  addText('ACADEMIC ASSESSMENT RECORD', 40, 672, 'F2', 14, 0.1, 0.15, 0.3);
  drawLine(40, 664, 572, 664, 0.85, 0.88, 0.95);

  // 3. Student Identification Card
  commands.push('0.97 0.98 1.00 rg'); // Very light blue/gray fill
  commands.push('0.85 0.88 0.95 RG'); // Subtle border
  drawRect(40, 582, 532, 72, true, true);

  addText('STUDENT INFORMATION', 52, 638, 'F2', 9, 0.3, 0.4, 0.6);
  addText('Student Full Name:', 52, 620, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.studentName, 150, 620, 'F2', 10, 0.1, 0.15, 0.25);

  addText('Student FID:', 52, 604, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.studentFid || 'N/A', 150, 604, 'F2', 10, 0.1, 0.15, 0.25);

  addText('University Email:', 52, 588, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.studentEmail, 150, 588, 'F1', 9, 0.2, 0.25, 0.35);

  // 4. Course & Examination Information Card
  commands.push('0.98 0.99 1.00 rg');
  commands.push('0.85 0.88 0.95 RG');
  drawRect(40, 488, 532, 84, true, true);

  addText('EXAMINATION DETAILS', 52, 556, 'F2', 9, 0.3, 0.4, 0.6);
  addText('Course:', 52, 538, 'F1', 9, 0.4, 0.45, 0.55);
  addText(`${data.courseCode} — ${data.courseTitle}`, 150, 538, 'F2', 10, 0.1, 0.15, 0.25);

  addText('Examination:', 52, 522, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.examTitle, 150, 522, 'F2', 10, 0.1, 0.15, 0.25);

  addText('Academic Term:', 52, 506, 'F1', 9, 0.4, 0.45, 0.55);
  addText(`${data.termName} (${data.termCode})`, 150, 506, 'F1', 9, 0.2, 0.25, 0.35);

  addText('Class Section:', 380, 506, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.sectionCode || 'Standard', 450, 506, 'F2', 9, 0.1, 0.15, 0.25);

  // 5. Official Gradebook & Scorecard Table
  addText('OFFICIAL EVALUATION & SCORECARD', 40, 460, 'F2', 10, 0.1, 0.15, 0.3);

  // Table Header
  commands.push('0.12 0.18 0.36 rg');
  drawRect(40, 428, 532, 22, true, false);
  addText('Assessment Metric', 52, 434, 'F2', 9, 1, 1, 1);
  addText('Awarded', 240, 434, 'F2', 9, 1, 1, 1);
  addText('Maximum Possible', 340, 434, 'F2', 9, 1, 1, 1);
  addText('Performance', 460, 434, 'F2', 9, 1, 1, 1);

  // Table Row 1: Total Marks
  commands.push('0.98 0.98 0.99 rg');
  drawRect(40, 404, 532, 24, true, false);
  drawLine(40, 404, 572, 404, 0.9, 0.92, 0.95);
  addText('Total Examination Score', 52, 410, 'F1', 9, 0.2, 0.25, 0.35);
  addText(`${data.totalScore} pts`, 240, 410, 'F2', 9, 0.1, 0.15, 0.25);
  addText(`${data.totalPossibleMarks} pts`, 340, 410, 'F1', 9, 0.4, 0.45, 0.55);
  addText(`${data.percentage.toFixed(2)}%`, 460, 410, 'F2', 9, 0.1, 0.15, 0.25);

  // Table Row 2: Percentage & Letter Grade
  commands.push('1.0 1.0 1.0 rg');
  drawRect(40, 380, 532, 24, true, false);
  drawLine(40, 380, 572, 380, 0.9, 0.92, 0.95);
  addText('Assigned Letter Grade', 52, 386, 'F1', 9, 0.2, 0.25, 0.35);
  addText(data.letterGrade, 240, 386, 'F2', 11, 0.15, 0.25, 0.6);
  addText(data.passingMarks !== undefined ? `Pass threshold: ${data.passingMarks} pts` : 'Standard scale', 340, 386, 'F1', 9, 0.4, 0.45, 0.55);
  const statusColor = data.passed ? [0.03, 0.5, 0.28] : [0.75, 0.15, 0.15];
  addText(
    data.passed ? 'PASSED' : 'NOT PASSED',
    460,
    386,
    'F2',
    10,
    statusColor[0]!,
    statusColor[1]!,
    statusColor[2]!,
  );

  // Table border outline
  commands.push('0.85 0.88 0.95 RG');
  drawRect(40, 380, 532, 70, false, true);

  // 6. Institutional Verification & Audit Block
  commands.push('0.98 0.98 0.99 rg');
  commands.push('0.85 0.88 0.95 RG');
  drawRect(40, 260, 532, 100, true, true);

  addText('INSTITUTIONAL AUDIT & REGISTRY METADATA', 52, 342, 'F2', 9, 0.3, 0.4, 0.6);
  addText('Official Publication Date:', 52, 324, 'F1', 9, 0.4, 0.45, 0.55);
  addText(new Date(data.publishedAt).toUTCString(), 180, 324, 'F2', 9, 0.1, 0.15, 0.25);

  addText('Submission Timestamp:', 52, 308, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.submittedAt ? new Date(data.submittedAt).toUTCString() : 'N/A', 180, 308, 'F1', 9, 0.2, 0.25, 0.35);

  addText('Submission Type:', 52, 292, 'F1', 9, 0.4, 0.45, 0.55);
  addText(data.submissionType || 'STUDENT_SUBMIT', 180, 292, 'F1', 9, 0.2, 0.25, 0.35);

  addText('Document Status:', 52, 276, 'F1', 9, 0.4, 0.45, 0.55);
  addText('OFFICIALLY REGISTERED AND LOCKED', 180, 276, 'F2', 9, 0.03, 0.5, 0.28);

  // 7. Security Notice & Footer
  drawLine(40, 110, 572, 110, 0.88, 0.9, 0.95);
  addText(
    'OFFICIAL ELECTRONIC RECORD DISCLAIMER',
    40,
    95,
    'F2',
    8,
    0.5,
    0.55,
    0.65,
  );
  addText(
    'This document is a computer-generated official result slip issued directly by the Online Examination Management System.',
    40,
    82,
    'F1',
    8,
    0.5,
    0.55,
    0.65,
  );
  addText(
    'All recorded marks reflect authoritative grading data submitted by course faculty and officially approved by administration.',
    40,
    71,
    'F1',
    8,
    0.5,
    0.55,
    0.65,
  );
  addText(
    'Any unauthorized alteration, falsification, or reproduction of this academic record constitutes academic fraud.',
    40,
    60,
    'F1',
    8,
    0.5,
    0.55,
    0.65,
  );

  // Assemble valid PDF 1.4 objects
  const contentStream = commands.join('\n');
  const streamLength = Buffer.byteLength(contentStream, 'utf8');

  let body = '';
  const offsets: number[] = [];
  const header = '%PDF-1.4\n';

  function addObject(objContent: string) {
    const currentOffset = Buffer.byteLength(header + body, 'utf8');
    offsets.push(currentOffset);
    body += objContent + '\n';
  }

  // Object 1: Catalog
  addObject('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');

  // Object 2: Pages
  addObject('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');

  // Object 3: Page (Letter: 612 x 792)
  addObject(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj',
  );

  // Object 4: Content stream
  addObject(
    `4 0 obj\n<< /Length ${streamLength} >>\nstream\n${contentStream}\nendstream\nendobj`,
  );

  // Object 5: Font F1 (Helvetica)
  addObject('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');

  // Object 6: Font F2 (Helvetica-Bold)
  addObject('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  const startXref = Buffer.byteLength(header + body, 'utf8');
  let xref = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xref += String(offset).padStart(10, '0') + ' 00000 n \n';
  }

  const trailer = `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;

  return Buffer.from(header + body + xref + trailer, 'utf8');
}
