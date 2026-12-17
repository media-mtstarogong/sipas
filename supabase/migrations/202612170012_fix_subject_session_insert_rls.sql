-- ============================================================================
-- SIPAS (Sistem Informasi Presensi Siswa) - MTs Muhammadiyah Tarogong
-- Migrasi 12 (Perbaikan Aman RLS):
--   Memperbaiki policy SELECT pada `subject_attendance_sessions` agar tidak
--   melakukan query ulang ke dirinya sendiri di dalam fungsi STABLE
--   `can_view_subject_session(id)` saat `INSERT ... RETURNING` dijalankan oleh
--   Guru Mata Pelajaran maupun Guru Pengganti.
-- ============================================================================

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
