'use server';

import { revalidatePath } from 'next/cache';
import { requireServerAuth, verifyServerAdmin } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export interface AttendanceActionResult {
  ok: boolean;
  message: string;
}

export interface DraftRecordInput {
  studentId: string;
  status: AttendanceStatus | null;
  notes: string;
}

const VALID_STATUSES: AttendanceStatus[] = ['H', 'S', 'I', 'A', 'T'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function findCoveringAcademicYear(attendanceDate: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from('academic_years')
    .select('id, year_name, start_date, end_date, is_active')
    .lte('start_date', attendanceDate)
    .gte('end_date', attendanceDate)
    .order('is_active', { ascending: false })
    .limit(1)
    .maybeSingle();

  return data;
}

async function verifyWriterOrSubstitute(params: {
  userId: string;
  role: string;
  classId: string;
  attendanceDate: string;
}) {
  const supabase = await createClient();
  if (params.role === 'admin') {
    return { allowed: true, reason: '' };
  }

  const [{ data: teacherLink }, { data: existingSession }] = await Promise.all([
    supabase
      .from('class_teachers')
      .select('id')
      .eq('class_id', params.classId)
      .eq('teacher_id', params.userId)
      .maybeSingle(),
    supabase
      .from('attendance_sessions')
      .select('id, is_substitute, taken_by, session_status')
      .eq('class_id', params.classId)
      .eq('attendance_date', params.attendanceDate)
      .maybeSingle(),
  ]);

  if (teacherLink) {
    return { allowed: true, reason: '' };
  }

  if (
    existingSession &&
    existingSession.is_substitute &&
    existingSession.taken_by === params.userId &&
    existingSession.session_status === 'draft'
  ) {
    return { allowed: true, reason: '' };
  }

  return {
    allowed: false,
    reason:
      'Anda tidak memiliki tugas mengajar jam pertama pada kelas ini. Gunakan fitur Guru Pengganti jika mengambil alih.',
  };
}

export async function saveDraftAttendanceAction(params: {
  classId: string;
  attendanceDate: string;
  records: DraftRecordInput[];
}): Promise<AttendanceActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  if (!isValidUuid(params.classId) || !ISO_DATE_RE.test(params.attendanceDate)) {
    return { ok: false, message: 'Kelas atau tanggal presensi tidak valid.' };
  }

  const perm = await verifyWriterOrSubstitute({
    userId: auth.user.id,
    role: auth.user.profile.role,
    classId: params.classId,
    attendanceDate: params.attendanceDate,
  });
  if (!perm.allowed) {
    return { ok: false, message: perm.reason };
  }

  const academicYear = await findCoveringAcademicYear(params.attendanceDate);
  if (!academicYear) {
    return {
      ok: false,
      message: `Tanggal ${params.attendanceDate} tidak termasuk dalam tahun pelajaran mana pun.`,
    };
  }

  const supabase = await createClient();

  let { data: session } = await supabase
    .from('attendance_sessions')
    .select('id, session_status')
    .eq('class_id', params.classId)
    .eq('attendance_date', params.attendanceDate)
    .maybeSingle();

  if (!session) {
    const { data: created, error: createErr } = await supabase
      .from('attendance_sessions')
      .insert({
        class_id: params.classId,
        academic_year_id: academicYear.id,
        attendance_date: params.attendanceDate,
        created_by: auth.user.id,
        taken_by: auth.user.id,
        session_status: 'draft',
      })
      .select('id, session_status')
      .single();

    if (createErr || !created) {
      return {
        ok: false,
        message: `Gagal membuat sesi presensi: ${createErr?.message ?? 'Unknown error'}`,
      };
    }
    session = created;
  }

  if (session.session_status === 'finalized') {
    return {
      ok: false,
      message:
        'Sesi presensi sudah berstatus Final dan tidak dapat diubah melalui alur biasa.',
    };
  }

  const recordsToSave = params.records.filter(
    (r) =>
      isValidUuid(r.studentId) &&
      r.status !== null &&
      VALID_STATUSES.includes(r.status)
  );

  const studentIdsToClear = params.records
    .filter((r) => isValidUuid(r.studentId) && r.status === null)
    .map((r) => r.studentId);

  if (studentIdsToClear.length > 0) {
    await supabase
      .from('attendance_records')
      .delete()
      .eq('session_id', session.id)
      .in('student_id', studentIdsToClear);
  }

  if (recordsToSave.length > 0) {
    const upsertPayload = recordsToSave.map((r) => ({
      session_id: session.id,
      class_id: params.classId,
      student_id: r.studentId,
      status: r.status!,
      notes: r.notes.trim() || null,
    }));

    const { error: upsertErr } = await supabase
      .from('attendance_records')
      .upsert(upsertPayload, { onConflict: 'session_id,student_id' });

    if (upsertErr) {
      return {
        ok: false,
        message: `Gagal menyimpan catatan presensi: ${upsertErr.message}`,
      };
    }
  }

  revalidatePath('/absensi');
  revalidatePath('/dashboard');
  revalidatePath('/laporan');
  revalidatePath('/laporan/bulanan');
  revalidatePath('/laporan/semester');
  revalidatePath('/laporan/detail-siswa');

  return {
    ok: true,
    message: `Draft presensi tersimpan (${recordsToSave.length} siswa tercatat).`,
  };
}

export async function finalizeAttendanceSessionAction(params: {
  classId: string;
  attendanceDate: string;
  records: DraftRecordInput[];
}): Promise<AttendanceActionResult> {
  const saveRes = await saveDraftAttendanceAction(params);
  if (!saveRes.ok) {
    return saveRes;
  }

  const supabase = await createClient();
  const { data: session } = await supabase
    .from('attendance_sessions')
    .select('id')
    .eq('class_id', params.classId)
    .eq('attendance_date', params.attendanceDate)
    .single();

  if (!session) {
    return { ok: false, message: 'Sesi presensi tidak ditemukan.' };
  }

  const { error: finalizeErr } = await supabase.rpc(
    'admin_finalize_attendance_session',
    {
      p_session_id: session.id,
    }
  );

  if (finalizeErr) {
    return {
      ok: false,
      message: `Gagal memfinalisasi sesi: ${finalizeErr.message}`,
    };
  }

  revalidatePath('/absensi');
  revalidatePath('/dashboard');
  revalidatePath('/laporan');
  revalidatePath('/laporan/bulanan');
  revalidatePath('/laporan/semester');
  revalidatePath('/laporan/detail-siswa');

  return {
    ok: true,
    message:
      'Sesi presensi berhasil difinalisasi dan dikunci. Perubahan selanjutnya hanya melalui koreksi khusus Administrator.',
  };
}

export async function takeOverSubstituteSessionAction(params: {
  classId: string;
  attendanceDate: string;
  reason: string;
}): Promise<AttendanceActionResult> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    return { ok: false, message: 'Konfigurasi Supabase belum tersedia.' };
  }

  const role = auth.user.profile.role;
  if (role !== 'admin' && role !== 'guru' && role !== 'wali') {
    return {
      ok: false,
      message: 'Role Anda tidak memiliki kewenangan sebagai guru pengganti.',
    };
  }

  if (!isValidUuid(params.classId) || !ISO_DATE_RE.test(params.attendanceDate)) {
    return { ok: false, message: 'Kelas atau tanggal tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message:
        'Alasan pengambilalihan guru pengganti wajib diisi minimal 3 karakter.',
    };
  }

  const academicYear = await findCoveringAcademicYear(params.attendanceDate);
  if (!academicYear) {
    return {
      ok: false,
      message: `Tanggal ${params.attendanceDate} berada di luar tahun pelajaran terdaftar.`,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('take_over_attendance_session', {
    p_class_id: params.classId,
    p_attendance_date: params.attendanceDate,
    p_academic_year_id: academicYear.id,
    p_reason: cleanReason,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal mengambil alih presensi: ${error.message}`,
    };
  }

  revalidatePath('/absensi');
  revalidatePath('/dashboard');

  return {
    ok: true,
    message:
      'Pengambilalihan presensi sebagai guru pengganti berhasil dicatat. Anda sekarang dapat memindai QR / mengisi presensi kelas ini.',
  };
}

export async function correctFinalAttendanceRecordAction(params: {
  recordId: string;
  newStatus: AttendanceStatus;
  newNotes: string;
  reason: string;
}): Promise<AttendanceActionResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return { ok: false, message: adminAuth.message };
  }

  if (!isValidUuid(params.recordId)) {
    return { ok: false, message: 'ID catatan presensi tidak valid.' };
  }

  if (!VALID_STATUSES.includes(params.newStatus)) {
    return { ok: false, message: 'Status presensi baru tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan koreksi wajib diisi minimal 3 karakter.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_correct_attendance_record', {
    p_record_id: params.recordId,
    p_new_status: params.newStatus,
    p_new_notes: params.newNotes.trim() || null,
    p_reason: cleanReason,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal mengoreksi catatan presensi: ${error.message}`,
    };
  }

  revalidateAttendanceRelatedPaths();

  return {
    ok: true,
    message:
      'Koreksi presensi final berhasil disimpan dan tercatat pada audit log.',
  };
}

function revalidateAttendanceRelatedPaths() {
  revalidatePath('/absensi');
  revalidatePath('/absensi/hapus');
  revalidatePath('/dashboard');
  revalidatePath('/laporan');
  revalidatePath('/laporan/bulanan');
  revalidatePath('/laporan/semester');
  revalidatePath('/laporan/detail-siswa');
}

export async function deleteSingleAttendanceRecordAction(params: {
  recordId: string;
  reason: string;
}): Promise<AttendanceActionResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return { ok: false, message: adminAuth.message };
  }

  if (!isValidUuid(params.recordId)) {
    return { ok: false, message: 'ID catatan presensi tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan penghapusan wajib diisi minimal 3 karakter.',
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_delete_single_attendance_record', {
    p_record_id: params.recordId,
    p_reason: cleanReason,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menghapus catatan presensi: ${error.message}`,
    };
  }

  revalidateAttendanceRelatedPaths();

  return {
    ok: true,
    message:
      'Catatan presensi siswa berhasil dihapus (status kembali ke Belum Diabsen) dan tercatat pada audit log.',
  };
}

export interface DeleteScopePreviewResult {
  ok: boolean;
  message?: string;
  recordCount: number;
  sessionCount: number;
}

export async function previewDeleteAttendanceScopeAction(params: {
  startDate: string;
  endDate: string;
  classId?: string | null;
  studentId?: string | null;
}): Promise<DeleteScopePreviewResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return { ok: false, message: adminAuth.message, recordCount: 0, sessionCount: 0 };
  }

  if (!ISO_DATE_RE.test(params.startDate) || !ISO_DATE_RE.test(params.endDate)) {
    return {
      ok: false,
      message: 'Format tanggal mulai / akhir tidak valid.',
      recordCount: 0,
      sessionCount: 0,
    };
  }

  if (params.endDate < params.startDate) {
    return {
      ok: false,
      message: 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.',
      recordCount: 0,
      sessionCount: 0,
    };
  }

  const classId = params.classId?.trim() || null;
  const studentId = params.studentId?.trim() || null;
  if (classId && !isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.', recordCount: 0, sessionCount: 0 };
  }
  if (studentId && !isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.', recordCount: 0, sessionCount: 0 };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    'admin_preview_delete_attendance_scope',
    {
      p_start_date: params.startDate,
      p_end_date: params.endDate,
      p_class_id: classId,
      p_student_id: studentId,
    }
  );

  if (error) {
    return {
      ok: false,
      message: `Gagal memuat pratinjau: ${error.message}`,
      recordCount: 0,
      sessionCount: 0,
    };
  }

  const parsed = (data ?? {}) as {
    record_count?: number;
    session_count?: number;
  };

  return {
    ok: true,
    recordCount: parsed.record_count ?? 0,
    sessionCount: parsed.session_count ?? 0,
  };
}

export async function deleteAttendanceScopeAction(params: {
  startDate: string;
  endDate: string;
  classId?: string | null;
  studentId?: string | null;
  reason: string;
}): Promise<AttendanceActionResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return { ok: false, message: adminAuth.message };
  }

  if (!ISO_DATE_RE.test(params.startDate) || !ISO_DATE_RE.test(params.endDate)) {
    return { ok: false, message: 'Format tanggal mulai / akhir tidak valid.' };
  }

  if (params.endDate < params.startDate) {
    return {
      ok: false,
      message: 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.',
    };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan penghapusan presensi wajib diisi minimal 3 karakter.',
    };
  }

  const classId = params.classId?.trim() || null;
  const studentId = params.studentId?.trim() || null;
  if (classId && !isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.' };
  }
  if (studentId && !isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_delete_attendance_scope', {
    p_start_date: params.startDate,
    p_end_date: params.endDate,
    p_class_id: classId,
    p_student_id: studentId,
    p_reason: cleanReason,
  });

  if (error) {
    return {
      ok: false,
      message: `Gagal menghapus data presensi: ${error.message}`,
    };
  }

  const parsed = (data ?? {}) as {
    deleted_records?: number;
    deleted_sessions?: number;
  };

  revalidateAttendanceRelatedPaths();

  return {
    ok: true,
    message: studentId
      ? `${parsed.deleted_records ?? 0} catatan presensi siswa berhasil dihapus dan tercatat pada audit log.`
      : `${parsed.deleted_records ?? 0} catatan presensi dan ${parsed.deleted_sessions ?? 0} sesi presensi berhasil dihapus serta tercatat pada audit log.`,
  };
}

export async function previewDeleteSubjectAttendanceScopeAction(params: {
  startDate: string;
  endDate: string;
  classId?: string | null;
  studentId?: string | null;
}): Promise<DeleteScopePreviewResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return {
      ok: false,
      message: adminAuth.message,
      recordCount: 0,
      sessionCount: 0,
    };
  }

  if (!ISO_DATE_RE.test(params.startDate) || !ISO_DATE_RE.test(params.endDate)) {
    return {
      ok: false,
      message: 'Format tanggal mulai / akhir tidak valid.',
      recordCount: 0,
      sessionCount: 0,
    };
  }

  const classId = params.classId?.trim() || null;
  const studentId = params.studentId?.trim() || null;
  if (classId && !isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.', recordCount: 0, sessionCount: 0 };
  }
  if (studentId && !isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.', recordCount: 0, sessionCount: 0 };
  }

  const supabase = await createClient();
  let sesQuery = supabase
    .from('subject_attendance_sessions')
    .select('id')
    .gte('attendance_date', params.startDate)
    .lte('attendance_date', params.endDate);
  if (classId) sesQuery = sesQuery.eq('class_id', classId);

  const { data: sesRows, error: sesErr } = await sesQuery;
  if (sesErr) {
    return {
      ok: false,
      message: `Gagal memuat pratinjau presensi mapel: ${sesErr.message}`,
      recordCount: 0,
      sessionCount: 0,
    };
  }

  const sesIds = (sesRows ?? []).map((s) => s.id);
  if (sesIds.length === 0) {
    return { ok: true, recordCount: 0, sessionCount: 0 };
  }

  let recQuery = supabase
    .from('subject_attendance_records')
    .select('id', { count: 'exact', head: true })
    .in('session_id', sesIds);
  if (studentId) recQuery = recQuery.eq('student_id', studentId);

  const { count: recCount, error: recErr } = await recQuery;
  if (recErr) {
    return {
      ok: false,
      message: `Gagal menghitung catatan presensi mapel: ${recErr.message}`,
      recordCount: 0,
      sessionCount: 0,
    };
  }

  return {
    ok: true,
    recordCount: recCount ?? 0,
    sessionCount: studentId ? 0 : sesIds.length,
  };
}

export async function deleteSubjectAttendanceScopeAction(params: {
  startDate: string;
  endDate: string;
  classId?: string | null;
  studentId?: string | null;
  reason: string;
}): Promise<AttendanceActionResult> {
  const adminAuth = await verifyServerAdmin();
  if (!adminAuth.ok) {
    return { ok: false, message: adminAuth.message };
  }

  if (!ISO_DATE_RE.test(params.startDate) || !ISO_DATE_RE.test(params.endDate)) {
    return { ok: false, message: 'Format tanggal mulai / akhir tidak valid.' };
  }

  if (params.endDate < params.startDate) {
    return { ok: false, message: 'Tanggal akhir tidak valid.' };
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      message: 'Alasan penghapusan wajib diisi minimal 3 karakter.',
    };
  }

  const classId = params.classId?.trim() || null;
  const studentId = params.studentId?.trim() || null;
  if (classId && !isValidUuid(classId)) {
    return { ok: false, message: 'ID kelas tidak valid.' };
  }
  if (studentId && !isValidUuid(studentId)) {
    return { ok: false, message: 'ID siswa tidak valid.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    'admin_delete_subject_attendance_scope',
    {
      p_start_date: params.startDate,
      p_end_date: params.endDate,
      p_class_id: classId,
      p_subject_id: null,
      p_student_id: studentId,
      p_reason: cleanReason,
    }
  );

  if (error) {
    return {
      ok: false,
      message: `Gagal menghapus presensi mapel: ${error.message}`,
    };
  }

  const parsed = (data ?? {}) as {
    deleted_records?: number;
    deleted_sessions?: number;
  };

  revalidateAttendanceRelatedPaths();
  revalidatePath('/laporan/mapel');
  revalidatePath('/laporan/harian-sekolah');

  return {
    ok: true,
    message: studentId
      ? `${parsed.deleted_records ?? 0} catatan presensi mata pelajaran siswa berhasil dihapus beserta audit log.`
      : `${parsed.deleted_records ?? 0} catatan dan ${parsed.deleted_sessions ?? 0} sesi presensi mata pelajaran berhasil dihapus beserta audit log.`,
  };
}
