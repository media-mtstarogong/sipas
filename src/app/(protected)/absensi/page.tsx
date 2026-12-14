import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  DailyAttendanceBoard,
  type AttendanceClassOption,
  type AttendanceStudentRow,
  type SessionInfoView,
  type SessionLogItem,
} from '@/components/attendance/DailyAttendanceBoard';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { getJakartaDateISO } from '@/lib/utils/date';
import { isValidUuid } from '@/lib/validations/master';
import type { AttendanceStatus, SessionStatus } from '@/types/database';

export const metadata: Metadata = {
  title: 'Presensi Hari Ini',
};

interface AttendancePageProps {
  searchParams: Promise<{
    tanggal?: string;
    kelas?: string;
  }>;
}

function AttendanceSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-24 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function AttendanceContent({ searchParams }: AttendancePageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) {
    return null;
  }

  const sp = await searchParams;
  const selectedDate =
    sp.tanggal && ISO_DATE_RE.test(sp.tanggal)
      ? sp.tanggal
      : getJakartaDateISO();

  const role = auth.user.profile.role;
  const isAdmin = role === 'admin';
  const supabase = await createClient();

  const [
    { data: accessibleClassRows },
    { data: teacherLinks },
    { data: substituteClasses },
  ] = await Promise.all([
    supabase
      .from('classes')
      .select('id, class_name, grade')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('class_teachers')
      .select('class_id')
      .eq('teacher_id', auth.user.id),
    role === 'admin' || role === 'guru' || role === 'wali'
      ? supabase.rpc('list_classes_for_substitute_takeover')
      : Promise.resolve({ data: [] }),
  ]);

  const teachingSet = new Set((teacherLinks ?? []).map((t) => t.class_id));
  const accessibleClasses: AttendanceClassOption[] = (
    accessibleClassRows ?? []
  ).map((c) => ({
    id: c.id,
    class_name: c.class_name,
    grade: c.grade,
    canWriteDirectly: isAdmin || teachingSet.has(c.id),
  }));

  const requestedClassId = isValidUuid(sp.kelas) ? sp.kelas.trim() : '';
  const selectedClassId = accessibleClasses.some(
    (c) => c.id === requestedClassId
  )
    ? requestedClassId
    : (accessibleClasses[0]?.id ?? '');

  let sessionInfo: SessionInfoView | null = null;
  let initialRows: AttendanceStudentRow[] = [];
  let auditLogs: SessionLogItem[] = [];

  if (selectedClassId) {
    const [{ data: students }, { data: session }] = await Promise.all([
      supabase
        .from('students')
        .select('id, nis, full_name, gender')
        .eq('class_id', selectedClassId)
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      supabase
        .from('attendance_sessions')
        .select(
          'id, session_status, created_by, taken_by, is_substitute, substitute_reason, taken_over_at, finalized_at, updated_at'
        )
        .eq('class_id', selectedClassId)
        .eq('attendance_date', selectedDate)
        .maybeSingle(),
    ]);

    const recordMap = new Map<
      string,
      { id: string; status: AttendanceStatus; notes: string }
    >();

    if (session) {
      const teacherIdToResolve = session.taken_by ?? session.created_by;
      const [{ data: recordRows }, { data: teacherNames }] = await Promise.all([
        supabase
          .from('attendance_records')
          .select('id, student_id, status, notes')
          .eq('session_id', session.id),
        supabase.rpc('get_session_teacher_names', {
          p_teacher_ids: [teacherIdToResolve],
        }),
      ]);

      for (const r of recordRows ?? []) {
        recordMap.set(r.student_id, {
          id: r.id,
          status: r.status as AttendanceStatus,
          notes: r.notes ?? '',
        });
      }

      const resolvedTeacherName =
        (teacherNames as Array<{ id: string; full_name: string }> | null)?.[0]
          ?.full_name ?? 'Petugas Sekolah';

      sessionInfo = {
        id: session.id,
        sessionStatus: session.session_status as SessionStatus,
        takenById: teacherIdToResolve,
        takenByName: resolvedTeacherName,
        isSubstitute: session.is_substitute,
        substituteReason: session.substitute_reason,
        takenOverAt: session.taken_over_at,
        finalizedAt: session.finalized_at,
        updatedAt: session.updated_at,
      };

      if (role === 'admin' || role === 'kepala') {
        const { data: logs } = await supabase
          .from('attendance_logs')
          .select('id, action, reason, changed_by, changed_at, student_id')
          .eq('session_id', session.id)
          .order('changed_at', { ascending: false })
          .limit(30);

        const changerIds = Array.from(
          new Set(
            (logs ?? [])
              .map((l) => l.changed_by)
              .filter((id): id is string => Boolean(id))
          )
        );
        const { data: changerProfiles } =
          changerIds.length > 0
            ? await supabase.rpc('get_session_teacher_names', {
                p_teacher_ids: changerIds,
              })
            : { data: [] };

        const nameMap = new Map(
          (
            (changerProfiles ?? []) as Array<{ id: string; full_name: string }>
          ).map((p) => [p.id, p.full_name])
        );
        const studentNameMap = new Map(
          (students ?? []).map((s) => [s.id, s.full_name])
        );

        auditLogs = (logs ?? []).map((l) => ({
          id: l.id,
          action: l.action,
          reason: l.reason,
          changedByName: l.changed_by
            ? nameMap.get(l.changed_by) ?? 'Petugas'
            : 'Sistem',
          changedAt: l.changed_at,
          studentName: l.student_id
            ? studentNameMap.get(l.student_id) ?? null
            : null,
        }));
      }
    }

    initialRows = (students ?? []).map((st) => {
      const rec = recordMap.get(st.id);
      return {
        studentId: st.id,
        nis: st.nis,
        fullName: st.full_name,
        gender: st.gender as 'L' | 'P' | null,
        recordId: rec?.id ?? null,
        status: rec?.status ?? null,
        notes: rec?.notes ?? '',
      };
    });
  }

  return (
    <DailyAttendanceBoard
      role={role}
      currentUserId={auth.user.id}
      selectedDate={selectedDate}
      selectedClassId={selectedClassId}
      accessibleClasses={accessibleClasses}
      allClassesForSubstitute={
        (substituteClasses ?? []) as Array<{
          id: string;
          class_name: string;
          grade: number;
        }>
      }
      sessionInfo={sessionInfo}
      initialRows={initialRows}
      auditLogs={auditLogs}
    />
  );
}

export default function AbsensiPage(props: AttendancePageProps) {
  return (
    <Suspense fallback={<AttendanceSkeleton />}>
      <AttendanceContent searchParams={props.searchParams} />
    </Suspense>
  );
}
