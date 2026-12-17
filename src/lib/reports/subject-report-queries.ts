import {
  calculateAttendancePercentage,
  createEmptyCounts,
  type StatusCounts,
} from '@/lib/reports/attendance-aggregation';
import type { ReportClassOption } from '@/lib/reports/report-queries';
import {
  buildDailySchoolStudentSummary,
  computeStudentDailyStatus,
  type DailySchoolStudentRow,
  type StudentDailyEvaluatedResult,
  type SubjectSessionDetailRow,
  type SubjectStudentRecapRow,
} from '@/lib/reports/subject-aggregation';
import { createClient } from '@/lib/supabase/server';
import { addDaysToIso, getIsoDayOfWeek } from '@/lib/utils/date';
import type {
  AttendanceStatus,
  SessionStatus,
  TeacherMonitoringStatus,
} from '@/types/database';

export interface SubjectFilterOption {
  id: string;
  subject_code: string;
  subject_name: string;
}

export interface SubjectPeriodReportData {
  studentRows: SubjectStudentRecapRow[];
  sessionDetails: SubjectSessionDetailRow[];
  overallCounts: StatusCounts;
  totalRecorded: number;
  overallPercent: number | null;
  totalSessionCount: number;
}

export interface SchoolDailyPeriodReportData {
  rows: DailySchoolStudentRow[];
  evaluatedDateCount: number;
  totals: {
    hadirDays: number;
    terlambatDays: number;
    sakitDays: number;
    izinDays: number;
    alpaDays: number;
    belumFinalDays: number;
    finalizedDays: number;
    scheduledJp: number;
    jpCounts: StatusCounts;
    unmarkedJp: number;
    attendancePercent: number | null;
  };
}

export async function fetchSubjectAttendanceReport(params: {
  classes: ReportClassOption[];
  classId: string; // UUID kelas atau 'ALL'
  subjectId: string; // UUID mapel atau 'ALL'
  teacherFilterId?: string | null; // Untuk membatasi Guru Mapel hanya ke mapel yang diampu
  startDate: string;
  endDate: string;
}): Promise<SubjectPeriodReportData> {
  const { classes, classId, subjectId, teacherFilterId, startDate, endDate } =
    params;
  const supabase = await createClient();

  const targetClassIds =
    classId === 'ALL' ? classes.map((c) => c.id) : [classId];

  if (targetClassIds.length === 0) {
    return {
      studentRows: [],
      sessionDetails: [],
      overallCounts: createEmptyCounts(),
      totalRecorded: 0,
      overallPercent: null,
      totalSessionCount: 0,
    };
  }

  const classMap = new Map(classes.map((c) => [c.id, c.class_name]));

  let sesQuery = supabase
    .from('subject_attendance_sessions')
    .select(
      'id, schedule_id, class_id, subject_id, scheduled_teacher_id, attendance_date, period_number, start_time, end_time, session_status, created_by, taken_by, is_substitute, subjects(subject_code, subject_name)'
    )
    .in('class_id', targetClassIds)
    .gte('attendance_date', startDate)
    .lte('attendance_date', endDate)
    .order('attendance_date', { ascending: false })
    .order('period_number', { ascending: true });

  if (subjectId !== 'ALL') {
    sesQuery = sesQuery.eq('subject_id', subjectId);
  }
  if (teacherFilterId) {
    sesQuery = sesQuery.or(
      `scheduled_teacher_id.eq.${teacherFilterId},taken_by.eq.${teacherFilterId}`
    );
  }

  const [{ data: students }, { data: sessions }, { data: staffRows }] =
    await Promise.all([
      supabase
        .from('students')
        .select('id, nis, full_name, class_id')
        .in('class_id', targetClassIds)
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      sesQuery,
      supabase.rpc('list_active_staff_names'),
    ]);

  const staffMap = new Map(
    ((staffRows ?? []) as Array<{ id: string; full_name: string }>).map(
      (t) => [t.id, t.full_name]
    )
  );

  const sessionIds = (sessions ?? []).map((s) => s.id);
  const { data: records } =
    sessionIds.length > 0
      ? await supabase
          .from('subject_attendance_records')
          .select('session_id, student_id, status')
          .in('session_id', sessionIds)
      : { data: [] };

  const overallCounts = createEmptyCounts();
  const countsBySession = new Map<string, StatusCounts>();

  // Agregasi per (student_id + subject_id + teacher_id)
  const studentSubjectMap = new Map<
    string,
    {
      studentId: string;
      subjectId: string;
      subjectCode: string;
      subjectName: string;
      teacherName: string;
      counts: StatusCounts;
    }
  >();

  interface JoinedSubSes {
    id: string;
    class_id: string;
    subject_id: string;
    scheduled_teacher_id: string;
    attendance_date: string;
    period_number: number;
    start_time: string;
    end_time: string;
    session_status: SessionStatus;
    created_by: string;
    taken_by: string | null;
    is_substitute: boolean;
    subjects:
      | { subject_code: string; subject_name: string }
      | { subject_code: string; subject_name: string }[]
      | null;
  }

  const sessionMap = new Map<string, JoinedSubSes>();
  for (const rawS of (sessions ?? []) as JoinedSubSes[]) {
    sessionMap.set(rawS.id, rawS);
  }

  for (const r of records ?? []) {
    const status = r.status as AttendanceStatus;
    overallCounts[status] += 1;

    const sCounts = countsBySession.get(r.session_id) ?? createEmptyCounts();
    sCounts[status] += 1;
    countsBySession.set(r.session_id, sCounts);

    const ses = sessionMap.get(r.session_id);
    if (!ses) continue;
    const sub = Array.isArray(ses.subjects) ? ses.subjects[0] : ses.subjects;
    const teacherName = staffMap.get(ses.scheduled_teacher_id) ?? 'Guru';
    const key = `${r.student_id}|${ses.subject_id}|${ses.scheduled_teacher_id}`;
    const bucket = studentSubjectMap.get(key) ?? {
      studentId: r.student_id,
      subjectId: ses.subject_id,
      subjectCode: sub?.subject_code ?? '-',
      subjectName: sub?.subject_name ?? '—',
      teacherName,
      counts: createEmptyCounts(),
    };
    bucket.counts[status] += 1;
    studentSubjectMap.set(key, bucket);
  }

  const studentLookup = new Map(
    (students ?? []).map((st) => [
      st.id,
      {
        nis: st.nis,
        fullName: st.full_name,
        className: classMap.get(st.class_id) ?? '—',
      },
    ])
  );

  // Jika filter sudah mengarah ke 1 kelas & 1 mapel tertentu, pastikan siswa yang belum punya catatan mapel itu tetap terlihat (-)
  if (classId !== 'ALL' && subjectId !== 'ALL' && (sessions ?? []).length > 0) {
    const sampleSes = (sessions ?? [])[0] as JoinedSubSes;
    const sampleSub = Array.isArray(sampleSes.subjects)
      ? sampleSes.subjects[0]
      : sampleSes.subjects;
    const sampleTeacher =
      staffMap.get(sampleSes.scheduled_teacher_id) ?? 'Guru';

    for (const st of students ?? []) {
      const key = `${st.id}|${subjectId}|${sampleSes.scheduled_teacher_id}`;
      if (!studentSubjectMap.has(key)) {
        studentSubjectMap.set(key, {
          studentId: st.id,
          subjectId,
          subjectCode: sampleSub?.subject_code ?? '-',
          subjectName: sampleSub?.subject_name ?? '—',
          teacherName: sampleTeacher,
          counts: createEmptyCounts(),
        });
      }
    }
  }

  const studentRows: SubjectStudentRecapRow[] = Array.from(
    studentSubjectMap.values()
  )
    .map((entry) => {
      const st = studentLookup.get(entry.studentId);
      const total =
        entry.counts.H +
        entry.counts.T +
        entry.counts.S +
        entry.counts.I +
        entry.counts.A;
      return {
        studentId: entry.studentId,
        nis: st?.nis ?? '-',
        fullName: st?.fullName ?? 'Siswa',
        className: st?.className ?? '—',
        subjectCode: entry.subjectCode,
        subjectName: entry.subjectName,
        teacherName: entry.teacherName,
        counts: entry.counts,
        totalRecorded: total,
        attendancePercent: calculateAttendancePercentage(
          entry.counts.H,
          entry.counts.T,
          total
        ),
      };
    })
    .sort((a, b) => {
      const c = a.className.localeCompare(b.className);
      if (c !== 0) return c;
      const n = a.fullName.localeCompare(b.fullName);
      if (n !== 0) return n;
      return a.subjectName.localeCompare(b.subjectName);
    });

  const sessionDetails: SubjectSessionDetailRow[] = (
    (sessions ?? []) as JoinedSubSes[]
  ).map((ses) => {
    const sub = Array.isArray(ses.subjects) ? ses.subjects[0] : ses.subjects;
    const counts = countsBySession.get(ses.id) ?? createEmptyCounts();
    const total = counts.H + counts.T + counts.S + counts.I + counts.A;
    const takenId = ses.taken_by ?? ses.created_by;
    return {
      sessionId: ses.id,
      attendanceDate: ses.attendance_date,
      periodNumber: ses.period_number,
      startTime: ses.start_time,
      endTime: ses.end_time,
      classId: ses.class_id,
      className: classMap.get(ses.class_id) ?? '—',
      subjectId: ses.subject_id,
      subjectCode: sub?.subject_code ?? '-',
      subjectName: sub?.subject_name ?? '—',
      teacherName: staffMap.get(ses.scheduled_teacher_id) ?? 'Guru',
      takenByName: staffMap.get(takenId) ?? 'Petugas',
      isSubstitute: ses.is_substitute,
      sessionStatus: ses.session_status,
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
    studentRows,
    sessionDetails,
    overallCounts,
    totalRecorded,
    overallPercent: calculateAttendancePercentage(
      overallCounts.H,
      overallCounts.T,
      totalRecorded
    ),
    totalSessionCount: sessionDetails.length,
  };
}

/**
 * Mengambil Rekapitulasi Harian Sekolah Resmi dengan menggabungkan seluruh sesi mapel.
 * - Mode 1 hari (startDate === endDate): menampilkan status harian dan rincian per mapel pada tanggal tersebut.
 * - Mode multi-hari (mingguan/bulanan/semester): hanya menghitung tanggal efektif yang memiliki sesi presensi/pembelajaran pada kelas tersebut agar hari libur tidak pernah dihitung sebagai Alpa.
 */
export async function fetchSchoolDailyRecapReport(params: {
  classes: ReportClassOption[];
  classId: string;
  startDate: string;
  endDate: string;
}): Promise<SchoolDailyPeriodReportData> {
  const { classes, classId, startDate, endDate } = params;
  const supabase = await createClient();

  const targetClassIds =
    classId === 'ALL' ? classes.map((c) => c.id) : [classId];

  if (targetClassIds.length === 0) {
    return {
      rows: [],
      evaluatedDateCount: 0,
      totals: {
        hadirDays: 0,
        terlambatDays: 0,
        sakitDays: 0,
        izinDays: 0,
        alpaDays: 0,
        belumFinalDays: 0,
        finalizedDays: 0,
        scheduledJp: 0,
        jpCounts: createEmptyCounts(),
        unmarkedJp: 0,
        attendancePercent: null,
      },
    };
  }

  const classMap = new Map(classes.map((c) => [c.id, c.class_name]));
  const isSingleDayMode = startDate === endDate;

  const [
    { data: students },
    { data: schedules },
    { data: sessions },
    { data: monitoringRows },
    { data: staffRows },
  ] = await Promise.all([
    supabase
      .from('students')
      .select('id, nis, full_name, class_id')
      .in('class_id', targetClassIds)
      .eq('is_active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('lesson_schedules')
      .select(
        'id, academic_year_id, class_id, subject_id, teacher_id, day_of_week, period_number, is_active, subjects(subject_code, subject_name), academic_years(start_date, end_date)'
      )
      .in('class_id', targetClassIds)
      .eq('is_active', true)
      .order('period_number', { ascending: true }),
    supabase
      .from('subject_attendance_sessions')
      .select('id, schedule_id, class_id, attendance_date, session_status')
      .in('class_id', targetClassIds)
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate),
    supabase
      .from('teacher_monitoring_records')
      .select('schedule_id, class_id, monitoring_date, status')
      .in('class_id', targetClassIds)
      .gte('monitoring_date', startDate)
      .lte('monitoring_date', endDate),
    supabase.rpc('list_active_staff_names'),
  ]);

  const sessionIds = (sessions ?? []).map((s) => s.id);
  const { data: records } =
    sessionIds.length > 0
      ? await supabase
          .from('subject_attendance_records')
          .select('session_id, student_id, status')
          .in('session_id', sessionIds)
      : { data: [] };

  const staffMap = new Map(
    ((staffRows ?? []) as Array<{ id: string; full_name: string }>).map(
      (s) => [s.id, s.full_name]
    )
  );

  // Index sessions by `${scheduleId}|${date}` and track active dates per class
  const sessionBySlotDate = new Map<
    string,
    { id: string; sessionStatus: SessionStatus }
  >();
  const activeDatesByClass = new Map<string, Set<string>>();

  for (const s of sessions ?? []) {
    sessionBySlotDate.set(`${s.schedule_id}|${s.attendance_date}`, {
      id: s.id,
      sessionStatus: s.session_status as SessionStatus,
    });
    const set = activeDatesByClass.get(s.class_id) ?? new Set<string>();
    set.add(s.attendance_date);
    activeDatesByClass.set(s.class_id, set);
  }

  const monitoringBySlotDate = new Map<string, TeacherMonitoringStatus>();
  for (const m of monitoringRows ?? []) {
    monitoringBySlotDate.set(
      `${m.schedule_id}|${m.monitoring_date}`,
      m.status as TeacherMonitoringStatus
    );
    if (m.status !== 'dibatalkan' && m.status !== 'kosong') {
      const set = activeDatesByClass.get(m.class_id) ?? new Set<string>();
      set.add(m.monitoring_date);
      activeDatesByClass.set(m.class_id, set);
    }
  }

  // Record map `${sessionId}|${studentId}` -> status
  const recordBySesStudent = new Map<string, AttendanceStatus>();
  for (const r of records ?? []) {
    recordBySesStudent.set(
      `${r.session_id}|${r.student_id}`,
      r.status as AttendanceStatus
    );
  }

  interface JoinedSchedItem {
    id: string;
    academic_year_id: string;
    class_id: string;
    subject_id: string;
    teacher_id: string;
    day_of_week: number;
    period_number: number;
    subjects:
      | { subject_code: string; subject_name: string }
      | { subject_code: string; subject_name: string }[]
      | null;
    academic_years:
      | { start_date: string; end_date: string }
      | { start_date: string; end_date: string }[]
      | null;
  }

  // Group schedules by `${classId}|${dayOfWeek}`
  const schedByClassDay = new Map<string, JoinedSchedItem[]>();
  for (const sc of (schedules ?? []) as JoinedSchedItem[]) {
    const key = `${sc.class_id}|${sc.day_of_week}`;
    const list = schedByClassDay.get(key) ?? [];
    list.push(sc);
    schedByClassDay.set(key, list);
  }

  // Daftar tanggal yang dievaluasi
  const allDatesInRange: string[] = [];
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 400) {
    allDatesInRange.push(cursor);
    cursor = addDaysToIso(cursor, 1);
    guard += 1;
  }

  const evaluatedDatesSet = new Set<string>();
  const rows: DailySchoolStudentRow[] = [];

  for (const st of students ?? []) {
    const classActiveDates = activeDatesByClass.get(st.class_id) ?? new Set();
    const datesToCheck = isSingleDayMode
      ? allDatesInRange
      : allDatesInRange.filter((d) => classActiveDates.has(d));

    const dailyResults: StudentDailyEvaluatedResult[] = [];

    for (const d of datesToCheck) {
      const dow = getIsoDayOfWeek(d);
      if (dow < 1 || dow > 5) continue;

      const daySchedules = (
        schedByClassDay.get(`${st.class_id}|${dow}`) ?? []
      ).filter((sc) => {
        const ay = Array.isArray(sc.academic_years)
          ? sc.academic_years[0]
          : sc.academic_years;
        if (!ay) return true;
        return d >= ay.start_date && d <= ay.end_date;
      });

      if (daySchedules.length === 0) continue;

      // Saring jadwal yang dibatalkan / jam kosong oleh Guru Piket (Aturan 2C #6)
      const compulsorySchedules = daySchedules
        .map((sc) => {
          const monStatus = monitoringBySlotDate.get(`${sc.id}|${d}`) ?? null;
          if (monStatus === 'dibatalkan' || monStatus === 'kosong') {
            return null;
          }
          const ses = sessionBySlotDate.get(`${sc.id}|${d}`);
          const sub = Array.isArray(sc.subjects)
            ? sc.subjects[0]
            : sc.subjects;
          const stStatus = ses
            ? recordBySesStudent.get(`${ses.id}|${st.id}`) ?? null
            : null;
          return {
            scheduleId: sc.id,
            periodNumber: sc.period_number,
            subjectCode: sub?.subject_code ?? '-',
            subjectName: sub?.subject_name ?? '—',
            teacherName: staffMap.get(sc.teacher_id) ?? 'Guru',
            sessionStatus: ses ? ses.sessionStatus : ('belum_dibuka' as const),
            studentStatus: stStatus,
            monitoringStatus: monStatus,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const evalDay = computeStudentDailyStatus({
        date: d,
        compulsorySchedules,
      });

      if (evalDay) {
        evaluatedDatesSet.add(d);
        dailyResults.push(evalDay);
      }
    }

    rows.push(
      buildDailySchoolStudentSummary({
        studentId: st.id,
        nis: st.nis,
        fullName: st.full_name,
        classId: st.class_id,
        className: classMap.get(st.class_id) ?? '—',
        dailyResults,
      })
    );
  }

  const jpCounts = createEmptyCounts();
  let hadirDays = 0;
  let terlambatDays = 0;
  let sakitDays = 0;
  let izinDays = 0;
  let alpaDays = 0;
  let belumFinalDays = 0;
  let scheduledJp = 0;
  let unmarkedJp = 0;

  for (const r of rows) {
    hadirDays += r.hadirDays;
    terlambatDays += r.terlambatDays;
    sakitDays += r.sakitDays;
    izinDays += r.izinDays;
    alpaDays += r.alpaDays;
    belumFinalDays += r.belumFinalDays;
    scheduledJp += r.scheduledJp;
    unmarkedJp += r.unmarkedJp;
    jpCounts.H += r.jpCounts.H;
    jpCounts.T += r.jpCounts.T;
    jpCounts.S += r.jpCounts.S;
    jpCounts.I += r.jpCounts.I;
    jpCounts.A += r.jpCounts.A;
  }

  const finalizedDays =
    hadirDays + terlambatDays + sakitDays + izinDays + alpaDays;

  return {
    rows,
    evaluatedDateCount: evaluatedDatesSet.size,
    totals: {
      hadirDays,
      terlambatDays,
      sakitDays,
      izinDays,
      alpaDays,
      belumFinalDays,
      finalizedDays,
      scheduledJp,
      jpCounts,
      unmarkedJp,
      attendancePercent: calculateAttendancePercentage(
        hadirDays,
        terlambatDays,
        finalizedDays
      ),
    },
  };
}
