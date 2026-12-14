-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 7 (Aman & Non-Destruktif):
--   1. Menautkan siswa dengan akun login orang tua/siswa (students.account_user_id)
--   2. Kebijakan RLS ketat agar akun 'siswa' HANYA dapat membaca:
--      - data profilnya sendiri
--      - data siswa miliknya sendiri (bukan teman sekelas atau kelas lain)
--      - kelas & sesi miliknya, serta catatan presensi miliknya sendiri (read-only)
--   3. Memastikan akun 'siswa' tidak pernah bisa melihat audit log, token QR,
--      daftar guru, atau mengubah/mengambil alih sesi presensi.
-- ============================================================================

-- 1. Tambah kolom tautan akun siswa/orang tua pada tabel students
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS account_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_students_account_user_id
  ON public.students (account_user_id)
  WHERE account_user_id IS NOT NULL;

-- 2. Helper keamanan untuk role siswa/orang tua
CREATE OR REPLACE FUNCTION public.is_student_account()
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
      AND p.role::text = 'siswa'
      AND p.is_active = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_student_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_student_account() TO authenticated, service_role;

-- 3. Perbarui can_view_class: akun siswa hanya boleh membaca kelas tempat anaknya terdaftar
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
        OR (
          public.is_student_account()
          AND EXISTS (
            SELECT 1
            FROM public.students st
            WHERE st.class_id = target_class_id
              AND st.account_user_id = auth.uid()
              AND st.is_active = true
          )
        )
      )
    );
$$;

-- 4. Defense-in-depth: pastikan akun 'siswa' tidak pernah lolos helper penulisan presensi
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
      AND NOT public.is_student_account()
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
    OR (
      NOT public.is_student_account()
      AND EXISTS (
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
      )
    );
$$;

-- 5. Perbarui RLS SELECT pada students:
--    Jika role = 'siswa', HANYA baris siswa dengan account_user_id = auth.uid() yang boleh dibaca!
DROP POLICY IF EXISTS students_select_scoped ON public.students;
CREATE POLICY students_select_scoped
  ON public.students
  FOR SELECT
  TO authenticated
  USING (
    (
      public.is_student_account()
      AND account_user_id = auth.uid()
      AND is_active = true
    )
    OR (
      NOT public.is_student_account()
      AND (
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
      )
    )
  );

-- 6. Perbarui RLS SELECT pada attendance_records:
--    Jika role = 'siswa', HANYA catatan milik siswa yang tertaut ke auth.uid() yang boleh dibaca!
DROP POLICY IF EXISTS attendance_records_select_scoped ON public.attendance_records;
CREATE POLICY attendance_records_select_scoped
  ON public.attendance_records
  FOR SELECT
  TO authenticated
  USING (
    (
      public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.students st
        WHERE st.id = attendance_records.student_id
          AND st.account_user_id = auth.uid()
          AND st.is_active = true
      )
    )
    OR (
      NOT public.is_student_account()
      AND (
        public.can_view_class(class_id)
        OR public.can_manage_session_records(session_id)
      )
    )
  );
