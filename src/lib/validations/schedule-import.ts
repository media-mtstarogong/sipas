import { parseSchoolDayOfWeek } from '@/lib/validations/master';

export interface ScheduleImportColumnMapping {
  academic_year_name: string;
  day_name: string;
  period_number: string;
  start_time: string;
  end_time: string;
  class_name: string;
  subject_code: string;
  subject_name: string;
  teacher_name: string;
  is_active: string;
}

export type ScheduleImportDuplicateMode = 'update' | 'skip';

export interface ScheduleLookupAcademicYear {
  id: string;
  year_name: string;
  is_active: boolean;
}

export interface ScheduleLookupClass {
  id: string;
  class_name: string;
}

export interface ScheduleLookupSubject {
  id: string;
  subject_code: string;
  subject_name: string;
}

export interface ScheduleLookupTeacher {
  id: string;
  full_name: string;
}

export interface ExistingScheduleLookup {
  id: string;
  academic_year_id: string;
  class_id: string;
  day_of_week: number;
  period_number: number;
  is_active: boolean;
}

export type ValidatedScheduleRowStatus = 'insert' | 'update' | 'skip' | 'error';

export interface ValidatedScheduleImportRow {
  rowNumber: number;
  academic_year_name: string;
  academic_year_id: string | null;
  day_of_week: 1 | 2 | 3 | 4 | 5 | null;
  day_label: string;
  period_number: number | null;
  start_time: string | null;
  end_time: string | null;
  class_name: string;
  class_id: string | null;
  subject_code: string;
  subject_name: string;
  subject_id: string | null;
  will_create_subject: boolean;
  teacher_name: string;
  teacher_id: string | null;
  is_active: boolean;
  existing_schedule_id: string | null;
  status: ValidatedScheduleRowStatus;
  errors: string[];
}

export interface ScheduleImportValidationResult {
  rows: ValidatedScheduleImportRow[];
  counts: {
    total: number;
    insert: number;
    update: number;
    skip: number;
    error: number;
  };
}

/**
 * Menormalkan teks waktu dari Excel ("07:00", "7.40", "7:40:00", "07:00 AM", atau pecahan Excel)
 * menjadi format HH:MM (24 jam).
 */
export function normalizeExcelTimeValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  if (/^0?\.\d+$/.test(raw)) {
    const frac = Number.parseFloat(raw);
    if (!Number.isNaN(frac) && frac >= 0 && frac < 1) {
      const totalMinutes = Math.round(frac * 24 * 60);
      const hh = Math.floor(totalMinutes / 60) % 24;
      const mm = totalMinutes % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }

  const cleaned = raw.replace(/\./g, ':').toUpperCase();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/);
  if (!match) return null;

  let hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  const meridiem = match[3];

  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function autoGuessScheduleColumnMapping(
  headers: string[]
): ScheduleImportColumnMapping {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((p) => p.test(h.trim().toLowerCase()))) ??
    '';

  return {
    academic_year_name: find([/^tahun/, /tahun.?pelajaran/, /academic/]),
    day_name: find([/^hari$/, /^day/]),
    period_number: find([/jam.?ke/, /^jp$/, /period/]),
    start_time: find([/jam.?mulai/, /^mulai$/, /start/]),
    end_time: find([/jam.?selesai/, /^selesai$/, /^akhir$/, /end/]),
    class_name: find([/^kelas$/, /class/]),
    subject_code: find([/kode.?mapel/, /kode.?mata/, /^kode$/]),
    subject_name: find([
      /nama.?mata.?pelajaran/,
      /mata.?pelajaran/,
      /mapel/,
      /subject/,
    ]),
    teacher_name: find([/guru/, /pengampu/, /teacher/]),
    is_active: find([/^status$/, /aktif/]),
  };
}

const DAY_NUM_LABEL: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
};

function parseActiveFlag(raw: string): boolean {
  const clean = raw.trim().toLowerCase();
  if (!clean) return true;
  if (['nonaktif', 'tidak', 'no', 'false', '0', 'off'].includes(clean)) {
    return false;
  }
  return true;
}

function buildSubjectCodeFallback(subjectName: string): string {
  const words = subjectName
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'MP';
  if (words.length === 1) return words[0].slice(0, 6);
  return words
    .map((w) => w.slice(0, 2))
    .join('')
    .slice(0, 10);
}

/**
 * Mengurai kolom Kelas: mendukung 1 kelas ("7A"), beberapa kelas dipisah koma/titik koma ("7A, 7B, 8A"),
 * atau kata kunci "SEMUA" / "SEMUA KELAS" / "ALL" untuk seluruh kelas terdaftar.
 */
function expandClassTargets(
  rawClassInput: string,
  allClasses: ScheduleLookupClass[]
): Array<{ token: string; matched: ScheduleLookupClass | null }> {
  const clean = rawClassInput.trim().toUpperCase();
  if (!clean) {
    return [{ token: '-', matched: null }];
  }

  if (clean === 'SEMUA' || clean === 'SEMUA KELAS' || clean === 'ALL') {
    if (allClasses.length === 0) {
      return [{ token: clean, matched: null }];
    }
    return allClasses.map((c) => ({ token: c.class_name, matched: c }));
  }

  const classMap = new Map(
    allClasses.map((c) => [c.class_name.trim().toUpperCase(), c])
  );
  const tokens = Array.from(
    new Set(
      clean
        .split(/[,;/]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

  return tokens.map((tok) => ({
    token: tok,
    matched: classMap.get(tok) ?? null,
  }));
}

export function validateScheduleImportRows(params: {
  rows: Record<string, string>[];
  mapping: ScheduleImportColumnMapping;
  academicYears: ScheduleLookupAcademicYear[];
  classes: ScheduleLookupClass[];
  subjects: ScheduleLookupSubject[];
  teachers: ScheduleLookupTeacher[];
  existingSchedules: ExistingScheduleLookup[];
  duplicateMode: ScheduleImportDuplicateMode;
  autoCreateSubjects: boolean;
}): ScheduleImportValidationResult {
  const {
    rows,
    mapping,
    academicYears,
    classes,
    subjects,
    teachers,
    existingSchedules,
    duplicateMode,
    autoCreateSubjects,
  } = params;

  const activeDefaultYear =
    academicYears.find((y) => y.is_active) ?? academicYears[0] ?? null;

  const yearMap = new Map(
    academicYears.map((y) => [y.year_name.trim().toLowerCase(), y])
  );
  const subjectByCode = new Map(
    subjects.map((s) => [s.subject_code.trim().toUpperCase(), s])
  );
  const subjectByName = new Map(
    subjects.map((s) => [s.subject_name.trim().toLowerCase(), s])
  );

  const teachersByLowerName = new Map<string, ScheduleLookupTeacher[]>();
  for (const t of teachers) {
    const key = t.full_name.trim().toLowerCase();
    const list = teachersByLowerName.get(key) ?? [];
    list.push(t);
    teachersByLowerName.set(key, list);
  }

  const existingBySlot = new Map<string, ExistingScheduleLookup>();
  for (const sch of existingSchedules) {
    if (!sch.is_active) continue;
    existingBySlot.set(
      `${sch.academic_year_id}|${sch.class_id}|${sch.day_of_week}|${sch.period_number}`,
      sch
    );
  }

  const seenSlots = new Set<string>();
  const validated: ValidatedScheduleImportRow[] = [];

  rows.forEach((rawRow, index) => {
    const rowNumber = index + 2;
    const baseErrors: string[] = [];

    const rawYear = mapping.academic_year_name
      ? String(rawRow[mapping.academic_year_name] ?? '').trim()
      : '';
    const rawDay = mapping.day_name
      ? String(rawRow[mapping.day_name] ?? '').trim()
      : '';
    const rawPeriod = mapping.period_number
      ? String(rawRow[mapping.period_number] ?? '').trim()
      : '';
    const rawStart = mapping.start_time
      ? String(rawRow[mapping.start_time] ?? '').trim()
      : '';
    const rawEnd = mapping.end_time
      ? String(rawRow[mapping.end_time] ?? '').trim()
      : '';
    const rawClass = mapping.class_name
      ? String(rawRow[mapping.class_name] ?? '').trim()
      : '';
    const rawSubCode = mapping.subject_code
      ? String(rawRow[mapping.subject_code] ?? '')
          .trim()
          .toUpperCase()
      : '';
    const rawSubName = mapping.subject_name
      ? String(rawRow[mapping.subject_name] ?? '').trim()
      : '';
    const rawTeacher = mapping.teacher_name
      ? String(rawRow[mapping.teacher_name] ?? '').trim()
      : '';
    const rawStatus = mapping.is_active
      ? String(rawRow[mapping.is_active] ?? '').trim()
      : '';

    const matchedYear = rawYear
      ? yearMap.get(rawYear.toLowerCase()) ?? null
      : activeDefaultYear;
    if (!matchedYear) {
      baseErrors.push(
        rawYear
          ? `Tahun pelajaran "${rawYear}" tidak ditemukan.`
          : 'Belum ada Tahun Pelajaran aktif.'
      );
    }

    const dayNum = parseSchoolDayOfWeek(rawDay);
    if (!dayNum) {
      baseErrors.push(`Hari "${rawDay}" tidak valid (gunakan Senin–Jumat).`);
    }

    const periodNum = Number.parseInt(rawPeriod, 10);
    if (!Number.isInteger(periodNum) || periodNum < 1 || periodNum > 12) {
      baseErrors.push(
        `Jam ke "${rawPeriod}" tidak valid (harus angka 1–12).`
      );
    }

    const startTime = normalizeExcelTimeValue(rawStart);
    const endTime = normalizeExcelTimeValue(rawEnd);
    if (!startTime) {
      baseErrors.push(`Jam mulai "${rawStart}" tidak valid (contoh 07:00).`);
    }
    if (!endTime) {
      baseErrors.push(`Jam selesai "${rawEnd}" tidak valid (contoh 07:40).`);
    }
    if (startTime && endTime && endTime <= startTime) {
      baseErrors.push('Jam selesai harus lebih besar daripada jam mulai.');
    }

    let matchedSubject: ScheduleLookupSubject | null = null;
    if (rawSubCode) {
      matchedSubject = subjectByCode.get(rawSubCode) ?? null;
    }
    if (!matchedSubject && rawSubName) {
      matchedSubject = subjectByName.get(rawSubName.toLowerCase()) ?? null;
    }

    let willCreateSubject = false;
    const effectiveSubjectCode =
      matchedSubject?.subject_code ??
      (rawSubCode || (rawSubName ? buildSubjectCodeFallback(rawSubName) : ''));
    const effectiveSubjectName = matchedSubject?.subject_name ?? rawSubName;

    if (!matchedSubject) {
      if (autoCreateSubjects && rawSubName.length >= 2) {
        willCreateSubject = true;
      } else {
        baseErrors.push(
          `Mata pelajaran "${rawSubName || rawSubCode || '-'}" tidak ditemukan.`
        );
      }
    }

    let matchedTeacher: ScheduleLookupTeacher | null = null;
    if (!rawTeacher) {
      baseErrors.push('Nama guru pengampu wajib diisi.');
    } else {
      const candidates = teachersByLowerName.get(rawTeacher.toLowerCase()) ?? [];
      if (candidates.length === 1) {
        matchedTeacher = candidates[0];
      } else if (candidates.length > 1) {
        baseErrors.push(
          `Terdapat lebih dari satu akun bernama "${rawTeacher}".`
        );
      } else {
        baseErrors.push(
          `Guru "${rawTeacher}" tidak ditemukan pada akun staf aktif.`
        );
      }
    }

    const expandedClasses = expandClassTargets(rawClass, classes);

    for (const target of expandedClasses) {
      const errors = [...baseErrors];
      if (!target.matched) {
        errors.push(`Kelas "${target.token}" tidak terdaftar di sistem.`);
      }

      const slotKey =
        matchedYear && target.matched && dayNum && Number.isInteger(periodNum)
          ? `${matchedYear.id}|${target.matched.id}|${dayNum}|${periodNum}`
          : null;

      if (slotKey) {
        if (seenSlots.has(slotKey)) {
          errors.push(
            `Slot (${target.matched?.class_name}, ${DAY_NUM_LABEL[dayNum!]}, JP ${periodNum}) ganda dalam file Excel.`
          );
        }
        seenSlots.add(slotKey);
      }

      const existing = slotKey ? existingBySlot.get(slotKey) ?? null : null;

      let status: ValidatedScheduleRowStatus = 'insert';
      if (errors.length > 0) {
        status = 'error';
      } else if (existing) {
        status = duplicateMode === 'skip' ? 'skip' : 'update';
      }

      validated.push({
        rowNumber,
        academic_year_name: matchedYear?.year_name ?? rawYear,
        academic_year_id: matchedYear?.id ?? null,
        day_of_week: dayNum,
        day_label: dayNum ? DAY_NUM_LABEL[dayNum] : rawDay,
        period_number: Number.isInteger(periodNum) ? periodNum : null,
        start_time: startTime,
        end_time: endTime,
        class_name: target.matched?.class_name ?? target.token,
        class_id: target.matched?.id ?? null,
        subject_code: effectiveSubjectCode,
        subject_name: effectiveSubjectName,
        subject_id: matchedSubject?.id ?? null,
        will_create_subject: willCreateSubject,
        teacher_name: matchedTeacher?.full_name ?? rawTeacher,
        teacher_id: matchedTeacher?.id ?? null,
        is_active: parseActiveFlag(rawStatus),
        existing_schedule_id: existing?.id ?? null,
        status,
        errors,
      });
    }
  });

  return {
    rows: validated,
    counts: {
      total: validated.length,
      insert: validated.filter((r) => r.status === 'insert').length,
      update: validated.filter((r) => r.status === 'update').length,
      skip: validated.filter((r) => r.status === 'skip').length,
      error: validated.filter((r) => r.status === 'error').length,
    },
  };
}
