import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ScheduleImportWizard } from '@/components/schedules/ScheduleImportWizard';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Impor Jadwal Excel',
};

async function ScheduleImportContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();

  const [
    { data: academicYears },
    { data: classes },
    { data: subjects },
    { data: staffRows },
    { data: existingSchedules },
  ] = await Promise.all([
    supabase
      .from('academic_years')
      .select('id, year_name, is_active')
      .order('start_date', { ascending: false }),
    supabase
      .from('classes')
      .select('id, class_name')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('subjects')
      .select('id, subject_code, subject_name')
      .order('subject_name', { ascending: true }),
    supabase.rpc('list_active_staff_names'),
    supabase
      .from('lesson_schedules')
      .select(
        'id, academic_year_id, class_id, day_of_week, period_number, is_active'
      ),
  ]);

  return (
    <ScheduleImportWizard
      academicYears={academicYears ?? []}
      classes={classes ?? []}
      subjects={subjects ?? []}
      teachers={
        (staffRows ?? []) as Array<{
          id: string;
          full_name: string;
          role: UserRole;
        }>
      }
      existingSchedules={existingSchedules ?? []}
    />
  );
}

export default function ScheduleImportPage() {
  return (
    <Suspense
      fallback={
        <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
      }
    >
      <ScheduleImportContent />
    </Suspense>
  );
}
