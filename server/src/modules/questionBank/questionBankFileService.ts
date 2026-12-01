import mongoose from 'mongoose';
import {
  QuestionDifficulty,
  QuestionType,
  QuestionBankItemStatus,
  type CreateQuestionBankItemDto,
  type QuestionBankExportItemDto,
  type QuestionBankImportRowDto,
  type QuestionBankImportPreviewResponseDto,
} from '@exam-system/shared';
import { sanitizeCsvField } from '../exams/csvUtils';
import { QuestionBankItem, type QuestionBankItemDocument } from './questionBank.model';

// ── RFC 4180 CSV Tokenizer ───────────────────────────────────────────────────

/**
 * Parses raw CSV string into a 2D array of string cells.
 * Fully supports RFC 4180:
 * - Double quotes ("") inside quoted fields
 * - Commas and newlines inside quoted fields
 * - Windows (\r\n), Unix (\n), and legacy Mac (\r) line breaks
 * - Leading UTF-8 BOM removal
 */
export function parseCsvRows(csvText: string): string[][] {
  // Strip UTF-8 BOM if present
  let text = csvText.replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return [];
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        // Look ahead for escaped quote ("")
        if (i + 1 < len && text[i + 1] === '"') {
          currentCell += '"';
          i += 2;
          continue;
        } else {
          // Closing quote
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        currentCell += char;
        i++;
        continue;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      }

      if (char === ',') {
        currentRow.push(currentCell.trim());
        currentCell = '';
        i++;
        continue;
      }

      if (char === '\r') {
        if (i + 1 < len && text[i + 1] === '\n') {
          i++; // Skip \r\n
        }
        currentRow.push(currentCell.trim());
        currentCell = '';
        if (currentRow.some((c) => c.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      }

      if (char === '\n') {
        currentRow.push(currentCell.trim());
        currentCell = '';
        if (currentRow.some((c) => c.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        i++;
        continue;
      }

      currentCell += char;
      i++;
    }
  }

  // Push final cell/row if remaining
  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

// ── Raw Parsed Item Contract ──────────────────────────────────────────────────

export interface RawParsedQuestion {
  rowNumber: number;
  rawType: string;
  rawPrompt: string;
  rawOptions?: string | undefined;
  rawOptionColumns?: Record<string, string> | undefined;
  rawCorrectAnswer: unknown;
  rawExplanation?: string | undefined;
  rawPoints?: string | number | undefined;
  rawDifficulty?: string | undefined;
  rawTags?: string | undefined;
}

// ── Options Parser ────────────────────────────────────────────────────────────

export interface ParsedOption {
  id: string;
  text: string;
}

export function parseOptionsField(
  rawOptions?: string,
  rawOptionColumns?: Record<string, string>,
): ParsedOption[] {
  const options: ParsedOption[] = [];

  // 1. Column-based options (Option A, Option B, etc.)
  if (rawOptionColumns && Object.keys(rawOptionColumns).length > 0) {
    const sortedKeys = Object.keys(rawOptionColumns).sort();
    for (const key of sortedKeys) {
      const text = (rawOptionColumns[key] || '').trim();
      if (text) {
        options.push({
          id: key.toUpperCase(),
          text,
        });
      }
    }
    if (options.length > 0) {
      return options;
    }
  }

  // 2. Delimited options in single cell (e.g. "A: Option 1 | B: Option 2")
  if (!rawOptions || !rawOptions.trim()) {
    return options;
  }

  const str = rawOptions.trim();
  // Split on pipe (|), newline (\n), or semicolon if pipe not present
  const delimiter = str.includes('|') ? '|' : str.includes('\n') ? '\n' : ';';
  const segments = str
    .split(delimiter)
    .map((s) => s.trim())
    .filter(Boolean);

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  segments.forEach((seg, idx) => {
    // Check if segment starts with an ID pattern: "A: Text", "A) Text", "A. Text", "A - Text"
    const match = seg.match(/^([A-Za-z0-9_-]+)\s*[:.)-]\s*(.*)$/);
    if (match && match[1] && match[2] !== undefined) {
      options.push({
        id: match[1].trim().toUpperCase(),
        text: match[2].trim(),
      });
    } else {
      // Assign fallback sequential letter (A, B, C...)
      const defaultId = alphabet[idx] ?? `OPT_${idx + 1}`;
      options.push({
        id: defaultId,
        text: seg.trim(),
      });
    }
  });

  return options;
}

// ── CSV Parsing & Normalization ───────────────────────────────────────────────

export function parseCsvQuestions(csvText: string): {
  items: RawParsedQuestion[];
  errors: string[];
} {
  const errors: string[] = [];
  const rows = parseCsvRows(csvText);

  if (rows.length < 2) {
    errors.push('CSV must contain a header row and at least one question row.');
    return { items: [], errors };
  }

  const headerRow = rows[0]!.map((h) => h.trim().toLowerCase());

  // Detect column indexes
  let typeCol = -1;
  let promptCol = -1;
  let optionsCol = -1;
  let correctCol = -1;
  let explanationCol = -1;
  let pointsCol = -1;
  let diffCol = -1;
  let tagsCol = -1;
  const optionColMap: Record<string, number> = {};

  headerRow.forEach((header, idx) => {
    if (header === 'type' || header === 'question type') {
      typeCol = idx;
    } else if (
      header === 'prompt' ||
      header === 'question' ||
      header === 'question text' ||
      header === 'prompt text'
    ) {
      promptCol = idx;
    } else if (header === 'options' || header === 'choices') {
      optionsCol = idx;
    } else if (
      header === 'correct answer' ||
      header === 'correct_answer' ||
      header === 'correct' ||
      header === 'answer' ||
      header === 'key'
    ) {
      correctCol = idx;
    } else if (header === 'explanation' || header === 'rationale') {
      explanationCol = idx;
    } else if (
      header === 'points' ||
      header === 'default points' ||
      header === 'defaultpoints' ||
      header === 'marks'
    ) {
      pointsCol = idx;
    } else if (header === 'difficulty') {
      diffCol = idx;
    } else if (header === 'tags' || header === 'categories') {
      tagsCol = idx;
    } else {
      // Check for Option A, Option B, etc.
      const optMatch = header.match(/^option[\s_-]*([a-zA-Z0-9]+)$/);
      if (optMatch && optMatch[1]) {
        optionColMap[optMatch[1].toUpperCase()] = idx;
      }
    }
  });

  if (promptCol === -1) {
    errors.push('Missing required CSV column: "Prompt" (or "Question").');
  }
  if (typeCol === -1) {
    errors.push('Missing required CSV column: "Type".');
  }
  if (correctCol === -1) {
    errors.push('Missing required CSV column: "Correct Answer" (or "Answer").');
  }

  if (errors.length > 0) {
    return { items: [], errors };
  }

  const items: RawParsedQuestion[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    // Skip empty lines
    if (row.length === 0 || row.every((c) => !c.trim())) {
      continue;
    }

    const rawType = typeCol !== -1 && row[typeCol] !== undefined ? row[typeCol]!.trim() : '';
    const rawPrompt = promptCol !== -1 && row[promptCol] !== undefined ? row[promptCol]!.trim() : '';
    const rawOptions = optionsCol !== -1 && row[optionsCol] !== undefined ? row[optionsCol]!.trim() : '';
    const rawCorrect = correctCol !== -1 && row[correctCol] !== undefined ? row[correctCol]!.trim() : '';
    const rawExplanation =
      explanationCol !== -1 && row[explanationCol] !== undefined ? row[explanationCol]!.trim() : undefined;
    const rawPoints = pointsCol !== -1 && row[pointsCol] !== undefined ? row[pointsCol]!.trim() : '1';
    const rawDifficulty = diffCol !== -1 && row[diffCol] !== undefined ? row[diffCol]!.trim() : 'medium';
    const rawTags = tagsCol !== -1 && row[tagsCol] !== undefined ? row[tagsCol]!.trim() : '';

    const rawOptionColumns: Record<string, string> = {};
    for (const [key, colIdx] of Object.entries(optionColMap)) {
      if (row[colIdx] !== undefined && row[colIdx]!.trim()) {
        rawOptionColumns[key] = row[colIdx]!.trim();
      }
    }

    items.push({
      rowNumber: r + 1, // 1-indexed including header as row 1
      rawType,
      rawPrompt,
      rawOptions,
      rawOptionColumns,
      rawCorrectAnswer: rawCorrect,
      rawExplanation,
      rawPoints,
      rawDifficulty,
      rawTags,
    });
  }

  return { items, errors };
}

// ── JSON Parsing & Normalization ───────────────────────────────────────────────

export function parseJsonQuestions(jsonText: string): {
  items: RawParsedQuestion[];
  errors: string[];
} {
  const errors: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    errors.push(`Invalid JSON format: ${err instanceof Error ? err.message : 'Syntax error'}`);
    return { items: [], errors };
  }

  let list: unknown[] = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj['questions'])) {
      list = obj['questions'];
    } else if (Array.isArray(obj['items'])) {
      list = obj['items'];
    } else {
      errors.push('JSON root must be an array of question objects, or an object with a "questions" array.');
      return { items: [], errors };
    }
  } else {
    errors.push('JSON must contain question objects.');
    return { items: [], errors };
  }

  if (list.length === 0) {
    errors.push('JSON contains no question entries.');
    return { items: [], errors };
  }

  const items: RawParsedQuestion[] = [];

  list.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const q = item as Record<string, unknown>;

    let rawOptionsStr: string | undefined = undefined;
    const rawOptionCols: Record<string, string> = {};

    if (Array.isArray(q['options'])) {
      // [{ id: 'A', text: '...' }] or ['Choice 1', 'Choice 2']
      const opts = q['options'] as unknown[];
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      opts.forEach((opt, oIdx) => {
        if (opt && typeof opt === 'object') {
          const optObj = opt as Record<string, unknown>;
          const optId = String(optObj['id'] ?? alphabet[oIdx] ?? oIdx + 1).toUpperCase();
          const optText = String(optObj['text'] ?? '');
          rawOptionCols[optId] = optText;
        } else if (typeof opt === 'string') {
          const optId = alphabet[oIdx] ?? String(oIdx + 1);
          rawOptionCols[optId] = opt;
        }
      });
    } else if (typeof q['options'] === 'string') {
      rawOptionsStr = q['options'];
    }

    let rawTagsStr = '';
    if (Array.isArray(q['tags'])) {
      rawTagsStr = (q['tags'] as unknown[]).map(String).join(', ');
    } else if (typeof q['tags'] === 'string') {
      rawTagsStr = q['tags'];
    }

    items.push({
      rowNumber: idx + 1,
      rawType: String(q['type'] ?? ''),
      rawPrompt: String(q['prompt'] ?? q['question'] ?? ''),
      rawOptions: rawOptionsStr,
      rawOptionColumns: rawOptionCols,
      rawCorrectAnswer: q['correctAnswer'] ?? q['answer'],
      rawExplanation: q['explanation'] ? String(q['explanation']) : undefined,
      rawPoints: (q['defaultPoints'] as number | string) ?? (q['points'] as number | string) ?? 1,
      rawDifficulty: String(q['difficulty'] ?? 'medium'),
      rawTags: rawTagsStr,
    });
  });

  return { items, errors };
}

// ── Question Sanitization & Typing ────────────────────────────────────────────

export interface ParsedQuestionResult {
  rowNumber: number;
  question?: CreateQuestionBankItemDto;
  errors: string[];
}

export function normalizeQuestionType(raw: string): QuestionType | null {
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  switch (upper) {
    case 'MCQ_SINGLE':
    case 'MCQ':
    case 'SINGLE_CHOICE':
    case 'SINGLECHOICE':
      return QuestionType.MCQ_SINGLE;
    case 'MCQ_MULTI':
    case 'MULTI_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'MULTICHOICE':
      return QuestionType.MCQ_MULTI;
    case 'TRUE_FALSE':
    case 'TRUEFALSE':
    case 'TF':
    case 'BOOLEAN':
      return QuestionType.TRUE_FALSE;
    case 'SHORT_ANSWER':
    case 'SHORTANSWER':
    case 'SHORT':
      return QuestionType.SHORT_ANSWER;
    case 'ESSAY':
    case 'RUBRIC':
    case 'LONG_ANSWER':
      return QuestionType.ESSAY;
    default:
      return null;
  }
}

export function normalizeDifficulty(raw?: string): QuestionDifficulty {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'easy') return QuestionDifficulty.EASY;
  if (lower === 'hard') return QuestionDifficulty.HARD;
  return QuestionDifficulty.MEDIUM;
}

export function sanitizeAndValidateParsedQuestion(
  raw: RawParsedQuestion,
  courseId: string,
): ParsedQuestionResult {
  const errors: string[] = [];

  // 1. Prompt
  const prompt = (raw.rawPrompt || '').trim();
  if (!prompt) {
    errors.push('Question prompt is required and cannot be empty.');
  } else if (prompt.length > 10000) {
    errors.push('Question prompt exceeds maximum length of 10,000 characters.');
  }

  // 2. Question Type
  const qType = normalizeQuestionType(raw.rawType);
  if (!qType) {
    errors.push(
      `Invalid question type: "${raw.rawType}". Supported: MCQ_SINGLE, MCQ_MULTI, TRUE_FALSE, SHORT_ANSWER, ESSAY.`,
    );
  }

  // 3. Difficulty
  const difficulty = normalizeDifficulty(raw.rawDifficulty);

  // 4. Default Points
  let defaultPoints = 1;
  if (raw.rawPoints !== undefined && raw.rawPoints !== '') {
    const parsed = typeof raw.rawPoints === 'number' ? raw.rawPoints : parseFloat(String(raw.rawPoints));
    if (isNaN(parsed) || parsed < 0.5 || parsed > 100) {
      errors.push('Points must be a valid number between 0.5 and 100.');
    } else {
      defaultPoints = Math.round(parsed * 100) / 100;
    }
  }

  // 5. Tags
  const tags = (raw.rawTags || '')
    .split(/[,;]/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0 && t.length <= 50);

  // 6. Explanation
  const explanation = raw.rawExplanation ? raw.rawExplanation.trim().slice(0, 5000) : undefined;

  // 7. Options & Correct Answer by Type
  let options: ParsedOption[] | undefined = undefined;
  let correctAnswer: unknown = undefined;

  if (qType === QuestionType.MCQ_SINGLE || qType === QuestionType.MCQ_MULTI) {
    options = parseOptionsField(raw.rawOptions, raw.rawOptionColumns);
    if (options.length < 2) {
      errors.push('Multiple-choice questions must have at least 2 options.');
    }

    const optionIds = new Set(options.map((o) => o.id));
    const optionTextMap = new Map(options.map((o) => [o.text.toLowerCase(), o.id]));

    if (qType === QuestionType.MCQ_SINGLE) {
      const rawAns = String(raw.rawCorrectAnswer ?? '').trim();
      if (!rawAns) {
        errors.push('Single-choice MCQ requires a correct answer option ID (e.g. "A").');
      } else {
        const upperAns = rawAns.toUpperCase();
        if (optionIds.has(upperAns)) {
          correctAnswer = upperAns;
        } else if (optionTextMap.has(rawAns.toLowerCase())) {
          correctAnswer = optionTextMap.get(rawAns.toLowerCase())!;
        } else {
          errors.push(
            `Correct answer "${rawAns}" does not match any option ID (${Array.from(optionIds).join(', ')}).`,
          );
        }
      }
    } else {
      // MCQ_MULTI
      let candidateIds: string[] = [];
      if (Array.isArray(raw.rawCorrectAnswer)) {
        candidateIds = (raw.rawCorrectAnswer as unknown[]).map((v) => String(v).trim().toUpperCase());
      } else {
        const rawStr = String(raw.rawCorrectAnswer ?? '').trim();
        candidateIds = rawStr
          .split(/[,;|]/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
      }

      if (candidateIds.length === 0) {
        errors.push('Multiple-choice (multi-select) requires at least one correct option ID.');
      } else {
        const validMatched: string[] = [];
        for (const cid of candidateIds) {
          if (optionIds.has(cid)) {
            validMatched.push(cid);
          } else {
            errors.push(`Correct answer option "${cid}" does not match any valid option ID.`);
          }
        }
        correctAnswer = Array.from(new Set(validMatched));
      }
    }
  } else if (qType === QuestionType.TRUE_FALSE) {
    if (typeof raw.rawCorrectAnswer === 'boolean') {
      correctAnswer = raw.rawCorrectAnswer;
    } else {
      const lower = String(raw.rawCorrectAnswer ?? '')
        .trim()
        .toLowerCase();
      if (lower === 'true' || lower === 't' || lower === '1' || lower === 'yes') {
        correctAnswer = true;
      } else if (lower === 'false' || lower === 'f' || lower === '0' || lower === 'no') {
        correctAnswer = false;
      } else {
        errors.push('True/False correct answer must be "true" or "false" (or T / F).');
      }
    }
  } else if (qType === QuestionType.SHORT_ANSWER) {
    const ansStr = String(raw.rawCorrectAnswer ?? '').trim();
    if (!ansStr) {
      errors.push('Short answer question requires a reference answer text.');
    } else {
      correctAnswer = ansStr;
    }
  } else if (qType === QuestionType.ESSAY) {
    const ansStr = String(raw.rawCorrectAnswer ?? '').trim();
    if (!ansStr) {
      errors.push('Essay question requires an evaluation guide or grading rubric in the answer field.');
    } else {
      correctAnswer = ansStr;
    }
  }

  if (errors.length > 0 || !qType) {
    return {
      rowNumber: raw.rowNumber,
      errors,
    };
  }

  const question: CreateQuestionBankItemDto = {
    courseId,
    type: qType,
    prompt,
    options,
    correctAnswer,
    explanation,
    defaultPoints,
    difficulty,
    tags,
  };

  return {
    rowNumber: raw.rowNumber,
    question,
    errors: [],
  };
}

// ── Batch Validation & Duplicate Detection ────────────────────────────────────

export async function validateImportBatch(
  rawItems: RawParsedQuestion[],
  courseId: string,
): Promise<QuestionBankImportPreviewResponseDto> {
  const rows: QuestionBankImportRowDto[] = [];
  const seenInBatch = new Set<string>();

  // Fetch active prompts for this course in DB to detect collisions with existing bank
  const existingItems = await QuestionBankItem.find({
    courseId: new mongoose.Types.ObjectId(courseId),
    status: QuestionBankItemStatus.ACTIVE,
  })
    .select('prompt type')
    .lean();

  const existingInDb = new Set<string>(
    existingItems.map((item) => `${item.type}:::${item.prompt.trim().toLowerCase()}`),
  );

  let validCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  for (const raw of rawItems) {
    const { question, errors } = sanitizeAndValidateParsedQuestion(raw, courseId);

    if (errors.length > 0 || !question) {
      invalidCount++;
      rows.push({
        rowNumber: raw.rowNumber,
        status: 'invalid',
        prompt: raw.rawPrompt || '(Empty prompt)',
        type: raw.rawType || undefined,
        difficulty: raw.rawDifficulty || undefined,
        defaultPoints: typeof raw.rawPoints === 'number' ? raw.rawPoints : undefined,
        errors,
      });
      continue;
    }

    const key = `${question.type}:::${question.prompt.trim().toLowerCase()}`;

    // Duplicate detection in batch
    if (seenInBatch.has(key)) {
      duplicateCount++;
      rows.push({
        rowNumber: raw.rowNumber,
        status: 'duplicate',
        prompt: question.prompt,
        type: question.type,
        difficulty: question.difficulty,
        defaultPoints: question.defaultPoints,
        warnings: ['Duplicate question prompt and type found within this import file.'],
        question,
      });
      continue;
    }

    // Duplicate detection against existing course question bank
    if (existingInDb.has(key)) {
      duplicateCount++;
      rows.push({
        rowNumber: raw.rowNumber,
        status: 'duplicate',
        prompt: question.prompt,
        type: question.type,
        difficulty: question.difficulty,
        defaultPoints: question.defaultPoints,
        warnings: ['A question with this prompt already exists in this course question bank.'],
        question,
      });
      continue;
    }

    seenInBatch.add(key);
    validCount++;
    rows.push({
      rowNumber: raw.rowNumber,
      status: 'valid',
      prompt: question.prompt,
      type: question.type,
      difficulty: question.difficulty,
      defaultPoints: question.defaultPoints,
      question,
    });
  }

  return {
    totalCount: rawItems.length,
    validCount,
    duplicateCount,
    invalidCount,
    rows,
  };
}

// ── Export Formatting ─────────────────────────────────────────────────────────

export function buildQuestionBankCsv(
  items: Array<QuestionBankItemDocument | Record<string, unknown>>,
): string {
  const headers = [
    'Type',
    'Prompt',
    'Options',
    'Correct Answer',
    'Explanation',
    'Points',
    'Difficulty',
    'Tags',
  ];

  const lines = [headers.map(sanitizeCsvField).join(',')];

  for (const item of items) {
    const type = String(item['type'] ?? '');
    const prompt = String(item['prompt'] ?? '');
    const points = String(item['defaultPoints'] ?? '1');
    const difficulty = String(item['difficulty'] ?? 'medium');
    const explanation = item['explanation'] ? String(item['explanation']) : '';
    const tagsArr = Array.isArray(item['tags']) ? item['tags'] : [];
    const tags = tagsArr.map(String).join(', ');

    // Options formatting
    let optionsStr = '';
    const opts = item['options'];
    if (Array.isArray(opts)) {
      optionsStr = opts
        .map((o: unknown) => {
          if (o && typeof o === 'object') {
            const optObj = o as Record<string, unknown>;
            return `${String(optObj['id'] ?? '')}: ${String(optObj['text'] ?? '')}`;
          }
          return String(o);
        })
        .join(' | ');
    }

    // Correct answer formatting
    let answerStr = '';
    const ans = item['correctAnswer'];
    if (Array.isArray(ans)) {
      answerStr = ans.map(String).join(', ');
    } else if (typeof ans === 'boolean') {
      answerStr = ans ? 'true' : 'false';
    } else if (ans !== null && ans !== undefined) {
      answerStr = String(ans);
    }

    const row = [
      sanitizeCsvField(type),
      sanitizeCsvField(prompt),
      sanitizeCsvField(optionsStr),
      sanitizeCsvField(answerStr),
      sanitizeCsvField(explanation),
      sanitizeCsvField(points),
      sanitizeCsvField(difficulty),
      sanitizeCsvField(tags),
    ];

    lines.push(row.join(','));
  }

  return lines.join('\r\n');
}

export function buildQuestionBankJson(
  items: Array<QuestionBankItemDocument | Record<string, unknown>>,
): string {
  const exportItems: QuestionBankExportItemDto[] = items.map((item) => {
    let options: Array<{ id: string; text: string }> | undefined = undefined;
    if (Array.isArray(item['options'])) {
      options = (item['options'] as Array<Record<string, unknown>>).map((o) => ({
        id: String(o['id'] ?? ''),
        text: String(o['text'] ?? ''),
      }));
    }

    return {
      type: item['type'] as QuestionType,
      prompt: String(item['prompt'] ?? ''),
      options,
      correctAnswer: item['correctAnswer'],
      explanation: item['explanation'] ? String(item['explanation']) : undefined,
      defaultPoints: Number(item['defaultPoints'] ?? 1),
      difficulty: (item['difficulty'] as QuestionDifficulty) ?? QuestionDifficulty.MEDIUM,
      tags: Array.isArray(item['tags']) ? (item['tags'] as string[]) : [],
    };
  });

  return JSON.stringify(exportItems, null, 2);
}

// ── Downloadable Templates ────────────────────────────────────────────────────

export function getQuestionBankCsvTemplate(): string {
  return [
    'Type,Prompt,Options,Correct Answer,Explanation,Points,Difficulty,Tags',
    'MCQ_SINGLE,"What is the primary function of the Central Processing Unit (CPU)?","A: Store files permanently | B: Fetch, decode, and execute instructions | C: Render 3D graphics | D: Cool down hardware components",B,"The CPU is the central computing unit that executes program instructions.",2,medium,"hardware, computer-architecture"',
    'MCQ_MULTI,"Which of the following are examples of volatile primary storage?","A: RAM | B: CPU Cache | C: Solid State Drive (SSD) | D: Magnetic Hard Disk","A, B","RAM and Cache lose their contents when power is turned off.",2.5,medium,"hardware, memory"',
    'TRUE_FALSE,"HTTP is fundamentally a stateful networking protocol.",,false,"HTTP is stateless; state is preserved using session cookies or authorization tokens.",1,easy,"networking, web"',
    'SHORT_ANSWER,"What abstract data type operates on a Last-In First-Out (LIFO) principle?",,Stack,"Stacks follow LIFO; queues follow FIFO.",1.5,easy,"data-structures, algorithms"',
    'ESSAY,"Explain the fundamental distinctions between a process and a thread.",,"Evaluation Rubric: Processes are independent execution units with separate memory address spaces. Threads share the memory space of their parent process. Award 2 pts for memory isolation, 2 pts for context switching overhead, 1 pt for concurrency.",5,hard,"operating-systems, concurrency"',
  ].join('\r\n');
}

export function getQuestionBankJsonTemplate(): string {
  const templateQuestions: QuestionBankExportItemDto[] = [
    {
      type: QuestionType.MCQ_SINGLE,
      prompt: 'What is the primary function of the Central Processing Unit (CPU)?',
      options: [
        { id: 'A', text: 'Store files permanently' },
        { id: 'B', text: 'Fetch, decode, and execute instructions' },
        { id: 'C', text: 'Render 3D graphics' },
        { id: 'D', text: 'Cool down hardware components' },
      ],
      correctAnswer: 'B',
      explanation: 'The CPU is the central computing unit that executes program instructions.',
      defaultPoints: 2,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['hardware', 'computer-architecture'],
    },
    {
      type: QuestionType.MCQ_MULTI,
      prompt: 'Which of the following are examples of volatile primary storage?',
      options: [
        { id: 'A', text: 'RAM' },
        { id: 'B', text: 'CPU Cache' },
        { id: 'C', text: 'Solid State Drive (SSD)' },
        { id: 'D', text: 'Magnetic Hard Disk' },
      ],
      correctAnswer: ['A', 'B'],
      explanation: 'RAM and Cache lose their contents when power is turned off.',
      defaultPoints: 2.5,
      difficulty: QuestionDifficulty.MEDIUM,
      tags: ['hardware', 'memory'],
    },
    {
      type: QuestionType.TRUE_FALSE,
      prompt: 'HTTP is fundamentally a stateful networking protocol.',
      correctAnswer: false,
      explanation: 'HTTP is stateless; state is preserved using session cookies or authorization tokens.',
      defaultPoints: 1,
      difficulty: QuestionDifficulty.EASY,
      tags: ['networking', 'web'],
    },
    {
      type: QuestionType.SHORT_ANSWER,
      prompt: 'What abstract data type operates on a Last-In First-Out (LIFO) principle?',
      correctAnswer: 'Stack',
      explanation: 'Stacks follow LIFO; queues follow FIFO.',
      defaultPoints: 1.5,
      difficulty: QuestionDifficulty.EASY,
      tags: ['data-structures', 'algorithms'],
    },
    {
      type: QuestionType.ESSAY,
      prompt: 'Explain the fundamental distinctions between a process and a thread.',
      correctAnswer:
        'Evaluation Rubric: Processes are independent execution units with separate memory address spaces. Threads share the memory space of their parent process. Award 2 pts for memory isolation, 2 pts for context switching overhead, 1 pt for concurrency.',
      explanation: 'Core distinction lies in separate address spaces versus shared process memory.',
      defaultPoints: 5,
      difficulty: QuestionDifficulty.HARD,
      tags: ['operating-systems', 'concurrency'],
    },
  ];

  return JSON.stringify(templateQuestions, null, 2);
}
