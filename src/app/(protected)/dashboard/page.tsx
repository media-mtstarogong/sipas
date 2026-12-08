import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  DashboardOverview,
  type ClassDailySummaryItem,
  type DashboardSummaryData,
  type HomeroomDashboardDetail,
} from '@/components/dashboard/DashboardOverview';
import { requireServerAuth } from '@/lib/auth/session';
import {
  calculateAttendancePercentage,
  createEmptyCounts,
} from '@/lib/reports/attendance-aggregation';
import { createClient } from '@/lib/supabase/server';
import { formatJakartaDateLong, getJakartaDateISO } from '@/lib/utils/date';
import type { AttendanceStatus, SessionStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Dashboard',
};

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

async function DashboardContent() {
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

  const [
    { data: classRows },
    { data: studentRows },
    { data: sessionRows },
    { data: teacherLinks },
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
  ]);

  const sessionIds = (sessionRows ?? []).map((s) => s.id);
  const teacherIdsToResolve = Array.from(
    new Set(
      (sessionRows ?? [])
        .map((s) => s.taken_by ?? s.created_by)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [{ data: recordRows }, { data: teacherNameRows }] = await Promise.all([
    sessionIds.length > 0
      ? supabase
          .from('attendance_records')
          .select('session_id, class_id, student_id, status, notes')
          .in('session_id', sessionIds)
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
    classSummaries,
    homeroomDetails,
    teachingClasses,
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

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
