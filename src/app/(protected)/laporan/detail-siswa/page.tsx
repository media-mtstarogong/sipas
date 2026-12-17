import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  StudentDetailReportView,
  type StudentDailyHistoryRow,
  type StudentOptionItem,
} from '@/components/reports/StudentDetailReportView';
import { requireStaffServerAuth } from '@/lib/auth/session';
import {
  calculateAttendancePercentage,
  createEmptyCounts,
} from '@/lib/reports/attendance-aggregation';
import { fetchReportContext } from '@/lib/reports/report-queries';
import { createClient } from '@/lib/supabase/server';
import { formatJakartaDateTime, getJakartaDateISO } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Detail Presensi Siswa',
};

interface StudentDetailPageProps {
  searchParams: Promise<{
    kelas?: string;
    siswa?: string;
    dari?: string;
    sampai?: string;
  }>;
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-24 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface RecordJoinRow {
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

async function StudentDetailContent({ searchParams }: StudentDetailPageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const { classes, activeAcademicYear } = await fetchReportContext();

  const startDate =
    sp.dari && ISO_DATE_RE.test(sp.dari)
      ? sp.dari
      : activeAcademicYear?.start_date ?? `${todayIso.slice(0, 7)}-01`;
  const endDate =
    sp.sampai && ISO_DATE_RE.test(sp.sampai) ? sp.sampai : todayIso;

  const selectedClassId =
    isValidUuid(sp.kelas) && classes.some((c) => c.id === sp.kelas)
      ? sp.kelas.trim()
      : (classes[0]?.id ?? '');

  const supabase = await createClient();
  const { data: studentRows } = selectedClassId
    ? await supabase
        .from('students')
        .select('id, nis, full_name, class_id')
        .eq('class_id', selectedClassId)
        .eq('is_active', true)
        .order('full_name', { ascending: true })
    : { data: [] };

  const classMap = new Map(classes.map((c) => [c.id, c.class_name]));
  const students: StudentOptionItem[] = (studentRows ?? []).map((st) => ({
    id: st.id,
    nis: st.nis,
    fullName: st.full_name,
    classId: st.class_id,
    className: classMap.get(st.class_id) ?? '—',
  }));

  const selectedStudentId =
    isValidUuid(sp.siswa) && students.some((s) => s.id === sp.siswa)
      ? sp.siswa.trim()
      : (students[0]?.id ?? '');

  const counts = createEmptyCounts();
  let dailyRows: StudentDailyHistoryRow[] = [];

  if (selectedStudentId) {
    interface SubjDetailJoinRow {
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
            subjects:
              | { subject_name: string }
              | { subject_name: string }[]
              | null;
          }
        | {
            attendance_date: string;
            period_number: number;
            session_status: 'draft' | 'finalized';
            created_by: string;
            taken_by: string | null;
            is_substitute: boolean;
            subjects:
              | { subject_name: string }
              | { subject_name: string }[]
              | null;
          }[]
        | null;
    }

    const [{ data: rawRecords }, { data: rawSubjRecords }] = await Promise.all([
      supabase
        .from('attendance_records')
        .select(
          'id, status, notes, class_id, attendance_sessions!inner(attendance_date, session_status, created_by, taken_by, is_substitute)'
        )
        .eq('student_id', selectedStudentId)
        .gte('attendance_sessions.attendance_date', startDate)
        .lte('attendance_sessions.attendance_date', endDate),
      supabase
        .from('subject_attendance_records')
        .select(
          'id, status, notes, class_id, subject_attendance_sessions!inner(attendance_date, period_number, session_status, created_by, taken_by, is_substitute, subjects(subject_name))'
        )
        .eq('student_id', selectedStudentId)
        .gte('subject_attendance_sessions.attendance_date', startDate)
        .lte('subject_attendance_sessions.attendance_date', endDate),
    ]);

    const parsed = ((rawRecords ?? []) as RecordJoinRow[])
      .map((rec) => {
        const ses = Array.isArray(rec.attendance_sessions)
          ? rec.attendance_sessions[0]
          : rec.attendance_sessions;
        return { rec, ses };
      })
      .filter((x) => Boolean(x.ses));

    const parsedSubj = ((rawSubjRecords ?? []) as SubjDetailJoinRow[])
      .map((rec) => {
        const ses = Array.isArray(rec.subject_attendance_sessions)
          ? rec.subject_attendance_sessions[0]
          : rec.subject_attendance_sessions;
        return { rec, ses };
      })
      .filter((x) => Boolean(x.ses));

    const teacherIds = Array.from(
      new Set(
        [
          ...parsed.map((x) => x.ses!.taken_by ?? x.ses!.created_by),
          ...parsedSubj.map((x) => x.ses!.taken_by ?? x.ses!.created_by),
        ].filter((id): id is string => Boolean(id))
      )
    );

    const { data: teacherNames } =
      teacherIds.length > 0
        ? await supabase.rpc('get_session_teacher_names', {
            p_teacher_ids: teacherIds,
          })
        : { data: [] };

    const teacherMap = new Map(
      ((teacherNames ?? []) as Array<{ id: string; full_name: string }>).map(
        (t) => [t.id, t.full_name]
      )
    );

    const legacyRows: StudentDailyHistoryRow[] = parsed.map(({ rec, ses }) => {
      counts[rec.status] += 1;
      const tId = ses!.taken_by ?? ses!.created_by;
      return {
        id: rec.id,
        attendanceDate: ses!.attendance_date,
        className: classMap.get(rec.class_id) ?? '—',
        status: rec.status,
        notes: rec.notes ?? '',
        sessionStatus: ses!.session_status,
        takenByName: tId ? teacherMap.get(tId) ?? 'Petugas' : 'Petugas',
        isSubstitute: ses!.is_substitute,
      };
    });

    const subjectRows: StudentDailyHistoryRow[] = parsedSubj.map(
      ({ rec, ses }) => {
        counts[rec.status] += 1;
        const tId = ses!.taken_by ?? ses!.created_by;
        const subObj = Array.isArray(ses!.subjects)
          ? ses!.subjects[0]
          : ses!.subjects;
        const prefix = `[JP ${ses!.period_number} • ${subObj?.subject_name ?? 'Mapel'}]`;
        return {
          id: rec.id,
          attendanceDate: ses!.attendance_date,
          className: classMap.get(rec.class_id) ?? '—',
          status: rec.status,
          notes: [prefix, rec.notes ?? ''].filter(Boolean).join(' '),
          sessionStatus: ses!.session_status,
          takenByName: tId ? teacherMap.get(tId) ?? 'Guru Mapel' : 'Guru Mapel',
          isSubstitute: ses!.is_substitute,
        };
      }
    );

    dailyRows = [...subjectRows, ...legacyRows].sort((a, b) =>
      b.attendanceDate.localeCompare(a.attendanceDate)
    );
  }

  const totalRecorded =
    counts.H + counts.T + counts.S + counts.I + counts.A;
  const attendancePercent = calculateAttendancePercentage(
    counts.H,
    counts.T,
    totalRecorded
  );

  return (
    <StudentDetailReportView
      classes={classes.map((c) => ({ id: c.id, class_name: c.class_name }))}
      students={students}
      selectedClassId={selectedClassId}
      selectedStudentId={selectedStudentId}
      startDate={startDate}
      endDate={endDate}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={auth.user.profile.full_name}
      counts={counts}
      totalRecorded={totalRecorded}
      attendancePercent={attendancePercent}
      dailyRows={dailyRows}
      isAdmin={auth.user.profile.role === 'admin'}
    />
  );
}

export default function StudentDetailPage(props: StudentDetailPageProps) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <StudentDetailContent searchParams={props.searchParams} />
    </Suspense>
  );
}
