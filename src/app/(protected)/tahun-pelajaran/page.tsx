import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AcademicYearManagement } from '@/components/academic-years/AcademicYearManagement';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { AcademicYear } from '@/types/database';

export const metadata: Metadata = {
  title: 'Tahun Pelajaran',
};

function AcademicYearsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-64 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-64 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function AcademicYearsContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();

  const { data } = await supabase
    .from('academic_years')
    .select('id, year_name, start_date, end_date, is_active, created_at')
    .order('start_date', { ascending: false });

  return (
    <AcademicYearManagement academicYears={(data ?? []) as AcademicYear[]} />
  );
}

export default function AcademicYearsPage() {
  return (
    <Suspense fallback={<AcademicYearsSkeleton />}>
      <AcademicYearsContent />
    </Suspense>
  );
}
