import XLSX from 'xlsx';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../utils.js';

/* Column definitions drive BOTH the downloadable template and the import validator. */
const phone = z.preprocess((v) => (v === '' || v == null ? undefined : String(v).replace(/[\s-]/g, '')), z.string().regex(/^\+?\d{7,15}$/, 'Invalid phone').optional());
const email = z.preprocess((v) => (v === '' || v == null ? undefined : String(v).trim()), z.string().email().max(160).optional());
const text = (max = 120) => z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().max(max));
const reqText = (max = 120) => z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().min(1, 'Required').max(max));
const intIn = (lo, hi) => z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().int().min(lo).max(hi));
const isoDate = z.preprocess((v) => {
  if (v === '' || v == null) return undefined;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional());

export const KINDS = {
  students: {
    sheet: 'Students',
    columns: ['full_name', 'email', 'phone', 'department_code', 'semester', 'batch_year', 'dob', 'guardian_name', 'guardian_phone', 'address'],
    example: ['Aarav Patel', 'aarav@example.com', '9876543210', 'CSE', 3, 2024, '2005-04-17', 'Mr. R. Patel', '9876500000', '12 Park Street'],
    schema: z.object({
      full_name: reqText(),
      email,
      phone,
      department_code: reqText(8).transform((s) => s.toUpperCase()),
      semester: intIn(1, 12),
      batch_year: intIn(1990, 2100),
      dob: isoDate,
      guardian_name: text(),
      guardian_phone: phone,
      address: text(300),
    }),
  },
  professors: {
    sheet: 'Professors',
    columns: ['full_name', 'email', 'phone', 'department_code', 'designation', 'joining_date'],
    example: ['Dr. Kavita Rao', 'kavita@example.com', '9876543211', 'CSE', 'Associate Professor', '2018-07-01'],
    schema: z.object({
      full_name: reqText(),
      email,
      phone,
      department_code: reqText(8).transform((s) => s.toUpperCase()),
      designation: text(60),
      joining_date: isoDate,
    }),
  },
  marks: {
    sheet: 'Marks',
    columns: ['enrollment_no', 'marks'],
    example: ['25CSE0001', 18.5],
    schema: z.object({
      enrollment_no: reqText(40),
      marks: z.preprocess((v) => (v === '' || v == null ? undefined : Number(v)), z.number().min(0).max(1000)),
    }),
  },
};

/** Spreadsheet formula-injection guard for any cell WE write into an exported sheet. */
export const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function buildTemplate(kind) {
  const def = KINDS[kind];
  if (!def) throw new HttpError(404, 'Unknown template');
  const ws = XLSX.utils.aoa_to_sheet([def.columns, def.example]);
  ws['!cols'] = def.columns.map((c) => ({ wch: Math.max(14, c.length + 4) }));
  const guide = XLSX.utils.aoa_to_sheet([
    ['Instructions'],
    ['1. Keep the header row exactly as it is. Delete the example row before uploading.'],
    [`2. Maximum ${config.excelMaxRows} rows per file.`],
    ['3. Dates must be YYYY-MM-DD. Phone numbers may include a leading +.'],
    ...(kind === 'marks' ? [['4. enrollment_no must belong to a student of the exam’s department & semester.']] : [['4. department_code must match an existing department code (e.g. CSE).']]),
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, def.sheet);
  XLSX.utils.book_append_sheet(wb, guide, 'Instructions');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** One class-wide workbook: one row per active student and one mark column per configured exam. */
export function buildSemesterMarksTemplate({ departmentCode, semester, students, exams }) {
  if (!students?.length) throw new HttpError(400, 'No active students found for this department and semester');
  if (!exams?.length) throw new HttpError(400, 'No exams are configured for this class yet');
  if (students.length > config.excelMaxRows) throw new HttpError(413, `Too many students for one workbook (max ${config.excelMaxRows})`);

  const examColumns = exams.map((exam) => ({
    field: `MARKS_${exam.id}`,
    header: `MARKS_${exam.id} | ${exam.subject_code} | ${exam.subject_name} | ${exam.name} (${exam.kind}, max ${exam.max_marks})`,
    exam,
  }));
  const headers = ['enrollment_no', 'student_name', ...examColumns.map((x) => x.header)];
  const rows = students.map((student) => [safeCell(student.enrollment_no), safeCell(student.full_name), ...examColumns.map(() => '')]);
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [{ wch: 20 }, { wch: 30 }, ...examColumns.map(() => ({ wch: 36 }))];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: students.length, c: headers.length - 1 } }) };

  const guide = XLSX.utils.aoa_to_sheet([
    ['Instructions'],
    [`Class: ${departmentCode} · Semester ${semester}`],
    ['The Marks sheet includes all active students and every configured exam for this class.'],
    ['Keep the header row and enrollment numbers unchanged. Enter numeric marks only in MARKS columns.'],
    ['Blank mark cells are skipped, so existing marks stay unchanged. Enter 0 to save zero marks.'],
    ['Each column shows its subject code, exam name, exam type, and maximum marks. Marks cannot exceed that maximum.'],
    [`Maximum ${config.excelMaxRows} student rows per file.`],
    ['SPI and CPI are calculated by the portal after all required exams are marked and published. Do not edit them in this workbook.'],
    ['The portal validates the entire workbook before saving. If any row has an error, nothing is imported.'],
  ]);
  guide['!cols'] = [{ wch: 112 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Marks');
  XLSX.utils.book_append_sheet(wb, guide, 'Instructions');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/** .xlsx files are ZIP containers: check the magic bytes rather than trusting the extension. */
export const looksLikeXlsx = (buf) => buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

/**
 * Parses + validates an uploaded workbook. Returns { rows, errors }.
 * Nothing is trusted: formulas are not evaluated, row count is capped, header must match exactly,
 * duplicate keys inside the file are flagged. Callers must refuse to import when errors.length > 0.
 */
export function parseWorkbook(buffer, kind, { maxRows = config.excelMaxRows } = {}) {
  const def = KINDS[kind];
  if (!def) throw new HttpError(404, 'Unknown template');
  if (!looksLikeXlsx(buffer)) throw new HttpError(415, 'Upload a valid .xlsx file', { code: 'BAD_FILE' });

  let wb;
  try {
    wb = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: false, cellHTML: false, cellStyles: false, sheetRows: maxRows + 2 });
  } catch {
    throw new HttpError(400, 'The workbook could not be read', { code: 'BAD_FILE' });
  }
  const sheet = wb.Sheets[def.sheet] || wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new HttpError(400, 'Workbook is empty', { code: 'BAD_FILE' });

  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });
  const header = (aoa[0] || []).map((h) => String(h).trim().toLowerCase());
  const missing = def.columns.filter((c) => !header.includes(c));
  if (missing.length) throw new HttpError(400, `Missing column(s): ${missing.join(', ')}. Download a fresh template.`, { code: 'BAD_HEADER' });

  const body = aoa.slice(1);
  if (body.length > maxRows) throw new HttpError(413, `Too many rows (max ${maxRows})`, { code: 'TOO_MANY_ROWS' });
  if (!body.length) throw new HttpError(400, 'No data rows found', { code: 'EMPTY' });

  const rows = [];
  const errors = [];
  const seen = new Set();
  const keyCol = { students: 'email', professors: 'email', marks: 'enrollment_no' }[kind];

  body.forEach((cells, idx) => {
    const rowNo = idx + 2; // spreadsheet row number
    const obj = {};
    header.forEach((h, i) => { if (def.columns.includes(h)) obj[h] = cells[i]; });
    const parsed = def.schema.safeParse(obj);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors.push({ row: rowNo, field: issue.path.join('.'), message: issue.message });
      return;
    }
    const k = parsed.data[keyCol];
    if (k) {
      const norm = String(k).toLowerCase();
      if (seen.has(norm)) { errors.push({ row: rowNo, field: keyCol, message: `Duplicate in file: ${k}` }); return; }
      seen.add(norm);
    }
    rows.push({ row: rowNo, ...parsed.data });
  });
  return { rows, errors };
}

/** Parses a class-wide template against the current exam list; blank score cells are left untouched. */
export function parseSemesterMarksWorkbook(buffer, exams, { maxRows = config.excelMaxRows } = {}) {
  if (!looksLikeXlsx(buffer)) throw new HttpError(415, 'Upload a valid .xlsx file', { code: 'BAD_FILE' });
  let wb;
  try {
    wb = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: true, cellHTML: false, cellStyles: false, sheetRows: maxRows + 2 });
  } catch {
    throw new HttpError(400, 'The workbook could not be read', { code: 'BAD_FILE' });
  }
  const ws = wb.Sheets.Marks || wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new HttpError(400, 'Workbook is empty', { code: 'BAD_FILE' });
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: false });
  const headers = (aoa[0] || []).map((h) => String(h).trim());
  if (headers[0]?.toLowerCase() !== 'enrollment_no' || headers[1]?.toLowerCase() !== 'student_name') {
    throw new HttpError(400, 'Missing enrollment_no or student_name header. Download a fresh semester marks template.', { code: 'BAD_HEADER' });
  }
  const columns = [];
  const seenExams = new Set();
  for (let col = 2; col < headers.length; col++) {
    const match = headers[col].match(/^MARKS_(\d+)\s\|/i);
    if (!match) throw new HttpError(400, `Unexpected header in column ${col + 1}. Keep the downloaded headers unchanged.`, { code: 'BAD_HEADER' });
    const examId = Number(match[1]);
    if (seenExams.has(examId)) throw new HttpError(400, `Duplicate exam column for exam ${examId}`, { code: 'BAD_HEADER' });
    seenExams.add(examId);
    columns.push({ col, examId, field: `marks_${examId}` });
  }
  const expected = new Set(exams.map((e) => Number(e.id)));
  if (seenExams.size !== expected.size || [...expected].some((id) => !seenExams.has(id))) {
    throw new HttpError(400, 'The class exams have changed since this template was downloaded. Download a fresh template.', { code: 'STALE_TEMPLATE' });
  }
  const body = aoa.slice(1);
  if (body.length > maxRows) throw new HttpError(413, `Too many rows (max ${maxRows})`, { code: 'TOO_MANY_ROWS' });
  if (!body.length) throw new HttpError(400, 'No student rows found', { code: 'EMPTY' });
  const rows = [];
  const errors = [];
  const seenStudents = new Set();
  let entered = 0;
  body.forEach((cells, idx) => {
    const rowNo = idx + 2;
    const enrollmentNo = String(cells[0] ?? '').trim();
    const entries = [];
    for (const column of columns) {
      const address = XLSX.utils.encode_cell({ r: idx + 1, c: column.col });
      const cell = ws[address];
      if (cell?.f) {
        errors.push({ row: rowNo, field: column.field, message: 'Enter a number, not a formula' });
        continue;
      }
      const value = cells[column.col];
      if (value === '' || value == null) continue;
      const marks = Number(value);
      if (!Number.isFinite(marks) || marks < 0) errors.push({ row: rowNo, field: column.field, message: 'Enter a non-negative number or leave blank' });
      else { entries.push({ examId: column.examId, marks }); entered++; }
    }
    if (!enrollmentNo) {
      if (entries.length) errors.push({ row: rowNo, field: 'enrollment_no', message: 'Enrollment number is required when entering marks' });
      return;
    }
    const key = enrollmentNo.toLowerCase();
    if (seenStudents.has(key)) { errors.push({ row: rowNo, field: 'enrollment_no', message: `Duplicate in file: ${enrollmentNo}` }); return; }
    seenStudents.add(key);
    rows.push({ row: rowNo, enrollmentNo, entries });
  });
  if (!entered && !errors.length) errors.push({ row: 1, field: 'marks', message: 'Enter at least one mark before uploading' });
  return { rows, errors, entered };
}
