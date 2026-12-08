-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 5 (Aman & Non-Destruktif):
--   1. Dukungan Guru Jam Pertama & Guru Pengganti pada attendance_sessions
--   2. Tabel student_qr_tokens (token acak di-hash SHA-256 + ciphertext server)
--   3. Perluasan RLS & RPC agar Guru Tugas/Pengganti dapat mengisi & finalisasi
--      sesi kelasnya, sementara Wali Kelas murni tetap read-only.
-- ============================================================================

-- 1. Tambah kolom guru pengambil presensi & guru pengganti pada attendance_sessions
ALTER TABLE public.attendance_sessions
  ADD COLUMN IF NOT EXISTS taken_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_substitute boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS substitute_reason text,
  ADD COLUMN IF NOT EXISTS taken_over_at timestamptz;

UPDATE public.attendance_sessions
SET taken_by = created_by
WHERE taken_by IS NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_taken_by
  ON public.attendance_sessions(taken_by);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'attendance_sessions_substitute_reason_check'
      AND conrelid = 'public.attendance_sessions'::regclass
  ) THEN
    ALTER TABLE public.attendance_sessions
      ADD CONSTRAINT attendance_sessions_substitute_reason_check
      CHECK (
        NOT is_substitute
        OR (substitute_reason IS NOT NULL AND char_length(btrim(substitute_reason)) >= 3)
      );
  END IF;
END
$$;

-- 2. Perluas action audit log untuk mencatat pengambilalihan guru pengganti
ALTER TABLE public.attendance_logs
  DROP CONSTRAINT IF EXISTS attendance_logs_action_check;

ALTER TABLE public.attendance_logs
  ADD CONSTRAINT attendance_logs_action_check
  CHECK (
    action IN (
      'INSERT',
      'UPDATE',
      'DELETE',
      'CORRECTION',
      'FINALIZE',
      'SUBSTITUTE_TAKEOVER'
    )
  );

-- 3. Tabel QR Code Unik & Aman per Siswa (hanya token acak; tanpa NIS/NISN di QR)
CREATE TABLE IF NOT EXISTS public.student_qr_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  token_encrypted text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_qr_tokens_one_active
  ON public.student_qr_tokens (student_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_student_qr_tokens_student_id
  ON public.student_qr_tokens (student_id);

CREATE INDEX IF NOT EXISTS idx_student_qr_tokens_token_hash
  ON public.student_qr_tokens (token_hash);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_qr_tokens TO authenticated;
GRANT ALL ON public.student_qr_tokens TO service_role;

ALTER TABLE public.student_qr_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_qr_tokens_admin_only ON public.student_qr_tokens;
CREATE POLICY student_qr_tokens_admin_only
  ON public.student_qr_tokens
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4. Fungsi Helper Hak Akses Presensi Guru Jam Pertama & Pengganti
CREATE OR REPLACE FUNCTION public.can_take_attendance(target_class_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_admin()
    OR (
      public.is_active_user()
      AND EXISTS (
        SELECT 1
        FROM public.class_teachers ct
        WHERE ct.class_id = target_class_id
          AND ct.teacher_id = auth.uid()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_session_records(target_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = target_session_id
        AND s.session_status = 'draft'
        AND (
          public.can_take_attendance(s.class_id)
          OR (
            s.is_substitute = true
            AND s.taken_by = auth.uid()
            AND public.is_active_user()
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.can_take_attendance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_session_records(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.can_take_attendance(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_session_records(uuid) TO authenticated, service_role;

-- 5. Perbarui trigger validasi sesi agar mendukung taken_by & guru pengganti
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

-- 6. Perbarui RPC Finalisasi agar Admin atau Guru Tugas/Pengganti yang sah dapat memfinalisasi
CREATE OR REPLACE FUNCTION public.admin_finalize_attendance_session(p_session_id uuid)
RETURNS public.attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.attendance_sessions;
BEGIN
  SELECT *
  INTO v_session
  FROM public.attendance_sessions s
  WHERE s.id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi presensi tidak ditemukan.';
  END IF;

  IF NOT public.can_manage_session_records(p_session_id) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki tugas presensi untuk memfinalisasi sesi kelas ini.';
  END IF;

  IF v_session.session_status = 'finalized' THEN
    RAISE EXCEPTION 'Sesi presensi sudah berstatus final.';
  END IF;

  UPDATE public.attendance_sessions
  SET
    session_status = 'finalized',
    finalized_by = COALESCE(auth.uid(), v_session.taken_by, v_session.created_by),
    finalized_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_session;

  RETURN v_session;
END;
$$;

-- 7. RPC Pengambilalihan Sesi oleh Guru Pengganti (tercatat di attendance_logs)
CREATE OR REPLACE FUNCTION public.take_over_attendance_session(
  p_class_id uuid,
  p_attendance_date date,
  p_academic_year_id uuid,
  p_reason text
)
RETURNS public.attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role public.user_role;
  v_clean_reason text;
  v_existing public.attendance_sessions;
  v_result public.attendance_sessions;
BEGIN
  v_role := public.current_user_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'guru', 'wali') THEN
    RAISE EXCEPTION 'Akses ditolak: akun Anda tidak aktif atau tidak memiliki kewenangan guru pengganti.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan/keterangan pengambilalihan guru pengganti wajib diisi minimal 3 karakter.';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.attendance_sessions s
  WHERE s.class_id = p_class_id
    AND s.attendance_date = p_attendance_date
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.session_status = 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi pada tanggal tersebut sudah final dan tidak dapat diambil alih.';
    END IF;

    UPDATE public.attendance_sessions
    SET
      taken_by = auth.uid(),
      is_substitute = true,
      substitute_reason = v_clean_reason,
      taken_over_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;

    INSERT INTO public.attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      NULL, v_result.id, NULL, 'SUBSTITUTE_TAKEOVER', to_jsonb(v_existing), to_jsonb(v_result), auth.uid(), v_clean_reason
    );

    RETURN v_result;
  END IF;

  INSERT INTO public.attendance_sessions (
    class_id,
    academic_year_id,
    attendance_date,
    created_by,
    taken_by,
    is_substitute,
    substitute_reason,
    taken_over_at,
    session_status
  ) VALUES (
    p_class_id,
    p_academic_year_id,
    p_attendance_date,
    auth.uid(),
    auth.uid(),
    true,
    v_clean_reason,
    now(),
    'draft'
  )
  RETURNING * INTO v_result;

  INSERT INTO public.attendance_logs (
    record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
  ) VALUES (
    NULL, v_result.id, NULL, 'SUBSTITUTE_TAKEOVER', NULL, to_jsonb(v_result), auth.uid(), v_clean_reason
  );

  RETURN v_result;
END;
$$;

-- 8. RPC Aman untuk Memilih Kelas saat Pengambilalihan Guru Pengganti & Membaca Nama Pengabsen
CREATE OR REPLACE FUNCTION public.list_classes_for_substitute_takeover()
RETURNS TABLE (id uuid, class_name text, grade smallint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role public.user_role;
BEGIN
  v_role := public.current_user_role();
  IF v_role IS NULL OR v_role NOT IN ('admin', 'guru', 'wali') THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;

  RETURN QUERY
  SELECT c.id, c.class_name, c.grade
  FROM public.classes c
  ORDER BY c.grade ASC, c.class_name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_teacher_names(p_teacher_ids uuid[])
RETURNS TABLE (id uuid, full_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name
  FROM public.profiles p
  WHERE p.id = ANY(p_teacher_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.take_over_attendance_session(uuid, date, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_classes_for_substitute_takeover() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_session_teacher_names(uuid[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.take_over_attendance_session(uuid, date, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_classes_for_substitute_takeover() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_session_teacher_names(uuid[]) TO authenticated, service_role;

-- 9. Perbarui RLS Policy pada students, attendance_sessions, dan attendance_records

-- students: Guru pengganti dapat melihat siswa kelas yang sedang diambil alih (draft)
DROP POLICY IF EXISTS students_select_scoped ON public.students;
CREATE POLICY students_select_scoped
  ON public.students
  FOR SELECT
  TO authenticated
  USING (
    public.can_view_class(class_id)
    OR EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.class_id = students.class_id
        AND s.session_status = 'draft'
        AND s.is_substitute = true
        AND s.taken_by = auth.uid()
        AND public.is_active_user()
    )
  );

-- attendance_sessions: Guru jam pertama & pengganti dapat baca/buat/ubah sesi draft kelasnya
DROP POLICY IF EXISTS attendance_sessions_select_scoped ON public.attendance_sessions;
CREATE POLICY attendance_sessions_select_scoped
  ON public.attendance_sessions
  FOR SELECT
  TO authenticated
  USING (
    public.can_view_class(class_id)
    OR (is_substitute = true AND taken_by = auth.uid() AND public.is_active_user())
  );

DROP POLICY IF EXISTS attendance_sessions_insert_admin_only ON public.attendance_sessions;
DROP POLICY IF EXISTS attendance_sessions_insert_authorized ON public.attendance_sessions;
CREATE POLICY attendance_sessions_insert_authorized
  ON public.attendance_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_take_attendance(class_id));

DROP POLICY IF EXISTS attendance_sessions_update_admin_only ON public.attendance_sessions;
DROP POLICY IF EXISTS attendance_sessions_update_authorized ON public.attendance_sessions;
CREATE POLICY attendance_sessions_update_authorized
  ON public.attendance_sessions
  FOR UPDATE
  TO authenticated
  USING (
    public.can_take_attendance(class_id)
    OR (is_substitute = true AND taken_by = auth.uid() AND public.is_active_user())
  )
  WITH CHECK (
    public.can_take_attendance(class_id)
    OR (is_substitute = true AND taken_by = auth.uid() AND public.is_active_user())
  );

-- attendance_records: Guru jam pertama, guru pengganti, dan Admin dapat kelola saat draft
DROP POLICY IF EXISTS attendance_records_select_scoped ON public.attendance_records;
CREATE POLICY attendance_records_select_scoped
  ON public.attendance_records
  FOR SELECT
  TO authenticated
  USING (
    public.can_view_class(class_id)
    OR public.can_manage_session_records(session_id)
  );

DROP POLICY IF EXISTS attendance_records_insert_admin_draft_only ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_insert_draft_authorized ON public.attendance_records;
CREATE POLICY attendance_records_insert_draft_authorized
  ON public.attendance_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_manage_session_records(session_id)
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );

DROP POLICY IF EXISTS attendance_records_update_admin_draft_only ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_update_draft_authorized ON public.attendance_records;
CREATE POLICY attendance_records_update_draft_authorized
  ON public.attendance_records
  FOR UPDATE
  TO authenticated
  USING (
    public.can_manage_session_records(session_id)
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  )
  WITH CHECK (
    public.can_manage_session_records(session_id)
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );

DROP POLICY IF EXISTS attendance_records_delete_admin_draft_only ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_delete_draft_authorized ON public.attendance_records;
CREATE POLICY attendance_records_delete_draft_authorized
  ON public.attendance_records
  FOR DELETE
  TO authenticated
  USING (
    public.can_manage_session_records(session_id)
    AND EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.session_status = 'draft'
    )
  );
