import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  TeacherMonitoringBoard,
  type MonitoringLogItem,
  type MonitoringSlotRow,
} from '@/components/monitoring/TeacherMonitoringBoard';
import { TEACHER_MONITORING_STATUS_META } from '@/lib/auth/constants';
import { requireServerCapability } from '@/lib/auth/session';
import { timeToMinutes } from '@/lib/schedules/time-calculator';
import { createClient } from '@/lib/supabase/server';
import {
  formatTimeShort,
  getIsoDayOfWeek,
  getJakartaDateISO,
  getJakartaTimeHHMM,
} from '@/lib/utils/date';
import type { TeacherMonitoringStatus, UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Monitoring Kehadiran Guru',
};

interface MonitoringPageProps {
  searchParams: Promise<{
    tanggal?: string;
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface JoinedMonitoringSched {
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

async function MonitoringContent({ searchParams }: MonitoringPageProps) {
  const { capabilities } = await requireServerCapability(
    (c) => c.isAdmin || c.isPrincipal || c.isGuruPiket
  );

  const sp = await searchParams;
  const todayIso = getJakartaDateISO();
  const selectedDate =
    sp.tanggal && ISO_DATE_RE.test(sp.tanggal) ? sp.tanggal : todayIso;
  const selectedDayOfWeek = getIsoDayOfWeek(selectedDate);
  const nowHHMM = getJakartaTimeHHMM();

  const supabase = await createClient();

  const canWriteForDate =
    selectedDayOfWeek >= 1 &&
    selectedDayOfWeek <= 5 &&
    (capabilities.isAdmin ||
      (capabilities.isGuruPiket &&
        (capabilities.piketDays.length === 0 ||
          capabilities.piketDays.includes(selectedDayOfWeek))));

  const { data: coveringYear } = await supabase
    .from('academic_years')
    .select('id')
    .lte('start_date', selectedDate)
    .gte('end_date', selectedDate)
    .order('is_active', { ascending: false })
    .limit(1)
    .maybeSingle();

  const [
    { data: staffRows },
    { data: piketRows },
    { data: schedRows },
    { data: monRows },
  ] = await Promise.all([
    supabase.rpc('list_active_staff_names'),
    selectedDayOfWeek >= 1 && selectedDayOfWeek <= 5
      ? supabase
          .from('piket_assignments')
          .select('teacher_id')
          .eq('day_of_week', selectedDayOfWeek)
          .eq('is_active', true)
      : Promise.resolve({ data: [] }),
    selectedDayOfWeek >= 1 && selectedDayOfWeek <= 5 && coveringYear
      ? supabase
          .from('lesson_schedules')
          .select(
            'id, class_id, teacher_id, period_number, start_time, end_time, classes(class_name), subjects(subject_code, subject_name)'
          )
          .eq('academic_year_id', coveringYear.id)
          .eq('day_of_week', selectedDayOfWeek)
          .eq('is_active', true)
          .order('start_time', { ascending: true })
          .order('period_number', { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase
      .from('teacher_monitoring_records')
      .select(
        'id, schedule_id, status, substitute_teacher_id, notes, checked_by, checked_at'
      )
      .eq('monitoring_date', selectedDate),
  ]);

  const typedStaff = (staffRows ?? []) as Array<{
    id: string;
    full_name: string;
    role: UserRole;
  }>;
  const staffMap = new Map(typedStaff.map((s) => [s.id, s.full_name]));

  const piketIdSet = new Set((piketRows ?? []).map((p) => p.teacher_id));
  const todayPiketNames = typedStaff
    .filter((st) => piketIdSet.has(st.id) || st.role === 'piket')
    .map((st) => st.full_name);

  const monBySched = new Map((monRows ?? []).map((m) => [m.schedule_id, m]));

  const slots: MonitoringSlotRow[] = (
    (schedRows ?? []) as JoinedMonitoringSched[]
  )
    .map((sch) => {
      const cls = Array.isArray(sch.classes) ? sch.classes[0] : sch.classes;
      const sub = Array.isArray(sch.subjects) ? sch.subjects[0] : sch.subjects;
      const mon = monBySched.get(sch.id);
      const startShort = formatTimeShort(sch.start_time);
      const endShort = formatTimeShort(sch.end_time);

      return {
        scheduleId: sch.id,
        classId: sch.class_id,
        className: cls?.class_name ?? '—',
        subjectCode: sub?.subject_code ?? '-',
        subjectName: sub?.subject_name ?? '—',
        scheduledTeacherId: sch.teacher_id,
        scheduledTeacherName: staffMap.get(sch.teacher_id) ?? 'Guru',
        periodNumber: sch.period_number,
        startTime: sch.start_time,
        endTime: sch.end_time,
        isLiveNow:
          selectedDate === todayIso &&
          nowHHMM >= startShort &&
          nowHHMM <= endShort,
        monitoringId: mon?.id ?? null,
        status: (mon?.status as TeacherMonitoringStatus) ?? null,
        substituteTeacherId: mon?.substitute_teacher_id ?? null,
        substituteTeacherName: mon?.substitute_teacher_id
          ? staffMap.get(mon.substitute_teacher_id) ?? 'Guru Pengganti'
          : null,
        notes: mon?.notes ?? '',
        checkedByName: mon?.checked_by
          ? staffMap.get(mon.checked_by) ?? 'Guru Piket'
          : null,
        checkedAt: mon?.checked_at ?? null,
      };
    })
    .sort((a, b) => {
      const startDiff =
        (timeToMinutes(a.startTime) ?? 0) - (timeToMinutes(b.startTime) ?? 0);
      if (startDiff !== 0) return startDiff;
      if (a.periodNumber !== b.periodNumber) return a.periodNumber - b.periodNumber;
      return a.className.localeCompare(b.className);
    });

  const monitoringIds = (monRows ?? []).map((m) => m.id);
  const { data: rawLogs } =
    monitoringIds.length > 0
      ? await supabase
          .from('teacher_monitoring_logs')
          .select(
            'id, monitoring_id, schedule_id, action, new_data, changed_by, reason, changed_at'
          )
          .in('monitoring_id', monitoringIds)
          .order('changed_at', { ascending: false })
          .limit(40)
      : { data: [] };

  const slotBySched = new Map(slots.map((s) => [s.scheduleId, s]));
  const auditLogs: MonitoringLogItem[] = (rawLogs ?? []).map((l) => {
    const sl = l.schedule_id ? slotBySched.get(l.schedule_id) : undefined;
    const newStatusRaw = (l.new_data as Record<string, unknown> | null)
      ?.status as TeacherMonitoringStatus | undefined;
    const statusLabel = newStatusRaw
      ? TEACHER_MONITORING_STATUS_META[newStatusRaw]?.label ?? newStatusRaw
      : '-';
    return {
      id: l.id,
      action: l.action,
      reason: l.reason,
      changedByName: l.changed_by
        ? staffMap.get(l.changed_by) ?? 'Petugas'
        : 'Sistem',
      changedAt: l.changed_at,
      teacherName: sl?.scheduledTeacherName ?? 'Guru',
      className: sl?.className ?? '-',
      periodNumber: sl?.periodNumber ?? 0,
      newStatusLabel: statusLabel,
    };
  });

  return (
    <TeacherMonitoringBoard
      selectedDate={selectedDate}
      selectedDayOfWeek={selectedDayOfWeek}
      canWriteForDate={canWriteForDate}
      isReadOnlyPrincipal={capabilities.isPrincipal && !capabilities.isAdmin && !capabilities.isGuruPiket}
      todayPiketNames={todayPiketNames}
      staffList={typedStaff.map((s) => ({ id: s.id, full_name: s.full_name }))}
      slots={slots}
      auditLogs={auditLogs}
    />
  );
}

export default function MonitoringGuruPage(props: MonitoringPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
      }
    >
      <MonitoringContent searchParams={props.searchParams} />
    </Suspense>
  );
}
