import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  ScheduleManagement,
  type ScheduleRowItem,
  type ScheduleStaffOption,
} from '@/components/schedules/ScheduleManagement';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { normalizeScheduleSettings } from '@/lib/schedules/time-calculator';
import { createClient } from '@/lib/supabase/server';
import {
  formatJakartaDateTime,
  getIsoDayOfWeek,
  getJakartaDateISO,
  getJakartaTimeHHMM,
} from '@/lib/utils/date';
import type { UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Jadwal Pelajaran',
};

function ScheduleSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-28 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

interface JoinedScheduleRow {
  id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
  day_of_week: 1 | 2 | 3 | 4 | 5;
  period_number: number;
  jp_count: number | null;
  start_time: string;
  end_time: string;
  is_active: boolean;
  academic_years: { year_name: string } | { year_name: string }[] | null;
  classes: { class_name: string } | { class_name: string }[] | null;
  subjects:
    | { subject_code: string; subject_name: string }
    | { subject_code: string; subject_name: string }[]
    | null;
}

async function ScheduleContent() {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) return null;

  const isAdmin = auth.user.profile.role === 'admin';
  const supabase = await createClient();

  const todayIso = getJakartaDateISO();
  const todayDayOfWeek = getIsoDayOfWeek(todayIso);
  const nowTimeHHMM = getJakartaTimeHHMM();

  const [
    { data: academicYears },
    { data: classes },
    { data: subjects },
    { data: staffRows },
    { data: piketRows },
    { data: scheduleRows },
    { data: settingsRow },
  ] = await Promise.all([
    supabase
      .from('academic_years')
      .select('id, year_name, is_active')
      .order('start_date', { ascending: false }),
    supabase
      .from('classes')
      .select('id, class_name, grade')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('subjects')
      .select('id, subject_code, subject_name, is_active')
      .order('subject_name', { ascending: true }),
    supabase.rpc('list_active_staff_names'),
    supabase
      .from('piket_assignments')
      .select('teacher_id, day_of_week, is_active')
      .eq('is_active', true),
    supabase
      .from('lesson_schedules')
      .select(
        'id, academic_year_id, class_id, subject_id, teacher_id, day_of_week, period_number, jp_count, start_time, end_time, is_active, academic_years(year_name), classes(class_name), subjects(subject_code, subject_name)'
      )
      .order('day_of_week', { ascending: true })
      .order('start_time', { ascending: true })
      .order('period_number', { ascending: true }),
    supabase
      .from('schedule_settings')
      .select('id, jp_duration_minutes, school_start_time, breaks')
      .limit(1)
      .maybeSingle(),
  ]);

  const scheduleSettings = normalizeScheduleSettings(settingsRow);

  const piketDaysByTeacher = new Map<string, number[]>();
  for (const p of piketRows ?? []) {
    const list = piketDaysByTeacher.get(p.teacher_id) ?? [];
    list.push(Number(p.day_of_week));
    piketDaysByTeacher.set(p.teacher_id, list);
  }

  const staffList: ScheduleStaffOption[] = (
    (staffRows ?? []) as Array<{ id: string; full_name: string; role: UserRole }>
  ).map((st) => ({
    id: st.id,
    full_name: st.full_name,
    role: st.role,
    piketDays: (piketDaysByTeacher.get(st.id) ?? []).sort((a, b) => a - b),
  }));

  const staffNameMap = new Map(staffList.map((s) => [s.id, s.full_name]));

  const schedules: ScheduleRowItem[] = (
    (scheduleRows ?? []) as JoinedScheduleRow[]
  ).map((r) => {
    const ay = Array.isArray(r.academic_years)
      ? r.academic_years[0]
      : r.academic_years;
    const cls = Array.isArray(r.classes) ? r.classes[0] : r.classes;
    const sub = Array.isArray(r.subjects) ? r.subjects[0] : r.subjects;
    return {
      id: r.id,
      academic_year_id: r.academic_year_id,
      academic_year_name: ay?.year_name ?? '—',
      class_id: r.class_id,
      class_name: cls?.class_name ?? '—',
      subject_id: r.subject_id,
      subject_code: sub?.subject_code ?? '-',
      subject_name: sub?.subject_name ?? '—',
      teacher_id: r.teacher_id,
      teacher_name: staffNameMap.get(r.teacher_id) ?? 'Guru',
      day_of_week: r.day_of_week,
      period_number: r.period_number,
      jp_count: Math.max(1, Number(r.jp_count || 1)),
      start_time: r.start_time,
      end_time: r.end_time,
      is_active: r.is_active,
    };
  });

  return (
    <ScheduleManagement
      isAdmin={isAdmin}
      currentUserId={auth.user.id}
      todayIso={todayIso}
      todayDayOfWeek={todayDayOfWeek}
      nowTimeHHMM={nowTimeHHMM}
      printedAtLabel={formatJakartaDateTime(new Date())}
      printedByName={auth.user.profile.full_name}
      academicYears={academicYears ?? []}
      classes={classes ?? []}
      subjects={subjects ?? []}
      staffList={staffList}
      schedules={schedules}
      initialSettings={scheduleSettings}
    />
  );
}

export default function JadwalPage() {
  return (
    <Suspense fallback={<ScheduleSkeleton />}>
      <ScheduleContent />
    </Suspense>
  );
}
