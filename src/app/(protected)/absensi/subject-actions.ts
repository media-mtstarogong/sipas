'use server';

import { revalidatePath } from 'next/cache';
import { requireServerAuth, verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export interface SubjectAttendanceActionResult {
  ok: boolean;
  message: string;
}

export interface SubjectDraftRecordInput {
  studentId: string;
  status: AttendanceStatus | null;
  notes: string;
}

const VALID_STATUSES: AttendanceStatus[] = ['H', 'S', 'I', 'A', 'T'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function revalidateSubjectAttendancePaths() {
  revalidatePath('/absensi');
  revalidatePath('/absensi/hapus');
  revalidatePath('/jadwal');
  revalidatePath('/laporan/mapel');
  revalidatePath('/laporan/harian-sekolah');
  revalidatePath('/laporan/detail-siswa');
  revalidatePath('/dashboard');
}

async function verifySubjectWriterOrSubstitute(params: {
  userId: string;
  role: string;
  scheduleId: string;
  attendanceDate: string;
}): Promise<{ allowed: boolean; reason: string; isPiketSubstitute: boolean }> {
  const supabase = await createClient();

  const [{ data: sched }, { data: monitoring }, { data: existingSession }] =
    await Promise.all([
      supabase
        .from('lesson_schedules')
        .select('id, class_id, subject_id, teacher_id, academic_year_id, day_of_week, period_number, start_time, end_time, is_active')
        .eq('id', params.scheduleId)
        .maybeSingle(),
      supabase
        .from('teacher_monitoring_records')
        .select('status, substitute_teacher_id')
        .eq('schedule_id', params.scheduleId)
        .eq('monitoring_date', params.attendanceDate)
        .maybeSingle(),
      supabase
        .from('subject_attendance_sessions')
        .select('id, is_substitute, taken_by, session_status')
        .eq('schedule_id', params.scheduleId)
        .eq('attendance_date', params.attendanceDate)
        .maybeSingle(),
    ]);

  if (!sched || !sched.is_active) {
    return {
      allowed: false,
      isPiketSubstitute: false,
      reason: 'Jadwal pelajaran tidak ditemukan atau sudah nonaktif.',
    };
  }

  if (monitoring?.status === 'dibatalkan' || monitoring?.status === 'kosong') {
    return {
      allowed: false,
      isPiketSubstitute: false,
      reason: `Jadwal ini tercatat "${monitoring.status === 'dibatalkan' ? 'Jadwal Dibatalkan' : 'Jam Pelajaran Kosong'}" oleh Guru Piket sehingga presensi siswa tidak dibuka.`,
    };
  }

  if (params.role === 'admin') {
    return { allowed: true, isPiketSubstitute: false, reason: '' };
  }

  if (sched.teacher_id === params.userId) {
    return { allowed: true, isPiketSubstitute: false, reason: '' };
  }

  if (
    monitoring?.status === 'digantikan' &&
    monitoring.substitute_teacher_id === params.userId
  ) {
    return { allowed: true, isPiketSubstitute: true, reason: '' };
  }

  if (
    existingSession &&
    existingSession.is_substitute &&
    existingSession.taken_by === params.userId &&
    existingSession.session_status === 'draft'
  ) {
    return { allowed: true, isPiketSubstitute: true, reason: '' };
  }

  return {
    allowed: false,
    isPiketSubstitute: false,
    reason:
      'Anda bukan guru pengampu atau guru pengganti yang ditugaskan untuk jadwal pelajaran ini.',
  };
}

export async function saveSubjectDraftAttendanceAction(params: {
  scheduleId: string;
  attendanceDate: string;
  records: SubjectDraftRecordInput[];
}): Promise<SubjectAttendanceActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  if (!isValidUuid(params.scheduleId) || !ISO_DATE_RE.test(params.attendanceDate)) {
    return { ok: false, message: 'Jadwal atau tanggal presensi tidak valid.' };
  }

  const perm = await verifySubjectWriterOrSubstitute({
    userId: auth.user.id,
    role: auth.user.profile.role,
    scheduleId: params.scheduleId,
    attendanceDate: params.attendanceDate,
  });

  if (!perm.allowed) {
    return { ok: false, message: perm.reason };
  }

  const supabase = await createClient();
  const { data: sched } = await supabase
    .from('lesson_schedules')
    .select(
      'id, academic_year_id, class_id, subject_id, teacher_id, period_number, start_time, end_time'
    )
    .eq('id', params.scheduleId)
    .single();

  if (!sched) {
    return { ok: false, message: 'Jadwal pelajaran tidak ditemukan.' };
  }

  let { data: session } = await supabase
    .from('subject_attendance_sessions')
    .select('id, session_status')
    .eq('schedule_id', params.scheduleId)
    .eq('attendance_date', params.attendanceDate)
    .maybeSingle();

  if (!session) {
    const { data: created, error: sesErr } = await supabase
      .from('subject_attendance_sessions')
      .insert({
        schedule_id: sched.id,
        academic_year_id: sched.academic_year_id,
        class_id: sched.class_id,
        subject_id: sched.subject_id,
        scheduled_teacher_id: sched.teacher_id,
        attendance_date: params.attendanceDate,
        period_number: sched.period_number,
        start_time: sched.start_time,
        end_time: sched.end_time,
        created_by: auth.user.id,
        taken_by: auth.user.id,
        is_substitute: perm.isPiketSubstitute,
        substitute_reason: perm.isPiketSubstitute
          ? 'Ditugaskan sebagai guru pengganti oleh Guru Piket'
          : null,
        taken_over_at: perm.isPiketSubstitute ? new Date().toISOString() : null,
        session_status: 'draft',
      })
      .select('id, session_status')
      .single();

    if (sesErr || !created) {
      return {
        ok: false,
        message: `Gagal membuka sesi presensi mata pelajaran: ${sesErr?.message}`,
      };
    }
    session = created;
  }

  if (session.session_status === 'finalized') {
    return {
      ok: false,
      message:
        'Sesi presensi ini sudah berstatus Final. Perubahan hanya bisa dilakukan oleh Administrator.',
    };
  }

  const validRecords = params.records.filter(
    (r) =>
      isValidUuid(r.studentId) &&
      r.status !== null &&
      VALID_STATUSES.includes(r.status)
  );

  if (validRecords.length === 0) {
    return {
      ok: false,
      message: 'Belum ada siswa dengan status presensi untuk disimpan.',
    };
  }

  const { error: upsertErr } = await supabase
    .from('subject_attendance_records')
    .upsert(
      validRecords.map((r) => ({
        session_id: session.id,
        class_id: sched.class_id,
        student_id: r.studentId,
        status: r.status!,
        notes: r.notes.trim() || null,
      })),
      { onConflict: 'session_id,student_id' }
    );

  if (upsertErr) {
    return {
      ok: false,
      message: `Gagal menyimpan catatan presensi: ${upsertErr.message}`,
    };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message: `Draft presensi mata pelajaran tersimpan (${validRecords.length} siswa tercatat).`,
  };
}

export async function finalizeSubjectSessionAction(params: {
  scheduleId: string;
  attendanceDate: string;
  records: SubjectDraftRecordInput[];
}): Promise<SubjectAttendanceActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  const unmarkedCount = params.records.filter((r) => r.status === null).length;
  if (unmarkedCount > 0) {
    return {
      ok: false,
      message: `Masih ada ${unmarkedCount} siswa berstatus "Belum Diabsen". Tentukan status (H/T/S/I/A) seluruh siswa terlebih dahulu sebelum finalisasi.`,
    };
  }

  const saveRes = await saveSubjectDraftAttendanceAction(params);
  if (!saveRes.ok) return saveRes;

  const supabase = await createClient();
  const { data: session } = await supabase
    .from('subject_attendance_sessions')
    .select('id, session_status')
    .eq('schedule_id', params.scheduleId)
    .eq('attendance_date', params.attendanceDate)
    .single();

  if (!session) {
    return { ok: false, message: 'Sesi presensi tidak ditemukan.' };
  }

  if (session.session_status === 'finalized') {
    return { ok: false, message: 'Sesi presensi ini sudah difinalisasi.' };
  }

  const { error: finErr } = await supabase.rpc(
    'finalize_subject_attendance_session',
    {
      p_session_id: session.id,
    }
  );

  if (finErr) {
    return {
      ok: false,
      message: `Gagal memfinalisasi sesi: ${finErr.message}`,
    };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message:
      'Sesi presensi mata pelajaran berhasil difinalisasi dan dikunci.',
  };
}

export async function takeOverSubjectSessionAction(params: {
  scheduleId: string;
  attendanceDate: string;
  reason: string;
}): Promise<SubjectAttendanceActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  if (auth.user.profile.role === 'siswa') {
    return { ok: false, message: 'Akses ditolak.' };
  }

  if (!isValidUuid(params.scheduleId) || !ISO_DATE_RE.test(params.attendanceDate)) {
    return { ok: false, message: 'Jadwal atau tanggal tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan pengambilalihan guru pengganti minimal 3 karakter.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('take_over_subject_attendance_session', {
    p_schedule_id: params.scheduleId,
    p_attendance_date: params.attendanceDate,
    p_reason: cleanReason,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal mengambil alih sesi presensi: ${error.message}`,
    };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message:
      'Pengambilalihan sesi oleh Guru Pengganti berhasil dicatat ke audit log.',
  };
}

export async function adminCorrectSubjectRecordAction(params: {
  recordId: string;
  newStatus: AttendanceStatus;
  newNotes: string;
  reason: string;
}): Promise<SubjectAttendanceActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(params.recordId) || !VALID_STATUSES.includes(params.newStatus)) {
    return { ok: false, message: 'Data koreksi tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan koreksi wajib diisi minimal 3 karakter.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_correct_subject_attendance_record', {
    p_record_id: params.recordId,
    p_new_status: params.newStatus,
    p_new_notes: params.newNotes.trim(),
    p_reason: cleanReason,
  });

  if (error) {
    return { ok: false, message: `Gagal mengoreksi presensi: ${error.message}` };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message: 'Koreksi presensi mata pelajaran tersimpan beserta audit log.',
  };
}

export async function adminDeleteSingleSubjectRecordAction(params: {
  recordId: string;
  reason: string;
}): Promise<SubjectAttendanceActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  if (!isValidUuid(params.recordId)) {
    return { ok: false, message: 'ID catatan presensi tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return { ok: false, message: 'Alasan penghapusan minimal 3 karakter.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc(
    'admin_delete_subject_attendance_single_record',
    {
      p_record_id: params.recordId,
      p_reason: cleanReason,
    }
  );

  if (error) {
    return { ok: false, message: `Gagal menghapus catatan: ${error.message}` };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message: 'Catatan presensi siswa dihapus (kembali menjadi Belum Diabsen).',
  };
}

export async function adminDeleteSubjectSessionAction(params: {
  classId: string;
  subjectId: string;
  attendanceDate: string;
  reason: string;
}): Promise<SubjectAttendanceActionResult> {
  const auth = await verifyServerAdmin();
  if (!auth.ok) return { ok: false, message: auth.message };

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return { ok: false, message: 'Alasan penghapusan minimal 3 karakter.' };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_delete_subject_attendance_scope', {
    p_start_date: params.attendanceDate,
    p_end_date: params.attendanceDate,
    p_class_id: params.classId,
    p_subject_id: params.subjectId,
    p_student_id: null,
    p_reason: cleanReason,
  });

  if (error) {
    return { ok: false, message: `Gagal menghapus sesi: ${error.message}` };
  }

  revalidateSubjectAttendancePaths();
  return {
    ok: true,
    message: 'Sesi presensi mata pelajaran hari ini berhasil dihapus.',
  };
}
