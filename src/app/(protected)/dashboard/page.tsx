import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { Suspense } from 'react';
import {
  DashboardOverview,
  type ClassDailySummaryItem,
  type DashboardSummaryData,
  type HomeroomDashboardDetail,
  type MyTodayScheduleDashboardItem,
  type PiketDashboardSummary,
} from '@/components/dashboard/DashboardOverview';
import {
  ParentStudentPortal,
  type ParentDailyHistoryRow,
  type ParentStudentChildInfo,
  type ParentTodayStatusInfo,
} from '@/components/portal/ParentStudentPortal';
import { decryptQrToken } from '@/lib/auth/qr-crypto';
import { getUserCapabilities, requireServerAuth } from '@/lib/auth/session';
import {
  calculateAttendancePercentage,
  createEmptyCounts,
} from '@/lib/reports/attendance-aggregation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import {
  formatJakartaDateLong,
  formatJakartaDateTime,
  formatTimeShort,
  getIsoDayOfWeek,
  getJakartaDateISO,
  getJakartaTimeHHMM,
} from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type {
  AttendanceStatus,
  SessionStatus,
  TeacherMonitoringStatus,
} from '@/types/database';

export const metadata: Metadata = {
  title: 'Dashboard',
};

interface DashboardSearchParams {
  siswa?: string;
  dari?: string;
  sampai?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const EMPTY_SUMMARY: DashboardSummaryData = {
  totalStudents: 0,
  activeStudents: 0,
  totalClasses: 0,
  attendanceRatePercent: null,
  todayCounts: createEmptyCounts(),
  todayUnmarkedCount: 0,
  classSummaries: [],
  homeroomDetails: [],
  teachingClasses: [],
};

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-36 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    </div>
  );
}

async function renderParentPortalView(params: {
  userId: string;
  accountOwnerName: string;
  todayIso: string;
  todayLabel: string;
  searchParams: DashboardSearchParams;
}) {
  const { userId, accountOwnerName, todayIso, todayLabel, searchParams } =
    params;
  const supabase = await createClient();

  const [{ data: linkedStudents }, { data: activeYear }] = await Promise.all([
    supabase
      .from('students')
      .select('id, nis, full_name, class_id')
      .eq('account_user_id', userId)
      .eq('is_active', true)
      .order('full_name', { ascending: true }),
    supabase
      .from('academic_years')
      .select('id, year_name, start_date, end_date')
      .eq('is_active', true)
      .maybeSingle(),
  ]);

  const studentsList = linkedStudents ?? [];
  const classIds = Array.from(new Set(studentsList.map((s) => s.class_id)));
  const { data: classRows } =
    classIds.length > 0
      ? await supabase
          .from('classes')
          .select('id, class_name, homeroom_teacher_id')
          .in('id', classIds)
      : { data: [] };

  const homeroomIds = Array.from(
    new Set(
      (classRows ?? [])
        .map((c) => c.homeroom_teacher_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const selectedStudentRaw =
    (isValidUuid(searchParams.siswa)
      ? studentsList.find((s) => s.id === searchParams.siswa)
      : undefined) ?? studentsList[0];

  const monthStartIso = `${todayIso.slice(0, 7)}-01`;
  const semesterStartIso = activeYear?.start_date ?? `${todayIso.slice(0, 4)}-01-01`;

  const startDate =
    searchParams.dari && ISO_DATE_RE.test(searchParams.dari)
      ? searchParams.dari
      : monthStartIso;
  const endDate =
    searchParams.sampai && ISO_DATE_RE.test(searchParams.sampai)
      ? searchParams.sampai
      : todayIso;
  const safeStart = startDate <= endDate ? startDate : endDate;
  const safeEnd = startDate <= endDate ? endDate : startDate;

  let qrDataUrl: string | null = null;
  if (selectedStudentRaw) {
    try {
      const adminSdk = createAdminClient();
      const { data: qrTok } = await adminSdk
        .from('student_qr_tokens')
        .select('token_encrypted')
        .eq('student_id', selectedStudentRaw.id)
        .eq('is_active', true)
        .maybeSingle();

      if (qrTok?.token_encrypted) {
        const rawTok = decryptQrToken(qrTok.token_encrypted);
        qrDataUrl = await QRCode.toDataURL(rawTok, {
          width: 280,
          margin: 3,
          errorCorrectionLevel: 'M',
        });
      }
    } catch {
      qrDataUrl = null;
    }
  }

  interface PortalRecordJoin {
    id: string;
    status: AttendanceStatus;
    notes: string | null;
    class_id: string;
    attendance_sessions:
      | {
          attendance_date: string;
          session_status: 'draft' | 'finalized';
          created_by: string;
          taken_by: string | null;
          is_substitute: boolean;
        }
      | {
          attendance_date: string;
          session_status: 'draft' | 'finalized';
          created_by: string;
          taken_by: string | null;
          is_substitute: boolean;
        }[]
      | null;
  }

  const [
    { data: recordRows },
    { data: todaySession },
    { data: subjRecordRows },
  ] = selectedStudentRaw
    ? await Promise.all([
        supabase
          .from('attendance_records')
          .select(
            'id, status, notes, class_id, attendance_sessions!inner(attendance_date, session_status, created_by, taken_by, is_substitute)'
          )
          .eq('student_id', selectedStudentRaw.id)
          .gte('attendance_sessions.attendance_date', safeStart)
          .lte('attendance_sessions.attendance_date', safeEnd),
        supabase
          .from('attendance_sessions')
          .select(
            'id, session_status, created_by, taken_by, is_substitute, updated_at, finalized_at'
          )
          .eq('class_id', selectedStudentRaw.class_id)
          .eq('attendance_date', todayIso)
          .maybeSingle(),
        supabase
          .from('subject_attendance_records')
          .select(
            'id, status, notes, class_id, subject_attendance_sessions!inner(attendance_date, period_number, session_status, created_by, taken_by, is_substitute, updated_at, finalized_at, subjects(subject_name))'
          )
          .eq('student_id', selectedStudentRaw.id)
          .gte('subject_attendance_sessions.attendance_date', safeStart)
          .lte('subject_attendance_sessions.attendance_date', safeEnd),
      ])
    : [{ data: [] }, { data: null }, { data: [] }];

  const { data: todayStudentRecord } =
    selectedStudentRaw && todaySession
      ? await supabase
          .from('attendance_records')
          .select('status, notes')
          .eq('session_id', todaySession.id)
          .eq('student_id', selectedStudentRaw.id)
          .maybeSingle()
      : { data: null };

  interface SubjPortalRecordJoin {
    id: string;
    status: AttendanceStatus;
    notes: string | null;
    class_id: string;
    subject_attendance_sessions:
      | {
          attendance_date: string;
          period_number: number;
          session_status: 'draft' | 'finalized';
          created_by: string;
          taken_by: string | null;
          is_substitute: boolean;
          updated_at: string;
          finalized_at: string | null;
          subjects: { subject_name: string } | { subject_name: string }[] | null;
        }
      | {
          attendance_date: string;
          period_number: number;
          session_status: 'draft' | 'finalized';
          created_by: string;
          taken_by: string | null;
          is_substitute: boolean;
          updated_at: string;
          finalized_at: string | null;
          subjects: { subject_name: string } | { subject_name: string }[] | null;
        }[]
      | null;
  }

  const rawJoined = (recordRows ?? []) as PortalRecordJoin[];
  const rawSubjJoined = (subjRecordRows ?? []) as SubjPortalRecordJoin[];
  const allTeacherIds = new Set<string>(homeroomIds);
  if (todaySession) {
    const tId = todaySession.taken_by ?? todaySession.created_by;
    if (tId) allTeacherIds.add(tId);
  }
  for (const row of rawJoined) {
    const ses = Array.isArray(row.attendance_sessions)
      ? row.attendance_sessions[0]
      : row.attendance_sessions;
    const tId = ses ? ses.taken_by ?? ses.created_by : null;
    if (tId) allTeacherIds.add(tId);
  }
  for (const row of rawSubjJoined) {
    const ses = Array.isArray(row.subject_attendance_sessions)
      ? row.subject_attendance_sessions[0]
      : row.subject_attendance_sessions;
    const tId = ses ? ses.taken_by ?? ses.created_by : null;
    if (tId) allTeacherIds.add(tId);
  }

  const teacherIdsArr = Array.from(allTeacherIds);
  const { data: teacherNames } =
    teacherIdsArr.length > 0
      ? await supabase.rpc('get_session_teacher_names', {
          p_teacher_ids: teacherIdsArr,
        })
      : { data: [] };

  const teacherNameMap = new Map(
    ((teacherNames ?? []) as Array<{ id: string; full_name: string }>).map(
      (p) => [p.id, p.full_name]
    )
  );
  const classInfoMap = new Map(
    (classRows ?? []).map((c) => [
      c.id,
      {
        className: c.class_name,
        homeroomName: c.homeroom_teacher_id
          ? teacherNameMap.get(c.homeroom_teacher_id) ?? '—'
          : '—',
      },
    ])
  );

  const childrenInfo: ParentStudentChildInfo[] = studentsList.map((st) => {
    const cInfo = classInfoMap.get(st.class_id);
    return {
      id: st.id,
      nis: st.nis,
      fullName: st.full_name,
      classId: st.class_id,
      className: cInfo?.className ?? '—',
      homeroomTeacherName: cInfo?.homeroomName ?? '—',
      academicYearName: activeYear?.year_name ?? '2026/2027',
      qrDataUrl: selectedStudentRaw?.id === st.id ? qrDataUrl : null,
    };
  });

  const selectedChild =
    childrenInfo.find((c) => c.id === selectedStudentRaw?.id) ?? null;

  const counts = createEmptyCounts();
  const legacyDailyRows: ParentDailyHistoryRow[] = rawJoined.map((r) => {
    const ses = Array.isArray(r.attendance_sessions)
      ? r.attendance_sessions[0]
      : r.attendance_sessions;
    counts[r.status] += 1;
    const tId = ses ? ses.taken_by ?? ses.created_by : null;
    return {
      id: r.id,
      attendanceDate: ses?.attendance_date ?? '-',
      className: classInfoMap.get(r.class_id)?.className ?? '—',
      status: r.status,
      notes: r.notes ?? '',
      sessionStatus: ses?.session_status ?? 'draft',
      takenByName: tId ? teacherNameMap.get(tId) ?? 'Petugas' : 'Petugas',
      isSubstitute: Boolean(ses?.is_substitute),
    };
  });

  const subjectDailyRows: ParentDailyHistoryRow[] = rawSubjJoined.map((r) => {
    const ses = Array.isArray(r.subject_attendance_sessions)
      ? r.subject_attendance_sessions[0]
      : r.subject_attendance_sessions;
    counts[r.status] += 1;
    const tId = ses ? ses.taken_by ?? ses.created_by : null;
    const subObj = ses
      ? Array.isArray(ses.subjects)
        ? ses.subjects[0]
        : ses.subjects
      : null;
    const prefix = ses
      ? `[JP ${ses.period_number} • ${subObj?.subject_name ?? 'Mapel'}]`
      : '';
    return {
      id: r.id,
      attendanceDate: ses?.attendance_date ?? '-',
      className: classInfoMap.get(r.class_id)?.className ?? '—',
      status: r.status,
      notes: [prefix, r.notes ?? ''].filter(Boolean).join(' '),
      sessionStatus: ses?.session_status ?? 'draft',
      takenByName: tId ? teacherNameMap.get(tId) ?? 'Guru Mapel' : 'Guru Mapel',
      isSubstitute: Boolean(ses?.is_substitute),
    };
  });

  const dailyRows: ParentDailyHistoryRow[] = [
    ...subjectDailyRows,
    ...legacyDailyRows,
  ].sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

  const totalRecorded =
    counts.H + counts.T + counts.S + counts.I + counts.A;
  const attendancePercent = calculateAttendancePercentage(
    counts.H,
    counts.T,
    totalRecorded
  );

  const todaySubjLatest = rawSubjJoined
    .map((r) => {
      const ses = Array.isArray(r.subject_attendance_sessions)
        ? r.subject_attendance_sessions[0]
        : r.subject_attendance_sessions;
      return { r, ses };
    })
    .filter((x) => x.ses?.attendance_date === todayIso)
    .sort((a, b) => (b.ses?.period_number ?? 0) - (a.ses?.period_number ?? 0))[0];

  const todayTakenId = todaySession
    ? todaySession.taken_by ?? todaySession.created_by
    : todaySubjLatest?.ses
      ? todaySubjLatest.ses.taken_by ?? todaySubjLatest.ses.created_by
      : null;

  const todayStatus: ParentTodayStatusInfo = todayStudentRecord
    ? {
        status: todayStudentRecord.status as AttendanceStatus,
        notes: todayStudentRecord.notes ?? '',
        sessionStatus: todaySession
          ? (todaySession.session_status as SessionStatus)
          : 'none',
        takenByName: todayTakenId
          ? teacherNameMap.get(todayTakenId) ?? 'Petugas'
          : null,
        isSubstitute: Boolean(todaySession?.is_substitute),
        sessionTimeIso: todaySession
          ? todaySession.finalized_at ?? todaySession.updated_at
          : null,
      }
    : todaySubjLatest?.ses
      ? {
          status: todaySubjLatest.r.status,
          notes: `JP ${todaySubjLatest.ses.period_number} • ${
            (Array.isArray(todaySubjLatest.ses.subjects)
              ? todaySubjLatest.ses.subjects[0]
              : todaySubjLatest.ses.subjects)?.subject_name ?? 'Mapel'
          }${todaySubjLatest.r.notes ? ` (${todaySubjLatest.r.notes})` : ''}`,
          sessionStatus: todaySubjLatest.ses.session_status,
          takenByName: todayTakenId
            ? teacherNameMap.get(todayTakenId) ?? 'Guru Mapel'
            : null,
          isSubstitute: Boolean(todaySubjLatest.ses.is_substitute),
          sessionTimeIso:
            todaySubjLatest.ses.finalized_at ?? todaySubjLatest.ses.updated_at,
        }
      : {
          status: null,
          notes: '',
          sessionStatus: todaySession
            ? (todaySession.session_status as SessionStatus)
            : 'none',
          takenByName: todayTakenId
            ? teacherNameMap.get(todayTakenId) ?? 'Petugas'
            : null,
          isSubstitute: Boolean(todaySession?.is_substitute),
          sessionTimeIso: todaySession
            ? todaySession.finalized_at ?? todaySession.updated_at
            : null,
        };

  return (
    <ParentStudentPortal
      accountOwnerName={accountOwnerName}
      todayIso={todayIso}
      todayLabel={todayLabel}
      printedAtLabel={formatJakartaDateTime(new Date().toISOString())}
      startDate={safeStart}
      endDate={safeEnd}
      monthStartIso={monthStartIso}
      semesterStartIso={semesterStartIso}
      childrenList={childrenInfo}
      selectedStudent={selectedChild}
      todayStatus={todayStatus}
      counts={counts}
      totalRecorded={totalRecorded}
      attendancePercent={attendancePercent}
      dailyRows={dailyRows}
    />
  );
}

async function DashboardContent({
  searchParams,
}: {
  searchParams: Promise<DashboardSearchParams>;
}) {
  const auth = await requireServerAuth();
  const todayIso = getJakartaDateISO();
  const todayLabel = formatJakartaDateLong(todayIso);

  if (!auth.isConfigured) {
    return (
      <DashboardOverview
        userName="Pratinjau Administrator"
        role="admin"
        todayIso={todayIso}
        todayLabel={todayLabel}
        isSupabaseConfigured={false}
        summary={EMPTY_SUMMARY}
      />
    );
  }

  const supabase = await createClient();
  const userId = auth.user.id;
  const role = auth.user.profile.role;

  if (role === 'siswa') {
    const sp = await searchParams;
    return renderParentPortalView({
      userId,
      accountOwnerName: auth.user.profile.full_name,
      todayIso,
      todayLabel,
      searchParams: sp,
    });
  }

  const capabilities = await getUserCapabilities(auth.user);
  const todayDow = getIsoDayOfWeek(todayIso);
  const nowHHMM = getJakartaTimeHHMM();

  const [
    { data: classRows },
    { data: studentRows },
    { data: sessionRows },
    { data: teacherLinks },
    { data: activeYear },
    { data: todaySubjSessions },
  ] = await Promise.all([
    supabase
      .from('classes')
      .select('id, class_name, grade, homeroom_teacher_id')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('students')
      .select('id, nis, full_name, class_id, is_active')
      .order('full_name', { ascending: true }),
    supabase
      .from('attendance_sessions')
      .select(
        'id, class_id, session_status, created_by, taken_by, is_substitute, substitute_reason, updated_at, finalized_at'
      )
      .eq('attendance_date', todayIso),
    supabase
      .from('class_teachers')
      .select('class_id')
      .eq('teacher_id', userId),
    supabase
      .from('academic_years')
      .select('id')
      .lte('start_date', todayIso)
      .gte('end_date', todayIso)
      .order('is_active', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('subject_attendance_sessions')
      .select('id, schedule_id, class_id, period_number, session_status, created_by, taken_by, is_substitute, substitute_reason, updated_at, finalized_at')
      .eq('attendance_date', todayIso)
      .order('period_number', { ascending: false }),
  ]);

  const [{ data: todaySchedulesRaw }, { data: todayMonitoringRaw }] =
    todayDow >= 1 && todayDow <= 5 && activeYear
      ? await Promise.all([
          supabase
            .from('lesson_schedules')
            .select(
              'id, class_id, teacher_id, period_number, start_time, end_time, classes(class_name), subjects(subject_code, subject_name)'
            )
            .eq('academic_year_id', activeYear.id)
            .eq('day_of_week', todayDow)
            .eq('is_active', true)
            .order('period_number', { ascending: true }),
          supabase
            .from('teacher_monitoring_records')
            .select('schedule_id, status, substitute_teacher_id')
            .eq('monitoring_date', todayIso),
        ])
      : [{ data: [] }, { data: [] }];

  const sessionIds = (sessionRows ?? []).map((s) => s.id);
  const subjSessionIds = (todaySubjSessions ?? []).map((s) => s.id);
  const teacherIdsToResolve = Array.from(
    new Set(
      [...(sessionRows ?? []), ...(todaySubjSessions ?? [])]
        .map((s) => s.taken_by ?? s.created_by)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: recordRows }, { data: subjRecordRows }, { data: teacherNameRows }] =
    await Promise.all([
      sessionIds.length > 0
        ? supabase
            .from('attendance_records')
            .select('session_id, class_id, student_id, status, notes')
            .in('session_id', sessionIds)
        : Promise.resolve({ data: [] }),
      subjSessionIds.length > 0
        ? supabase
            .from('subject_attendance_records')
            .select('session_id, class_id, student_id, status, notes')
            .in('session_id', subjSessionIds)
        : Promise.resolve({ data: [] }),
      teacherIdsToResolve.length > 0
        ? supabase.rpc('get_session_teacher_names', {
            p_teacher_ids: teacherIdsToResolve,
          })
        : Promise.resolve({ data: [] }),
    ]);

  const teacherNameMap = new Map(
    (
      (teacherNameRows ?? []) as Array<{ id: string; full_name: string }>
    ).map((t) => [t.id, t.full_name])
  );

  const sessionByClass = new Map(
    (sessionRows ?? []).map((s) => [s.class_id, s])
  );

  const recordsByClass = new Map<
    string,
    Array<{ student_id: string; status: AttendanceStatus; notes: string | null }>
  >();
  for (const r of recordRows ?? []) {
    const list = recordsByClass.get(r.class_id) ?? [];
    list.push({
      student_id: r.student_id,
      status: r.status as AttendanceStatus,
      notes: r.notes,
    });
    recordsByClass.set(r.class_id, list);
  }

  // Jembatan kompatibilitas: tampilkan sesi mapel terbaru hari ini jika sesi jam-1 belum ada
  const latestSubjSessionByClass = new Map<
    string,
    NonNullable<typeof todaySubjSessions>[number]
  >();
  for (const s of todaySubjSessions ?? []) {
    if (!sessionByClass.has(s.class_id) && !latestSubjSessionByClass.has(s.class_id)) {
      latestSubjSessionByClass.set(s.class_id, s);
      sessionByClass.set(s.class_id, s);
    }
  }

  const latestSubjSessionIdSet = new Set(
    Array.from(latestSubjSessionByClass.values()).map((s) => s.id)
  );
  for (const r of subjRecordRows ?? []) {
    if (!latestSubjSessionIdSet.has(r.session_id)) continue;
    const list = recordsByClass.get(r.class_id) ?? [];
    list.push({
      student_id: r.student_id,
      status: r.status as AttendanceStatus,
      notes: r.notes,
    });
    recordsByClass.set(r.class_id, list);
  }

  const allStudents = studentRows ?? [];
  const activeStudentsList = allStudents.filter((s) => s.is_active);
  const todayCounts = createEmptyCounts();

  const classSummaries: ClassDailySummaryItem[] = (classRows ?? []).map((cls) => {
    const clsActiveStudents = activeStudentsList.filter(
      (s) => s.class_id === cls.id
    );
    const clsRecords = recordsByClass.get(cls.id) ?? [];
    const counts = createEmptyCounts();
    const recMap = new Map<string, AttendanceStatus>();

    for (const r of clsRecords) {
      counts[r.status] += 1;
      recMap.set(r.student_id, r.status);
    }

    const unmarkedCount = clsActiveStudents.filter(
      (s) => !recMap.has(s.id)
    ).length;

    const recordedTotal =
      counts.H + counts.T + counts.S + counts.I + counts.A;
    const ses = sessionByClass.get(cls.id);
    const takenId = ses ? ses.taken_by ?? ses.created_by : null;

    return {
      classId: cls.id,
      className: cls.class_name,
      grade: cls.grade,
      activeStudents: clsActiveStudents.length,
      unmarkedCount,
      sessionStatus: ses ? (ses.session_status as SessionStatus) : 'none',
      takenByName: takenId ? teacherNameMap.get(takenId) ?? 'Petugas' : null,
      isSubstitute: Boolean(ses?.is_substitute),
      sessionTimeIso: ses ? ses.finalized_at ?? ses.updated_at : null,
      counts,
      attendancePercent: calculateAttendancePercentage(
        counts.H,
        counts.T,
        recordedTotal
      ),
    };
  });

  for (const item of classSummaries) {
    todayCounts.H += item.counts.H;
    todayCounts.T += item.counts.T;
    todayCounts.S += item.counts.S;
    todayCounts.I += item.counts.I;
    todayCounts.A += item.counts.A;
  }
  const todayUnmarkedTotal = classSummaries.reduce(
    (sum, item) => sum + item.unmarkedCount,
    0
  );

  const totalTodayRecorded =
    todayCounts.H +
    todayCounts.T +
    todayCounts.S +
    todayCounts.I +
    todayCounts.A;

  // Detail khusus kelas perwalian milik pengguna (jika dia ditugaskan sebagai Wali Kelas)
  const homeroomClasses = (classRows ?? []).filter(
    (cls) => cls.homeroom_teacher_id === userId
  );

  const homeroomDetails: HomeroomDashboardDetail[] = homeroomClasses.map(
    (cls) => {
      const clsActiveStudents = activeStudentsList.filter(
        (s) => s.class_id === cls.id
      );
      const clsRecords = recordsByClass.get(cls.id) ?? [];
      const recByStudent = new Map(
        clsRecords.map((r) => [
          r.student_id,
          { status: r.status, notes: r.notes ?? '' },
        ])
      );
      const counts = createEmptyCounts();
      for (const r of clsRecords) {
        counts[r.status] += 1;
      }

      const unmarkedCount = clsActiveStudents.filter(
        (s) => !recByStudent.has(s.id)
      ).length;
      const recordedTotal =
        counts.H + counts.T + counts.S + counts.I + counts.A;
      const ses = sessionByClass.get(cls.id);
      const takenId = ses ? ses.taken_by ?? ses.created_by : null;

      return {
        classId: cls.id,
        className: cls.class_name,
        teacherName: auth.user.profile.full_name,
        totalActiveStudents: clsActiveStudents.length,
        unmarkedCount,
        sessionStatus: ses ? (ses.session_status as SessionStatus) : 'none',
        takenByName: takenId ? teacherNameMap.get(takenId) ?? 'Petugas' : null,
        isSubstitute: Boolean(ses?.is_substitute),
        substituteReason: ses?.substitute_reason ?? null,
        sessionTimeIso: ses ? ses.finalized_at ?? ses.updated_at : null,
        counts,
        attendancePercent: calculateAttendancePercentage(
          counts.H,
          counts.T,
          recordedTotal
        ),
        students: clsActiveStudents.map((st) => {
          const rec = recByStudent.get(st.id);
          return {
            id: st.id,
            nis: st.nis,
            fullName: st.full_name,
            status: rec?.status ?? null,
            notes: rec?.notes ?? '',
          };
        }),
      };
    }
  );

  const teachingClassIds = new Set((teacherLinks ?? []).map((t) => t.class_id));
  const teachingClasses = (classRows ?? [])
    .filter((c) => teachingClassIds.has(c.id))
    .map((c) => ({ id: c.id, className: c.class_name }));

  const subjSessionBySchedule = new Map(
    (todaySubjSessions ?? []).map((s) => [s.schedule_id, s])
  );
  const monBySchedule = new Map(
    (todayMonitoringRaw ?? []).map((m) => [m.schedule_id, m])
  );

  interface DashJoinedSched {
    id: string;
    class_id: string;
    teacher_id: string;
    period_number: number;
    start_time: string;
    end_time: string;
    classes: { class_name: string } | { class_name: string }[] | null;
    subjects:
      | { subject_code: string; subject_name: string }
      | { subject_code: string; subject_name: string }[]
      | null;
  }

  const myTodaySchedules: MyTodayScheduleDashboardItem[] = (
    (todaySchedulesRaw ?? []) as DashJoinedSched[]
  )
    .filter((sch) => {
      const mon = monBySchedule.get(sch.id);
      if (mon?.status === 'dibatalkan' || mon?.status === 'kosong') {
        return false;
      }
      return (
        capabilities.isAdmin ||
        sch.teacher_id === userId ||
        (mon?.status === 'digantikan' && mon.substitute_teacher_id === userId)
      );
    })
    .slice(0, 9)
    .map((sch) => {
      const cls = Array.isArray(sch.classes) ? sch.classes[0] : sch.classes;
      const sub = Array.isArray(sch.subjects) ? sch.subjects[0] : sch.subjects;
      const ses = subjSessionBySchedule.get(sch.id);
      return {
        scheduleId: sch.id,
        className: cls?.class_name ?? '—',
        subjectCode: sub?.subject_code ?? '-',
        subjectName: sub?.subject_name ?? '—',
        periodNumber: sch.period_number,
        startTime: sch.start_time,
        endTime: sch.end_time,
        isLiveNow:
          nowHHMM >= formatTimeShort(sch.start_time) &&
          nowHHMM <= formatTimeShort(sch.end_time),
        sessionStatus: ses ? (ses.session_status as SessionStatus) : 'none',
      };
    });

  let piketSummary: PiketDashboardSummary | null = null;
  if (
    capabilities.isAdmin ||
    capabilities.isPrincipal ||
    capabilities.isGuruPiket
  ) {
    const allToday = (todaySchedulesRaw ?? []) as DashJoinedSched[];
    const countsByMon: Record<TeacherMonitoringStatus, number> = {
      hadir: 0,
      terlambat: 0,
      tidak_hadir: 0,
      digantikan: 0,
      kosong: 0,
      dibatalkan: 0,
    };
    let checked = 0;
    for (const sch of allToday) {
      const mon = monBySchedule.get(sch.id);
      if (mon?.status) {
        checked += 1;
        countsByMon[mon.status as TeacherMonitoringStatus] += 1;
      }
    }
    const canMonitorToday =
      todayDow >= 1 &&
      todayDow <= 5 &&
      (capabilities.isAdmin ||
        (capabilities.isGuruPiket &&
          (capabilities.piketDays.length === 0 ||
            capabilities.piketDays.includes(todayDow))));

    piketSummary = {
      totalSchedules: allToday.length,
      checked,
      unchecked: Math.max(0, allToday.length - checked),
      hadir: countsByMon.hadir,
      terlambat: countsByMon.terlambat,
      tidakHadir: countsByMon.tidak_hadir,
      digantikan: countsByMon.digantikan,
      kosong: countsByMon.kosong,
      dibatalkan: countsByMon.dibatalkan,
      canMonitorToday,
    };
  }

  const summary: DashboardSummaryData = {
    totalStudents: allStudents.length,
    activeStudents: activeStudentsList.length,
    totalClasses: (classRows ?? []).length,
    attendanceRatePercent: calculateAttendancePercentage(
      todayCounts.H,
      todayCounts.T,
      totalTodayRecorded
    ),
    todayCounts,
    todayUnmarkedCount: todayUnmarkedTotal,
    todaySubjectSessionsCount: (todaySubjSessions ?? []).length,
    classSummaries,
    homeroomDetails,
    teachingClasses,
    myTodaySchedules,
    piketSummary,
    isGuruPiket: capabilities.isGuruPiket,
  };

  return (
    <DashboardOverview
      userName={auth.user.profile.full_name}
      role={role}
      todayIso={todayIso}
      todayLabel={todayLabel}
      isSupabaseConfigured={true}
      summary={summary}
    />
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<DashboardSearchParams>;
}) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
