-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 13 (Aman & Non-Destruktif):
--   1. Tabel `schedule_settings`: pengaturan durasi 1 JP (default 35 menit),
--      waktu mulai pelajaran, serta daftar waktu istirahat & istirahat salat.
--   2. Tambah kolom `jp_count` pada `lesson_schedules`.
--   3. Validasi anti-bentrok waktu kelas & anti-bentrok waktu guru di tingkat
--      database (`trg_lesson_schedules_validate_conflicts`).
--   4. Melonggarkan batas `period_number` hingga 24 untuk fleksibilitas JP.
-- ============================================================================

-- 1. Tabel Pengaturan Durasi & Istirahat Jadwal Pelajaran (Singleton)
CREATE TABLE IF NOT EXISTS public.schedule_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  is_singleton boolean NOT NULL DEFAULT true UNIQUE CHECK (is_singleton = true),
  jp_duration_minutes smallint NOT NULL DEFAULT 35 CHECK (jp_duration_minutes BETWEEN 10 AND 120),
  school_start_time time NOT NULL DEFAULT '07:00',
  breaks jsonb NOT NULL DEFAULT '[
    {"id":"break-1","label":"Istirahat Pertama","type":"istirahat","start_time":"09:20","end_time":"09:40","is_active":true},
    {"id":"break-2","label":"Istirahat Salat Dzuhur","type":"salat","start_time":"12:00","end_time":"12:30","is_active":true}
  ]'::jsonb,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_schedule_settings_updated_at ON public.schedule_settings;
CREATE TRIGGER trg_schedule_settings_updated_at
  BEFORE UPDATE ON public.schedule_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.schedule_settings (is_singleton, jp_duration_minutes, school_start_time)
VALUES (true, 35, '07:00')
ON CONFLICT (is_singleton) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_settings TO authenticated, service_role;
ALTER TABLE public.schedule_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS schedule_settings_select_staff ON public.schedule_settings;
CREATE POLICY schedule_settings_select_staff
  ON public.schedule_settings
  FOR SELECT
  TO authenticated
  USING (public.is_active_user() AND NOT public.is_student_account());

DROP POLICY IF EXISTS schedule_settings_admin_write ON public.schedule_settings;
CREATE POLICY schedule_settings_admin_write
  ON public.schedule_settings
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Tambah kolom jp_count pada lesson_schedules & sesuaikan indeks/constraint
ALTER TABLE public.lesson_schedules
  ADD COLUMN IF NOT EXISTS jp_count smallint NOT NULL DEFAULT 1;

ALTER TABLE public.lesson_schedules
  DROP CONSTRAINT IF EXISTS lesson_schedules_jp_count_check;
ALTER TABLE public.lesson_schedules
  ADD CONSTRAINT lesson_schedules_jp_count_check
  CHECK (jp_count BETWEEN 1 AND 12);

ALTER TABLE public.lesson_schedules
  DROP CONSTRAINT IF EXISTS lesson_schedules_period_number_check;
ALTER TABLE public.lesson_schedules
  ADD CONSTRAINT lesson_schedules_period_number_check
  CHECK (period_number BETWEEN 1 AND 24);

ALTER TABLE public.subject_attendance_sessions
  DROP CONSTRAINT IF EXISTS subject_attendance_sessions_period_number_check;
ALTER TABLE public.subject_attendance_sessions
  ADD CONSTRAINT subject_attendance_sessions_period_number_check
  CHECK (period_number BETWEEN 1 AND 24);

ALTER TABLE public.teacher_monitoring_records
  DROP CONSTRAINT IF EXISTS teacher_monitoring_records_period_number_check;
ALTER TABLE public.teacher_monitoring_records
  ADD CONSTRAINT teacher_monitoring_records_period_number_check
  CHECK (period_number BETWEEN 1 AND 24);

-- Ganti indeks unik period_number lama dengan indeks pencarian waktu
-- (Validasi bentrok kelas & guru ditangani presisi berdasarkan rentang jam)
DROP INDEX IF EXISTS public.idx_lesson_schedules_active_slot;
CREATE INDEX IF NOT EXISTS idx_lesson_schedules_class_day_time
  ON public.lesson_schedules (academic_year_id, class_id, day_of_week, start_time)
  WHERE is_active = true;

-- 3. Trigger Validasi Anti-Bentrok Kelas & Guru pada Database
CREATE OR REPLACE FUNCTION public.validate_lesson_schedule_conflicts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_conflict_subject text;
  v_conflict_class text;
BEGIN
  IF NEW.end_time <= NEW.start_time THEN
    RAISE EXCEPTION 'Jam selesai harus lebih akhir daripada jam mulai.';
  END IF;

  IF NOT NEW.is_active THEN
    RETURN NEW;
  END IF;

  -- Cek bentrok kelas pada hari & tahun pelajaran yang sama
  SELECT COALESCE(sub.subject_name, 'Mata Pelajaran lain')
  INTO v_conflict_subject
  FROM public.lesson_schedules s
  LEFT JOIN public.subjects sub ON sub.id = s.subject_id
  WHERE s.id IS DISTINCT FROM NEW.id
    AND s.academic_year_id = NEW.academic_year_id
    AND s.class_id = NEW.class_id
    AND s.day_of_week = NEW.day_of_week
    AND s.is_active = true
    AND NEW.start_time < s.end_time
    AND NEW.end_time > s.start_time
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Jadwal kelas bentrok dengan pelajaran "%" pada waktu yang sama.', v_conflict_subject;
  END IF;

  -- Cek bentrok guru pengampu pada waktu yang sama di kelas manapun
  SELECT COALESCE(cls.class_name, 'kelas lain')
  INTO v_conflict_class
  FROM public.lesson_schedules s
  LEFT JOIN public.classes cls ON cls.id = s.class_id
  WHERE s.id IS DISTINCT FROM NEW.id
    AND s.academic_year_id = NEW.academic_year_id
    AND s.teacher_id = NEW.teacher_id
    AND s.day_of_week = NEW.day_of_week
    AND s.is_active = true
    AND NEW.start_time < s.end_time
    AND NEW.end_time > s.start_time
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Jadwal guru bentrok: guru pengampu sudah dijadwalkan mengajar di Kelas % pada waktu tersebut.', v_conflict_class;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lesson_schedules_validate_conflicts ON public.lesson_schedules;
CREATE TRIGGER trg_lesson_schedules_validate_conflicts
  BEFORE INSERT OR UPDATE ON public.lesson_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_lesson_schedule_conflicts();
