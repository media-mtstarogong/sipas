'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import {
  calculateScheduleTimeWindow,
  computeStartingPeriodNumber,
  detectScheduleConflict,
  minutesToTime,
  normalizeScheduleBreaks,
  normalizeScheduleSettings,
  timeToMinutes,
  type ConflictScheduleComparable,
  type ScheduleSettingsView,
} from '@/lib/schedules/time-calculator';
import { createClient } from '@/lib/supabase/server';
import {
  isValidUuid,
  normalizeScheduleTime,
} from '@/lib/validations/master';
import type { ScheduleBreakConfig } from '@/types/database';

export interface ScheduleActionResult {
  ok: boolean;
  message: string;
}

function revalidateSchedulePaths() {
  revalidatePath('/jadwal');
  revalidatePath('/jadwal/import');
  revalidatePath('/absensi');
  revalidatePath('/monitoring-guru');
  revalidatePath('/laporan/mapel');
  revalidatePath('/laporan/harian-sekolah');
  revalidatePath('/laporan/guru');
  revalidatePath('/dashboard');
  revalidatePath('/pengguna');
}

async function fetchActiveScheduleSettings(): Promise<ScheduleSettingsView> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('schedule_settings')
    .select('id, jp_duration_minutes, school_start_time, breaks')
    .limit(1)
    .maybeSingle();

  return normalizeScheduleSettings(data);
}

interface JoinedConflictRow {
  id: string;
  academic_year_id: string;
  class_id: string;
  teacher_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  jp_count: number | null;
  is_active: boolean;
  classes: { class_name: string } | { class_name: string }[] | null;
  subjects: { subject_name: string } | { subject_name: string }[] | null;
}

export async function saveScheduleSettingsAction(input: {
  jp_duration_minutes: number;
  school_start_time: string;
  breaks: ScheduleBreakConfig[];
  recalculateExisting?: boolean;
}): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const jpDuration = Math.round(Number(input.jp_duration_minutes));
  if (!Number.isInteger(jpDuration) || jpDuration < 10 || jpDuration > 120) {
    return {
      ok: false,
      message: 'Durasi 1 JP wajib diisi antara 10 sampai 120 menit.',
    };
  }

  const startMin = timeToMinutes(input.school_start_time);
  if (startMin === null) {
    return {
      ok: false,
      message: 'Waktu mulai pelajaran tidak valid (gunakan format HH:MM).',
    };
  }
  const schoolStartTime = minutesToTime(startMin);

  // Validasi setiap item istirahat yang diinput
  for (const br of input.breaks ?? []) {
    const label = String(br.label ?? '').trim();
    const bStart = timeToMinutes(br.start_time);
    const bEnd = timeToMinutes(br.end_time);
    if (!label) {
      return {
        ok: false,
        message: 'Nama/label setiap waktu istirahat tidak boleh kosong.',
      };
    }
    if (bStart === null || bEnd === null || bEnd <= bStart) {
      return {
        ok: false,
        message: `Jam selesai istirahat "${label}" harus lebih akhir daripada jam mulainya.`,
      };
    }
  }

  const normalizedBreaks = normalizeScheduleBreaks(input.breaks);
  const supabase = await createClient();

  const { data: existingSetting } = await supabase
    .from('schedule_settings')
    .select('id')
    .limit(1)
    .maybeSingle();

  const payload = {
    is_singleton: true,
    jp_duration_minutes: jpDuration,
    school_start_time: schoolStartTime,
    breaks: normalizedBreaks,
    updated_by: auth.user.id,
  };

  const { error: saveErr } = existingSetting
    ? await supabase
        .from('schedule_settings')
        .update(payload)
        .eq('id', existingSetting.id)
    : await supabase.from('schedule_settings').insert(payload);

  if (saveErr) {
    return {
      ok: false,
      message: `Gagal menyimpan pengaturan durasi jadwal: ${saveErr.message}`,
    };
  }

  let updatedCount = 0;
  let skippedConflicts = 0;

  if (input.recalculateExisting) {
    const { data: activeRows } = await supabase
      .from('lesson_schedules')
      .select(
        'id, academic_year_id, class_id, teacher_id, day_of_week, start_time, end_time, jp_count, is_active'
      )
      .eq('is_active', true)
      .order('day_of_week', { ascending: true })
      .order('start_time', { ascending: true });

    const allRows = activeRows ?? [];
    // Kelompokkan per (academic_year_id, class_id, day_of_week) dan rangkai berurutan dari schoolStartTime
    const groups = new Map<string, typeof allRows>();
    for (const r of allRows) {
      const key = `${r.academic_year_id}|${r.class_id}|${r.day_of_week}`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }

    for (const groupRows of groups.values()) {
      let nextStart = schoolStartTime;
      let runningJp = 1;
      for (const row of groupRows) {
        const jpCount = Math.max(1, Math.min(12, Number(row.jp_count || 1)));
        const calc = calculateScheduleTimeWindow({
          startTime: nextStart,
          jpCount,
          jpDurationMinutes: jpDuration,
          breaks: normalizedBreaks,
        });
        if (!calc.ok) {
          skippedConflicts += 1;
          continue;
        }
        const { error: upErr } = await supabase
          .from('lesson_schedules')
          .update({
            period_number: Math.min(24, runningJp),
            start_time: calc.effectiveStartTime,
            end_time: calc.endTime,
          })
          .eq('id', row.id);

        if (upErr) {
          skippedConflicts += 1;
        } else {
          updatedCount += 1;
        }
        nextStart = calc.endTime;
        runningJp += jpCount;
      }
    }
  }

  revalidateSchedulePaths();

  if (input.recalculateExisting) {
    return {
      ok: true,
      message:
        skippedConflicts > 0
          ? `Pengaturan durasi (${jpDuration} menit/JP) disimpan. ${updatedCount} jadwal diperbarui ulang dan ${skippedConflicts} jadwal dilewati karena berpotensi bentrok guru.`
          : `Pengaturan durasi (${jpDuration} menit/JP) disimpan dan ${updatedCount} jadwal aktif berhasil dihitung ulang.`,
    };
  }

  return {
    ok: true,
    message: `Pengaturan jadwal berhasil disimpan (1 JP = ${jpDuration} menit, mulai ${schoolStartTime} WIB).`,
  };
}

export async function upsertSubjectAction(input: {
  id?: string;
  subject_code: string;
  subject_name: string;
  is_active: boolean;
}): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const code = String(input.subject_code ?? '')
    .trim()
    .toUpperCase();
  const name = String(input.subject_name ?? '').trim();

  if (code.length < 2 || code.length > 24) {
    return {
      ok: false,
      message: 'Kode mata pelajaran wajib diisi 2–24 karakter (contoh: MTK).',
    };
  }
  if (name.length < 2 || name.length > 120) {
    return {
      ok: false,
      message: 'Nama mata pelajaran wajib diisi 2–120 karakter.',
    };
  }

  const supabase = await createClient();

  if (input.id) {
    if (!isValidUuid(input.id)) {
      return { ok: false, message: 'ID mata pelajaran tidak valid.' };
    }
    const { error } = await supabase
      .from('subjects')
      .update({
        subject_code: code,
        subject_name: name,
        is_active: Boolean(input.is_active),
      })
      .eq('id', input.id);

    if (error) {
      return {
        ok: false,
        message: error.message.includes('unique')
          ? `Kode mata pelajaran "${code}" sudah digunakan.`
          : `Gagal memperbarui mata pelajaran: ${error.message}`,
      };
    }
    revalidateSchedulePaths();
    return {
      ok: true,
      message: `Mata pelajaran "${name}" (${code}) berhasil diperbarui.`,
    };
  }

  const { error } = await supabase.from('subjects').insert({
    subject_code: code,
    subject_name: name,
    is_active: Boolean(input.is_active),
  });

  if (error) {
    return {
      ok: false,
      message: error.message.includes('unique')
        ? `Kode mata pelajaran "${code}" sudah terdaftar.`
        : `Gagal menambah mata pelajaran: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return {
    ok: true,
    message: `Mata pelajaran "${name}" (${code}) berhasil ditambahkan.`,
  };
}

export async function upsertLessonScheduleAction(input: {
  id?: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  day_of_week: number;
  jp_count: number;
  start_time: string;
  is_active: boolean;
}): Promise<ScheduleActionResult & { nextStartTime?: string }> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (
    !isValidUuid(input.academic_year_id) ||
    !isValidUuid(input.class_id) ||
    !isValidUuid(input.subject_id) ||
    !isValidUuid(input.teacher_id)
  ) {
    return {
      ok: false,
      message:
        'Tahun pelajaran, kelas, mata pelajaran, dan guru pengampu wajib dipilih.',
    };
  }

  const day = Number(input.day_of_week);
  const jpCount = Math.round(Number(input.jp_count));
  if (!Number.isInteger(day) || day < 1 || day > 5) {
    return { ok: false, message: 'Hari belajar hanya Senin sampai Jumat.' };
  }
  if (!Number.isInteger(jpCount) || jpCount < 1 || jpCount > 12) {
    return { ok: false, message: 'Jumlah JP wajib antara 1 hingga 12 JP.' };
  }

  const rawStart = normalizeScheduleTime(input.start_time);
  if (!rawStart) {
    return { ok: false, message: 'Format jam mulai wajib HH:MM.' };
  }

  const [settings, existingData] = await Promise.all([
    fetchActiveScheduleSettings(),
    (async () => {
      const supabase = await createClient();
      const [{ data: existingScheds }, { data: staffRows }] = await Promise.all([
        supabase
          .from('lesson_schedules')
          .select(
            'id, academic_year_id, class_id, teacher_id, day_of_week, start_time, end_time, jp_count, is_active, classes(class_name), subjects(subject_name)'
          )
          .eq('academic_year_id', input.academic_year_id)
          .eq('day_of_week', day)
          .eq('is_active', true),
        supabase.rpc('list_active_staff_names'),
      ]);
      return {
        existingScheds: (existingScheds ?? []) as JoinedConflictRow[],
        staffMap: new Map(
          ((staffRows ?? []) as Array<{ id: string; full_name: string }>).map(
            (s) => [s.id, s.full_name]
          )
        ),
      };
    })(),
  ]);

  const calc = calculateScheduleTimeWindow({
    startTime: rawStart,
    jpCount,
    jpDurationMinutes: settings.jp_duration_minutes,
    breaks: settings.breaks,
  });

  if (!calc.ok) {
    return { ok: false, message: calc.message };
  }

  const comparables: ConflictScheduleComparable[] =
    existingData.existingScheds.map((row) => {
      const cls = Array.isArray(row.classes) ? row.classes[0] : row.classes;
      const sub = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
      return {
        id: row.id,
        academic_year_id: row.academic_year_id,
        class_id: row.class_id,
        class_name: cls?.class_name ?? '—',
        subject_name: sub?.subject_name ?? 'Mata Pelajaran lain',
        teacher_id: row.teacher_id,
        teacher_name: existingData.staffMap.get(row.teacher_id) ?? 'Guru',
        day_of_week: row.day_of_week,
        start_time: row.start_time,
        end_time: row.end_time,
        is_active: row.is_active,
      };
    });

  if (input.is_active) {
    const conflictMsg = detectScheduleConflict({
      academicYearId: input.academic_year_id,
      classId: input.class_id,
      teacherId: input.teacher_id,
      dayOfWeek: day,
      startTime: calc.effectiveStartTime,
      endTime: calc.endTime,
      existingSchedules: comparables,
      ignoreScheduleId: input.id,
    });

    if (conflictMsg) {
      return { ok: false, message: conflictMsg };
    }
  }

  const periodNumber = computeStartingPeriodNumber({
    startTime: calc.effectiveStartTime,
    existingClassDaySchedules: existingData.existingScheds
      .filter((r) => r.class_id === input.class_id)
      .map((r) => ({
        id: r.id,
        start_time: r.start_time,
        jp_count: Number(r.jp_count || 1),
        is_active: r.is_active,
      })),
    ignoreScheduleId: input.id,
  });

  const supabase = await createClient();

  if (input.id) {
    if (!isValidUuid(input.id)) {
      return { ok: false, message: 'ID jadwal tidak valid.' };
    }
    const { error } = await supabase
      .from('lesson_schedules')
      .update({
        academic_year_id: input.academic_year_id,
        class_id: input.class_id,
        subject_id: input.subject_id,
        teacher_id: input.teacher_id,
        day_of_week: day,
        period_number: periodNumber,
        jp_count: jpCount,
        start_time: calc.effectiveStartTime,
        end_time: calc.endTime,
        is_active: Boolean(input.is_active),
      })
      .eq('id', input.id);

    if (error) {
      return {
        ok: false,
        message: `Gagal memperbarui jadwal: ${error.message}`,
      };
    }

    revalidateSchedulePaths();
    return {
      ok: true,
      message: `Jadwal diperbarui (${jpCount} JP: ${calc.effectiveStartTime}–${calc.endTime} WIB).`,
      nextStartTime: calc.endTime,
    };
  }

  const { error } = await supabase.from('lesson_schedules').insert({
    academic_year_id: input.academic_year_id,
    class_id: input.class_id,
    subject_id: input.subject_id,
    teacher_id: input.teacher_id,
    day_of_week: day,
    period_number: periodNumber,
    jp_count: jpCount,
    start_time: calc.effectiveStartTime,
    end_time: calc.endTime,
    is_active: Boolean(input.is_active),
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menambahkan jadwal: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return {
    ok: true,
    message: `Jadwal ditambahkan (${jpCount} JP: ${calc.effectiveStartTime}–${calc.endTime} WIB).`,
    nextStartTime: calc.endTime,
  };
}

export async function toggleScheduleActiveAction(
  scheduleId: string,
  nextActive: boolean
): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(scheduleId)) {
    return { ok: false, message: 'ID jadwal tidak valid.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('lesson_schedules')
    .update({ is_active: nextActive })
    .eq('id', scheduleId);

  if (error) {
    return {
      ok: false,
      message: `Gagal mengubah status jadwal: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return {
    ok: true,
    message: nextActive
      ? 'Jadwal pelajaran diaktifkan.'
      : 'Jadwal pelajaran dinonaktifkan (riwayat presensi lama tetap terjaga).',
  };
}

export async function deleteLessonScheduleAction(
  scheduleId: string
): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(scheduleId)) {
    return { ok: false, message: 'ID jadwal tidak valid.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('lesson_schedules')
    .delete()
    .eq('id', scheduleId);

  if (error) {
    return {
      ok: false,
      message: error.message.includes('foreign key')
        ? 'Jadwal ini sudah memiliki riwayat presensi/monitoring. Gunakan "Nonaktifkan" agar riwayat tidak rusak.'
        : `Gagal menghapus jadwal: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return { ok: true, message: 'Jadwal pelajaran berhasil dihapus.' };
}

export async function syncTeacherPiketDaysAction(
  teacherId: string,
  days: number[]
): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(teacherId)) {
    return { ok: false, message: 'ID guru tidak valid.' };
  }

  const cleanDays = Array.from(
    new Set(
      days
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 5)
    )
  ).sort((a, b) => a - b);

  const supabase = await createClient();
  const { error: delErr } = await supabase
    .from('piket_assignments')
    .delete()
    .eq('teacher_id', teacherId);

  if (delErr) {
    return {
      ok: false,
      message: `Gagal memperbarui jadwal piket: ${delErr.message}`,
    };
  }

  if (cleanDays.length > 0) {
    const { error: insErr } = await supabase.from('piket_assignments').insert(
      cleanDays.map((day) => ({
        teacher_id: teacherId,
        day_of_week: day,
        is_active: true,
        created_by: auth.user.id,
      }))
    );

    if (insErr) {
      return {
        ok: false,
        message: `Gagal menyimpan hari piket: ${insErr.message}`,
      };
    }
  }

  revalidateSchedulePaths();
  return {
    ok: true,
    message:
      cleanDays.length > 0
        ? 'Penugasan jadwal Guru Piket berhasil diperbarui.'
        : 'Penugasan Guru Piket untuk akun ini telah dihapus.',
  };
}
