'use server';

import { revalidatePath } from 'next/cache';
import { verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import {
  isValidUuid,
  normalizeScheduleTime,
} from '@/lib/validations/master';

export interface ScheduleActionResult {
  ok: boolean;
  message: string;
}

function revalidateSchedulePaths() {
  revalidatePath('/jadwal');
  revalidatePath('/absensi');
  revalidatePath('/monitoring-guru');
  revalidatePath('/laporan/mapel');
  revalidatePath('/laporan/harian-sekolah');
  revalidatePath('/laporan/guru');
  revalidatePath('/dashboard');
  revalidatePath('/pengguna');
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
  period_number: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}): Promise<ScheduleActionResult> {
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
  const period = Number(input.period_number);
  if (!Number.isInteger(day) || day < 1 || day > 5) {
    return { ok: false, message: 'Hari belajar hanya Senin sampai Jumat.' };
  }
  if (!Number.isInteger(period) || period < 1 || period > 12) {
    return { ok: false, message: 'Jam pelajaran harus antara jam ke-1 hingga ke-12.' };
  }

  const startTime = normalizeScheduleTime(input.start_time);
  const endTime = normalizeScheduleTime(input.end_time);
  if (!startTime || !endTime) {
    return { ok: false, message: 'Format jam mulai/selesai wajib HH:MM.' };
  }
  if (endTime <= startTime) {
    return {
      ok: false,
      message: 'Jam selesai harus lebih akhir daripada jam mulai.',
    };
  }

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
        period_number: period,
        start_time: startTime,
        end_time: endTime,
        is_active: Boolean(input.is_active),
      })
      .eq('id', input.id);

    if (error) {
      return {
        ok: false,
        message: error.message.includes('idx_lesson_schedules_active_slot')
          ? 'Slot jadwal aktif pada kelas, hari, dan jam pelajaran tersebut sudah terisi.'
          : `Gagal memperbarui jadwal: ${error.message}`,
      };
    }

    revalidateSchedulePaths();
    return { ok: true, message: 'Jadwal pelajaran berhasil diperbarui.' };
  }

  const { error } = await supabase.from('lesson_schedules').insert({
    academic_year_id: input.academic_year_id,
    class_id: input.class_id,
    subject_id: input.subject_id,
    teacher_id: input.teacher_id,
    day_of_week: day,
    period_number: period,
    start_time: startTime,
    end_time: endTime,
    is_active: Boolean(input.is_active),
  });

  if (error) {
    return {
      ok: false,
      message: error.message.includes('idx_lesson_schedules_active_slot')
        ? 'Slot jadwal aktif pada kelas, hari, dan jam pelajaran tersebut sudah terisi.'
        : `Gagal menambahkan jadwal: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return { ok: true, message: 'Jadwal pelajaran baru berhasil ditambahkan.' };
}

export async function batchCreateLessonSchedulesAction(input: {
  academic_year_id: string;
  class_ids: string[];
  subject_id: string;
  teacher_id: string;
  day_of_week: number;
  period_number: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
}): Promise<ScheduleActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const cleanClassIds = Array.from(
    new Set((input.class_ids ?? []).map((id) => id.trim()).filter((id) => isValidUuid(id)))
  );

  if (
    !isValidUuid(input.academic_year_id) ||
    cleanClassIds.length === 0 ||
    !isValidUuid(input.subject_id) ||
    !isValidUuid(input.teacher_id)
  ) {
    return {
      ok: false,
      message:
        'Tahun pelajaran, minimal satu kelas, mata pelajaran, dan guru pengampu wajib dipilih.',
    };
  }

  const day = Number(input.day_of_week);
  const period = Number(input.period_number);
  if (!Number.isInteger(day) || day < 1 || day > 5) {
    return { ok: false, message: 'Hari belajar hanya Senin sampai Jumat.' };
  }
  if (!Number.isInteger(period) || period < 1 || period > 12) {
    return { ok: false, message: 'Jam pelajaran harus antara jam ke-1 hingga ke-12.' };
  }

  const startTime = normalizeScheduleTime(input.start_time);
  const endTime = normalizeScheduleTime(input.end_time);
  if (!startTime || !endTime || endTime <= startTime) {
    return {
      ok: false,
      message: 'Format jam mulai/selesai wajib HH:MM dan jam selesai lebih akhir.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.from('lesson_schedules').insert(
    cleanClassIds.map((cid) => ({
      academic_year_id: input.academic_year_id,
      class_id: cid,
      subject_id: input.subject_id,
      teacher_id: input.teacher_id,
      day_of_week: day,
      period_number: period,
      start_time: startTime,
      end_time: endTime,
      is_active: Boolean(input.is_active),
    }))
  );

  if (error) {
    return {
      ok: false,
      message: error.message.includes('idx_lesson_schedules_active_slot')
        ? 'Salah satu kelas yang dipilih sudah memiliki jadwal aktif pada hari dan jam pelajaran tersebut.'
        : `Gagal menyimpan jadwal: ${error.message}`,
    };
  }

  revalidateSchedulePaths();
  return {
    ok: true,
    message:
      cleanClassIds.length === 1
        ? 'Jadwal pelajaran baru berhasil ditambahkan.'
        : `${cleanClassIds.length} jadwal pelajaran berhasil ditambahkan sekaligus.`,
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
      message: error.message.includes('idx_lesson_schedules_active_slot')
        ? 'Tidak dapat mengaktifkan kembali karena slot kelas/hari/jam ini sudah dipakai jadwal aktif lain.'
        : `Gagal mengubah status jadwal: ${error.message}`,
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
