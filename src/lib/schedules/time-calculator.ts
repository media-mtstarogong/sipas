import { formatTimeShort } from '@/lib/utils/date';
import type { ScheduleBreakConfig } from '@/types/database';

export interface ScheduleSettingsView {
  id?: string;
  jp_duration_minutes: number;
  school_start_time: string;
  breaks: ScheduleBreakConfig[];
}

export const DEFAULT_SCHEDULE_BREAKS: ScheduleBreakConfig[] = [
  {
    id: 'break-1',
    label: 'Istirahat Pertama',
    type: 'istirahat',
    start_time: '09:20',
    end_time: '09:40',
    is_active: true,
  },
  {
    id: 'break-2',
    label: 'Istirahat Salat Dzuhur',
    type: 'salat',
    start_time: '12:00',
    end_time: '12:30',
    is_active: true,
  },
];

export const DEFAULT_SCHEDULE_SETTINGS: ScheduleSettingsView = {
  jp_duration_minutes: 35,
  school_start_time: '07:00',
  breaks: DEFAULT_SCHEDULE_BREAKS,
};

export function timeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const clean = hhmm.trim().slice(0, 5);
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number.parseInt(m[1], 10);
  const min = Number.parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m} menit`;
  if (m === 0) return `${h} jam`;
  return `${h} jam ${m} menit`;
}

export function normalizeScheduleBreaks(raw: unknown): ScheduleBreakConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_SCHEDULE_BREAKS;
  const parsed: ScheduleBreakConfig[] = [];

  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const start = formatTimeShort(String(obj.start_time ?? ''));
    const end = formatTimeShort(String(obj.end_time ?? ''));
    const sMin = timeToMinutes(start);
    const eMin = timeToMinutes(end);
    if (sMin === null || eMin === null || eMin <= sMin) return;

    const label = String(obj.label ?? '').trim() || `Istirahat ${idx + 1}`;
    const type = obj.type === 'salat' ? 'salat' : 'istirahat';
    parsed.push({
      id: String(obj.id ?? `break-${idx + 1}`),
      label,
      type,
      start_time: minutesToTime(sMin),
      end_time: minutesToTime(eMin),
      is_active: obj.is_active !== false,
    });
  });

  return parsed.sort(
    (a, b) =>
      (timeToMinutes(a.start_time) ?? 0) - (timeToMinutes(b.start_time) ?? 0)
  );
}

export function normalizeScheduleSettings(raw: {
  id?: string;
  jp_duration_minutes?: number | null;
  school_start_time?: string | null;
  breaks?: unknown;
} | null | undefined): ScheduleSettingsView {
  if (!raw) return DEFAULT_SCHEDULE_SETTINGS;
  const dur = Number(raw.jp_duration_minutes);
  const jpDurationMinutes =
    Number.isFinite(dur) && dur >= 10 && dur <= 120 ? Math.round(dur) : 35;
  const startMin = timeToMinutes(raw.school_start_time);
  const schoolStartTime = startMin !== null ? minutesToTime(startMin) : '07:00';
  return {
    id: raw.id,
    jp_duration_minutes: jpDurationMinutes,
    school_start_time: schoolStartTime,
    breaks: normalizeScheduleBreaks(raw.breaks),
  };
}

interface MergedBreakInterval {
  label: string;
  type: 'istirahat' | 'salat';
  startMin: number;
  endMin: number;
  start_time: string;
  end_time: string;
}

function getSortedActiveBreakIntervals(
  breaks: ScheduleBreakConfig[]
): MergedBreakInterval[] {
  return breaks
    .filter((b) => b.is_active)
    .map((b) => {
      const startMin = timeToMinutes(b.start_time);
      const endMin = timeToMinutes(b.end_time);
      if (startMin === null || endMin === null || endMin <= startMin) {
        return null;
      }
      return {
        label: b.label,
        type: b.type,
        startMin,
        endMin,
        start_time: minutesToTime(startMin),
        end_time: minutesToTime(endMin),
      };
    })
    .filter((x): x is MergedBreakInterval => Boolean(x))
    .sort((a, b) => a.startMin - b.startMin);
}

export interface CalculatedScheduleWindow {
  ok: true;
  effectiveStartTime: string;
  endTime: string;
  jpCount: number;
  jpDurationMinutes: number;
  instructionalMinutes: number;
  breakMinutesSkipped: number;
  totalSpanMinutes: number;
  crossedBreaks: Array<{
    label: string;
    type: 'istirahat' | 'salat';
    start_time: string;
    end_time: string;
    durationMinutes: number;
  }>;
}

export function calculateScheduleTimeWindow(params: {
  startTime: string;
  jpCount: number;
  jpDurationMinutes: number;
  breaks: ScheduleBreakConfig[];
}): CalculatedScheduleWindow | { ok: false; message: string } {
  const startMinRaw = timeToMinutes(params.startTime);
  if (startMinRaw === null) {
    return { ok: false, message: 'Format jam mulai pelajaran tidak valid.' };
  }

  const jpCount = Math.round(Number(params.jpCount));
  if (!Number.isInteger(jpCount) || jpCount < 1 || jpCount > 12) {
    return { ok: false, message: 'Jumlah JP harus antara 1 sampai 12 JP.' };
  }

  const jpDuration = Math.round(Number(params.jpDurationMinutes));
  if (!Number.isInteger(jpDuration) || jpDuration < 10 || jpDuration > 120) {
    return {
      ok: false,
      message: 'Durasi 1 JP harus antara 10 sampai 120 menit.',
    };
  }

  const activeBreaks = getSortedActiveBreakIntervals(params.breaks);

  // Jika jam mulai jatuh di dalam jam istirahat, otomatis lompat ke akhir jam istirahat tersebut
  let cursor = startMinRaw;
  let safety = 0;
  while (safety < 20) {
    const inside = activeBreaks.find(
      (b) => b.startMin <= cursor && cursor < b.endMin
    );
    if (!inside) break;
    cursor = inside.endMin;
    safety += 1;
  }

  const effectiveStartMin = cursor;
  let remainingMinutes = jpCount * jpDuration;
  const crossedBreaks: CalculatedScheduleWindow['crossedBreaks'] = [];
  const seenBreakKeys = new Set<string>();

  let loopGuard = 0;
  while (remainingMinutes > 0 && loopGuard < 40) {
    loopGuard += 1;
    const inside = activeBreaks.find(
      (b) => b.startMin <= cursor && cursor < b.endMin
    );
    if (inside) {
      const key = `${inside.startMin}-${inside.endMin}`;
      if (!seenBreakKeys.has(key)) {
        seenBreakKeys.add(key);
        crossedBreaks.push({
          label: inside.label,
          type: inside.type,
          start_time: inside.start_time,
          end_time: inside.end_time,
          durationMinutes: inside.endMin - inside.startMin,
        });
      }
      cursor = inside.endMin;
      continue;
    }

    const nextBreak = activeBreaks.find((b) => b.startMin > cursor);
    const available = nextBreak
      ? nextBreak.startMin - cursor
      : Number.POSITIVE_INFINITY;
    const step = Math.min(remainingMinutes, available);
    cursor += step;
    remainingMinutes -= step;

    if (remainingMinutes > 0 && nextBreak) {
      const key = `${nextBreak.startMin}-${nextBreak.endMin}`;
      if (!seenBreakKeys.has(key)) {
        seenBreakKeys.add(key);
        crossedBreaks.push({
          label: nextBreak.label,
          type: nextBreak.type,
          start_time: nextBreak.start_time,
          end_time: nextBreak.end_time,
          durationMinutes: nextBreak.endMin - nextBreak.startMin,
        });
      }
      cursor = nextBreak.endMin;
    }
  }

  if (cursor > 23 * 60 + 59) {
    return {
      ok: false,
      message:
        'Perhitungan waktu selesai melewati pukul 23:59 WIB. Kurangi jumlah JP atau majukan jam mulai.',
    };
  }

  const instructionalMinutes = jpCount * jpDuration;
  const totalSpanMinutes = cursor - effectiveStartMin;
  const breakMinutesSkipped = Math.max(0, totalSpanMinutes - instructionalMinutes);

  return {
    ok: true,
    effectiveStartTime: minutesToTime(effectiveStartMin),
    endTime: minutesToTime(cursor),
    jpCount,
    jpDurationMinutes: jpDuration,
    instructionalMinutes,
    breakMinutesSkipped,
    totalSpanMinutes,
    crossedBreaks,
  };
}

export interface ConflictScheduleComparable {
  id: string;
  academic_year_id: string;
  class_id: string;
  class_name?: string;
  subject_name?: string;
  teacher_id: string;
  teacher_name?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

export function detectScheduleConflict(params: {
  academicYearId: string;
  classId: string;
  teacherId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  existingSchedules: ConflictScheduleComparable[];
  ignoreScheduleId?: string;
}): string | null {
  const newStart = timeToMinutes(params.startTime);
  const newEnd = timeToMinutes(params.endTime);
  if (newStart === null || newEnd === null || newEnd <= newStart) {
    return 'Rentang waktu jam mulai dan jam selesai tidak valid.';
  }

  for (const row of params.existingSchedules) {
    if (!row.is_active) continue;
    if (params.ignoreScheduleId && row.id === params.ignoreScheduleId) continue;
    if (row.academic_year_id !== params.academicYearId) continue;
    if (row.day_of_week !== params.dayOfWeek) continue;

    const exStart = timeToMinutes(row.start_time);
    const exEnd = timeToMinutes(row.end_time);
    if (exStart === null || exEnd === null) continue;

    const overlaps = newStart < exEnd && newEnd > exStart;
    if (!overlaps) continue;

    const timeRange = `${formatTimeShort(row.start_time)}–${formatTimeShort(row.end_time)}`;
    if (row.class_id === params.classId) {
      return `Bentrok jadwal kelas: sudah ada ${row.subject_name || 'pelajaran lain'} pada ${timeRange} WIB.`;
    }
    if (row.teacher_id === params.teacherId) {
      return `Bentrok jadwal guru: ${row.teacher_name || 'Guru ini'} sudah mengajar di Kelas ${row.class_name || 'lain'} pada ${timeRange} WIB.`;
    }
  }

  return null;
}

export function suggestNextStartTime(params: {
  existingClassDaySchedules: Array<{
    start_time: string;
    end_time: string;
    is_active: boolean;
  }>;
  settings: ScheduleSettingsView;
}): string {
  const active = params.existingClassDaySchedules.filter((s) => s.is_active);
  const baseStart =
    active.length === 0
      ? params.settings.school_start_time
      : active
          .slice()
          .sort(
            (a, b) =>
              (timeToMinutes(b.end_time) ?? 0) -
              (timeToMinutes(a.end_time) ?? 0)
          )[0].end_time;

  let cursor = timeToMinutes(baseStart) ?? 7 * 60;
  const activeBreaks = getSortedActiveBreakIntervals(params.settings.breaks);
  let guard = 0;
  while (guard < 20) {
    const inside = activeBreaks.find(
      (b) => b.startMin <= cursor && cursor < b.endMin
    );
    if (!inside) break;
    cursor = inside.endMin;
    guard += 1;
  }

  return minutesToTime(cursor);
}

export function computeStartingPeriodNumber(params: {
  startTime: string;
  existingClassDaySchedules: Array<{
    id?: string;
    start_time: string;
    jp_count: number;
    is_active: boolean;
  }>;
  ignoreScheduleId?: string;
}): number {
  const targetStart = timeToMinutes(params.startTime) ?? 0;
  const earlierJpTotal = params.existingClassDaySchedules
    .filter(
      (s) =>
        s.is_active &&
        (!params.ignoreScheduleId || s.id !== params.ignoreScheduleId) &&
        (timeToMinutes(s.start_time) ?? 0) < targetStart
    )
    .reduce((acc, s) => acc + Math.max(1, Number(s.jp_count || 1)), 0);

  return Math.max(1, Math.min(24, earlierJpTotal + 1));
}
