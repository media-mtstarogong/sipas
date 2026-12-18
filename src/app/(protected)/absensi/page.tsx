import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  SubjectAttendanceBoard,
  type SubjectAttendanceStudentRow,
  type SubjectScheduleSlotOption,
  type SubjectSessionInfoView,
  type SubjectSessionLogItem,
} from '@/components/attendance/SubjectAttendanceBoard';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { timeToMinutes } from '@/lib/schedules/time-calculator';
import { createClient } from '@/lib/supabase/server';
import {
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
  title: 'Presensi Per Mata Pelajaran',
};

interface AttendancePageProps {
  searchParams: Promise<{
    tanggal?: string;
    jadwal?: string;
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function AttendanceSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-32 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

interface JoinedSchedule {
  id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  day_of_week: number;
  period_number: number;
  start_time: string;
  end_time: string;
  classes: { class_name: string } | { class_name: string }[] | null;
  subjects:
    | { subject_code: string; subject_name: string }
    | { subject_code: string; subject_name: string }[]
    | null;
}

async function SubjectAttendanceContent({ searchParams }: AttendancePageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const selectedDate =
    sp.tanggal && ISO_DATE_RE.test(sp.tanggal) ? sp.tanggal : todayIso;
  const selectedDayOfWeek = getIsoDayOfWeek(selectedDate);
  const nowHHMM = getJakartaTimeHHMM();

  const role = auth.user.profile.role;
  const isAdmin = role === 'admin';
  const supabase = await createClient();

  const { data: coveringYear } = await supabase
    .from('academic_years')
    .select('id')
    .lte('start_date', selectedDate)
    .gte('end_date', selectedDate)
    .order('is_active', { ascending: false })
    .limit(1)
    .maybeSingle();

  const [
    { data: rawSchedules },
    { data: staffRows },
    { data: monitoringRows },
    { data: sessionRows },
  ] =
    selectedDayOfWeek >= 1 && selectedDayOfWeek <= 5 && coveringYear
      ? await Promise.all([
          supabase
            .from('lesson_schedules')
            .select(
              'id, academic_year_id, class_id, subject_id, teacher_id, day_of_week, period_number, start_time, end_time, classes(class_name), subjects(subject_code, subject_name)'
            )
            .eq('academic_year_id', coveringYear.id)
            .eq('day_of_week', selectedDayOfWeek)
            .eq('is_active', true)
            .order('start_time', { ascending: true })
            .order('period_number', { ascending: true }),
          supabase.rpc('list_active_staff_names'),
          supabase
            .from('teacher_monitoring_records')
            .select('schedule_id, status, substitute_teacher_id')
            .eq('monitoring_date', selectedDate),
          supabase
            .from('subject_attendance_sessions')
            .select(
              'id, schedule_id, session_status, created_by, taken_by, is_substitute, substitute_reason, taken_over_at, finalized_at, updated_at'
            )
            .eq('attendance_date', selectedDate),
        ])
      : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const staffMap = new Map(
    ((staffRows ?? []) as Array<{ id: string; full_name: string }>).map(
      (s) => [s.id, s.full_name]
    )
  );
  const monMap = new Map(
    (monitoringRows ?? []).map((m) => [m.schedule_id, m])
  );
  const sesMap = new Map((sessionRows ?? []).map((s) => [s.schedule_id, s]));

  const scheduleSlots: SubjectScheduleSlotOption[] = (
    (rawSchedules ?? []) as JoinedSchedule[]
  )
    .map((sch) => {
      const cls = Array.isArray(sch.classes) ? sch.classes[0] : sch.classes;
      const sub = Array.isArray(sch.subjects) ? sch.subjects[0] : sch.subjects;
      const mon = monMap.get(sch.id);
      const ses = sesMap.get(sch.id);
      const isPiketSubstitute =
        mon?.status === 'digantikan' &&
        mon.substitute_teacher_id === auth.user.id;
      const startShort = formatTimeShort(sch.start_time);
      const endShort = formatTimeShort(sch.end_time);

      return {
        scheduleId: sch.id,
        classId: sch.class_id,
        className: cls?.class_name ?? '—',
        subjectId: sch.subject_id,
        subjectCode: sub?.subject_code ?? '-',
        subjectName: sub?.subject_name ?? '—',
        teacherId: sch.teacher_id,
        teacherName: staffMap.get(sch.teacher_id) ?? 'Guru',
        dayOfWeek: sch.day_of_week,
        periodNumber: sch.period_number,
        startTime: sch.start_time,
        endTime: sch.end_time,
        canWriteDirectly:
          isAdmin || sch.teacher_id === auth.user.id || isPiketSubstitute,
        isLiveNow:
          selectedDate === todayIso &&
          nowHHMM >= startShort &&
          nowHHMM <= endShort,
        sessionStatus: (ses?.session_status as SessionStatus) ?? null,
        monitoringStatus:
          (mon?.status as TeacherMonitoringStatus) ?? null,
        substituteTeacherId: mon?.substitute_teacher_id ?? null,
        substituteTeacherName: mon?.substitute_teacher_id
          ? staffMap.get(mon.substitute_teacher_id) ?? 'Guru Pengganti'
          : null,
      };
    })
    .sort((a, b) => {
      if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
      const startDiff =
        (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0);
      if (startDiff !== 0) return startDiff;
      if (a.periodNumber !== b.periodNumber) return a.periodNumber - b.periodNumber;
      return a.className.localeCompare(b.className);
    });

  const requestedSched = isValidUuid(sp.jadwal) ? sp.jadwal.trim() : '';
  const selectedSlot =
    scheduleSlots.find((s) => s.scheduleId === requestedSched) ??
    scheduleSlots.find((s) => s.isLiveNow && s.canWriteDirectly) ??
    scheduleSlots.find((s) => s.canWriteDirectly) ??
    scheduleSlots[0] ??
    null;

  let sessionInfo: SubjectSessionInfoView | null = null;
  let initialRows: SubjectAttendanceStudentRow[] = [];
  let auditLogs: SubjectSessionLogItem[] = [];

  if (selectedSlot) {
    const ses = sesMap.get(selectedSlot.scheduleId);
    const [{ data: students }, { data: recordRows }] = await Promise.all([
      supabase
        .from('students')
        .select('id, nis, full_name, gender')
        .eq('class_id', selectedSlot.classId)
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      ses
        ? supabase
            .from('subject_attendance_records')
            .select('id, student_id, status, notes')
            .eq('session_id', ses.id)
        : Promise.resolve({ data: [] }),
    ]);

    const recordMap = new Map(
      (recordRows ?? []).map((r) => [
        r.student_id,
        {
          id: r.id,
          status: r.status as AttendanceStatus,
          notes: r.notes ?? '',
        },
      ])
    );

    if (ses) {
      const takenId = ses.taken_by ?? ses.created_by;
      sessionInfo = {
        id: ses.id,
        sessionStatus: ses.session_status as SessionStatus,
        takenById: takenId,
        takenByName: staffMap.get(takenId) ?? 'Petugas',
        isSubstitute: ses.is_substitute,
        substituteReason: ses.substitute_reason,
        takenOverAt: ses.taken_over_at,
        finalizedAt: ses.finalized_at,
        updatedAt: ses.updated_at,
      };

      if (role === 'admin' || role === 'kepala') {
        const { data: logs } = await supabase
          .from('subject_attendance_logs')
          .select('id, action, reason, changed_by, changed_at, student_id')
          .eq('session_id', ses.id)
          .order('changed_at', { ascending: false })
          .limit(30);

        const stNameMap = new Map(
          (students ?? []).map((s) => [s.id, s.full_name])
        );
        auditLogs = (logs ?? []).map((l) => ({
          id: l.id,
          action: l.action,
          reason: l.reason,
          changedByName: l.changed_by
            ? staffMap.get(l.changed_by) ?? 'Petugas'
            : 'Sistem',
          changedAt: l.changed_at,
          studentName: l.student_id ? stNameMap.get(l.student_id) ?? null : null,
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
    <SubjectAttendanceBoard
      role={role}
      currentUserId={auth.user.id}
      selectedDate={selectedDate}
      selectedDayOfWeek={selectedDayOfWeek}
      selectedScheduleId={selectedSlot?.scheduleId ?? ''}
      scheduleSlots={scheduleSlots}
      sessionInfo={sessionInfo}
      initialRows={initialRows}
      auditLogs={auditLogs}
    />
  );
}

export default function AbsensiPage(props: AttendancePageProps) {
  return (
    <Suspense fallback={<AttendanceSkeleton />}>
      <SubjectAttendanceContent searchParams={props.searchParams} />
    </Suspense>
  );
}
