-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Tahap 2 - Migrasi 2: Fungsi Helper Keamanan, Trigger Validasi/Audit,
--                      Row Level Security (RLS), dan RPC Finalisasi/Koreksi
-- ============================================================================

-- 1. Fungsi Helper Keamanan (SECURITY DEFINER dengan search_path terkunci)

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_principal()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'kepala'
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_class(target_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_admin()
    OR public.is_principal()
    OR (
      public.is_active_user()
      AND (
        EXISTS (
          SELECT 1
          FROM public.classes c
          WHERE c.id = target_class_id
            AND c.homeroom_teacher_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1
          FROM public.class_teachers ct
          WHERE ct.class_id = target_class_id
            AND ct.teacher_id = auth.uid()
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_principal() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_class(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_principal() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_class(uuid) TO authenticated;

-- 2. Trigger Perlindungan Role pada profiles
CREATE OR REPLACE FUNCTION public.protect_profile_role_and_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Pengguna non-admin tidak diizinkan mengubah role atau status aktif akun.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_role ON public.profiles;
CREATE TRIGGER trg_profiles_protect_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_role_and_status();

-- 3. Trigger Validasi dan Audit untuk attendance_sessions
CREATE OR REPLACE FUNCTION public.validate_attendance_session_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year_start date;
  v_year_end date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.session_status = 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi yang sudah final tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  -- Validasi tanggal presensi berada pada rentang tahun pelajaran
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
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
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

  -- Transisi dari draft -> finalized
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

    NEW.finalized_by := COALESCE(NEW.finalized_by, auth.uid(), NEW.created_by);
    NEW.finalized_at := COALESCE(NEW.finalized_at, now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_sessions_validate ON public.attendance_sessions;
CREATE TRIGGER trg_attendance_sessions_validate
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_attendance_session_before_write();

CREATE OR REPLACE FUNCTION public.log_attendance_session_finalize()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.session_status = 'draft' AND NEW.session_status = 'finalized' THEN
    INSERT INTO public.attendance_logs (
      record_id,
      session_id,
      student_id,
      action,
      old_data,
      new_data,
      changed_by,
      reason
    ) VALUES (
      NULL,
      NEW.id,
      NULL,
      'FINALIZE',
      to_jsonb(OLD),
      to_jsonb(NEW),
      COALESCE(auth.uid(), NEW.finalized_by, NEW.created_by),
      NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_attendance_sessions_finalize_log ON public.attendance_sessions;
CREATE TRIGGER trg_attendance_sessions_finalize_log
  AFTER UPDATE ON public.attendance_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.log_attendance_session_finalize();

-- 4. Trigger Validasi dan Audit untuk attendance_records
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
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT s.session_status
    INTO v_session_status
    FROM public.attendance_sessions s
    WHERE s.id = OLD.session_id;

    IF v_session_status = 'finalized' THEN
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

  -- TG_OP = 'UPDATE'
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

  -- Untuk sesi draft, pastikan siswa masih aktif dan berada di kelas sesi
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

DROP TRIGGER IF EXISTS trg_attendance_records_validate ON public.attendance_records;
CREATE TRIGGER trg_attendance_records_validate
  BEFORE INSERT OR UPDATE OR DELETE ON public.attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_attendance_record_before_write();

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
    INSERT INTO public.attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      OLD.id, OLD.session_id, OLD.student_id, 'DELETE', to_jsonb(OLD), NULL, auth.uid(), NULL
    );
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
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

DROP TRIGGER IF EXISTS trg_attendance_records_audit ON public.attendance_records;
CREATE TRIGGER trg_attendance_records_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION public.log_attendance_record_changes();

-- 5. RPC Khusus Administrator untuk Finalisasi dan Koreksi Presensi Final

CREATE OR REPLACE FUNCTION public.admin_finalize_attendance_session(p_session_id uuid)
RETURNS public.attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.attendance_sessions;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat memfinalisasi sesi presensi.';
  END IF;

  SELECT *
  INTO v_session
  FROM public.attendance_sessions s
  WHERE s.id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi presensi tidak ditemukan.';
  END IF;

  IF v_session.session_status = 'finalized' THEN
    RAISE EXCEPTION 'Sesi presensi sudah berstatus final.';
  END IF;

  UPDATE public.attendance_sessions
  SET
    session_status = 'finalized',
    finalized_by = auth.uid(),
    finalized_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_session;

  RETURN v_session;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_correct_attendance_record(
  p_record_id uuid,
  p_new_status public.attendance_status,
  p_new_notes text,
  p_reason text
)
RETURNS public.attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_record public.attendance_records;
  v_session_status public.session_status;
  v_clean_reason text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator aktif yang dapat mengoreksi presensi final.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan koreksi wajib diisi minimal 3 karakter.';
  END IF;

  SELECT ar.*
  INTO v_record
  FROM public.attendance_records ar
  WHERE ar.id = p_record_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan presensi tidak ditemukan.';
  END IF;

  SELECT s.session_status
  INTO v_session_status
  FROM public.attendance_sessions s
  WHERE s.id = v_record.session_id;

  IF v_session_status <> 'finalized' THEN
    RAISE EXCEPTION 'Sesi masih berstatus draft. Ubah catatan melalui alur edit draft biasa.';
  END IF;

  PERFORM set_config('sipas.correction_mode', 'on', true);
  PERFORM set_config('sipas.correction_reason', v_clean_reason, true);

  UPDATE public.attendance_records
  SET
    status = p_new_status,
    notes = NULLIF(btrim(COALESCE(p_new_notes, '')), '')
  WHERE id = p_record_id
  RETURNING * INTO v_record;

  RETURN v_record;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_finalize_attendance_session(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_correct_attendance_record(uuid, public.attendance_status, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.admin_finalize_attendance_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_correct_attendance_record(uuid, public.attendance_status, text, text) TO authenticated;

-- 6. Hak Akses Tabel (GRANT / REVOKE) dan Aktivasi RLS

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT ON
  public.profiles,
  public.academic_years,
  public.classes,
  public.students,
  public.class_teachers,
  public.attendance_sessions,
  public.attendance_records,
  public.attendance_logs
TO authenticated;

GRANT INSERT, UPDATE, DELETE ON
  public.profiles,
  public.academic_years,
  public.classes,
  public.students,
  public.class_teachers,
  public.attendance_sessions,
  public.attendance_records
TO authenticated;

-- Aktifkan RLS pada seluruh tabel utama
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;

-- 7. Kebijakan RLS (Row Level Security Policies)

-- 7.1 profiles
DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
CREATE POLICY profiles_select_policy
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin()
    OR public.is_principal()
  );

DROP POLICY IF EXISTS profiles_insert_admin_only ON public.profiles;
CREATE POLICY profiles_insert_admin_only
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS profiles_update_admin_only ON public.profiles;
CREATE POLICY profiles_update_admin_only
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS profiles_delete_admin_only ON public.profiles;
CREATE POLICY profiles_delete_admin_only
  ON public.profiles
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.2 academic_years
DROP POLICY IF EXISTS academic_years_select_active_users ON public.academic_years;
CREATE POLICY academic_years_select_active_users
  ON public.academic_years
  FOR SELECT
  TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS academic_years_insert_admin_only ON public.academic_years;
CREATE POLICY academic_years_insert_admin_only
  ON public.academic_years
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS academic_years_update_admin_only ON public.academic_years;
CREATE POLICY academic_years_update_admin_only
  ON public.academic_years
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS academic_years_delete_admin_only ON public.academic_years;
CREATE POLICY academic_years_delete_admin_only
  ON public.academic_years
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.3 classes
DROP POLICY IF EXISTS classes_select_scoped ON public.classes;
CREATE POLICY classes_select_scoped
  ON public.classes
  FOR SELECT
  TO authenticated
  USING (public.can_view_class(id));

DROP POLICY IF EXISTS classes_insert_admin_only ON public.classes;
CREATE POLICY classes_insert_admin_only
  ON public.classes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS classes_update_admin_only ON public.classes;
CREATE POLICY classes_update_admin_only
  ON public.classes
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS classes_delete_admin_only ON public.classes;
CREATE POLICY classes_delete_admin_only
  ON public.classes
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.4 students
DROP POLICY IF EXISTS students_select_scoped ON public.students;
CREATE POLICY students_select_scoped
  ON public.students
  FOR SELECT
  TO authenticated
  USING (public.can_view_class(class_id));

DROP POLICY IF EXISTS students_insert_admin_only ON public.students;
CREATE POLICY students_insert_admin_only
  ON public.students
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS students_update_admin_only ON public.students;
CREATE POLICY students_update_admin_only
  ON public.students
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS students_delete_admin_only ON public.students;
CREATE POLICY students_delete_admin_only
  ON public.students
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.5 class_teachers
DROP POLICY IF EXISTS class_teachers_select_scoped ON public.class_teachers;
CREATE POLICY class_teachers_select_scoped
  ON public.class_teachers
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR (public.is_active_user() AND teacher_id = auth.uid())
  );

DROP POLICY IF EXISTS class_teachers_insert_admin_only ON public.class_teachers;
CREATE POLICY class_teachers_insert_admin_only
  ON public.class_teachers
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS class_teachers_update_admin_only ON public.class_teachers;
CREATE POLICY class_teachers_update_admin_only
  ON public.class_teachers
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS class_teachers_delete_admin_only ON public.class_teachers;
CREATE POLICY class_teachers_delete_admin_only
  ON public.class_teachers
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.6 attendance_sessions
DROP POLICY IF EXISTS attendance_sessions_select_scoped ON public.attendance_sessions;
CREATE POLICY attendance_sessions_select_scoped
  ON public.attendance_sessions
  FOR SELECT
  TO authenticated
  USING (public.can_view_class(class_id));

DROP POLICY IF EXISTS attendance_sessions_insert_admin_only ON public.attendance_sessions;
CREATE POLICY attendance_sessions_insert_admin_only
  ON public.attendance_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS attendance_sessions_update_admin_only ON public.attendance_sessions;
CREATE POLICY attendance_sessions_update_admin_only
  ON public.attendance_sessions
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS attendance_sessions_delete_admin_only ON public.attendance_sessions;
CREATE POLICY attendance_sessions_delete_admin_only
  ON public.attendance_sessions
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 7.7 attendance_records
DROP POLICY IF EXISTS attendance_records_select_scoped ON public.attendance_records;
CREATE POLICY attendance_records_select_scoped
  ON public.attendance_records
  FOR SELECT
  TO authenticated
  USING (public.can_view_class(class_id));

DROP POLICY IF EXISTS attendance_records_insert_admin_draft_only ON public.attendance_records;
CREATE POLICY attendance_records_insert_admin_draft_only
  ON public.attendance_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );

DROP POLICY IF EXISTS attendance_records_update_admin_draft_only ON public.attendance_records;
CREATE POLICY attendance_records_update_admin_draft_only
  ON public.attendance_records
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  )
  WITH CHECK (
    public.is_admin()
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );

DROP POLICY IF EXISTS attendance_records_delete_admin_draft_only ON public.attendance_records;
CREATE POLICY attendance_records_delete_admin_draft_only
  ON public.attendance_records
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );

-- 7.8 attendance_logs (hanya baca untuk admin & kepala; penulisan hanya melalui trigger/RPC)
DROP POLICY IF EXISTS attendance_logs_select_admin_principal ON public.attendance_logs;
CREATE POLICY attendance_logs_select_admin_principal
  ON public.attendance_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
  );
