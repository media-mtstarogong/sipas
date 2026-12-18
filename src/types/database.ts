export type UserRole = 'admin' | 'guru' | 'wali' | 'piket' | 'kepala' | 'siswa';

export type AttendanceStatus = 'H' | 'S' | 'I' | 'A' | 'T';

export type SessionStatus = 'draft' | 'finalized';

export type StudentGender = 'L' | 'P';

export type TeacherMonitoringStatus =
  | 'hadir'
  | 'terlambat'
  | 'tidak_hadir'
  | 'digantikan'
  | 'kosong'
  | 'dibatalkan';

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AcademicYear {
  id: string;
  year_name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
  created_at: string;
}

export interface SchoolClass {
  id: string;
  class_name: string;
  grade: 7 | 8 | 9;
  homeroom_teacher_id: string | null;
  created_at: string;
}

export interface Student {
  id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: StudentGender | null;
  class_id: string;
  account_user_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClassTeacher {
  id: string;
  teacher_id: string;
  class_id: string;
  created_at: string;
}

export interface Subject {
  id: string;
  subject_code: string;
  subject_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PiketAssignment {
  id: string;
  teacher_id: string;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
}

export interface LessonSchedule {
  id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  period_number: number;
  jp_count: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduleBreakConfig {
  id: string;
  label: string;
  type: 'istirahat' | 'salat';
  start_time: string;
  end_time: string;
  is_active: boolean;
}

export interface ScheduleSettings {
  id: string;
  jp_duration_minutes: number;
  school_start_time: string;
  breaks: ScheduleBreakConfig[];
  updated_by: string | null;
  updated_at: string;
}

export interface AttendanceSession {
  id: string;
  class_id: string;
  academic_year_id: string;
  attendance_date: string;
  created_by: string;
  taken_by: string | null;
  is_substitute: boolean;
  substitute_reason: string | null;
  taken_over_at: string | null;
  session_status: SessionStatus;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceRecord {
  id: string;
  session_id: string;
  class_id: string;
  student_id: string;
  status: AttendanceStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubjectAttendanceSession {
  id: string;
  schedule_id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  scheduled_teacher_id: string;
  attendance_date: string;
  period_number: number;
  start_time: string;
  end_time: string;
  created_by: string;
  taken_by: string | null;
  is_substitute: boolean;
  substitute_reason: string | null;
  taken_over_at: string | null;
  session_status: SessionStatus;
  finalized_by: string | null;
  finalized_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubjectAttendanceRecord {
  id: string;
  session_id: string;
  class_id: string;
  student_id: string;
  status: AttendanceStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TeacherMonitoringRecord {
  id: string;
  schedule_id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  scheduled_teacher_id: string;
  monitoring_date: string;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  period_number: number;
  status: TeacherMonitoringStatus;
  substitute_teacher_id: string | null;
  notes: string | null;
  checked_by: string;
  checked_at: string;
  updated_by: string | null;
  updated_at: string;
}

export type AuditAction =
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'CORRECTION'
  | 'FINALIZE'
  | 'SUBSTITUTE_TAKEOVER';

export interface StudentQrToken {
  id: string;
  student_id: string;
  token_hash: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
}

export interface AttendanceLog {
  id: string;
  record_id: string | null;
  session_id: string | null;
  student_id: string | null;
  action: AuditAction;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_by: string | null;
  reason: string | null;
  changed_at: string;
}
