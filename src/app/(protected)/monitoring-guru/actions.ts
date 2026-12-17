'use server';

import { revalidatePath } from 'next/cache';
import { getUserCapabilities, requireServerAuth } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { getIsoDayOfWeek } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { TeacherMonitoringStatus } from '@/types/database';

export interface MonitoringActionResult {
  ok: boolean;
  message: string;
}

const VALID_MON_STATUSES: TeacherMonitoringStatus[] = [
  'hadir',
  'terlambat',
  'tidak_hadir',
  'digantikan',
  'kosong',
  'dibatalkan',
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function recordTeacherMonitoringAction(input: {
  scheduleId: string;
  monitoringDate: string;
  status: TeacherMonitoringStatus;
  substituteTeacherId?: string | null;
  notes?: string;
  reason?: string;
  isCorrection?: boolean;
}): Promise<MonitoringActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  const caps = await getUserCapabilities(auth.user);
  if (!caps.isAdmin && !caps.isGuruPiket) {
    return {
      ok: false,
      message: 'Akses ditolak: hanya Guru Piket atau Administrator yang dapat mencatat pemeriksaan guru.',
    };
  }

  if (!isValidUuid(input.scheduleId) || !ISO_DATE_RE.test(input.monitoringDate)) {
    return { ok: false, message: 'Jadwal atau tanggal pemeriksaan tidak valid.' };
  }

  const dow = getIsoDayOfWeek(input.monitoringDate);
  if (dow < 1 || dow > 5) {
    return {
      ok: false,
      message: 'Pemeriksaan kehadiran guru hanya berlaku pada hari belajar Senin–Jumat.',
    };
  }

  if (!caps.isAdmin && caps.piketDays.length > 0 && !caps.piketDays.includes(dow)) {
    return {
      ok: false,
      message: 'Anda tidak terjadwal piket pada hari tersebut.',
    };
  }

  if (!VALID_MON_STATUSES.includes(input.status)) {
    return { ok: false, message: 'Status kehadiran guru tidak valid.' };
  }

  const subId = input.substituteTeacherId?.trim() || null;
  if (input.status === 'digantikan' && !isValidUuid(subId)) {
    return {
      ok: false,
      message: 'Pilih guru pengganti apabila status adalah Digantikan Guru Lain.',
    };
  }

  const cleanReason = input.reason?.trim() ?? '';
  if (input.isCorrection && cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Koreksi hasil pemeriksaan wajib disertai alasan minimal 3 karakter.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('record_teacher_monitoring', {
    p_schedule_id: input.scheduleId,
    p_monitoring_date: input.monitoringDate,
    p_status: input.status,
    p_substitute_teacher_id: input.status === 'digantikan' ? subId : null,
    p_notes: input.notes?.trim() || null,
    p_reason: cleanReason || null,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menyimpan pemeriksaan guru: ${error.message}`,
    };
  }

  revalidatePath('/monitoring-guru');
  revalidatePath('/laporan/guru');
  revalidatePath('/absensi');
  revalidatePath('/laporan/harian-sekolah');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message: input.isCorrection
      ? 'Koreksi status kehadiran guru tersimpan dan dicatat pada audit log.'
      : 'Hasil pemeriksaan kehadiran guru berhasil dicatat.',
  };
}
