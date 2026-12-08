#!/usr/bin/env node
/**
 * Script Verifikasi Kebijakan RLS, Trigger, dan Hak Akses Lintas Role SIPAS
 *
 * Penggunaan:
 *   npm run verify:rls
 *   npm run verify:rls -- --with-finalize   (khusus DB staging/uji; menguji finalisasi & koreksi)
 *
 * Mode default menguji seluruh aturan akses lintas role (anon, admin, guru, wali, kepala, nonaktif)
 * pada sesi draft lalu membersihkan 100% data uji sementara di blok finally.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  loadEnvLocal();
  const withFinalize = process.argv.includes('--with-finalize');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !anonKey || !serviceRoleKey) {
    console.error(
      'ERROR: Pastikan NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, dan SUPABASE_SERVICE_ROLE_KEY sudah diisi di .env.local sebelum menjalankan verifikasi RLS.'
    );
    process.exit(1);
  }

  const adminSdk = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const runId = crypto.randomBytes(4).toString('hex');
  const testPassword = `TestSipas!${runId}Aa1`;
  const createdUserIds = [];
  let createdStudentId = null;
  let createdSessionId = null;
  let sessionFinalized = false;
  let assignedClass7A = null;
  let assignedClass7B = null;
  let originalHomeroom7A = null;
  let guruUserId = null;

  async function createRoleUser(role, isActive, label) {
    const email = `rls-${label}-${runId}@example.local`;
    const { data, error } = await adminSdk.auth.admin.createUser({
      email,
      password: testPassword,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new Error(`Gagal membuat user uji ${label}: ${error?.message}`);
    }
    createdUserIds.push(data.user.id);

    const { error: pErr } = await adminSdk.from('profiles').insert({
      id: data.user.id,
      full_name: `Uji ${label}`,
      role,
      is_active: isActive,
    });
    if (pErr) {
      throw new Error(`Gagal membuat profil uji ${label}: ${pErr.message}`);
    }

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: signInErr } = await client.auth.signInWithPassword({
      email,
      password: testPassword,
    });
    if (signInErr) {
      throw new Error(`Gagal login user uji ${label}: ${signInErr.message}`);
    }
    return { userId: data.user.id, client };
  }

  try {
    console.log('1. Memeriksa data awal kelas & tahun pelajaran...');
    const { data: classes, error: clsErr } = await adminSdk
      .from('classes')
      .select('id, class_name, homeroom_teacher_id')
      .in('class_name', ['7A', '7B']);
    if (clsErr) throw clsErr;

    assignedClass7A = classes.find((c) => c.class_name === '7A');
    assignedClass7B = classes.find((c) => c.class_name === '7B');
    assert(assignedClass7A && assignedClass7B, 'Kelas 7A dan 7B wajib ada.');
    originalHomeroom7A = assignedClass7A.homeroom_teacher_id;

    const { data: activeYear } = await adminSdk
      .from('academic_years')
      .select('id, start_date, end_date')
      .eq('is_active', true)
      .single();
    assert(activeYear, 'Tahun pelajaran aktif wajib tersedia.');

    console.log('2. Membuat akun uji untuk setiap role...');
    const adminUser = await createRoleUser('admin', true, 'admin');
    const guruUser = await createRoleUser('guru', true, 'guru');
    guruUserId = guruUser.userId;
    const waliUser = await createRoleUser('wali', true, 'wali');
    const kepalaUser = await createRoleUser('kepala', true, 'kepala');
    const inactiveUser = await createRoleUser('guru', false, 'inactive');
    const anonClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    await adminSdk.from('class_teachers').insert({
      teacher_id: guruUser.userId,
      class_id: assignedClass7A.id,
    });
    await adminSdk
      .from('classes')
      .update({ homeroom_teacher_id: waliUser.userId })
      .eq('id', assignedClass7A.id);

    console.log('3. Menguji akses anon & akun nonaktif (harus ditolak)...');
    const anonClasses = await anonClient.from('classes').select('id');
    assert(
      Boolean(anonClasses.error) || (anonClasses.data?.length ?? 0) === 0,
      'Pengguna anon tidak boleh membaca classes.'
    );

    const inactiveClasses = await inactiveUser.client
      .from('classes')
      .select('id');
    assert(
      (inactiveClasses.data?.length ?? 0) === 0,
      'Akun nonaktif tidak boleh membaca classes.'
    );

    console.log('4. Menguji admin menulis siswa & penolakan role non-admin...');
    const nisTest = `999${runId}`;
    const { data: student, error: stErr } = await adminUser.client
      .from('students')
      .insert({
        nis: nisTest,
        full_name: `Siswa Uji ${runId}`,
        gender: 'L',
        class_id: assignedClass7A.id,
        is_active: true,
      })
      .select('id')
      .single();
    assert(!stErr && student, `Admin harus bisa tambah siswa: ${stErr?.message}`);
    createdStudentId = student.id;

    const guruInsertStudent = await guruUser.client.from('students').insert({
      nis: `888${runId}`,
      full_name: 'Siswa Illegal',
      class_id: assignedClass7A.id,
    });
    assert(Boolean(guruInsertStudent.error), 'Guru wajib ditolak saat insert siswa.');

    const selfEscalate = await guruUser.client
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', guruUser.userId);
    assert(
      Boolean(selfEscalate.error) || (selfEscalate.data?.length ?? 0) === 0,
      'Guru wajib ditolak saat mencoba mengubah role sendiri.'
    );

    console.log('5. Menguji sesi draft & validasi kelas siswa...');
    // Cari tanggal uji yang belum memiliki sesi pada 7A
    const testDate = activeYear.end_date;
    const { data: session, error: sesErr } = await adminUser.client
      .from('attendance_sessions')
      .insert({
        class_id: assignedClass7A.id,
        academic_year_id: activeYear.id,
        attendance_date: testDate,
        created_by: adminUser.userId,
        session_status: 'draft',
      })
      .select('id')
      .single();
    assert(!sesErr && session, `Admin harus bisa membuat sesi draft: ${sesErr?.message}`);
    createdSessionId = session.id;

    const wrongClassRecord = await adminUser.client
      .from('attendance_records')
      .insert({
        session_id: createdSessionId,
        class_id: assignedClass7B.id,
        student_id: createdStudentId,
        status: 'H',
      });
    assert(
      Boolean(wrongClassRecord.error),
      'Catatan presensi dengan class_id tidak cocok wajib ditolak.'
    );

    const { data: active7AStudents } = await adminSdk
      .from('students')
      .select('id')
      .eq('class_id', assignedClass7A.id)
      .eq('is_active', true);

    const draftRows = active7AStudents.map((s) => ({
      session_id: createdSessionId,
      class_id: assignedClass7A.id,
      student_id: s.id,
      status: 'H',
    }));
    const { data: insertedRecords, error: recErr } = await adminUser.client
      .from('attendance_records')
      .insert(draftRows)
      .select('id, student_id');
    assert(
      !recErr && insertedRecords?.length === draftRows.length,
      `Insert draft presensi gagal: ${recErr?.message}`
    );

    const testRecord = insertedRecords.find((r) => r.student_id === createdStudentId);
    assert(testRecord, 'Record siswa uji harus ditemukan.');

    console.log('6. Menguji cakupan baca Guru, Wali Kelas, dan Kepala Madrasah...');
    const guruVisibleClasses = await guruUser.client.from('classes').select('class_name');
    assert(
      guruVisibleClasses.data?.length === 1 &&
        guruVisibleClasses.data[0].class_name === '7A',
      'Guru hanya boleh melihat kelas 7A yang ditugaskan.'
    );

    const waliVisibleClasses = await waliUser.client.from('classes').select('class_name');
    assert(
      waliVisibleClasses.data?.length === 1 &&
        waliVisibleClasses.data[0].class_name === '7A',
      'Wali kelas hanya boleh melihat kelas 7A perwaliannya.'
    );

    const kepalaVisibleClasses = await kepalaUser.client.from('classes').select('id');
    assert(
      (kepalaVisibleClasses.data?.length ?? 0) >= 6,
      'Kepala madrasah harus dapat melihat seluruh kelas.'
    );

    const kepalaWriteAttempt = await kepalaUser.client
      .from('attendance_records')
      .update({ status: 'A' })
      .eq('id', testRecord.id);
    assert(
      Boolean(kepalaWriteAttempt.error) || (kepalaWriteAttempt.data?.length ?? 0) === 0,
      'Kepala madrasah wajib ditolak saat update presensi.'
    );

    if (withFinalize) {
      console.log('7. Menguji finalisasi & koreksi beralasan (--with-finalize)...');
      const { data: finalizedSession, error: finErr } = await adminUser.client.rpc(
        'admin_finalize_attendance_session',
        { p_session_id: createdSessionId }
      );
      assert(
        !finErr && finalizedSession?.session_status === 'finalized',
        `Finalisasi gagal: ${finErr?.message}`
      );
      sessionFinalized = true;

      const normalUpdateAfterFinal = await adminUser.client
        .from('attendance_records')
        .update({ status: 'S' })
        .eq('id', testRecord.id);
      assert(
        Boolean(normalUpdateAfterFinal.error),
        'Update biasa pada sesi final wajib ditolak.'
      );

      const badCorrection = await adminUser.client.rpc(
        'admin_correct_attendance_record',
        {
          p_record_id: testRecord.id,
          p_new_status: 'S',
          p_new_notes: 'Surat dokter menyusul',
          p_reason: '',
        }
      );
      assert(Boolean(badCorrection.error), 'Koreksi tanpa alasan wajib ditolak.');

      const { data: corrected, error: corrErr } = await adminUser.client.rpc(
        'admin_correct_attendance_record',
        {
          p_record_id: testRecord.id,
          p_new_status: 'S',
          p_new_notes: 'Surat keterangan dokter diterima',
          p_reason: 'Ralat status berdasarkan surat izin sakit orang tua',
        }
      );
      assert(!corrErr && corrected?.status === 'S', `Koreksi resmi gagal: ${corrErr?.message}`);

      const { data: logs } = await kepalaUser.client
        .from('attendance_logs')
        .select('action, reason')
        .eq('session_id', createdSessionId);
      const actions = new Set((logs ?? []).map((l) => l.action));
      assert(
        actions.has('INSERT') && actions.has('FINALIZE') && actions.has('CORRECTION'),
        'Audit log wajib mencatat INSERT, FINALIZE, dan CORRECTION.'
      );
    } else {
      console.log(
        '7. Mode default: menguji audit log draft (gunakan --with-finalize pada DB staging untuk menguji finalisasi permanen, atau jalankan blok transaksi di supabase/tests/rls_verification.sql).'
      );
      const { data: logs } = await kepalaUser.client
        .from('attendance_logs')
        .select('action')
        .eq('session_id', createdSessionId);
      assert(
        (logs ?? []).some((l) => l.action === 'INSERT'),
        'Audit log wajib mencatat INSERT pada sesi draft.'
      );
    }

    console.log('SEMUA UJI KEAMANAN RLS & ATURAN PRESENSI LULUS!');
  } finally {
    console.log('Membersihkan data uji sementara...');
    if (assignedClass7A) {
      await adminSdk
        .from('classes')
        .update({ homeroom_teacher_id: originalHomeroom7A })
        .eq('id', assignedClass7A.id);
    }
    if (guruUserId) {
      await adminSdk.from('class_teachers').delete().eq('teacher_id', guruUserId);
    }
    if (createdSessionId && !sessionFinalized) {
      await adminSdk
        .from('attendance_records')
        .delete()
        .eq('session_id', createdSessionId);
      await adminSdk
        .from('attendance_sessions')
        .delete()
        .eq('id', createdSessionId);
    }
    if (createdStudentId && !sessionFinalized) {
      await adminSdk.from('students').delete().eq('id', createdStudentId);
    }
    for (const uid of createdUserIds) {
      await adminSdk.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
