import type { StudentGender, UserRole } from '@/types/database';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

/**
 * Menjaga NIS/NISN tetap berupa teks bersih tanpa spasi berlebih,
 * mempertahankan angka nol di depan.
 */
export function normalizeIdentityCode(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function normalizeGender(value: unknown): StudentGender | null | 'INVALID' {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().toUpperCase();
  if (!raw) return null;
  if (raw === 'L' || raw === 'LAKI-LAKI' || raw === 'LAKI LAKI') return 'L';
  if (raw === 'P' || raw === 'PEREMPUAN') return 'P';
  return 'INVALID';
}

/**
 * Menyembunyikan sebagian digit NISN untuk role non-admin sesuai prinsip minimisasi data.
 */
export function formatNisnForRole(
  nisn: string | null | undefined,
  role: UserRole
): string {
  if (!nisn) return '—';
  if (role === 'admin') return nisn;
  if (nisn.length <= 4) return '••••';
  return `${'•'.repeat(nisn.length - 4)}${nisn.slice(-4)}`;
}

export interface StudentPayloadInput {
  nis: string;
  nisn?: string | null;
  full_name: string;
  gender?: string | null;
  class_id: string;
  is_active?: boolean;
}

export interface ValidatedStudentPayload {
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: StudentGender | null;
  class_id: string;
  is_active: boolean;
}

export function validateStudentInput(
  input: StudentPayloadInput
):
  | { ok: true; data: ValidatedStudentPayload }
  | { ok: false; message: string } {
  const nis = normalizeIdentityCode(input.nis);
  if (!nis) {
    return { ok: false, message: 'NIS wajib diisi.' };
  }
  if (nis.length > 30) {
    return { ok: false, message: 'NIS maksimal 30 karakter.' };
  }

  const rawNisn = normalizeIdentityCode(input.nisn);
  const nisn = rawNisn.length > 0 ? rawNisn : null;
  if (nisn && nisn.length > 20) {
    return { ok: false, message: 'NISN maksimal 20 karakter.' };
  }

  const fullName = String(input.full_name ?? '').trim();
  if (!fullName) {
    return { ok: false, message: 'Nama lengkap siswa wajib diisi.' };
  }
  if (fullName.length > 150) {
    return { ok: false, message: 'Nama siswa maksimal 150 karakter.' };
  }

  const gender = normalizeGender(input.gender);
  if (gender === 'INVALID') {
    return {
      ok: false,
      message: 'Jenis kelamin hanya boleh diisi L (Laki-laki) atau P (Perempuan).',
    };
  }

  if (!isValidUuid(input.class_id)) {
    return { ok: false, message: 'Kelas yang dipilih tidak valid.' };
  }

  return {
    ok: true,
    data: {
      nis,
      nisn,
      full_name: fullName,
      gender,
      class_id: input.class_id.trim(),
      is_active: input.is_active ?? true,
    },
  };
}

export interface ClassPayloadInput {
  class_name: string;
  grade: number;
  homeroom_teacher_id?: string | null;
}

export function validateClassInput(
  input: ClassPayloadInput
):
  | {
      ok: true;
      data: {
        class_name: string;
        grade: 7 | 8 | 9;
        homeroom_teacher_id: string | null;
      };
    }
  | { ok: false; message: string } {
  const className = String(input.class_name ?? '')
    .trim()
    .toUpperCase();
  if (!className) {
    return { ok: false, message: 'Nama kelas wajib diisi (contoh: 7A).' };
  }
  if (className.length > 20) {
    return { ok: false, message: 'Nama kelas maksimal 20 karakter.' };
  }

  const gradeNum = Number(input.grade);
  if (gradeNum !== 7 && gradeNum !== 8 && gradeNum !== 9) {
    return { ok: false, message: 'Tingkat kelas hanya boleh 7, 8, atau 9.' };
  }

  const homeroomId = input.homeroom_teacher_id?.trim() || null;
  if (homeroomId && !isValidUuid(homeroomId)) {
    return { ok: false, message: 'Wali kelas yang dipilih tidak valid.' };
  }

  return {
    ok: true,
    data: {
      class_name: className,
      grade: gradeNum,
      homeroom_teacher_id: homeroomId,
    },
  };
}

export interface AcademicYearPayloadInput {
  year_name: string;
  start_date: string;
  end_date: string;
  is_active?: boolean;
}

export function validateAcademicYearInput(
  input: AcademicYearPayloadInput
):
  | {
      ok: true;
      data: {
        year_name: string;
        start_date: string;
        end_date: string;
        is_active: boolean;
      };
    }
  | { ok: false; message: string } {
  const yearName = String(input.year_name ?? '').trim();
  if (!yearName) {
    return {
      ok: false,
      message: 'Nama tahun pelajaran wajib diisi (contoh: 2026/2027).',
    };
  }

  const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoDateRegex.test(input.start_date) || !isoDateRegex.test(input.end_date)) {
    return { ok: false, message: 'Tanggal mulai dan tanggal akhir wajib valid.' };
  }

  if (input.end_date <= input.start_date) {
    return {
      ok: false,
      message: 'Tanggal akhir harus lebih besar daripada tanggal mulai.',
    };
  }

  return {
    ok: true,
    data: {
      year_name: yearName,
      start_date: input.start_date,
      end_date: input.end_date,
      is_active: Boolean(input.is_active),
    },
  };
}

const VALID_ROLES: UserRole[] = [
  'admin',
  'guru',
  'wali',
  'piket',
  'kepala',
  'siswa',
];

export function isValidUserRole(value: string): value is UserRole {
  return VALID_ROLES.includes(value as UserRole);
}

export function normalizeScheduleTime(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim().replace('.', ':');
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseSchoolDayOfWeek(value: unknown): 1 | 2 | 3 | 4 | 5 | null {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  if (raw === '1' || raw === 'senin' || raw === 'sen') return 1;
  if (raw === '2' || raw === 'selasa' || raw === 'sel') return 2;
  if (raw === '3' || raw === 'rabu' || raw === 'rab') return 3;
  if (raw === '4' || raw === 'kamis' || raw === 'kam') return 4;
  if (raw === '5' || raw === 'jumat' || raw === "jum'at" || raw === 'jum')
    return 5;
  return null;
}
