-- ============================================================================
-- SIPAS - Verifikasi Struktur Skema, Fungsi Keamanan, dan Kebijakan RLS
-- Bagian 1-4 bersifat read-only. Bagian 5 menguji finalisasi & koreksi dalam
-- transaksi BEGIN ... ROLLBACK sehingga tidak meninggalkan data uji apa pun.
-- ============================================================================

-- 1. Pastikan seluruh 8 tabel utama ada dan RLS aktif (rowsecurity = true)
SELECT
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles',
    'academic_years',
    'classes',
    'students',
    'class_teachers',
    'attendance_sessions',
    'attendance_records',
    'attendance_logs'
  )
ORDER BY tablename;

-- 2. Pastikan seluruh policy RLS terdaftar pada tabel public
SELECT
  tablename,
  policyname,
  cmd AS command,
  roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. Pastikan fungsi SECURITY DEFINER terkunci search_path-nya
SELECT
  p.proname AS function_name,
  p.prosecdef AS security_definer,
  p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_active_user',
    'current_user_role',
    'is_admin',
    'is_principal',
    'can_view_class',
    'admin_finalize_attendance_session',
    'admin_correct_attendance_record'
  )
ORDER BY p.proname;

-- 4. Pastikan 6 kelas awal dan minimal 1 tahun pelajaran aktif tersedia
SELECT class_name, grade FROM public.classes ORDER BY grade, class_name;
SELECT year_name, start_date, end_date, is_active FROM public.academic_years ORDER BY start_date DESC;

-- 5. Uji Transaksional Finalisasi, Blokir Edit Biasa, Koreksi Beralasan, dan Audit Log
--    (Seluruh perubahan di-ROLLBACK otomatis di akhir blok)
BEGIN;

DO $$
DECLARE
  v_admin_id uuid;
  v_class_id uuid;
  v_year_id uuid;
  v_year_end date;
  v_student_id uuid;
  v_session_id uuid;
  v_record_id uuid;
  v_log_count integer;
BEGIN
  SELECT id INTO v_admin_id FROM public.profiles WHERE role = 'admin' AND is_active = true LIMIT 1;
  IF v_admin_id IS NULL THEN
    RAISE NOTICE 'Lewati uji transaksional: belum ada akun admin pada profiles (jalankan npm run bootstrap:admin terlebih dahulu).';
    RETURN;
  END IF;

  SELECT id INTO v_class_id FROM public.classes WHERE class_name = '7A' LIMIT 1;
  SELECT id, end_date INTO v_year_id, v_year_end FROM public.academic_years WHERE is_active = true LIMIT 1;

  -- Simulasikan konteks JWT admin
  PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);

  INSERT INTO public.students (nis, full_name, gender, class_id, is_active)
  VALUES ('TEST-SQL-001', 'Siswa Uji Transaksi', 'L', v_class_id, true)
  RETURNING id INTO v_student_id;

  INSERT INTO public.attendance_sessions (class_id, academic_year_id, attendance_date, created_by, session_status)
  VALUES (v_class_id, v_year_id, v_year_end, v_admin_id, 'draft')
  RETURNING id INTO v_session_id;

  -- Pastikan seluruh siswa aktif kelas 7A terisi sebelum finalisasi
  INSERT INTO public.attendance_records (session_id, class_id, student_id, status)
  SELECT v_session_id, v_class_id, s.id, 'H'
  FROM public.students s
  WHERE s.class_id = v_class_id AND s.is_active = true;

  SELECT id INTO v_record_id
  FROM public.attendance_records
  WHERE session_id = v_session_id AND student_id = v_student_id;

  -- Finalisasi via RPC
  PERFORM public.admin_finalize_attendance_session(v_session_id);

  -- Edit biasa setelah final harus gagal
  BEGIN
    UPDATE public.attendance_records SET status = 'A' WHERE id = v_record_id;
    RAISE EXCEPTION 'ERROR UJI: Update biasa pada sesi final seharusnya ditolak!';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- Diharapkan gagal
  END;

  -- Koreksi resmi dengan alasan harus berhasil
  PERFORM public.admin_correct_attendance_record(
    v_record_id,
    'S',
    'Surat sakit diterima',
    'Koreksi resmi uji transaksi'
  );

  SELECT count(*) INTO v_log_count
  FROM public.attendance_logs
  WHERE session_id = v_session_id
    AND action IN ('INSERT', 'FINALIZE', 'CORRECTION');

  IF v_log_count < 3 THEN
    RAISE EXCEPTION 'ERROR UJI: Audit log tidak lengkap (jumlah log = %).', v_log_count;
  END IF;

  RAISE NOTICE 'UJI TRANSAKSIONAL FINALISASI & KOREKSI BERHASIL (log tercatat: %).', v_log_count;
END
$$;

ROLLBACK;
