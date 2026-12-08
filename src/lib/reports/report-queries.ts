import {
  aggregateStudentAttendance,
  calculateAttendancePercentage,
  createEmptyCounts,
  type StatusCounts,
  type StudentRecapRow,
} from '@/lib/reports/attendance-aggregation';
import { createClient } from '@/lib/supabase/server';
import type { AttendanceStatus, SessionStatus } from '@/types/database';

export interface ReportClassOption {
  id: string;
  class_name: string;
  grade: number;
  homeroom_teacher_id: string | null;
  homeroom_teacher_name: string | null;
}

export interface ReportAcademicYearOption {
  id: string;
  year_name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

export interface DailySessionSummaryRow {
  sessionId: string;
  attendanceDate: string;
  classId: string;
  className: string;
  sessionStatus: SessionStatus;
  takenByName: string;
  isSubstitute: boolean;
  counts: StatusCounts;
  totalRecorded: number;
  attendancePercent: number | null;
}

export interface PeriodReportData {
  rows: StudentRecapRow[];
  dailySessions: DailySessionSummaryRow[];
  overallCounts: StatusCounts;
  totalRecorded: number;
  overallPercent: number | null;
  totalSessionCount: number;
}

export async function fetchReportContext(): Promise<{
  classes: ReportClassOption[];
  academicYears: ReportAcademicYearOption[];
  activeAcademicYear: ReportAcademicYearOption | null;
}> {
  const supabase = await createClient();

  const [{ data: classRows }, { data: yearRows }] = await Promise.all([
    supabase
      .from('classes')
      .select('id, class_name, grade, homeroom_teacher_id')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('academic_years')
      .select('id, year_name, start_date, end_date, is_active')
      .order('start_date', { ascending: false }),
  ]);

  const homeroomIds = Array.from(
    new Set(
      (classRows ?? [])
        .map((c) => c.homeroom_teacher_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const { data: teacherNames } =
    homeroomIds.length > 0
      ? await supabase.rpc('get_session_teacher_names', {
          p_teacher_ids: homeroomIds,
        })
      : { data: [] };

  const nameMap = new Map(
    ((teacherNames ?? []) as Array<{ id: string; full_name: string }>).map(
      (t) => [t.id, t.full_name]
    )
  );

  const classes: ReportClassOption[] = (classRows ?? []).map((c) => ({
    id: c.id,
    class_name: c.class_name,
    grade: c.grade,
    homeroom_teacher_id: c.homeroom_teacher_id,
    homeroom_teacher_name: c.homeroom_teacher_id
      ? nameMap.get(c.homeroom_teacher_id) ?? 'Wali Kelas'
      : null,
  }));

  const academicYears = (yearRows ?? []) as ReportAcademicYearOption[];
  const activeAcademicYear =
    academicYears.find((y) => y.is_active) ?? academicYears[0] ?? null;

  return { classes, academicYears, activeAcademicYear };
}

export async function fetchPeriodAttendanceReport(params: {
  classes: ReportClassOption[];
  classId: string; // UUID kelas atau 'ALL'
  startDate: string;
  endDate: string;
  statusFilter?: AttendanceStatus | 'ALL';
}): Promise<PeriodReportData> {
  const { classes, classId, startDate, endDate, statusFilter = 'ALL' } = params;
  const supabase = await createClient();

  const targetClassIds =
    classId === 'ALL' ? classes.map((c) => c.id) : [classId];

  if (targetClassIds.length === 0) {
    return {
      rows: [],
      dailySessions: [],
      overallCounts: createEmptyCounts(),
      totalRecorded: 0,
      overallPercent: null,
      totalSessionCount: 0,
    };
  }

  const classNameMap = new Map(classes.map((c) => [c.id, c.class_name]));

  const [{ data: students }, { data: sessions }] = await Promise.all([
    supabase
      .from('students')
      .select('id, nis, full_name, class_id, is_active')
      .in('class_id', targetClassIds)
      .eq('is_active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('attendance_sessions')
      .select(
        'id, class_id, attendance_date, session_status, created_by, taken_by, is_substitute'
      )
      .in('class_id', targetClassIds)
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate)
      .order('attendance_date', { ascending: false }),
  ]);

  const sessionIds = (sessions ?? []).map((s) => s.id);
  const teacherIds = Array.from(
    new Set(
      (sessions ?? [])
        .map((s) => s.taken_by ?? s.created_by)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: records }, { data: teacherNames }] = await Promise.all([
    sessionIds.length > 0
      ? supabase
          .from('attendance_records')
          .select('session_id, student_id, status')
          .in('session_id', sessionIds)
      : Promise.resolve({ data: [] }),
    teacherIds.length > 0
      ? supabase.rpc('get_session_teacher_names', {
          p_teacher_ids: teacherIds,
        })
      : Promise.resolve({ data: [] }),
  ]);

  const teacherNameMap = new Map(
    ((teacherNames ?? []) as Array<{ id: string; full_name: string }>).map(
      (t) => [t.id, t.full_name]
    )
  );

  const filteredRecords = (records ?? []).filter((r) =>
    statusFilter === 'ALL' ? true : r.status === statusFilter
  );

  const mappedStudents = (students ?? []).map((st) => ({
    id: st.id,
    nis: st.nis,
    full_name: st.full_name,
    class_name: classNameMap.get(st.class_id) ?? '—',
  }));

  const rows = aggregateStudentAttendance({
    students: mappedStudents,
    records: filteredRecords.map((r) => ({
      student_id: r.student_id,
      status: r.status as AttendanceStatus,
    })),
  });

  // Hitung rekap per sesi harian
  const countsBySession = new Map<string, StatusCounts>();
  const overallCounts = createEmptyCounts();
  for (const r of filteredRecords) {
    const status = r.status as AttendanceStatus;
    overallCounts[status] += 1;
    const sesCounts = countsBySession.get(r.session_id) ?? createEmptyCounts();
    sesCounts[status] += 1;
    countsBySession.set(r.session_id, sesCounts);
  }

  const dailySessions: DailySessionSummaryRow[] = (sessions ?? []).map((s) => {
    const counts = countsBySession.get(s.id) ?? createEmptyCounts();
    const total = counts.H + counts.T + counts.S + counts.I + counts.A;
    const tId = s.taken_by ?? s.created_by;
    return {
      sessionId: s.id,
      attendanceDate: s.attendance_date,
      classId: s.class_id,
      className: classNameMap.get(s.class_id) ?? '—',
      sessionStatus: s.session_status as SessionStatus,
      takenByName: tId ? teacherNameMap.get(tId) ?? 'Petugas' : 'Petugas',
      isSubstitute: s.is_substitute,
      counts,
      totalRecorded: total,
      attendancePercent: calculateAttendancePercentage(
        counts.H,
        counts.T,
        total
      ),
    };
  });

  const totalRecorded =
    overallCounts.H +
    overallCounts.T +
    overallCounts.S +
    overallCounts.I +
    overallCounts.A;

  return {
    rows,
    dailySessions,
    overallCounts,
    totalRecorded,
    overallPercent: calculateAttendancePercentage(
      overallCounts.H,
      overallCounts.T,
      totalRecorded
    ),
    totalSessionCount: (sessions ?? []).length,
  };
}
