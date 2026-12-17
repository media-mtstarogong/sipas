-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 11 (Aman & Non-Destruktif):
--   1. Master Mata Pelajaran (subjects) & Penugasan Piket Harian (piket_assignments)
--   2. Jadwal Pelajaran Resmi Senin–Jumat (lesson_schedules)
--   3. Presensi Siswa Per Mata Pelajaran (subject_attendance_sessions,
--      subject_attendance_records, subject_attendance_logs)
--   4. Monitoring Kehadiran Guru oleh Guru Piket (teacher_monitoring_records,
--      teacher_monitoring_logs)
--   5. Penyesuaian RLS, multi-penugasan, RPC validasi/finalisasi/koreksi,
--      dan dukungan hapus data kelas lulus / hapus admin terkendali.
-- ============================================================================

-- 1. Enum Status Monitoring Kehadiran Guru
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type
    WHERE typname = 'teacher_monitoring_status'
      AND typnamespace = 'public'::regnamespace
  ) THEN
    CREATE TYPE public.teacher_monitoring_status AS ENUM (
      'hadir',
      'terlambat',
      'tidak_hadir',
      'digantikan',
      'kosong',
      'dibatalkan'
    );
  END IF;
END
$$;

-- 2. Tabel subjects (Mata Pelajaran)
CREATE TABLE IF NOT EXISTS public.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_code text NOT NULL UNIQUE CHECK (char_length(btrim(subject_code)) BETWEEN 2 AND 24),
  subject_name text NOT NULL CHECK (char_length(btrim(subject_name)) BETWEEN 2 AND 120),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subjects_active ON public.subjects (is_active);
CREATE INDEX IF NOT EXISTS idx_subjects_name ON public.subjects (subject_name);

DROP TRIGGER IF EXISTS trg_subjects_updated_at ON public.subjects;
CREATE TRIGGER trg_subjects_updated_at
  BEFORE UPDATE ON public.subjects
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Tabel piket_assignments (Jadwal Guru Piket Senin s.d. Jumat)
-- Memungkinkan satu akun (Guru / Wali Kelas / Guru Piket) bertugas piket pada hari tertentu.
CREATE TABLE IF NOT EXISTS public.piket_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT piket_assignments_teacher_day_unique UNIQUE (teacher_id, day_of_week)
);

CREATE INDEX IF NOT EXISTS idx_piket_assignments_teacher ON public.piket_assignments (teacher_id);
CREATE INDEX IF NOT EXISTS idx_piket_assignments_day ON public.piket_assignments (day_of_week) WHERE is_active = true;

-- 4. Tabel lesson_schedules (Jadwal Pelajaran Resmi Senin–Jumat)
CREATE TABLE IF NOT EXISTS public.lesson_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  period_number smallint NOT NULL CHECK (period_number BETWEEN 1 AND 12),
  start_time time NOT NULL,
  end_time time NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_schedules_time_order CHECK (end_time > start_time)
);

-- Maksimal satu jadwal aktif per kelas, hari, jam ke- pada tahun pelajaran yang sama
CREATE UNIQUE INDEX IF NOT EXISTS idx_lesson_schedules_active_slot
  ON public.lesson_schedules (academic_year_id, class_id, day_of_week, period_number)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_lesson_schedules_year_day ON public.lesson_schedules (academic_year_id, day_of_week) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_lesson_schedules_teacher ON public.lesson_schedules (teacher_id) WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_lesson_schedules_class ON public.lesson_schedules (class_id) WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_lesson_schedules_updated_at ON public.lesson_schedules;
CREATE TRIGGER trg_lesson_schedules_updated_at
  BEFORE UPDATE ON public.lesson_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Tabel teacher_monitoring_records & teacher_monitoring_logs
CREATE TABLE IF NOT EXISTS public.teacher_monitoring_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.lesson_schedules(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  scheduled_teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  monitoring_date date NOT NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
  period_number smallint NOT NULL CHECK (period_number BETWEEN 1 AND 12),
  status public.teacher_monitoring_status NOT NULL,
  substitute_teacher_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  notes text,
  checked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  checked_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_monitoring_unique_slot UNIQUE (schedule_id, monitoring_date),
  CONSTRAINT teacher_monitoring_substitute_required CHECK (
    status <> 'digantikan'
    OR (substitute_teacher_id IS NOT NULL AND substitute_teacher_id <> scheduled_teacher_id)
  )
);

CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_date ON public.teacher_monitoring_records (monitoring_date DESC);
CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_teacher ON public.teacher_monitoring_records (scheduled_teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_substitute ON public.teacher_monitoring_records (substitute_teacher_id) WHERE substitute_teacher_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_status ON public.teacher_monitoring_records (status);

DROP TRIGGER IF EXISTS trg_teacher_monitoring_updated_at ON public.teacher_monitoring_records;
CREATE TRIGGER trg_teacher_monitoring_updated_at
  BEFORE UPDATE ON public.teacher_monitoring_records
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.teacher_monitoring_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  monitoring_id uuid,
  schedule_id uuid,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'CORRECTION', 'DELETE')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_monitoring_logs_correction_reason CHECK (
    action <> 'CORRECTION' OR (reason IS NOT NULL AND char_length(btrim(reason)) >= 3)
  )
);

CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_logs_mid ON public.teacher_monitoring_logs (monitoring_id);
CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_logs_sid ON public.teacher_monitoring_logs (schedule_id);
CREATE INDEX IF NOT EXISTS idx_teacher_monitoring_logs_at ON public.teacher_monitoring_logs (changed_at DESC);

DROP TRIGGER IF EXISTS trg_teacher_monitoring_logs_immutable ON public.teacher_monitoring_logs;
CREATE TRIGGER trg_teacher_monitoring_logs_immutable
  BEFORE UPDATE OR DELETE ON public.teacher_monitoring_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_attendance_logs_mutation();

-- 6. Tabel subject_attendance_sessions, subject_attendance_records, subject_attendance_logs
CREATE TABLE IF NOT EXISTS public.subject_attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.lesson_schedules(id) ON DELETE RESTRICT,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id) ON DELETE RESTRICT,
  class_id uuid NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  scheduled_teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attendance_date date NOT NULL,
  period_number smallint NOT NULL CHECK (period_number BETWEEN 1 AND 12),
  start_time time NOT NULL,
  end_time time NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  taken_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_substitute boolean NOT NULL DEFAULT false,
  substitute_reason text,
  taken_over_at timestamptz,
  session_status public.session_status NOT NULL DEFAULT 'draft',
  finalized_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subject_attendance_sessions_schedule_date_unique UNIQUE (schedule_id, attendance_date),
  CONSTRAINT subject_attendance_sessions_id_class_unique UNIQUE (id, class_id),
  CONSTRAINT subject_attendance_sessions_substitute_reason_check CHECK (
    NOT is_substitute
    OR (substitute_reason IS NOT NULL AND char_length(btrim(substitute_reason)) >= 3)
  )
);

CREATE INDEX IF NOT EXISTS idx_subj_att_sessions_date ON public.subject_attendance_sessions (attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_subj_att_sessions_class_date ON public.subject_attendance_sessions (class_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_subj_att_sessions_subject ON public.subject_attendance_sessions (subject_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_sessions_teacher ON public.subject_attendance_sessions (scheduled_teacher_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_sessions_taken_by ON public.subject_attendance_sessions (taken_by);

DROP TRIGGER IF EXISTS trg_subj_att_sessions_updated_at ON public.subject_attendance_sessions;
CREATE TRIGGER trg_subj_att_sessions_updated_at
  BEFORE UPDATE ON public.subject_attendance_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.subject_attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL,
  class_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
  status public.attendance_status NOT NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subj_att_records_session_class_fkey
    FOREIGN KEY (session_id, class_id)
    REFERENCES public.subject_attendance_sessions(id, class_id)
    ON DELETE CASCADE,
  CONSTRAINT subj_att_records_session_student_unique
    UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_subj_att_records_session ON public.subject_attendance_records (session_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_records_student ON public.subject_attendance_records (student_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_records_class ON public.subject_attendance_records (class_id);

DROP TRIGGER IF EXISTS trg_subj_att_records_updated_at ON public.subject_attendance_records;
CREATE TRIGGER trg_subj_att_records_updated_at
  BEFORE UPDATE ON public.subject_attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.subject_attendance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid,
  session_id uuid,
  student_id uuid,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'CORRECTION', 'FINALIZE', 'SUBSTITUTE_TAKEOVER')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subj_att_logs_correction_reason_required CHECK (
    action <> 'CORRECTION' OR (reason IS NOT NULL AND char_length(btrim(reason)) >= 3)
  )
);

CREATE INDEX IF NOT EXISTS idx_subj_att_logs_session ON public.subject_attendance_logs (session_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_logs_student ON public.subject_attendance_logs (student_id);
CREATE INDEX IF NOT EXISTS idx_subj_att_logs_at ON public.subject_attendance_logs (changed_at DESC);

DROP TRIGGER IF EXISTS trg_subj_att_logs_immutable ON public.subject_attendance_logs;
CREATE TRIGGER trg_subj_att_logs_immutable
  BEFORE UPDATE OR DELETE ON public.subject_attendance_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_attendance_logs_mutation();

-- 7. Fungsi Helper Hak Akses Multi-Penugasan
CREATE OR REPLACE FUNCTION public.is_any_piket()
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
      AND (
        public.current_user_role()::text = 'piket'
        OR EXISTS (
          SELECT 1
          FROM public.piket_assignments pa
          WHERE pa.teacher_id = auth.uid()
            AND pa.is_active = true
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_piket_for_date(target_date date)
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
      AND EXTRACT(ISODOW FROM target_date)::int BETWEEN 1 AND 5
      AND (
        EXISTS (
          SELECT 1
          FROM public.piket_assignments pa
          WHERE pa.teacher_id = auth.uid()
            AND pa.is_active = true
            AND pa.day_of_week = EXTRACT(ISODOW FROM target_date)::smallint
        )
        OR (
          public.current_user_role()::text = 'piket'
          AND NOT EXISTS (
            SELECT 1
            FROM public.piket_assignments pa2
            WHERE pa2.teacher_id = auth.uid()
          )
        )
      )
    );
$$;

-- Perbarui can_view_class: tambahkan guru yang punya jadwal pelajaran aktif di kelas tersebut
-- atau ditunjuk sebagai guru pengganti pada kelas tersebut.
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
        OR EXISTS (
          SELECT 1
          FROM public.lesson_schedules ls
          WHERE ls.class_id = target_class_id
            AND ls.teacher_id = auth.uid()
            AND ls.is_active = true
        )
        OR EXISTS (
          SELECT 1
          FROM public.teacher_monitoring_records tmr
          WHERE tmr.class_id = target_class_id
            AND tmr.status = 'digantikan'
            AND tmr.substitute_teacher_id = auth.uid()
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

CREATE OR REPLACE FUNCTION public.can_take_subject_attendance(
  target_schedule_id uuid,
  target_date date
)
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
      AND (
        EXISTS (
          SELECT 1
          FROM public.lesson_schedules ls
          WHERE ls.id = target_schedule_id
            AND ls.is_active = true
            AND ls.teacher_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1
          FROM public.teacher_monitoring_records tmr
          WHERE tmr.schedule_id = target_schedule_id
            AND tmr.monitoring_date = target_date
            AND tmr.status = 'digantikan'
            AND tmr.substitute_teacher_id = auth.uid()
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_manage_subject_session_records(target_session_id uuid)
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
        FROM public.subject_attendance_sessions s
        WHERE s.id = target_session_id
          AND s.session_status = 'draft'
          AND (
            public.can_take_subject_attendance(s.schedule_id, s.attendance_date)
            OR (
              s.is_substitute = true
              AND s.taken_by = auth.uid()
              AND public.is_active_user()
            )
          )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_view_subject_session(target_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_admin()
    OR public.is_principal()
    OR EXISTS (
      SELECT 1
      FROM public.subject_attendance_sessions s
      WHERE s.id = target_session_id
        AND (
          public.can_take_subject_attendance(s.schedule_id, s.attendance_date)
          OR s.scheduled_teacher_id = auth.uid()
          OR s.taken_by = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.classes c
            WHERE c.id = s.class_id
              AND c.homeroom_teacher_id = auth.uid()
          )
          OR (
            public.is_student_account()
            AND EXISTS (
              SELECT 1
              FROM public.students st
              WHERE st.class_id = s.class_id
                AND st.account_user_id = auth.uid()
                AND st.is_active = true
            )
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_any_piket() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_piket_for_date(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_take_subject_attendance(uuid, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_subject_session_records(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_view_subject_session(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_any_piket() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_piket_for_date(date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_take_subject_attendance(uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_subject_session_records(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_view_subject_session(uuid) TO authenticated, service_role;

-- Daftar staf aktif (tanpa email/siswa) untuk dropdown jadwal & guru pengganti
CREATE OR REPLACE FUNCTION public.list_active_staff_names()
RETURNS TABLE (
  id uuid,
  full_name text,
  role public.user_role
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id, p.full_name, p.role
  FROM public.profiles p
  WHERE public.is_active_user()
    AND NOT public.is_student_account()
    AND p.is_active = true
    AND p.role::text <> 'siswa'
  ORDER BY p.full_name ASC;
$$;

REVOKE ALL ON FUNCTION public.list_active_staff_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_active_staff_names() TO authenticated, service_role;

-- 8. Trigger Validasi & Audit Log untuk Presensi Per Mata Pelajaran
CREATE OR REPLACE FUNCTION public.validate_subject_session_before_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sched public.lesson_schedules;
  v_year_start date;
  v_year_end date;
  v_mon_status public.teacher_monitoring_status;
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
      RAISE EXCEPTION 'Sesi presensi mapel yang sudah final tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT *
  INTO v_sched
  FROM public.lesson_schedules ls
  WHERE ls.id = NEW.schedule_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jadwal pelajaran tidak ditemukan.';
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

  IF EXTRACT(ISODOW FROM NEW.attendance_date)::smallint <> v_sched.day_of_week THEN
    RAISE EXCEPTION 'Tanggal presensi tidak sesuai dengan hari pada jadwal pelajaran yang dipilih.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_sched.is_active THEN
      RAISE EXCEPTION 'Jadwal pelajaran sudah nonaktif.';
    END IF;
    IF NEW.session_status = 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi baru harus berstatus draft terlebih dahulu.';
    END IF;

    SELECT tmr.status
    INTO v_mon_status
    FROM public.teacher_monitoring_records tmr
    WHERE tmr.schedule_id = NEW.schedule_id
      AND tmr.monitoring_date = NEW.attendance_date;

    IF v_mon_status IN ('dibatalkan', 'kosong') THEN
      RAISE EXCEPTION 'Jadwal pelajaran ini tercatat % oleh Guru Piket sehingga presensi siswa tidak dibuka.',
        CASE WHEN v_mon_status = 'dibatalkan' THEN 'Dibatalkan' ELSE 'Jam Kosong' END;
    END IF;

    NEW.academic_year_id := v_sched.academic_year_id;
    NEW.class_id := v_sched.class_id;
    NEW.subject_id := v_sched.subject_id;
    NEW.scheduled_teacher_id := v_sched.teacher_id;
    NEW.period_number := v_sched.period_number;
    NEW.start_time := v_sched.start_time;
    NEW.end_time := v_sched.end_time;
    NEW.taken_by := COALESCE(NEW.taken_by, auth.uid(), NEW.created_by);
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.session_status = 'finalized' THEN
    IF NEW.session_status <> 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi mapel yang sudah final tidak dapat dikembalikan ke draft.';
    END IF;
    IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
       OR NEW.class_id IS DISTINCT FROM OLD.class_id
       OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date THEN
      RAISE EXCEPTION 'Metadata sesi presensi mapel yang sudah final tidak dapat diubah.';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.session_status = 'draft' AND NEW.session_status = 'finalized' THEN
    IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
       OR NEW.class_id IS DISTINCT FROM OLD.class_id
       OR NEW.attendance_date IS DISTINCT FROM OLD.attendance_date THEN
      RAISE EXCEPTION 'Jadwal, kelas, atau tanggal tidak boleh diubah saat finalisasi.';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.students s WHERE s.class_id = NEW.class_id AND s.is_active = true
    ) THEN
      RAISE EXCEPTION 'Kelas belum memiliki siswa aktif sehingga sesi presensi tidak dapat difinalisasi.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.class_id = NEW.class_id
        AND s.is_active = true
        AND NOT EXISTS (
          SELECT 1
          FROM public.subject_attendance_records sar
          WHERE sar.session_id = NEW.id
            AND sar.student_id = s.id
        )
    ) THEN
      RAISE EXCEPTION 'Seluruh siswa aktif di kelas ini harus sudah tercatat (H/T/S/I/A) sebelum finalisasi.';
    END IF;

    NEW.taken_by := COALESCE(NEW.taken_by, OLD.taken_by, auth.uid(), NEW.created_by);
    NEW.finalized_by := COALESCE(NEW.finalized_by, auth.uid(), NEW.taken_by, NEW.created_by);
    NEW.finalized_at := COALESCE(NEW.finalized_at, now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subj_att_sessions_validate ON public.subject_attendance_sessions;
CREATE TRIGGER trg_subj_att_sessions_validate
  BEFORE INSERT OR UPDATE OR DELETE ON public.subject_attendance_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_subject_session_before_write();

CREATE OR REPLACE FUNCTION public.log_subject_session_finalize()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.session_status = 'draft' AND NEW.session_status = 'finalized' THEN
    INSERT INTO public.subject_attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      NULL, NEW.id, NULL, 'FINALIZE',
      jsonb_build_object('session_status', OLD.session_status),
      jsonb_build_object('session_status', NEW.session_status, 'finalized_at', NEW.finalized_at),
      COALESCE(auth.uid(), NEW.finalized_by, NEW.taken_by, NEW.created_by),
      'Finalisasi sesi presensi mata pelajaran'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subj_att_sessions_finalize_log ON public.subject_attendance_sessions;
CREATE TRIGGER trg_subj_att_sessions_finalize_log
  AFTER UPDATE ON public.subject_attendance_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.log_subject_session_finalize();

CREATE OR REPLACE FUNCTION public.validate_subject_record_before_write()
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
    FROM public.subject_attendance_sessions s
    WHERE s.id = OLD.session_id;

    IF v_session_status = 'finalized' THEN
      v_purge_mode := COALESCE(current_setting('sipas.graduation_purge_mode', true), '');
      v_admin_delete_mode := COALESCE(current_setting('sipas.admin_delete_mode', true), '');
      IF (v_purge_mode = 'on' OR v_admin_delete_mode = 'on') AND public.is_admin() THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'Catatan presensi mapel pada sesi final tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  SELECT s.session_status
  INTO v_session_status
  FROM public.subject_attendance_sessions s
  WHERE s.id = NEW.session_id
    AND s.class_id = NEW.class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi presensi mapel tidak ditemukan atau kelas tidak cocok.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_session_status <> 'draft' THEN
      RAISE EXCEPTION 'Tidak dapat menambahkan catatan pada sesi presensi mapel yang sudah final.';
    END IF;

    SELECT st.class_id, st.is_active
    INTO v_student_class_id, v_student_active
    FROM public.students st
    WHERE st.id = NEW.student_id;

    IF NOT FOUND OR NOT v_student_active OR v_student_class_id <> NEW.class_id THEN
      RAISE EXCEPTION 'Siswa harus aktif dan terdaftar pada kelas yang sama dengan sesi ini.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.class_id IS DISTINCT FROM OLD.class_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id THEN
    RAISE EXCEPTION 'Relasi sesi, kelas, dan siswa pada catatan presensi mapel tidak boleh diubah.';
  END IF;

  IF v_session_status = 'finalized' THEN
    v_correction_mode := COALESCE(current_setting('sipas.correction_mode', true), '');
    IF v_correction_mode <> 'on' OR NOT public.is_admin() THEN
      RAISE EXCEPTION 'Sesi presensi mapel sudah final. Gunakan koreksi khusus Administrator dengan alasan.';
    END IF;
    RETURN NEW;
  END IF;

  SELECT st.class_id, st.is_active
  INTO v_student_class_id, v_student_active
  FROM public.students st
  WHERE st.id = NEW.student_id;

  IF NOT FOUND OR NOT v_student_active OR v_student_class_id <> NEW.class_id THEN
    RAISE EXCEPTION 'Siswa harus aktif dan berada pada kelas yang sama.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subj_att_records_validate ON public.subject_attendance_records;
CREATE TRIGGER trg_subj_att_records_validate
  BEFORE INSERT OR UPDATE OR DELETE ON public.subject_attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_subject_record_before_write();

CREATE OR REPLACE FUNCTION public.log_subject_record_changes()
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
    INSERT INTO public.subject_attendance_logs (
      record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      NEW.id, NEW.session_id, NEW.student_id, 'INSERT', NULL, to_jsonb(NEW), auth.uid(), NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_reason := NULLIF(btrim(COALESCE(current_setting('sipas.delete_reason', true), '')), '');
    INSERT INTO public.subject_attendance_logs (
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

  INSERT INTO public.subject_attendance_logs (
    record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
  ) VALUES (
    NEW.id, NEW.session_id, NEW.student_id, v_action, to_jsonb(OLD), to_jsonb(NEW), auth.uid(), v_reason
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subj_att_records_audit ON public.subject_attendance_records;
CREATE TRIGGER trg_subj_att_records_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.subject_attendance_records
  FOR EACH ROW
  EXECUTE FUNCTION public.log_subject_record_changes();

-- 9. RPC Presensi Per Mapel (Finalisasi, Koreksi Admin, Pengambilalihan Pengganti, Hapus Admin)
CREATE OR REPLACE FUNCTION public.finalize_subject_attendance_session(p_session_id uuid)
RETURNS public.subject_attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session public.subject_attendance_sessions;
BEGIN
  SELECT *
  INTO v_session
  FROM public.subject_attendance_sessions s
  WHERE s.id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi presensi mata pelajaran tidak ditemukan.';
  END IF;

  IF NOT public.can_manage_subject_session_records(p_session_id) AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak berwenang memfinalisasi sesi presensi ini.';
  END IF;

  IF v_session.session_status = 'finalized' THEN
    RAISE EXCEPTION 'Sesi presensi ini sudah berstatus final.';
  END IF;

  UPDATE public.subject_attendance_sessions
  SET
    session_status = 'finalized',
    finalized_by = COALESCE(auth.uid(), v_session.taken_by, v_session.created_by),
    finalized_at = now()
  WHERE id = p_session_id
  RETURNING * INTO v_session;

  RETURN v_session;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_correct_subject_attendance_record(
  p_record_id uuid,
  p_new_status public.attendance_status,
  p_new_notes text,
  p_reason text
)
RETURNS public.subject_attendance_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_reason text;
  v_updated public.subject_attendance_records;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator yang dapat mengoreksi presensi final.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan koreksi wajib diisi minimal 3 karakter.';
  END IF;

  PERFORM set_config('sipas.correction_mode', 'on', true);
  PERFORM set_config('sipas.correction_reason', v_clean_reason, true);

  UPDATE public.subject_attendance_records
  SET
    status = p_new_status,
    notes = NULLIF(btrim(COALESCE(p_new_notes, '')), '')
  WHERE id = p_record_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan presensi mata pelajaran tidak ditemukan.';
  END IF;

  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.take_over_subject_attendance_session(
  p_schedule_id uuid,
  p_attendance_date date,
  p_reason text
)
RETURNS public.subject_attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_clean_reason text;
  v_sched public.lesson_schedules;
  v_existing public.subject_attendance_sessions;
  v_result public.subject_attendance_sessions;
BEGIN
  v_role := public.current_user_role()::text;
  IF v_role IS NULL OR v_role NOT IN ('admin', 'guru', 'wali', 'piket') THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki kewenangan mengambil alih sesi presensi.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan pengambilalihan guru pengganti wajib diisi minimal 3 karakter.';
  END IF;

  SELECT *
  INTO v_sched
  FROM public.lesson_schedules ls
  WHERE ls.id = p_schedule_id
    AND ls.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jadwal pelajaran tidak ditemukan atau tidak aktif.';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.subject_attendance_sessions s
  WHERE s.schedule_id = p_schedule_id
    AND s.attendance_date = p_attendance_date
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.session_status = 'finalized' THEN
      RAISE EXCEPTION 'Sesi presensi ini sudah difinalisasi dan tidak dapat diambil alih.';
    END IF;

    UPDATE public.subject_attendance_sessions
    SET
      taken_by = auth.uid(),
      is_substitute = true,
      substitute_reason = v_clean_reason,
      taken_over_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;
  ELSE
    INSERT INTO public.subject_attendance_sessions (
      schedule_id,
      academic_year_id,
      class_id,
      subject_id,
      scheduled_teacher_id,
      attendance_date,
      period_number,
      start_time,
      end_time,
      created_by,
      taken_by,
      is_substitute,
      substitute_reason,
      taken_over_at,
      session_status
    ) VALUES (
      v_sched.id,
      v_sched.academic_year_id,
      v_sched.class_id,
      v_sched.subject_id,
      v_sched.teacher_id,
      p_attendance_date,
      v_sched.period_number,
      v_sched.start_time,
      v_sched.end_time,
      auth.uid(),
      auth.uid(),
      true,
      v_clean_reason,
      now(),
      'draft'
    )
    RETURNING * INTO v_result;
  END IF;

  INSERT INTO public.subject_attendance_logs (
    record_id, session_id, student_id, action, old_data, new_data, changed_by, reason
  ) VALUES (
    NULL,
    v_result.id,
    NULL,
    'SUBSTITUTE_TAKEOVER',
    CASE
      WHEN v_existing.id IS NOT NULL THEN jsonb_build_object('previous_taken_by', v_existing.taken_by)
      ELSE NULL
    END,
    jsonb_build_object(
      'taken_by', v_result.taken_by,
      'is_substitute', true,
      'substitute_reason', v_clean_reason
    ),
    auth.uid(),
    v_clean_reason
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_subject_attendance_single_record(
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
  v_rec public.subject_attendance_records;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator yang dapat menghapus presensi.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan penghapusan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT *
  INTO v_rec
  FROM public.subject_attendance_records r
  WHERE r.id = p_record_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan presensi mapel tidak ditemukan.';
  END IF;

  PERFORM set_config('sipas.admin_delete_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', v_clean_reason, true);

  DELETE FROM public.subject_attendance_records WHERE id = p_record_id;

  RETURN jsonb_build_object('deleted_record_id', v_rec.id, 'session_id', v_rec.session_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_subject_attendance_scope(
  p_start_date date,
  p_end_date date,
  p_class_id uuid DEFAULT NULL,
  p_subject_id uuid DEFAULT NULL,
  p_student_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_reason text;
  v_session_ids uuid[];
  v_rec_ids uuid[];
  v_del_recs integer := 0;
  v_del_sessions integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator yang dapat menghapus data presensi.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Rentang tanggal tidak valid.';
  END IF;

  v_clean_reason := btrim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan penghapusan wajib diisi minimal 3 karakter.';
  END IF;

  PERFORM set_config('sipas.admin_delete_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', v_clean_reason, true);

  SELECT COALESCE(array_agg(s.id), ARRAY[]::uuid[])
  INTO v_session_ids
  FROM public.subject_attendance_sessions s
  WHERE s.attendance_date BETWEEN p_start_date AND p_end_date
    AND (p_class_id IS NULL OR s.class_id = p_class_id)
    AND (p_subject_id IS NULL OR s.subject_id = p_subject_id);

  IF COALESCE(array_length(v_session_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('deleted_records', 0, 'deleted_sessions', 0);
  END IF;

  IF p_student_id IS NOT NULL THEN
    SELECT COALESCE(array_agg(r.id), ARRAY[]::uuid[])
    INTO v_rec_ids
    FROM public.subject_attendance_records r
    WHERE r.session_id = ANY(v_session_ids)
      AND r.student_id = p_student_id;

    IF COALESCE(array_length(v_rec_ids, 1), 0) > 0 THEN
      DELETE FROM public.subject_attendance_records WHERE id = ANY(v_rec_ids);
      GET DIAGNOSTICS v_del_recs = ROW_COUNT;
    END IF;
  ELSE
    SELECT COALESCE(array_agg(r.id), ARRAY[]::uuid[])
    INTO v_rec_ids
    FROM public.subject_attendance_records r
    WHERE r.session_id = ANY(v_session_ids);

    IF COALESCE(array_length(v_rec_ids, 1), 0) > 0 THEN
      DELETE FROM public.subject_attendance_records WHERE id = ANY(v_rec_ids);
      GET DIAGNOSTICS v_del_recs = ROW_COUNT;
    END IF;

    DELETE FROM public.subject_attendance_sessions WHERE id = ANY(v_session_ids);
    GET DIAGNOSTICS v_del_sessions = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'deleted_records', v_del_recs,
    'deleted_sessions', v_del_sessions
  );
END;
$$;

-- 10. RPC Pencatatan & Koreksi Monitoring Kehadiran Guru (oleh Guru Piket / Admin)
CREATE OR REPLACE FUNCTION public.record_teacher_monitoring(
  p_schedule_id uuid,
  p_monitoring_date date,
  p_status public.teacher_monitoring_status,
  p_substitute_teacher_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS public.teacher_monitoring_records
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sched public.lesson_schedules;
  v_year_start date;
  v_year_end date;
  v_existing public.teacher_monitoring_records;
  v_result public.teacher_monitoring_records;
  v_clean_notes text;
  v_clean_reason text;
  v_sub_valid boolean;
BEGIN
  IF NOT (public.is_admin() OR public.is_piket_for_date(p_monitoring_date)) THEN
    RAISE EXCEPTION 'Akses ditolak: Anda tidak bertugas sebagai Guru Piket pada tanggal % atau bukan Administrator.', p_monitoring_date;
  END IF;

  SELECT *
  INTO v_sched
  FROM public.lesson_schedules ls
  WHERE ls.id = p_schedule_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Jadwal pelajaran tidak ditemukan.';
  END IF;

  IF NOT v_sched.is_active THEN
    RAISE EXCEPTION 'Jadwal pelajaran ini sudah dinonaktifkan.';
  END IF;

  SELECT ay.start_date, ay.end_date
  INTO v_year_start, v_year_end
  FROM public.academic_years ay
  WHERE ay.id = v_sched.academic_year_id;

  IF p_monitoring_date < v_year_start OR p_monitoring_date > v_year_end THEN
    RAISE EXCEPTION 'Tanggal pemeriksaan berada di luar rentang tahun pelajaran.';
  END IF;

  IF EXTRACT(ISODOW FROM p_monitoring_date)::smallint <> v_sched.day_of_week THEN
    RAISE EXCEPTION 'Tanggal pemeriksaan tidak cocok dengan hari pada jadwal pelajaran.';
  END IF;

  IF p_status = 'digantikan' THEN
    IF p_substitute_teacher_id IS NULL THEN
      RAISE EXCEPTION 'Guru pengganti wajib dipilih apabila status adalah Digantikan Guru Lain.';
    END IF;
    IF p_substitute_teacher_id = v_sched.teacher_id THEN
      RAISE EXCEPTION 'Guru pengganti tidak boleh sama dengan guru yang dijadwalkan.';
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = p_substitute_teacher_id
        AND p.is_active = true
        AND p.role::text <> 'siswa'
    ) INTO v_sub_valid;

    IF NOT v_sub_valid THEN
      RAISE EXCEPTION 'Guru pengganti yang dipilih tidak aktif atau tidak valid.';
    END IF;
  END IF;

  v_clean_notes := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_clean_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');

  SELECT *
  INTO v_existing
  FROM public.teacher_monitoring_records tmr
  WHERE tmr.schedule_id = p_schedule_id
    AND tmr.monitoring_date = p_monitoring_date
  FOR UPDATE;

  IF FOUND THEN
    -- Setiap perubahan status setelah dicatat wajib menyertakan alasan koreksi untuk audit log
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 THEN
      RAISE EXCEPTION 'Koreksi hasil pemeriksaan guru wajib menyertakan alasan minimal 3 karakter.';
    END IF;

    UPDATE public.teacher_monitoring_records
    SET
      status = p_status,
      substitute_teacher_id = CASE WHEN p_status = 'digantikan' THEN p_substitute_teacher_id ELSE NULL END,
      notes = v_clean_notes,
      updated_by = auth.uid()
    WHERE id = v_existing.id
    RETURNING * INTO v_result;

    INSERT INTO public.teacher_monitoring_logs (
      monitoring_id, schedule_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      v_result.id,
      v_result.schedule_id,
      'CORRECTION',
      to_jsonb(v_existing),
      to_jsonb(v_result),
      auth.uid(),
      v_clean_reason
    );
  ELSE
    INSERT INTO public.teacher_monitoring_records (
      schedule_id,
      academic_year_id,
      class_id,
      subject_id,
      scheduled_teacher_id,
      monitoring_date,
      day_of_week,
      period_number,
      status,
      substitute_teacher_id,
      notes,
      checked_by,
      checked_at
    ) VALUES (
      v_sched.id,
      v_sched.academic_year_id,
      v_sched.class_id,
      v_sched.subject_id,
      v_sched.teacher_id,
      p_monitoring_date,
      v_sched.day_of_week,
      v_sched.period_number,
      p_status,
      CASE WHEN p_status = 'digantikan' THEN p_substitute_teacher_id ELSE NULL END,
      v_clean_notes,
      auth.uid(),
      now()
    )
    RETURNING * INTO v_result;

    INSERT INTO public.teacher_monitoring_logs (
      monitoring_id, schedule_id, action, old_data, new_data, changed_by, reason
    ) VALUES (
      v_result.id,
      v_result.schedule_id,
      'INSERT',
      NULL,
      to_jsonb(v_result),
      auth.uid(),
      COALESCE(v_clean_reason, 'Pemeriksaan awal oleh Guru Piket')
    );
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_subject_attendance_session(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_correct_subject_attendance_record(uuid, public.attendance_status, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.take_over_subject_attendance_session(uuid, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_subject_attendance_single_record(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_subject_attendance_scope(date, date, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_teacher_monitoring(uuid, date, public.teacher_monitoring_status, uuid, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.finalize_subject_attendance_session(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_correct_subject_attendance_record(uuid, public.attendance_status, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.take_over_subject_attendance_session(uuid, date, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_subject_attendance_single_record(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_delete_subject_attendance_scope(date, date, uuid, uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_teacher_monitoring(uuid, date, public.teacher_monitoring_status, uuid, text, text) TO authenticated, service_role;

-- 11. Perbarui RPC Penghapusan Kelulusan (0008) agar ikut membersihkan presensi mapel & jadwal kelas lulus
CREATE OR REPLACE FUNCTION public.admin_purge_graduated_students(
  p_student_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_ids uuid[];
  v_deleted_students integer := 0;
  v_deleted_records integer := 0;
  v_deleted_subj_records integer := 0;
  v_deleted_qr integer := 0;
  v_linked_user_ids uuid[];
  v_orphan_user_ids uuid[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator yang dapat menghapus siswa lulus.';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT s.id), ARRAY[]::uuid[])
  INTO v_clean_ids
  FROM public.students s
  WHERE s.id = ANY(COALESCE(p_student_ids, ARRAY[]::uuid[]));

  IF COALESCE(array_length(v_clean_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu siswa yang valid untuk dihapus.';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT s.account_user_id), ARRAY[]::uuid[])
  INTO v_linked_user_ids
  FROM public.students s
  WHERE s.id = ANY(v_clean_ids)
    AND s.account_user_id IS NOT NULL;

  PERFORM set_config('sipas.graduation_purge_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', 'Penghapusan data siswa lulus oleh Administrator', true);

  DELETE FROM public.attendance_records WHERE student_id = ANY(v_clean_ids);
  GET DIAGNOSTICS v_deleted_records = ROW_COUNT;

  DELETE FROM public.subject_attendance_records WHERE student_id = ANY(v_clean_ids);
  GET DIAGNOSTICS v_deleted_subj_records = ROW_COUNT;

  DELETE FROM public.student_qr_tokens WHERE student_id = ANY(v_clean_ids);
  GET DIAGNOSTICS v_deleted_qr = ROW_COUNT;

  DELETE FROM public.students WHERE id = ANY(v_clean_ids);
  GET DIAGNOSTICS v_deleted_students = ROW_COUNT;

  IF COALESCE(array_length(v_linked_user_ids, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(p.id), ARRAY[]::uuid[])
    INTO v_orphan_user_ids
    FROM public.profiles p
    WHERE p.id = ANY(v_linked_user_ids)
      AND p.role::text = 'siswa'
      AND NOT EXISTS (
        SELECT 1 FROM public.students st WHERE st.account_user_id = p.id
      );

    IF COALESCE(array_length(v_orphan_user_ids, 1), 0) > 0 THEN
      DELETE FROM public.profiles WHERE id = ANY(v_orphan_user_ids);
    END IF;
  ELSE
    v_orphan_user_ids := ARRAY[]::uuid[];
  END IF;

  RETURN jsonb_build_object(
    'deleted_students', v_deleted_students,
    'deleted_records', v_deleted_records + v_deleted_subj_records,
    'deleted_qr_tokens', v_deleted_qr,
    'orphan_user_ids', to_jsonb(COALESCE(v_orphan_user_ids, ARRAY[]::uuid[]))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_purge_graduated_class(
  p_class_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cls public.classes;
  v_student_ids uuid[];
  v_linked_user_ids uuid[];
  v_orphan_user_ids uuid[];
  v_deleted_students integer := 0;
  v_deleted_records integer := 0;
  v_deleted_sessions integer := 0;
  v_deleted_subj_records integer := 0;
  v_deleted_subj_sessions integer := 0;
  v_deleted_qr integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Administrator yang dapat menghapus kelas lulus.';
  END IF;

  SELECT *
  INTO v_cls
  FROM public.classes c
  WHERE c.id = p_class_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kelas tidak ditemukan.';
  END IF;

  IF v_cls.grade <> 9 THEN
    RAISE EXCEPTION 'Penghapusan kelas lulus hanya diperbolehkan untuk kelas tingkat akhir (Kelas 9). Kelas ini tingkat %.', v_cls.grade;
  END IF;

  SELECT
    COALESCE(array_agg(s.id), ARRAY[]::uuid[]),
    COALESCE(array_agg(DISTINCT s.account_user_id) FILTER (WHERE s.account_user_id IS NOT NULL), ARRAY[]::uuid[])
  INTO v_student_ids, v_linked_user_ids
  FROM public.students s
  WHERE s.class_id = p_class_id;

  PERFORM set_config('sipas.graduation_purge_mode', 'on', true);
  PERFORM set_config('sipas.delete_reason', format('Penghapusan data kelas lulus %s oleh Administrator', v_cls.class_name), true);

  DELETE FROM public.attendance_records WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_records = ROW_COUNT;

  DELETE FROM public.attendance_sessions WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_sessions = ROW_COUNT;

  DELETE FROM public.subject_attendance_records WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_subj_records = ROW_COUNT;

  DELETE FROM public.subject_attendance_sessions WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_subj_sessions = ROW_COUNT;

  DELETE FROM public.teacher_monitoring_records WHERE class_id = p_class_id;
  DELETE FROM public.lesson_schedules WHERE class_id = p_class_id;

  IF COALESCE(array_length(v_student_ids, 1), 0) > 0 THEN
    DELETE FROM public.student_qr_tokens WHERE student_id = ANY(v_student_ids);
    GET DIAGNOSTICS v_deleted_qr = ROW_COUNT;
  END IF;

  DELETE FROM public.students WHERE class_id = p_class_id;
  GET DIAGNOSTICS v_deleted_students = ROW_COUNT;

  DELETE FROM public.class_teachers WHERE class_id = p_class_id;
  DELETE FROM public.classes WHERE id = p_class_id;

  IF COALESCE(array_length(v_linked_user_ids, 1), 0) > 0 THEN
    SELECT COALESCE(array_agg(p.id), ARRAY[]::uuid[])
    INTO v_orphan_user_ids
    FROM public.profiles p
    WHERE p.id = ANY(v_linked_user_ids)
      AND p.role::text = 'siswa'
      AND NOT EXISTS (
        SELECT 1 FROM public.students st WHERE st.account_user_id = p.id
      );

    IF COALESCE(array_length(v_orphan_user_ids, 1), 0) > 0 THEN
      DELETE FROM public.profiles WHERE id = ANY(v_orphan_user_ids);
    END IF;
  ELSE
    v_orphan_user_ids := ARRAY[]::uuid[];
  END IF;

  RETURN jsonb_build_object(
    'class_name', v_cls.class_name,
    'deleted_students', v_deleted_students,
    'deleted_records', v_deleted_records + v_deleted_subj_records,
    'deleted_sessions', v_deleted_sessions + v_deleted_subj_sessions,
    'deleted_qr_tokens', v_deleted_qr,
    'orphan_user_ids', to_jsonb(COALESCE(v_orphan_user_ids, ARRAY[]::uuid[]))
  );
END;
$$;

-- 12. Grants & Row Level Security (RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subjects TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.piket_assignments TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lesson_schedules TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.teacher_monitoring_records TO authenticated, service_role;
GRANT SELECT, INSERT ON public.teacher_monitoring_logs TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subject_attendance_sessions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subject_attendance_records TO authenticated, service_role;
GRANT SELECT, INSERT ON public.subject_attendance_logs TO authenticated, service_role;

ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.piket_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_monitoring_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_monitoring_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_attendance_logs ENABLE ROW LEVEL SECURITY;

-- Perbarui policy classes_select_scoped agar Guru Piket juga dapat melihat nama kelas 7A–9B
DROP POLICY IF EXISTS classes_select_scoped ON public.classes;
CREATE POLICY classes_select_scoped
  ON public.classes
  FOR SELECT
  TO authenticated
  USING (
    public.can_view_class(id)
    OR public.is_any_piket()
    OR (
      NOT public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.attendance_sessions s
        WHERE s.class_id = classes.id
          AND s.session_status = 'draft'
          AND s.is_substitute = true
          AND s.taken_by = auth.uid()
          AND public.is_active_user()
      )
    )
  );

-- subjects RLS
DROP POLICY IF EXISTS subjects_select_active ON public.subjects;
CREATE POLICY subjects_select_active
  ON public.subjects
  FOR SELECT
  TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS subjects_admin_write ON public.subjects;
CREATE POLICY subjects_admin_write
  ON public.subjects
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- piket_assignments RLS
DROP POLICY IF EXISTS piket_assignments_select_scoped ON public.piket_assignments;
CREATE POLICY piket_assignments_select_scoped
  ON public.piket_assignments
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR public.is_any_piket()
    OR teacher_id = auth.uid()
  );

DROP POLICY IF EXISTS piket_assignments_admin_write ON public.piket_assignments;
CREATE POLICY piket_assignments_admin_write
  ON public.piket_assignments
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- lesson_schedules RLS
DROP POLICY IF EXISTS lesson_schedules_select_scoped ON public.lesson_schedules;
CREATE POLICY lesson_schedules_select_scoped
  ON public.lesson_schedules
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR public.is_any_piket()
    OR (
      public.is_active_user()
      AND NOT public.is_student_account()
      AND (
        teacher_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.classes c
          WHERE c.id = lesson_schedules.class_id
            AND c.homeroom_teacher_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1
          FROM public.teacher_monitoring_records tmr
          WHERE tmr.schedule_id = lesson_schedules.id
            AND tmr.status = 'digantikan'
            AND tmr.substitute_teacher_id = auth.uid()
        )
      )
    )
    OR (
      public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.students st
        WHERE st.class_id = lesson_schedules.class_id
          AND st.account_user_id = auth.uid()
          AND st.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS lesson_schedules_admin_write ON public.lesson_schedules;
CREATE POLICY lesson_schedules_admin_write
  ON public.lesson_schedules
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- teacher_monitoring_records RLS (hanya dibaca; penulisan lewat RPC record_teacher_monitoring)
DROP POLICY IF EXISTS teacher_monitoring_select_scoped ON public.teacher_monitoring_records;
CREATE POLICY teacher_monitoring_select_scoped
  ON public.teacher_monitoring_records
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR public.is_any_piket()
    OR (
      public.is_active_user()
      AND NOT public.is_student_account()
      AND (
        scheduled_teacher_id = auth.uid()
        OR substitute_teacher_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.classes c
          WHERE c.id = teacher_monitoring_records.class_id
            AND c.homeroom_teacher_id = auth.uid()
        )
      )
    )
    OR (
      public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.students st
        WHERE st.class_id = teacher_monitoring_records.class_id
          AND st.account_user_id = auth.uid()
          AND st.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS teacher_monitoring_admin_all ON public.teacher_monitoring_records;
CREATE POLICY teacher_monitoring_admin_all
  ON public.teacher_monitoring_records
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- teacher_monitoring_logs RLS
DROP POLICY IF EXISTS teacher_monitoring_logs_select_scoped ON public.teacher_monitoring_logs;
CREATE POLICY teacher_monitoring_logs_select_scoped
  ON public.teacher_monitoring_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR public.is_any_piket()
  );

-- subject_attendance_sessions RLS (evaluasi langsung kolom baris agar INSERT ... RETURNING lolos untuk Guru & Pengganti)
DROP POLICY IF EXISTS subj_att_sessions_select_scoped ON public.subject_attendance_sessions;
CREATE POLICY subj_att_sessions_select_scoped
  ON public.subject_attendance_sessions
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
    OR public.can_take_subject_attendance(schedule_id, attendance_date)
    OR scheduled_teacher_id = auth.uid()
    OR taken_by = auth.uid()
    OR created_by = auth.uid()
    OR (
      public.is_active_user()
      AND NOT public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.classes c
        WHERE c.id = subject_attendance_sessions.class_id
          AND c.homeroom_teacher_id = auth.uid()
      )
    )
    OR (
      public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.students st
        WHERE st.class_id = subject_attendance_sessions.class_id
          AND st.account_user_id = auth.uid()
          AND st.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS subj_att_sessions_insert_scoped ON public.subject_attendance_sessions;
CREATE POLICY subj_att_sessions_insert_scoped
  ON public.subject_attendance_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_take_subject_attendance(schedule_id, attendance_date)
    AND created_by = auth.uid()
  );

DROP POLICY IF EXISTS subj_att_sessions_update_scoped ON public.subject_attendance_sessions;
CREATE POLICY subj_att_sessions_update_scoped
  ON public.subject_attendance_sessions
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_subject_session_records(id))
  WITH CHECK (public.can_manage_subject_session_records(id));

DROP POLICY IF EXISTS subj_att_sessions_delete_admin ON public.subject_attendance_sessions;
CREATE POLICY subj_att_sessions_delete_admin
  ON public.subject_attendance_sessions
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- subject_attendance_records RLS
DROP POLICY IF EXISTS subj_att_records_select_scoped ON public.subject_attendance_records;
CREATE POLICY subj_att_records_select_scoped
  ON public.subject_attendance_records
  FOR SELECT
  TO authenticated
  USING (
    (
      public.is_student_account()
      AND EXISTS (
        SELECT 1
        FROM public.students st
        WHERE st.id = subject_attendance_records.student_id
          AND st.account_user_id = auth.uid()
          AND st.is_active = true
      )
    )
    OR (
      NOT public.is_student_account()
      AND public.can_view_subject_session(session_id)
    )
  );

DROP POLICY IF EXISTS subj_att_records_insert_scoped ON public.subject_attendance_records;
CREATE POLICY subj_att_records_insert_scoped
  ON public.subject_attendance_records
  FOR INSERT
  TO authenticated
  WITH CHECK (public.can_manage_subject_session_records(session_id));

DROP POLICY IF EXISTS subj_att_records_update_scoped ON public.subject_attendance_records;
CREATE POLICY subj_att_records_update_scoped
  ON public.subject_attendance_records
  FOR UPDATE
  TO authenticated
  USING (public.can_manage_subject_session_records(session_id))
  WITH CHECK (public.can_manage_subject_session_records(session_id));

DROP POLICY IF EXISTS subj_att_records_delete_scoped ON public.subject_attendance_records;
CREATE POLICY subj_att_records_delete_scoped
  ON public.subject_attendance_records
  FOR DELETE
  TO authenticated
  USING (public.can_manage_subject_session_records(session_id));

-- subject_attendance_logs RLS
DROP POLICY IF EXISTS subj_att_logs_select_scoped ON public.subject_attendance_logs;
CREATE POLICY subj_att_logs_select_scoped
  ON public.subject_attendance_logs
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR public.is_principal()
  );

DROP POLICY IF EXISTS subj_att_logs_insert_authenticated ON public.subject_attendance_logs;
CREATE POLICY subj_att_logs_insert_authenticated
  ON public.subject_attendance_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (false);
