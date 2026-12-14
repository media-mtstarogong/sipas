-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 8 (Aman & Terkendali Admin):
--   1. Mengizinkan penghapusan terarah oleh Admin untuk siswa/kelas yang telah
--      lulus (termasuk sesi/catatan presensi lama pada sesi final) melalui
--      flag transaksi `sipas.graduation_purge_mode = 'on'`.
--   2. RPC `admin_promote_students`: menaikkan/memindahkan siswa terpilih ke
--      kelas tujuan tanpa mengubah riwayat presensi lama, QR, atau akun siswa.
--   3. RPC `admin_purge_graduated_students`: menghapus permanen siswa lulus,
--      catatan presensinya, QR-nya, serta mengembalikan ID akun orang tua/siswa
--      yang tidak lagi tertaut ke siswa aktif mana pun.
--   4. RPC `admin_purge_graduated_class`: menghapus kelas lulus beserta seluruh
--      siswa, sesi/catatan presensi, penugasan guru, dan mengembalikan ID akun
--      yatim agar ikut dibersihkan oleh server.
-- ============================================================================

-- 1. Izinkan DELETE record pada sesi final HANYA saat Admin menjalankan RPC purge kelulusan
CREATE OR REPLACE FUNCTION public.validate_attendance_record_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session_status public.session_status;
  v_student_class_id uuid;
  v_student_active boolean;
  v_correction_mode text;
  v_purge_mode text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT s.session_status
    INTO v_session_status
    FROM public.attendance_sessions s
    WHERE s.id = OLD.session_id;

    IF v_session_status = 'finalized' THEN
      v_purge_mode := COALESCE(current_setting('sipas.graduation_purge_mode', true), '');
      IF v_purge_mode = 'on' AND public.is_admin() THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'Catatan presensi pada sesi yang sudah final tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT s.session_status
  INTO v_session_status
  FROM public.attendance_sessions s
  WHERE s.id = NEW.session_id
    AND s.class_id = NEW.class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi presensi tidak ditemukan atau tidak cocok dengan kelas catatan presensi.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_session_status <> 'draft' THEN
      RAISE EXCEPTION 'Tidak dapat menambahkan catatan presensi pada sesi yang sudah final.';
    END IF;

    SELECT st.class_id, st.is_active
    INTO v_student_class_id, v_student_active
    FROM public.students st
    WHERE st.id = NEW.student_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Data siswa tidak ditemukan.';
    END IF;

    IF NOT v_student_active THEN
      RAISE EXCEPTION 'Siswa berstatus nonaktif dan tidak dapat dicatat pada sesi presensi.';
    END IF;

    IF v_student_class_id <> NEW.class_id THEN
      RAISE EXCEPTION 'Siswa tidak berada pada kelas yang sama dengan sesi presensi.';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.class_id IS DISTINCT FROM OLD.class_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Relasi sesi, kelas, dan siswa pada catatan presensi tidak dapat diubah.';
  END IF;

  IF v_session_status = 'finalized' THEN
    v_correction_mode := COALESCE(current_setting('sipas.correction_mode', true), '');
    IF v_correction_mode <> 'on' OR NOT public.is_admin() THEN
      RAISE EXCEPTION 'Sesi presensi sudah final. Gunakan mekanisme koreksi khusus Administrator dengan alasan.';
    END IF;
    RETURN NEW;
  END IF;

  SELECT st.class_id, st.is_active
  INTO v_student_class_id, v_student_active
  FROM public.students st
  WHERE st.id = NEW.student_id;

  IF NOT FOUND OR NOT v_student_active OR v_student_class_id <> NEW.class_id THEN
    RAISE EXCEPTION 'Siswa harus aktif dan terdaftar pada kelas yang sama dengan sesi presensi.';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Izinkan DELETE sesi final HANYA saat Admin menjalankan RPC hapus kelas lulus
CREATE OR REPLACE FUNCTION public.validate_attendance_session_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year_start date;
  v_year_end date;
  v_purge_mode text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.session_status = 'finalized' THEN
      v_purge_mode := COALESCE(current_setting('sipas.graduation_purge_mode', true), '');
      IF v_purge_mode = 'on' AND public.is_admin() THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'Sesi presensi yang sudah final tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT ay.start_date, ay.end_date
  INTO v_year_start, v_year_end
  FROM public.academic_years ay
  WHERE ay.id = NEW.academic_year_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tahun pelajaran tidak ditemukan.';
  END IF;

  IF NEW.attendance_date < v_year_start OR NEW.attendance_date > v_year_end THEN
    RAISE EXCEPTION 'Tanggal presensi (%) berada di luar rentang tahun pelajaran (% s.d. %).',
      NEW.attendance_date, v_year_start, v_year_end;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.session_status = 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi baru harus dibuat dengan status draft terlebih dahulu.';
    END IF;
    NEW.taken_by := COALESCE(NEW.taken_by, auth.uid(), NEW.created_by);
    RETURN NEW;
  END IF;

  IF OLD.session_status = 'finalized' THEN
    IF NEW.session_status <> 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi yang sudah final tidak dapat dikembalikan ke draft.';
    END IF;
    IF NEW.class_id IS DISTINCT FROM OLD.class_id
       OR NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id
       OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Metadata sesi presensi yang sudah final tidak dapat diubah.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.session_status = 'draft' AND NEW.session_status = 'finalized' THEN
    IF NEW.class_id IS DISTINCT FROM OLD.class_id
       OR NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id
       OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date THEN
      RAISE EXCEPTION 'Kelas, tahun pelajaran, atau tanggal tidak boleh diubah saat finalisasi.';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.class_id = NEW.class_id
        AND s.is_active = true
    ) THEN
      RAISE EXCEPTION 'Kelas ini belum memiliki siswa aktif sehingga sesi presensi tidak dapat difinalisasi.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.class_id = NEW.class_id
        AND s.is_active = true
        AND NOT EXISTS (
          SELECT 1
          FROM public.attendance_records ar
          WHERE ar.session_id = NEW.id
            AND ar.student_id = s.id
        )
    ) THEN
      RAISE EXCEPTION 'Seluruh siswa aktif pada kelas ini harus memiliki catatan presensi sebelum finalisasi.';
    END IF;

    NEW.taken_by := COALESCE(NEW.taken_by, OLD.taken_by, auth.uid(), NEW.created_by);
    NEW.finalized_by := COALESCE(NEW.finalized_by, auth.uid(), NEW.taken_by, NEW.created_by);
    NEW.finalized_at := COALESCE(NEW.finalized_at, now());
  END IF;

  RETURN NEW;
END;
$$;

-- 3. RPC Naik Kelas / Pindah Kelas Massal
CREATE OR REPLACE FUNCTION public.admin_promote_students(
  p_student_ids uuid[],
  p_target_class_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target_class_name text;
  v_moved_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat melakukan kenaikan kelas.';
  END IF;

  IF p_student_ids IS NULL OR array_length(p_student_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Pilih minimal satu siswa untuk dinaikkan/dipindahkan.';
  END IF;

  SELECT c.class_name
  INTO v_target_class_name
  FROM public.classes c
  WHERE c.id = p_target_class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kelas tujuan tidak ditemukan.';
  END IF;

  UPDATE public.students
  SET class_id = p_target_class_id
  WHERE id = ANY(p_student_ids)
    AND class_id <> p_target_class_id;

  GET DIAGNOSTICS v_moved_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'moved_count', v_moved_count,
    'target_class_name', v_target_class_name
  );
END;
$$;

-- 4. RPC Hapus Permanen Siswa yang Telah Lulus
CREATE OR REPLACE FUNCTION public.admin_purge_graduated_students(
  p_student_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate_accounts uuid[];
  v_orphan_accounts uuid[];
  v_deleted_records integer := 0;
  v_deleted_students integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat menghapus siswa lulus.';
  END IF;

  IF p_student_ids IS NULL OR array_length(p_student_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Pilih minimal satu siswa yang akan dihapus.';
  END IF;

  PERFORM set_config('sipas.graduation_purge_mode', 'on', true);

  SELECT COALESCE(array_agg(DISTINCT s.account_user_id), '{}'::uuid[])
  INTO v_candidate_accounts
  FROM public.students s
  WHERE s.id = ANY(p_student_ids)
    AND s.account_user_id IS NOT NULL;

  DELETE FROM public.attendance_records
  WHERE student_id = ANY(p_student_ids);
  GET DIAGNOSTICS v_deleted_records = ROW_COUNT;

  DELETE FROM public.students
  WHERE id = ANY(p_student_ids);
  GET DIAGNOSTICS v_deleted_students = ROW_COUNT;

  SELECT COALESCE(array_agg(p.id), '{}'::uuid[])
  INTO v_orphan_accounts
  FROM public.profiles p
  WHERE p.id = ANY(v_candidate_accounts)
    AND p.role::text = 'siswa'
    AND NOT EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.account_user_id = p.id
    );

  RETURN jsonb_build_object(
    'deleted_students', v_deleted_students,
    'deleted_records', v_deleted_records,
    'orphan_account_ids', to_jsonb(v_orphan_accounts)
  );
END;
$$;

-- 5. RPC Hapus Permanen Kelas Lulus beserta Seluruh Siswa & Presensinya
CREATE OR REPLACE FUNCTION public.admin_purge_graduated_class(
  p_class_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_class_name text;
  v_candidate_accounts uuid[];
  v_orphan_accounts uuid[];
  v_deleted_records integer := 0;
  v_deleted_sessions integer := 0;
  v_deleted_students integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat menghapus kelas.';
  END IF;

  SELECT c.class_name
  INTO v_class_name
  FROM public.classes c
  WHERE c.id = p_class_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kelas tidak ditemukan.';
  END IF;

  PERFORM set_config('sipas.graduation_purge_mode', 'on', true);

  SELECT COALESCE(array_agg(DISTINCT s.account_user_id), '{}'::uuid[])
  INTO v_candidate_accounts
  FROM public.students s
  WHERE s.class_id = p_class_id
    AND s.account_user_id IS NOT NULL;

  DELETE FROM public.attendance_records ar
  WHERE ar.class_id = p_class_id
     OR ar.student_id IN (
       SELECT st.id FROM public.students st WHERE st.class_id = p_class_id
     );
  GET DIAGNOSTICS v_deleted_records = ROW_COUNT;

  DELETE FROM public.attendance_sessions
  WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;

  DELETE FROM public.students
  WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_students = ROW_COUNT;

  DELETE FROM public.class_teachers
  WHERE class_id = p_class_id;

  DELETE FROM public.classes
  WHERE id = p_class_id;

  SELECT COALESCE(array_agg(p.id), '{}'::uuid[])
  INTO v_orphan_accounts
  FROM public.profiles p
  WHERE p.id = ANY(v_candidate_accounts)
    AND p.role::text = 'siswa'
    AND NOT EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.account_user_id = p.id
    );

  RETURN jsonb_build_object(
    'class_name', v_class_name,
    'deleted_students', v_deleted_students,
    'deleted_sessions', v_deleted_sessions,
    'deleted_records', v_deleted_records,
    'orphan_account_ids', to_jsonb(v_orphan_accounts)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_promote_students(uuid[], uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_purge_graduated_students(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_purge_graduated_class(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.admin_promote_students(uuid[], uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_purge_graduated_students(uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_purge_graduated_class(uuid) TO authenticated, service_role;
