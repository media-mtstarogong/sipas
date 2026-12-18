#!/usr/bin/env node
/**
 * Script Verifikasi Non-Destruktif Fitur Fase 2 SIPAS:
 *   1. Cek tabel & enum migrasi 0010 + 0011 tersedia di Supabase
 *   2. Uji jadwal pelajaran: 1 guru mengampu >1 mapel dan mengajar di seluruh kelas (7A-9B)
 *   3. Uji hak akses RLS & RPC Presensi Per Mapel (Guru, Pengganti, Wali Read-Only, Kepala Read-Only)
 *   4. Uji Monitoring Guru oleh Guru Piket (Hadir/Terlambat/Digantikan/Dibatalkan) + Koreksi + Audit Log
 *   5. Uji Admin Delete Scope (membersihkan 100% data uji sementara di blok finally)
 *
 * Penggunaan:
 *   node scripts/verify-phase2.mjs
 */

import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

dns.setDefaultResultOrder('ipv4first');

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

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !anonKey || !serviceRoleKey) {
    console.error(
      'ERROR: Pastikan .env.local berisi NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, dan SUPABASE_SERVICE_ROLE_KEY.'
    );
    process.exit(1);
  }

  const adminSdk = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Cek tabel Migrasi 0011 sudah tersedia di Supabase
  console.log('1. Memeriksa tabel Fase 2 (Migrasi 0010 & 0011) di Supabase...');
  const requiredTables = [
    'subjects',
    'piket_assignments',
    'lesson_schedules',
    'subject_attendance_sessions',
    'subject_attendance_records',
    'subject_attendance_logs',
    'teacher_monitoring_records',
    'teacher_monitoring_logs',
  ];
  for (const tbl of requiredTables) {
    const res = await adminSdk.from(tbl).select('id', { count: 'exact', head: true });
    if (res.error) {
      console.error(
        `\n[BELUM DIJALANKAN] Tabel "${tbl}" belum tersedia di Supabase (${res.error.message}).`
      );
      console.error(
        'Silakan jalankan terlebih dahulu di Supabase SQL Editor:\n' +
          '  1. supabase/migrations/202612160010_add_piket_role_enum.sql\n' +
          '  2. supabase/migrations/202612160011_sipas_subject_attendance_and_teacher_monitoring.sql'
      );
      process.exit(2);
    }
  }

  const runId = crypto.randomBytes(4).toString('hex');
  const testPassword = `TestSipas!${runId}Aa1`;
  const createdUserIds = [];
  const createdSubjectIds = [];
  const createdScheduleIds = [];
  const createdStudentIds = [];
  let testClass7A = null;
  let originalHomeroom7A = null;

  async function createAndSignIn(emailSuffix, fullName, role) {
    const email = `phase2-${runId}-${emailSuffix}@sipas.test`;
    const { data, error } = await adminSdk.auth.admin.createUser({
      email,
      password: testPassword,
      email_confirm: true,
    });
    assert(!error && data.user, `Gagal create user ${role}: ${error?.message}`);
    createdUserIds.push(data.user.id);

    const { error: profErr } = await adminSdk.from('profiles').insert({
      id: data.user.id,
      full_name: fullName,
      role,
      is_active: true,
    });
    assert(!profErr, `Gagal insert profile ${role}: ${profErr?.message}`);

    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: signErr } = await client.auth.signInWithPassword({
      email,
      password: testPassword,
    });
    assert(!signErr, `Gagal login ${role}: ${signErr?.message}`);
    return { id: data.user.id, client };
  }

  try {
    console.log('2. Menyiapkan data master referensi (Kelas & Tahun Pelajaran)...');
    const [{ data: classes }, { data: activeYear }] = await Promise.all([
      adminSdk.from('classes').select('id, class_name, homeroom_teacher_id').order('class_name'),
      adminSdk
        .from('academic_years')
        .select('id, start_date, end_date')
        .eq('is_active', true)
        .single(),
    ]);
    assert((classes?.length ?? 0) >= 6, 'Harus ada minimal 6 kelas (7A-9B).');
    assert(activeYear, 'Harus ada 1 tahun pelajaran aktif.');

    testClass7A = classes.find((c) => c.class_name === '7A') ?? classes[0];
    originalHomeroom7A = testClass7A.homeroom_teacher_id;

    // Pilih tanggal Senin di dalam tahun pelajaran aktif (agar sesuai hari_of_week = 1)
    let testDate = activeYear.start_date;
    for (let i = 0; i < 14; i += 1) {
      const dt = new Date(`${testDate}T12:00:00Z`);
      if (dt.getUTCDay() === 1) break;
      dt.setUTCDate(dt.getUTCDate() + 1);
      testDate = dt.toISOString().slice(0, 10);
    }

    console.log('3. Membuat akun uji (Admin, Guru Multi-Mapel/Kelas, Piket, Pengganti, Wali, Kepala)...');
    const adminUser = await createAndSignIn('admin', 'Admin Uji Fase2', 'admin');
    const guruUser = await createAndSignIn('guru', 'Guru Multi Uji', 'guru');
    const piketUser = await createAndSignIn('piket', 'Guru Piket Uji', 'piket');
    const subTeacherUser = await createAndSignIn('sub', 'Guru Pengganti Uji', 'guru');
    const waliUser = await createAndSignIn('wali', 'Wali Kelas 7A Uji', 'wali');
    const kepalaUser = await createAndSignIn('kepala', 'Kepala Uji Fase2', 'kepala');

    // Tetapkan wali kelas 7A sementara ke waliUser
    await adminSdk
      .from('classes')
      .update({ homeroom_teacher_id: waliUser.id })
      .eq('id', testClass7A.id);

    // Tetapkan piketUser bertugas hari Senin (day_of_week = 1)
    const { error: piketAssignErr } = await adminUser.client
      .from('piket_assignments')
      .insert({
        teacher_id: piketUser.id,
        day_of_week: 1,
        is_active: true,
        created_by: adminUser.id,
      });
    assert(!piketAssignErr, `Gagal assign piket: ${piketAssignErr?.message}`);

    console.log('4. Menguji pembuatan 2 mata pelajaran & 1 guru mengajar seluruh kelas...');
    const { data: createdSubs, error: subErr } = await adminUser.client
      .from('subjects')
      .insert([
        { subject_code: `UJI1_${runId.slice(0, 4)}`, subject_name: `Mapel Uji 1 ${runId}` },
        { subject_code: `UJI2_${runId.slice(0, 4)}`, subject_name: `Mapel Uji 2 ${runId}` },
      ])
      .select('id');
    assert(!subErr && createdSubs?.length === 2, `Gagal buat mapel: ${subErr?.message}`);
    createdSubs.forEach((s) => createdSubjectIds.push(s.id));

    // Satu guru mengajar Mapel 1 di SELURUH kelas dengan jam berurutan (tanpa bentrok) + Mapel 2 di 7A
    const minToHHMM = (min) =>
      `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
    const schedulePayloads = [
      ...classes.map((c, idx) => {
        const slotStart = 15 * 60 + idx * 15;
        return {
          academic_year_id: activeYear.id,
          class_id: c.id,
          subject_id: createdSubjectIds[0],
          teacher_id: guruUser.id,
          day_of_week: 1,
          period_number: 11 + idx,
          start_time: minToHHMM(slotStart),
          end_time: minToHHMM(slotStart + 15),
          is_active: true,
        };
      }),
      {
        academic_year_id: activeYear.id,
        class_id: testClass7A.id,
        subject_id: createdSubjectIds[1],
        teacher_id: guruUser.id,
        day_of_week: 1,
        period_number: 11 + classes.length,
        start_time: minToHHMM(15 * 60 + classes.length * 15),
        end_time: minToHHMM(15 * 60 + (classes.length + 1) * 15),
        is_active: true,
      },
    ];

    const { data: createdScheds, error: schErr } = await adminUser.client
      .from('lesson_schedules')
      .insert(schedulePayloads)
      .select('id, class_id, period_number, start_time, end_time');
    assert(!schErr && createdScheds?.length === classes.length + 1, `Gagal insert jadwal multi-kelas/mapel: ${schErr?.message}`);
    createdScheds.forEach((s) => createdScheduleIds.push(s.id));

    const sched7AJp11 = createdScheds.find(
      (s) => s.class_id === testClass7A.id && s.period_number === 11
    );
    const sched7AJp12 = createdScheds.find(
      (s) => s.class_id === testClass7A.id && s.period_number === 11 + classes.length
    );

    // Jika migrasi 0013 (schedule_settings & anti-bentrok) sudah dijalankan, uji trigger anti-bentrok kelas & guru
    const { error: settingsProbeErr } = await guruUser.client
      .from('schedule_settings')
      .select('jp_duration_minutes, school_start_time')
      .limit(1);
    if (!settingsProbeErr) {
      const altClass = classes.find((c) => c.id !== testClass7A.id) ?? testClass7A;
      const teacherOverlapAttempt = await adminUser.client
        .from('lesson_schedules')
        .insert({
          academic_year_id: activeYear.id,
          class_id: altClass.id,
          subject_id: createdSubjectIds[1],
          teacher_id: guruUser.id,
          day_of_week: 1,
          period_number: 20,
          jp_count: 1,
          start_time: String(sched7AJp11.start_time).slice(0, 5),
          end_time: String(sched7AJp11.end_time).slice(0, 5),
          is_active: true,
        });
      assert(
        Boolean(teacherOverlapAttempt.error),
        'Trigger anti-bentrok wajib menolak 1 guru mengajar 2 kelas pada jam yang sama.'
      );

      const classOverlapAttempt = await adminUser.client
        .from('lesson_schedules')
        .insert({
          academic_year_id: activeYear.id,
          class_id: testClass7A.id,
          subject_id: createdSubjectIds[1],
          teacher_id: subTeacherUser.id,
          day_of_week: 1,
          period_number: 21,
          jp_count: 1,
          start_time: String(sched7AJp11.start_time).slice(0, 5),
          end_time: String(sched7AJp11.end_time).slice(0, 5),
          is_active: true,
        });
      assert(
        Boolean(classOverlapAttempt.error),
        'Trigger anti-bentrok wajib menolak 2 jadwal bentrok pada kelas yang sama.'
      );
    }

    // Siswa uji sementara di kelas 7A
    const { data: testStudent, error: stErr } = await adminUser.client
      .from('students')
      .insert({
        nis: `UJI-F2-${runId}`,
        full_name: `Siswa Uji Fase 2 ${runId}`,
        gender: 'L',
        class_id: testClass7A.id,
        is_active: true,
      })
      .select('id')
      .single();
    assert(!stErr && testStudent, `Gagal buat siswa uji: ${stErr?.message}`);
    createdStudentIds.push(testStudent.id);

    console.log('5. Menguji Monitoring Guru oleh Guru Piket, pengganti, koreksi & audit log...');
    // Guru biasa (bukan piket) harus ditolak saat mencoba mencatat monitoring
    const nonPiketAttempt = await guruUser.client.rpc('record_teacher_monitoring', {
      p_schedule_id: sched7AJp11.id,
      p_monitoring_date: testDate,
      p_status: 'hadir',
      p_substitute_teacher_id: null,
      p_notes: 'Coba isi sendiri',
      p_reason: null,
    });
    assert(Boolean(nonPiketAttempt.error), 'Guru biasa wajib ditolak mengisi monitoring piket.');

    // Piket mencatat JP 11 = 'digantikan' oleh subTeacherUser
    const { data: mon1, error: mon1Err } = await piketUser.client.rpc(
      'record_teacher_monitoring',
      {
        p_schedule_id: sched7AJp11.id,
        p_monitoring_date: testDate,
        p_status: 'digantikan',
        p_substitute_teacher_id: subTeacherUser.id,
        p_notes: 'Guru izin rapat, digantikan',
        p_reason: null,
      }
    );
    assert(!mon1Err && mon1?.status === 'digantikan', `Piket catat digantikan gagal: ${mon1Err?.message}`);

    // Piket koreksi tanpa alasan harus ditolak
    const badMonCorr = await piketUser.client.rpc('record_teacher_monitoring', {
      p_schedule_id: sched7AJp11.id,
      p_monitoring_date: testDate,
      p_status: 'hadir',
      p_substitute_teacher_id: null,
      p_notes: '',
      p_reason: '',
    });
    assert(Boolean(badMonCorr.error), 'Koreksi monitoring tanpa alasan wajib ditolak.');

    // Koreksi valid pada JP 12 menjadi terlambat lalu balik cek log
    const { error: mon2Err } = await piketUser.client.rpc('record_teacher_monitoring', {
      p_schedule_id: sched7AJp12.id,
      p_monitoring_date: testDate,
      p_status: 'terlambat',
      p_substitute_teacher_id: null,
      p_notes: 'Masuk telat 10 menit',
      p_reason: null,
    });
    assert(!mon2Err, `Piket catat terlambat gagal: ${mon2Err?.message}`);

    const { error: mon2CorrErr } = await piketUser.client.rpc('record_teacher_monitoring', {
      p_schedule_id: sched7AJp12.id,
      p_monitoring_date: testDate,
      p_status: 'hadir',
      p_substitute_teacher_id: null,
      p_notes: 'Ternyata hadir tepat waktu',
      p_reason: 'Ralat pencatatan awal guru piket',
    });
    assert(!mon2CorrErr, `Koreksi valid monitoring gagal: ${mon2CorrErr?.message}`);

    const { data: monLogs } = await kepalaUser.client
      .from('teacher_monitoring_logs')
      .select('action')
      .eq('schedule_id', sched7AJp12.id);
    const monActions = new Set((monLogs ?? []).map((l) => l.action));
    assert(
      monActions.has('INSERT') && monActions.has('CORRECTION'),
      'Audit log monitoring guru wajib mencatat INSERT dan CORRECTION.'
    );

    console.log('6. Menguji Presensi Per Mapel oleh Guru Pengampu & Guru Pengganti + Read-Only Wali/Kepala...');
    // Guru pengampu normal membuka sesi JP 12 (termasuk .select('id') -> uji INSERT ... RETURNING)
    const { data: guruSes, error: guruSesErr } = await guruUser.client
      .from('subject_attendance_sessions')
      .insert({
        schedule_id: sched7AJp12.id,
        academic_year_id: activeYear.id,
        class_id: testClass7A.id,
        subject_id: createdSubjectIds[1],
        scheduled_teacher_id: guruUser.id,
        attendance_date: testDate,
        period_number: sched7AJp12.period_number,
        start_time: sched7AJp12.start_time,
        end_time: sched7AJp12.end_time,
        created_by: guruUser.id,
        taken_by: guruUser.id,
        is_substitute: false,
        session_status: 'draft',
      })
      .select('id')
      .single();
    assert(!guruSesErr && guruSes, `Guru pengampu wajib boleh membuka sesi mapel JP 12: ${guruSesErr?.message}`);

    // Guru pengganti (ditunjuk piket di JP 11) boleh membuka sesi JP 11
    const { data: subSes, error: subSesErr } = await subTeacherUser.client
      .from('subject_attendance_sessions')
      .insert({
        schedule_id: sched7AJp11.id,
        academic_year_id: activeYear.id,
        class_id: testClass7A.id,
        subject_id: createdSubjectIds[0],
        scheduled_teacher_id: guruUser.id,
        attendance_date: testDate,
        period_number: sched7AJp11.period_number,
        start_time: sched7AJp11.start_time,
        end_time: sched7AJp11.end_time,
        created_by: subTeacherUser.id,
        taken_by: subTeacherUser.id,
        is_substitute: true,
        substitute_reason: 'Ditunjuk Guru Piket pada pemeriksaan',
        session_status: 'draft',
      })
      .select('id')
      .single();
    assert(!subSesErr && subSes, `Guru pengganti wajib boleh membuka sesi mapel JP 11: ${subSesErr?.message}`);

    const { error: recInsErr } = await subTeacherUser.client
      .from('subject_attendance_records')
      .insert({
        session_id: subSes.id,
        class_id: testClass7A.id,
        student_id: testStudent.id,
        status: 'H',
      });
    assert(!recInsErr, `Guru pengganti wajib boleh mengisi catatan siswa: ${recInsErr?.message}`);

    // Wali Kelas murni wajib ditolak saat mencoba mengubah catatan presensi mapel
    const waliWriteAttempt = await waliUser.client
      .from('subject_attendance_records')
      .update({ status: 'A' })
      .eq('session_id', subSes.id)
      .select('id');
    assert(
      Boolean(waliWriteAttempt.error) || (waliWriteAttempt.data?.length ?? 0) === 0,
      'Wali kelas read-only wajib ditolak mengubah presensi mapel.'
    );

    // Kepala Madrasah dapat melihat seluruh kelas & monitoring guru
    const kepalaMon = await kepalaUser.client
      .from('teacher_monitoring_records')
      .select('id')
      .eq('monitoring_date', testDate);
    assert((kepalaMon.data?.length ?? 0) >= 2, 'Kepala Madrasah wajib bisa memantau hasil monitoring guru.');

    console.log('SEMUA UJI FASE 2 (MULTI-KELAS/MAPEL, PIKET, PENGGANTI, RLS & AUDIT LOG) LULUS!');
  } finally {
    console.log('7. Membersihkan seluruh data uji sementara...');
    try {
      await adminSdk.rpc('admin_delete_subject_attendance_scope', {
        p_start_date: '2020-01-01',
        p_end_date: '2035-12-31',
        p_class_id: testClass7A?.id ?? null,
        p_subject_id: createdSubjectIds[0] ?? null,
        p_student_id: null,
        p_reason: 'Pembersihan otomatis uji verifikasi Fase 2',
      });
    } catch {
      // abaikan
    }

    if (createdScheduleIds.length > 0) {
      await adminSdk.from('teacher_monitoring_records').delete().in('schedule_id', createdScheduleIds);
      await adminSdk.from('subject_attendance_records').delete().in('student_id', createdStudentIds);
      await adminSdk.from('subject_attendance_sessions').delete().in('schedule_id', createdScheduleIds);
      await adminSdk.from('lesson_schedules').delete().in('id', createdScheduleIds);
    }
    if (testClass7A) {
      await adminSdk
        .from('classes')
        .update({ homeroom_teacher_id: originalHomeroom7A })
        .eq('id', testClass7A.id);
    }
    if (createdStudentIds.length > 0) {
      await adminSdk.from('students').delete().in('id', createdStudentIds);
    }
    if (createdSubjectIds.length > 0) {
      await adminSdk.from('subjects').delete().in('id', createdSubjectIds);
    }
    for (const uid of createdUserIds) {
      await adminSdk.from('piket_assignments').delete().eq('teacher_id', uid);
      await adminSdk.auth.admin.deleteUser(uid);
    }
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
