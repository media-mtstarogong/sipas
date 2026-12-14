-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 9 (Aman & Terkendali Admin):
--   1. Memperbarui trigger audit agar alasan penghapusan presensi oleh Admin
--      tercatat otomatis pada kolom reason di attendance_logs (action = 'DELETE').
--   2. Memperbarui trigger validasi sesi & catatan agar penghapusan presensi
--      harian / bulanan / semester oleh Admin diizinkan lewat flag transaksi
--      `sipas.admin_delete_mode = 'on'` (tetap menjaga `sipas.graduation_purge_mode`).
--   3. RPC `admin_preview_delete_attendance_scope`,
--      `admin_delete_single_attendance_record`, dan
--      `admin_delete_attendance_scope`.
-- ============================================================================

-- 1. Catat alasan delete pada audit log jika disediakan melalui session config
CREATE OR REPLACE FUNCTION public.log_attendance_record_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_action text;
  v_reason text;
  v_correction_mode text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      NEW.id, NEW.session_id, NEW.student_id, 'INSERT', NULL, to_jsonb(NEW), auth.uid(), NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_reason := NULLIF(btrim(COALESCE(current_setting('sipas.delete_reason', true), '')), '');
    INSERT INTO public.attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      OLD.id, OLD.session_id, OLD.student_id, 'DELETE', to_jsonb(OLD), NULL, auth.uid(), v_reason
    );
    RETURN OLD;
  END IF;

  v_correction_mode := COALESCE(current_setting('sipas.correction_mode', true), '');
  IF v_correction_mode = 'on' THEN
    v_action := 'CORRECTION';
    v_reason := NULLIF(btrim(COALESCE(current_setting('sipas.correction_reason', true), '')), '');
  ELSE
    v_action := 'UPDATE';
    v_reason := NULL;
  END IF;

  INSERT INTO public.attendance_logs (
    record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
  ) VALUES (
    NEW.id, NEW.session_id, NEW.student_id, v_action, to_jsonb(OLD), to_jsonb(NEW), auth.uid(), v_reason
  );

  RETURN NEW;
END;
$$;

-- 2. Trigger validasi catatan presensi mendukung admin_delete_mode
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
  v_admin_delete_mode text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT s.session_status
    INTO v_session_status
    FROM public.attendance_sessions s
    WHERE s.id = OLD.session_id;

    IF v_session_status = 'finalized' THEN
      v_purge_mode := COALESCE(current_setting('sipas.graduation_purge_mode', true), '');
      v_admin_delete_mode := COALESCE(current_setting('sipas.admin_delete_mode', true), '');
      IF (v_purge_mode = 'on' OR v_admin_delete_mode = 'on') AND public.is_admin() THEN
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

-- 3. Trigger validasi sesi presensi mendukung admin_delete_mode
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
  v_admin_delete_mode text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.session_status = 'finalized' THEN
      v_purge_mode := COALESCE(current_setting('sipas.graduation_purge_mode', true), '');
      v_admin_delete_mode := COALESCE(current_setting('sipas.admin_delete_mode', true), '');
      IF (v_purge_mode = 'on' OR v_admin_delete_mode = 'on') AND public.is_admin() THEN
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

-- 4. RPC Pratinjau Jumlah Sesi & Catatan yang Akan Dihapus Admin
CREATE OR REPLACE FUNCTION public.admin_preview_delete_attendance_scope(
  p_start_date date,
  p_end_date date,
  p_class_id uuid DEFAULT NULL,
  p_student_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_record_count integer := 0;
  v_session_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat melihat pratinjau hapus presensi.';
  END IF;

  IF p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.';
  END IF;

  IF p_student_id IS NOT NULL THEN
    SELECT count(*)
    INTO v_record_count
    FROM public.attendance_records ar
    JOIN public.attendance_sessions s ON s.id = ar.session_id
    WHERE ar.student_id = p_student_id
      AND s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR ar.class_id = p_class_id);

    v_session_count := 0;
  ELSE
    SELECT count(*)
    INTO v_record_count
    FROM public.attendance_records ar
    JOIN public.attendance_sessions s ON s.id = ar.session_id
    WHERE s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR s.class_id = p_class_id);

    SELECT count(*)
    INTO v_session_count
    FROM public.attendance_sessions s
    WHERE s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR s.class_id = p_class_id);
  END IF;

  RETURN jsonb_build_object(
    'record_count', v_record_count,
    'session_count', v_session_count
  );
END;
$$;

-- 5. RPC Hapus 1 Catatan Presensi Siswa oleh Admin (Draft maupun Final)
CREATE OR REPLACE FUNCTION public.admin_delete_single_attendance_record(
  p_record_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_reason text;
  v_deleted_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat menghapus catatan presensi.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan penghapusan wajib diisi minimal 3 karakter.';
  END IF;

  PERFORM set_config('sipas.admin_delete_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', v_clean_reason, true);

  DELETE FROM public.attendance_records
  WHERE id = p_record_id;
  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

  IF v_deleted_count = 0 THEN
    RAISE EXCEPTION 'Catatan presensi tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object('deleted_count', v_deleted_count);
END;
$$;

-- 6. RPC Hapus Presensi Harian / Bulanan / Semester oleh Admin
CREATE OR REPLACE FUNCTION public.admin_delete_attendance_scope(
  p_start_date date,
  p_end_date date,
  p_class_id uuid DEFAULT NULL,
  p_student_id uuid DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_reason text;
  v_deleted_records integer := 0;
  v_deleted_sessions integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat menghapus presensi.';
  END IF;

  IF p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Tanggal akhir tidak boleh lebih kecil dari tanggal mulai.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan penghapusan presensi wajib diisi minimal 3 karakter.';
  END IF;

  PERFORM set_config('sipas.admin_delete_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', v_clean_reason, true);

  IF p_student_id IS NOT NULL THEN
    DELETE FROM public.attendance_records ar
    USING public.attendance_sessions s
    WHERE ar.session_id = s.id
      AND ar.student_id = p_student_id
      AND s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR ar.class_id = p_class_id);

    GET DIAGNOSTICS v_deleted_records = ROW_COUNT;
    v_deleted_sessions := 0;
  ELSE
    -- Catat ringkasan penghapusan setiap sesi pada attendance_logs sebelum sesi dihapus
    INSERT INTO public.attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    )
    SELECT
      NULL,
      s.id,
      NULL,
      'DELETE',
      to_jsonb(s),
      NULL,
      auth.uid(),
      v_clean_reason
    FROM public.attendance_sessions s
    WHERE s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR s.class_id = p_class_id);

    DELETE FROM public.attendance_records ar
    USING public.attendance_sessions s
    WHERE ar.session_id = s.id
      AND s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR s.class_id = p_class_id);
    GET DIAGNOSTICS v_deleted_records = ROW_COUNT;

    DELETE FROM public.attendance_sessions s
    WHERE s.attendance_date BETWEEN p_start_date AND p_end_date
      AND (p_class_id IS NULL OR s.class_id = p_class_id);
    GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'deleted_records', v_deleted_records,
    'deleted_sessions', v_deleted_sessions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_preview_delete_attendance_scope(date, date, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_single_attendance_record(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_attendance_scope(date, date, uuid, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.admin_preview_delete_attendance_scope(date, date, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_single_attendance_record(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_attendance_scope(date, date, uuid, uuid, text) TO authenticated, service_role;
