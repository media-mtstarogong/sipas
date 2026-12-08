import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { hashQrToken } from '@/lib/auth/qr-crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validations/master';
import type { Profile } from '@/types/database';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface ScanPayload {
  token?: string;
  classId?: string;
  attendanceDate?: string;
}

export async function POST(request: Request) {
  const { isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return NextResponse.json(
      { error: 'Konfigurasi Supabase belum tersedia.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Sesi login tidak valid. Silakan masuk kembali.' },
      { status: 401 }
    );
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active')
    .eq('id', user.id)
    .single<Pick<Profile, 'id' | 'full_name' | 'role' | 'is_active'>>();

  if (!profile || !profile.is_active) {
    return NextResponse.json(
      { error: 'Akun Anda berstatus nonaktif.' },
      { status: 403 }
    );
  }

  let body: ScanPayload;
  try {
    body = (await request.json()) as ScanPayload;
  } catch {
    return NextResponse.json(
      { error: 'Format permintaan JSON tidak valid.' },
      { status: 400 }
    );
  }

  const rawToken = String(body.token ?? '').trim();
  const classId = String(body.classId ?? '').trim();
  const attendanceDate = String(body.attendanceDate ?? '').trim();

  if (!rawToken) {
    return NextResponse.json(
      { error: 'Token QR Code tidak boleh kosong.' },
      { status: 400 }
    );
  }

  if (!isValidUuid(classId) || !ISO_DATE_RE.test(attendanceDate)) {
    return NextResponse.json(
      { error: 'Kelas atau tanggal presensi tidak valid.' },
      { status: 400 }
    );
  }

  // Periksa kewenangan menulis presensi untuk kelas & tanggal ini
  let isAuthorizedWriter = profile.role === 'admin';
  if (!isAuthorizedWriter) {
    const [{ data: teacherLink }, { data: subSession }] = await Promise.all([
      supabase
        .from('class_teachers')
        .select('id')
        .eq('class_id', classId)
        .eq('teacher_id', user.id)
        .maybeSingle(),
      supabase
        .from('attendance_sessions')
        .select('id, is_substitute, taken_by, session_status')
        .eq('class_id', classId)
        .eq('attendance_date', attendanceDate)
        .maybeSingle(),
    ]);

    if (
      teacherLink ||
      (subSession &&
        subSession.is_substitute &&
        subSession.taken_by === user.id &&
        subSession.session_status === 'draft')
    ) {
      isAuthorizedWriter = true;
    }
  }

  if (!isAuthorizedWriter) {
    return NextResponse.json(
      {
        error:
          'Anda tidak memiliki tugas presensi jam pertama di kelas ini. Gunakan fitur Guru Pengganti jika mengambil alih.',
      },
      { status: 403 }
    );
  }

  // Validasi token QR menggunakan hash SHA-256 di server
  const tokenHash = hashQrToken(rawToken);
  const adminSdk = createAdminClient();

  const { data: tokenRow, error: tokErr } = await adminSdk
    .from('student_qr_tokens')
    .select(
      'id, student_id, is_active, revoked_at, students!inner(id, nis, full_name, class_id, is_active, classes(class_name))'
    )
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (tokErr) {
    return NextResponse.json(
      { error: 'Gagal memvalidasi token QR Code di server.' },
      { status: 500 }
    );
  }

  if (!tokenRow || !tokenRow.is_active || tokenRow.revoked_at) {
    return NextResponse.json(
      { error: 'QR Code tidak dikenali atau sudah dicabut oleh Admin.' },
      { status: 404 }
    );
  }

  const studentObj = Array.isArray(tokenRow.students)
    ? tokenRow.students[0]
    : tokenRow.students;

  if (!studentObj || !studentObj.is_active) {
    return NextResponse.json(
      { error: 'Siswa pemilik QR Code berstatus nonaktif.' },
      { status: 400 }
    );
  }

  if (studentObj.class_id !== classId) {
    const clsObj = Array.isArray(studentObj.classes)
      ? studentObj.classes[0]
      : studentObj.classes;
    const otherClassName = clsObj?.class_name ?? 'kelas lain';
    return NextResponse.json(
      {
        error: `QR Code milik ${studentObj.full_name} (${otherClassName}), tidak sesuai dengan kelas yang sedang diabsen.`,
      },
      { status: 400 }
    );
  }

  // Cari tahun pelajaran yang mencakup tanggal presensi
  const { data: academicYear } = await supabase
    .from('academic_years')
    .select('id')
    .lte('start_date', attendanceDate)
    .gte('end_date', attendanceDate)
    .order('is_active', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!academicYear) {
    return NextResponse.json(
      {
        error: `Tanggal ${attendanceDate} tidak termasuk dalam tahun pelajaran terdaftar.`,
      },
      { status: 400 }
    );
  }

  // Ambil atau buat satu sesi presensi draft untuk (classId, attendanceDate)
  let { data: session } = await supabase
    .from('attendance_sessions')
    .select('id, session_status')
    .eq('class_id', classId)
    .eq('attendance_date', attendanceDate)
    .maybeSingle();

  if (!session) {
    const { data: createdSession, error: sesErr } = await supabase
      .from('attendance_sessions')
      .insert({
        class_id: classId,
        academic_year_id: academicYear.id,
        attendance_date: attendanceDate,
        created_by: user.id,
        taken_by: user.id,
        session_status: 'draft',
      })
      .select('id, session_status')
      .single();

    if (sesErr || !createdSession) {
      return NextResponse.json(
        { error: `Gagal membuat sesi presensi: ${sesErr?.message}` },
        { status: 500 }
      );
    }
    session = createdSession;
  }

  if (session.session_status === 'finalized') {
    return NextResponse.json(
      { error: 'Sesi presensi sudah berstatus Final dan terkunci.' },
      { status: 400 }
    );
  }

  // Cegah pencatatan ganda pada pemindaian ulang
  const { data: existingRecord } = await supabase
    .from('attendance_records')
    .select('id, status, notes')
    .eq('session_id', session.id)
    .eq('student_id', studentObj.id)
    .maybeSingle();

  if (existingRecord) {
    return NextResponse.json({
      ok: true,
      alreadyRecorded: true,
      student: {
        id: studentObj.id,
        nis: studentObj.nis,
        full_name: studentObj.full_name,
      },
      status: existingRecord.status,
      notes: existingRecord.notes ?? '',
      message: `${studentObj.full_name} sudah tercatat sebelumnya dengan status ${existingRecord.status}.`,
    });
  }

  const { error: insertErr } = await supabase
    .from('attendance_records')
    .insert({
      session_id: session.id,
      class_id: classId,
      student_id: studentObj.id,
      status: 'H',
      notes: null,
    });

  if (insertErr) {
    return NextResponse.json(
      { error: `Gagal mencatat presensi: ${insertErr.message}` },
      { status: 500 }
    );
  }

  revalidatePath('/absensi');
  revalidatePath('/dashboard');

  return NextResponse.json({
    ok: true,
    alreadyRecorded: false,
    student: {
      id: studentObj.id,
      nis: studentObj.nis,
      full_name: studentObj.full_name,
    },
    status: 'H',
    notes: '',
    message: `${studentObj.full_name} (NIS ${studentObj.nis}) tercatat Hadir (H).`,
  });
}
