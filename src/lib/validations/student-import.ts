import * as XLSX from 'xlsx';
import {
  normalizeGender,
  normalizeIdentityCode,
} from '@/lib/validations/master';
import type { StudentGender } from '@/types/database';

export interface ImportColumnMapping {
  nis: string;
  nisn: string;
  full_name: string;
  gender: string;
  class_name: string;
}

export type ImportDuplicateMode = 'update' | 'skip';

export interface ParsedExcelSheet {
  sheetNames: string[];
  selectedSheet: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface ClassLookupItem {
  id: string;
  class_name: string;
}

export interface ExistingStudentLookup {
  id: string;
  nis: string;
  nisn: string | null;
}

export type ValidatedRowStatus = 'insert' | 'update' | 'skip' | 'error';

export interface ValidatedImportRow {
  rowNumber: number;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: StudentGender | null;
  class_name: string;
  class_id: string | null;
  existing_student_id: string | null;
  status: ValidatedRowStatus;
  errors: string[];
}

export interface ImportValidationResult {
  rows: ValidatedImportRow[];
  counts: {
    total: number;
    insert: number;
    update: number;
    skip: number;
    error: number;
  };
}

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Membaca file Excel (.xlsx/.xls) menjadi header unik dan baris bertipe string
 * agar angka nol di depan NIS/NISN tidak hilang.
 */
export function parseExcelBuffer(
  buffer: ArrayBuffer,
  requestedSheetName?: string
): ParsedExcelSheet {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellText: true,
    cellDates: false,
    raw: false,
  });

  if (workbook.SheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki worksheet.');
  }

  const selectedSheet =
    requestedSheetName && workbook.SheetNames.includes(requestedSheetName)
      ? requestedSheetName
      : workbook.SheetNames[0];

  const worksheet = workbook.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) {
    return {
      sheetNames: workbook.SheetNames,
      selectedSheet,
      headers: [],
      rows: [],
    };
  }

  const rawHeaders = (matrix[0] ?? []).map((cell, idx) => {
    const label = String(cell ?? '').trim();
    return label || `Kolom_${idx + 1}`;
  });

  // Pastikan nama header unik jika ada duplikat di file Excel
  const seenCount = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seenCount.get(h) ?? 0;
    seenCount.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  const rows: Record<string, string>[] = [];
  for (let i = 1; i < matrix.length; i += 1) {
    const rawRow = matrix[i] ?? [];
    const record: Record<string, string> = {};
    let hasValue = false;

    headers.forEach((header, colIdx) => {
      const value = String(rawRow[colIdx] ?? '').trim();
      if (value) hasValue = true;
      record[header] = value;
    });

    if (hasValue) {
      rows.push(record);
    }
  }

  return {
    sheetNames: workbook.SheetNames,
    selectedSheet,
    headers,
    rows,
  };
}

function findMatchingHeader(headers: string[], candidates: string[]): string {
  const normalizedMap = new Map(
    headers.map((h) => [h.toLowerCase().replace(/[^a-z0-9]/g, ''), h])
  );
  for (const candidate of candidates) {
    const match = normalizedMap.get(candidate);
    if (match) return match;
  }
  return '';
}

export function autoDetectColumnMapping(
  headers: string[]
): ImportColumnMapping {
  return {
    nis: findMatchingHeader(headers, ['nis', 'nomorinduk', 'noinduk', 'induk']),
    nisn: findMatchingHeader(headers, ['nisn']),
    full_name: findMatchingHeader(headers, [
      'namasiswa',
      'namalengkap',
      'nama',
      'fullname',
      'siswa',
    ]),
    gender: findMatchingHeader(headers, [
      'jk',
      'jeniskelamin',
      'kelamin',
      'gender',
      'lp',
    ]),
    class_name: findMatchingHeader(headers, ['kelas', 'rombel', 'class']),
  };
}

export function validateImportRows(params: {
  rows: Record<string, string>[];
  mapping: ImportColumnMapping;
  classes: ClassLookupItem[];
  existingStudents: ExistingStudentLookup[];
  duplicateMode: ImportDuplicateMode;
}): ImportValidationResult {
  const { rows, mapping, classes, existingStudents, duplicateMode } = params;

  const classByUpperName = new Map<string, ClassLookupItem>();
  for (const cls of classes) {
    classByUpperName.set(cls.class_name.trim().toUpperCase(), cls);
  }

  const studentByNis = new Map<string, ExistingStudentLookup>();
  const studentByNisn = new Map<string, ExistingStudentLookup>();
  for (const st of existingStudents) {
    studentByNis.set(st.nis.trim(), st);
    if (st.nisn) {
      studentByNisn.set(st.nisn.trim(), st);
    }
  }

  const seenNisInFile = new Set<string>();
  const seenNisnInFile = new Set<string>();

  const validatedRows: ValidatedImportRow[] = [];
  const counts = { total: rows.length, insert: 0, update: 0, skip: 0, error: 0 };

  rows.forEach((raw, index) => {
    const rowNumber = index + 2; // Baris 1 adalah header
    const errors: string[] = [];

    const nis = mapping.nis ? normalizeIdentityCode(raw[mapping.nis]) : '';
    const rawNisn = mapping.nisn
      ? normalizeIdentityCode(raw[mapping.nisn])
      : '';
    const nisn = rawNisn.length > 0 ? rawNisn : null;
    const fullName = mapping.full_name
      ? String(raw[mapping.full_name] ?? '').trim()
      : '';
    const rawGender = mapping.gender ? raw[mapping.gender] : '';
    const classNameRaw = mapping.class_name
      ? String(raw[mapping.class_name] ?? '').trim()
      : '';

    if (!nis) {
      errors.push('NIS wajib diisi.');
    } else if (nis.length > 30) {
      errors.push('NIS maksimal 30 karakter.');
    } else if (seenNisInFile.has(nis)) {
      errors.push(`NIS "${nis}" duplikat di dalam file Excel.`);
    } else {
      seenNisInFile.add(nis);
    }

    if (!fullName) {
      errors.push('Nama siswa wajib diisi.');
    } else if (fullName.length > 150) {
      errors.push('Nama siswa maksimal 150 karakter.');
    }

    let matchedClass: ClassLookupItem | undefined;
    if (!classNameRaw) {
      errors.push('Kelas wajib diisi.');
    } else {
      matchedClass = classByUpperName.get(classNameRaw.toUpperCase());
      if (!matchedClass) {
        errors.push(`Kelas "${classNameRaw}" tidak terdaftar di sistem.`);
      }
    }

    const normalizedGender = normalizeGender(rawGender);
    if (normalizedGender === 'INVALID') {
      errors.push(
        `Jenis kelamin "${rawGender}" tidak valid (gunakan L atau P).`
      );
    }

    if (nisn) {
      if (nisn.length > 20) {
        errors.push('NISN maksimal 20 karakter.');
      } else if (seenNisnInFile.has(nisn)) {
        errors.push(`NISN "${nisn}" duplikat di dalam file Excel.`);
      } else {
        seenNisnInFile.add(nisn);
      }

      const ownerByNisn = studentByNisn.get(nisn);
      if (ownerByNisn && ownerByNisn.nis !== nis) {
        errors.push(
          `NISN "${nisn}" sudah terdaftar pada siswa lain (NIS ${ownerByNisn.nis}).`
        );
      }
    }

    const existingByNis = nis ? studentByNis.get(nis) : undefined;
    let status: ValidatedRowStatus;

    if (errors.length > 0) {
      status = 'error';
      counts.error += 1;
    } else if (existingByNis) {
      if (duplicateMode === 'skip') {
        status = 'skip';
        counts.skip += 1;
      } else {
        status = 'update';
        counts.update += 1;
      }
    } else {
      status = 'insert';
      counts.insert += 1;
    }

    validatedRows.push({
      rowNumber,
      nis,
      nisn,
      full_name: fullName,
      gender: normalizedGender === 'INVALID' ? null : normalizedGender,
      class_name: matchedClass?.class_name ?? classNameRaw,
      class_id: matchedClass?.id ?? null,
      existing_student_id: existingByNis?.id ?? null,
      status,
      errors,
    });
  });

  return { rows: validatedRows, counts };
}
