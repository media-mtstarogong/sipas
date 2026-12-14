import {
  STUDENT_INTERNAL_EMAIL_DOMAIN,
  resolveLoginEmail,
} from '@/lib/auth/constants';
import { normalizeIdentityCode } from '@/lib/validations/master';
import type { ImportDuplicateMode } from '@/lib/validations/student-import';
import type { UserRole } from '@/types/database';

export interface AccountColumnMapping {
  nis: string;
  full_name: string;
  email: string;
  password: string;
}

export interface StudentAccountTargetLookup {
  id: string;
  nis: string;
  full_name: string;
  class_name: string;
  is_active: boolean;
  account_user_id: string | null;
}

export interface ExistingAuthEmailLookup {
  userId: string;
  email: string;
  role: UserRole | null;
}

export type AccountImportRowStatus = 'create' | 'update' | 'skip' | 'error';

export interface ValidatedAccountImportRow {
  rowNumber: number;
  nis: string;
  studentId: string | null;
  studentName: string;
  className: string;
  accountName: string;
  rawEmailInput: string;
  authEmail: string;
  loginLabel: string;
  password: string;
  existingAccountUserId: string | null;
  status: AccountImportRowStatus;
  errors: string[];
}

export interface AccountImportValidationResult {
  rows: ValidatedAccountImportRow[];
  counts: {
    total: number;
    create: number;
    update: number;
    skip: number;
    error: number;
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function guessAccountColumnMapping(
  headers: string[]
): AccountColumnMapping {
  const findMatch = (patterns: RegExp[]): string =>
    headers.find((h) => patterns.some((re) => re.test(h.trim()))) ?? '';

  return {
    nis: findMatch([/^nis$/i, /\bnis\b/i]),
    full_name: findMatch([
      /nama.*pemilik/i,
      /nama.*akun/i,
      /nama.*wali/i,
      /nama.*orang/i,
      /nama.*siswa/i,
      /nama/i,
    ]),
    email: findMatch([/email/i, /surel/i]),
    password: findMatch([/password/i, /sandi/i, /kata\s*sandi/i]),
  };
}

export function validateStudentAccountImportRows(params: {
  rawRows: Record<string, string>[];
  mapping: AccountColumnMapping;
  students: StudentAccountTargetLookup[];
  existingUsersByEmail: Map<string, ExistingAuthEmailLookup>;
  duplicateMode: ImportDuplicateMode;
}): AccountImportValidationResult {
  const { rawRows, mapping, students, existingUsersByEmail, duplicateMode } =
    params;

  const studentByNis = new Map<string, StudentAccountTargetLookup>();
  for (const st of students) {
    studentByNis.set(normalizeIdentityCode(st.nis), st);
  }

  const seenNisInFile = new Set<string>();
  const validated: ValidatedAccountImportRow[] = [];
  const counts = {
    total: rawRows.length,
    create: 0,
    update: 0,
    skip: 0,
    error: 0,
  };

  rawRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const errors: string[] = [];

    const nis = normalizeIdentityCode(mapping.nis ? row[mapping.nis] : '');
    const rawName = mapping.full_name
      ? String(row[mapping.full_name] ?? '').trim()
      : '';
    const rawEmail = mapping.email
      ? String(row[mapping.email] ?? '').trim()
      : '';
    const password = mapping.password
      ? String(row[mapping.password] ?? '').trim()
      : '';

    if (!nis) {
      errors.push('NIS wajib diisi.');
    } else if (seenNisInFile.has(nis)) {
      errors.push(`NIS "${nis}" muncul lebih dari satu kali pada file Excel.`);
    } else {
      seenNisInFile.add(nis);
    }

    const student = nis ? studentByNis.get(nis) : undefined;
    if (nis && !student) {
      errors.push(
        `Siswa dengan NIS "${nis}" belum terdaftar di menu Data Siswa.`
      );
    } else if (student && !student.is_active) {
      errors.push(`Siswa "${student.full_name}" (NIS ${nis}) berstatus nonaktif.`);
    }

    if (rawEmail && !EMAIL_RE.test(rawEmail)) {
      errors.push(`Format email "${rawEmail}" tidak valid.`);
    }

    const authEmail = rawEmail
      ? rawEmail.toLowerCase()
      : nis
        ? resolveLoginEmail(nis)
        : '';

    const loginLabel = rawEmail
      ? rawEmail.toLowerCase()
      : nis
        ? `NIS: ${nis}`
        : '-';

    const existingOwner = authEmail
      ? existingUsersByEmail.get(authEmail)
      : undefined;

    if (
      existingOwner &&
      existingOwner.role &&
      existingOwner.role !== 'siswa'
    ) {
      errors.push(
        `Email "${authEmail}" sudah dipakai akun staf (${existingOwner.role}).`
      );
    }

    const isAlreadyLinked = Boolean(student?.account_user_id);

    if (isAlreadyLinked) {
      if (password && password.length < 8) {
        errors.push('Password baru minimal 8 karakter.');
      }
    } else {
      if (!password) {
        errors.push('Password awal wajib diisi untuk akun baru.');
      } else if (password.length < 8) {
        errors.push('Password awal minimal 8 karakter.');
      }
    }

    const accountName =
      rawName ||
      (student ? `Wali / ${student.full_name}` : '');

    let status: AccountImportRowStatus;
    if (errors.length > 0) {
      status = 'error';
      counts.error += 1;
    } else if (isAlreadyLinked) {
      if (duplicateMode === 'skip') {
        status = 'skip';
        counts.skip += 1;
      } else {
        status = 'update';
        counts.update += 1;
      }
    } else {
      status = 'create';
      counts.create += 1;
    }

    // Pastikan email internal tidak bentrok dengan domain yang salah
    if (
      authEmail &&
      !rawEmail &&
      !authEmail.endsWith(`@${STUDENT_INTERNAL_EMAIL_DOMAIN}`)
    ) {
      errors.push('Format login NIS internal tidak valid.');
    }

    validated.push({
      rowNumber,
      nis,
      studentId: student?.id ?? null,
      studentName: student?.full_name ?? '—',
      className: student?.class_name ?? '—',
      accountName,
      rawEmailInput: rawEmail,
      authEmail,
      loginLabel,
      password,
      existingAccountUserId: student?.account_user_id ?? null,
      status,
      errors,
    });
  });

  return { rows: validated, counts };
}
