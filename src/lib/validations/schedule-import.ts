import {
  calculateScheduleTimeWindow,
  computeStartingPeriodNumber,
  DEFAULT_SCHEDULE_SETTINGS,
  detectScheduleConflict,
  timeToMinutes,
  type ConflictScheduleComparable,
  type ScheduleSettingsView,
} from '@/lib/schedules/time-calculator';
import { formatTimeShort } from '@/lib/utils/date';
import { parseSchoolDayOfWeek } from '@/lib/validations/master';

export interface ScheduleImportColumnMapping {
  academic_year_name: string;
  day_name: string;
  jp_count: string;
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
  teacher_id: string;
  day_of_week: number;
  period_number: number;
  jp_count?: number | null;
  start_time: string;
  end_time: string;
  is_active: boolean;
  class_name?: string;
  teacher_name?: string;
  subject_name?: string;
}

export type ValidatedScheduleRowStatus = 'insert' | 'update' | 'skip' | 'error';

export interface ValidatedScheduleImportRow {
  rowNumber: number;
  academic_year_name: string;
  academic_year_id: string | null;
  day_of_week: 1 | 2 | 3 | 4 | 5 | null;
  day_label: string;
  jp_count: number | null;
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
    jp_count: find([/jumlah.?jp/, /^jp$/, /durasi.?jp/]),
    period_number: find([/jam.?ke/, /period/]),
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

function parseJpCountInput(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const numMatch = clean.match(/\d+/);
  if (!numMatch) return null;
  const parsed = Number.parseInt(numMatch[0], 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 12) return null;
  return parsed;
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
 * atau kata kunci "SEMUA" / "SEMUA KELAS" / "ALL".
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
  scheduleSettings?: ScheduleSettingsView;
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
    scheduleSettings = DEFAULT_SCHEDULE_SETTINGS,
  } = params;

  const activeDefaultYear =
    academicYears.find((y) => y.is_active) ?? academicYears[0] ?? null;

  const yearMap = new Map(
    academicYears.map((y) => [y.year_name.trim().toLowerCase(), y])
  );
  const classNameMap = new Map(classes.map((c) => [c.id, c.class_name]));
  const teacherNameMap = new Map(teachers.map((t) => [t.id, t.full_name]));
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

  // Slot aktif pada DB dicocokkan berdasarkan (Tahun + Kelas + Hari + Jam Mulai)
  const existingByTimeSlot = new Map<string, ExistingScheduleLookup>();
  const effectiveSchedules: ConflictScheduleComparable[] = [];
  const jpCountByScheduleId = new Map<string, number>();

  for (const sch of existingSchedules) {
    jpCountByScheduleId.set(sch.id, sch.jp_count ?? 1);
    effectiveSchedules.push({
      id: sch.id,
      academic_year_id: sch.academic_year_id,
      class_id: sch.class_id,
      teacher_id: sch.teacher_id,
      day_of_week: sch.day_of_week,
      start_time: formatTimeShort(sch.start_time),
      end_time: formatTimeShort(sch.end_time),
      is_active: sch.is_active,
      class_name: sch.class_name ?? classNameMap.get(sch.class_id),
      teacher_name: sch.teacher_name ?? teacherNameMap.get(sch.teacher_id),
      subject_name: sch.subject_name,
    });

    if (sch.is_active) {
      existingByTimeSlot.set(
        `${sch.academic_year_id}|${sch.class_id}|${sch.day_of_week}|${formatTimeShort(sch.start_time)}`,
        sch
      );
    }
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
    const rawJpCount = mapping.jp_count
      ? String(rawRow[mapping.jp_count] ?? '').trim()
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

    const startTime = normalizeExcelTimeValue(rawStart);
    if (!startTime) {
      baseErrors.push(`Jam mulai "${rawStart}" tidak valid (contoh 07:00).`);
    }

    let jpCount = parseJpCountInput(rawJpCount);
    const explicitEndTime = normalizeExcelTimeValue(rawEnd);
    let endTime = explicitEndTime;

    if (rawJpCount && jpCount === null) {
      baseErrors.push(`Jumlah JP "${rawJpCount}" tidak valid (harus 1–12).`);
    }

    if (rawEnd && !explicitEndTime) {
      baseErrors.push(`Jam selesai "${rawEnd}" tidak valid (contoh 08:10).`);
    }

    // Jika Jumlah JP tersedia + Jam Mulai valid, hitung Jam Selesai otomatis sesuai durasi & istirahat
    if (startTime && jpCount !== null) {
      const calc = calculateScheduleTimeWindow({
        startTime,
        jpCount,
        jpDurationMinutes: scheduleSettings.jp_duration_minutes,
        breaks: scheduleSettings.breaks,
      });
      if (!calc.ok) {
        baseErrors.push(calc.message);
      } else {
        endTime = calc.endTime;
      }
    } else if (startTime && explicitEndTime) {
      const sMin = timeToMinutes(startTime);
      const eMin = timeToMinutes(explicitEndTime);
      if (sMin !== null && eMin !== null) {
        if (eMin <= sMin) {
          baseErrors.push('Jam selesai harus lebih besar daripada jam mulai.');
        } else if (jpCount === null) {
          const inferred = Math.round(
            (eMin - sMin) / Math.max(scheduleSettings.jp_duration_minutes, 1)
          );
          jpCount = Math.min(12, Math.max(1, inferred || 1));
        }
      }
    } else if (!jpCount && !explicitEndTime) {
      baseErrors.push('Jumlah JP wajib diisi (1–12) atau isi Jam Selesai.');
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

    const rowIsActive = parseActiveFlag(rawStatus);
    const expandedClasses = expandClassTargets(rawClass, classes);

    for (const target of expandedClasses) {
      const errors = [...baseErrors];
      if (!target.matched) {
        errors.push(`Kelas "${target.token}" tidak terdaftar di sistem.`);
      }

      const slotKey =
        matchedYear && target.matched && dayNum && startTime
          ? `${matchedYear.id}|${target.matched.id}|${dayNum}|${startTime}`
          : null;

      if (slotKey && seenSlots.has(slotKey)) {
        errors.push(
          `Jadwal (${target.matched?.class_name}, ${DAY_NUM_LABEL[dayNum!]}, ${startTime}) duplikat di dalam file Excel.`
        );
      }
      if (slotKey) seenSlots.add(slotKey);

      const existing = slotKey ? existingByTimeSlot.get(slotKey) ?? null : null;

      const shouldSkip = Boolean(existing && duplicateMode === 'skip');
      if (
        errors.length === 0 &&
        !shouldSkip &&
        rowIsActive &&
        matchedYear &&
        target.matched &&
        matchedTeacher &&
        dayNum &&
        startTime &&
        endTime
      ) {
        const conflict = detectScheduleConflict({
          academicYearId: matchedYear.id,
          classId: target.matched.id,
          teacherId: matchedTeacher.id,
          dayOfWeek: dayNum,
          startTime,
          endTime,
          existingSchedules: effectiveSchedules,
          ignoreScheduleId: existing?.id,
        });
        if (conflict) {
          errors.push(conflict);
        }
      }

      let computedPeriod: number | null = parseJpCountInput(rawPeriod);
      if (matchedYear && target.matched && dayNum && startTime) {
        const classDayRows = effectiveSchedules
          .filter(
            (s) =>
              s.academic_year_id === matchedYear.id &&
              s.class_id === target.matched!.id &&
              s.day_of_week === dayNum &&
              s.is_active
          )
          .map((s) => ({
            id: s.id,
            start_time: s.start_time,
            jp_count: (s.id ? jpCountByScheduleId.get(s.id) : undefined) ?? 1,
            is_active: s.is_active,
          }));

        computedPeriod = computeStartingPeriodNumber({
          startTime,
          existingClassDaySchedules: classDayRows,
          ignoreScheduleId: existing?.id,
        });
      }

      let status: ValidatedScheduleRowStatus = 'insert';
      if (errors.length > 0) {
        status = 'error';
      } else if (existing) {
        status = duplicateMode === 'skip' ? 'skip' : 'update';
      }

      if (
        (status === 'insert' || status === 'update') &&
        rowIsActive &&
        matchedYear &&
        target.matched &&
        matchedTeacher &&
        dayNum &&
        startTime &&
        endTime
      ) {
        const tempId = existing?.id ?? `excel-row-${rowNumber}-${target.matched.id}`;
        jpCountByScheduleId.set(tempId, jpCount ?? 1);
        const existingIdx = effectiveSchedules.findIndex((s) => s.id === tempId);
        const newComparable: ConflictScheduleComparable = {
          id: tempId,
          academic_year_id: matchedYear.id,
          class_id: target.matched.id,
          teacher_id: matchedTeacher.id,
          day_of_week: dayNum,
          start_time: startTime,
          end_time: endTime,
          is_active: true,
          class_name: target.matched.class_name,
          teacher_name: matchedTeacher.full_name,
          subject_name: effectiveSubjectName,
        };
        if (existingIdx >= 0) {
          effectiveSchedules[existingIdx] = newComparable;
        } else {
          effectiveSchedules.push(newComparable);
        }
      }

      validated.push({
        rowNumber,
        academic_year_name: matchedYear?.year_name ?? rawYear,
        academic_year_id: matchedYear?.id ?? null,
        day_of_week: dayNum,
        day_label: dayNum ? DAY_NUM_LABEL[dayNum] : rawDay,
        jp_count: jpCount,
        period_number: computedPeriod,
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
        is_active: rowIsActive,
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
