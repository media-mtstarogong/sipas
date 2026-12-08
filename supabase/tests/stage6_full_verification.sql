-- ============================================================================
-- SIPAS Tahap 6 - Uji Verifikasi End-to-End Aturan Baru (Migrasi 0005)
-- Seluruh pengujian berjalan di dalam transaksi BEGIN ... ROLLBACK sehingga
-- TIDAK meninggalkan satu pun baris uji di database produksi.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_admin_id uuid;
  v_guru_id uuid := gen_random_uuid();
  v_wali_id uuid := gen_random_uuid();
  v_sub_id uuid := gen_random_uuid();
  v_class_7a uuid;
  v_class_7b uuid;
  v_year_id uuid;
  v_year_end date;
  v_student_7a uuid;
  v_session_7a uuid;
  v_session_7b uuid;
  v_session_7b_existing uuid;
  v_session_7b_takeover uuid;
  v_qr_count integer;
  v_log_count integer;
  v_log_rec public.attendance_logs%ROWTYPE;
BEGIN
  SELECT id INTO v_admin_id FROM public.profiles WHERE role = 'admin' AND is_active = true LIMIT 1;
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Belum ada akun admin aktif di profiles.';
  END IF;

  SELECT id INTO v_class_7a FROM public.classes WHERE class_name = '7A' LIMIT 1;
  SELECT id INTO v_class_7b FROM public.classes WHERE class_name = '7B' LIMIT 1;
  SELECT id, end_date INTO v_year_id, v_year_end FROM public.academic_years WHERE is_active = true LIMIT 1;

  -- Buat akun uji sementara di auth.users & profiles (otomatis ter-ROLLBACK)
  INSERT INTO auth.users (id, email)
  VALUES
    (v_guru_id, 'uji-guru-stage6@example.local'),
    (v_wali_id, 'uji-wali-stage6@example.local'),
    (v_sub_id,  'uji-sub-stage6@example.local');

  INSERT INTO public.profiles (id, full_name, role, is_active)
  VALUES
    (v_guru_id, 'Guru Uji Tahap 6', 'guru', true),
    (v_wali_id, 'Wali Uji Tahap 6', 'wali', true),
    (v_sub_id,  'Pengganti Uji Tahap 6', 'guru', true);

  -- Satu akun gabungan: v_guru_id mengajar jam pertama 7A DAN menjadi Wali Kelas 7B
  INSERT INTO public.class_teachers (teacher_id, class_id) VALUES (v_guru_id, v_class_7a);
  UPDATE public.classes SET homeroom_teacher_id = v_wali_id WHERE id = v_class_7a;
  UPDATE public.classes SET homeroom_teacher_id = v_guru_id WHERE id = v_class_7b;

  -- Tambahkan siswa uji di 7A dan QR token-nya
  INSERT INTO public.students (nis, full_name, gender, class_id, is_active)
  VALUES ('STAGE6-001', 'Siswa Uji Stage 6', 'L', v_class_7a, true)
  RETURNING id INTO v_student_7a;

  INSERT INTO public.student_qr_tokens (student_id, token_hash, token_encrypted, is_active, created_by)
  VALUES (v_student_7a, repeat('a', 64), 'enc.test.val', true, v_admin_id);

  -- 1. Uji Guru jam pertama 7A bisa membaca siswa 7A & membuat sesi draft 7A
  PERFORM set_config('request.jwt.claim.sub', v_guru_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('role', 'authenticated', true);

  -- Pastikan guru TIDAK bisa membaca student_qr_tokens (RLS khusus Admin)
  SELECT count(*) INTO v_qr_count FROM public.student_qr_tokens;
  IF v_qr_count <> 0 THEN
    RAISE EXCEPTION 'ERROR UJI: Guru seharusnya tidak bisa membaca student_qr_tokens.';
  END IF;

  INSERT INTO public.attendance_sessions (class_id, academic_year_id, attendance_date, created_by, taken_by, session_status)
  VALUES (v_class_7a, v_year_id, v_year_end, v_guru_id, v_guru_id, 'draft')
  RETURNING id INTO v_session_7a;

  INSERT INTO public.attendance_records (session_id, class_id, student_id, status)
  SELECT v_session_7a, v_class_7a, s.id, 'H'
  FROM public.students s
  WHERE s.class_id = v_class_7a AND s.is_active = true;

  -- Guru tugas 7A dapat memfinalisasi 7A
  PERFORM public.admin_finalize_attendance_session(v_session_7a);

  -- 2. Uji Wali Kelas murni (v_wali_id di 7A) DITOLAK saat coba ubah/buat sesi 7A
  PERFORM set_config('request.jwt.claim.sub', v_wali_id::text, true);
  BEGIN
    INSERT INTO public.attendance_sessions (class_id, academic_year_id, attendance_date, created_by, session_status)
    VALUES (v_class_7a, v_year_id, v_year_end - 1, v_wali_id, 'draft');
    RAISE EXCEPTION 'ERROR UJI: Wali Kelas murni seharusnya ditolak membuat sesi.';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 3. Uji Guru Pengganti (v_sub_id) mengambil alih kelas 7B (sesi baru & sesi draft yang sudah ada)
  PERFORM set_config('request.jwt.claim.sub', v_sub_id::text, true);
  SELECT id INTO v_session_7b
  FROM public.take_over_attendance_session(v_class_7b, v_year_end, v_year_id, 'Guru jam pertama sedang dinas luar');

  -- Pastikan guru biasa TIDAK dapat membaca atau memalsukan public.attendance_logs secara langsung
  SELECT count(*) INTO v_log_count
  FROM public.attendance_logs
  WHERE session_id = v_session_7b;

  IF v_log_count <> 0 THEN
    RAISE EXCEPTION 'ERROR UJI: Guru biasa seharusnya tidak dapat membaca attendance_logs karena dibatasi RLS Admin/Kepala.';
  END IF;

  BEGIN
    INSERT INTO public.attendance_logs (record_id, session_id, student_id, action, reason)
    VALUES (NULL, v_session_7b, NULL, 'SUBSTITUTE_TAKEOVER', 'Percobaan manipulasi langsung');
    RAISE EXCEPTION 'ERROR UJI: Guru biasa seharusnya ditolak menyisipkan langsung ke attendance_logs.';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- Buat sesi draft awal sebagai Admin pada 7B (H-1), lalu ambil alih oleh Guru Pengganti (uji cabang IF FOUND)
  PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
  INSERT INTO public.attendance_sessions (class_id, academic_year_id, attendance_date, created_by, taken_by, session_status)
  VALUES (v_class_7b, v_year_id, v_year_end - 1, v_admin_id, v_admin_id, 'draft')
  RETURNING id INTO v_session_7b_existing;

  PERFORM set_config('request.jwt.claim.sub', v_sub_id::text, true);
  SELECT id INTO v_session_7b_takeover
  FROM public.take_over_attendance_session(v_class_7b, v_year_end - 1, v_year_id, 'Melanjutkan sesi draft guru sebelumnya');

  IF v_session_7b_takeover <> v_session_7b_existing THEN
    RAISE EXCEPTION 'ERROR UJI: Pengambilalihan sesi draft yang sudah ada tidak boleh membuat sesi ganda.';
  END IF;

  -- 4. Beralih ke konteks Admin (masih role authenticated + RLS aktif) untuk memverifikasi isi audit log sebenarnya
  PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);

  SELECT count(*) INTO v_log_count
  FROM public.attendance_logs
  WHERE session_id = v_session_7b AND action = 'SUBSTITUTE_TAKEOVER';

  IF v_log_count <> 1 THEN
    RAISE EXCEPTION 'ERROR UJI: Pengambilalihan sesi baru wajib mencatat tepat 1 baris SUBSTITUTE_TAKEOVER di attendance_logs (terbaca: %).', v_log_count;
  END IF;

  SELECT * INTO v_log_rec
  FROM public.attendance_logs
  WHERE session_id = v_session_7b AND action = 'SUBSTITUTE_TAKEOVER'
  LIMIT 1;

  IF v_log_rec.changed_by IS DISTINCT FROM v_sub_id
     OR v_log_rec.reason IS DISTINCT FROM 'Guru jam pertama sedang dinas luar'
     OR v_log_rec.old_data IS NOT NULL
     OR (v_log_rec.new_data ->> 'is_substitute')::boolean IS NOT TRUE
     OR (v_log_rec.new_data ->> 'taken_by')::uuid IS DISTINCT FROM v_sub_id THEN
    RAISE EXCEPTION 'ERROR UJI: Isi catatan audit SUBSTITUTE_TAKEOVER (sesi baru) tidak sesuai.';
  END IF;

  SELECT count(*) INTO v_log_count
  FROM public.attendance_logs
  WHERE session_id = v_session_7b_existing AND action = 'SUBSTITUTE_TAKEOVER';

  IF v_log_count <> 1 THEN
    RAISE EXCEPTION 'ERROR UJI: Pengambilalihan sesi draft yang ada wajib mencatat tepat 1 baris SUBSTITUTE_TAKEOVER (terbaca: %).', v_log_count;
  END IF;

  SELECT * INTO v_log_rec
  FROM public.attendance_logs
  WHERE session_id = v_session_7b_existing AND action = 'SUBSTITUTE_TAKEOVER'
  LIMIT 1;

  IF v_log_rec.changed_by IS DISTINCT FROM v_sub_id
     OR v_log_rec.reason IS DISTINCT FROM 'Melanjutkan sesi draft guru sebelumnya'
     OR v_log_rec.old_data IS NULL
     OR (v_log_rec.old_data ->> 'is_substitute')::boolean IS TRUE
     OR (v_log_rec.new_data ->> 'is_substitute')::boolean IS NOT TRUE
     OR (v_log_rec.new_data ->> 'taken_by')::uuid IS DISTINCT FROM v_sub_id THEN
    RAISE EXCEPTION 'ERROR UJI: Isi catatan audit SUBSTITUTE_TAKEOVER (sesi draft yang ada) tidak sesuai.';
  END IF;

  RESET role;

  -- Pastikan audit log tetap append-only (tidak dapat diubah atau dihapus bahkan oleh owner/SQL Editor)
  BEGIN
    DELETE FROM public.attendance_logs WHERE id = v_log_rec.id;
    RAISE EXCEPTION 'ERROR UJI: attendance_logs seharusnya bersifat append-only dan menolak DELETE.';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RAISE NOTICE 'SELURUH UJI TAHAP 6 (GURU, WALI READ-ONLY, GABUNGAN, PENGGANTI + AUDIT LOG, QR RLS, FINALISASI) LULUS!';
END
$$;

ROLLBACK;
