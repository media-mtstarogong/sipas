import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  AdminDeleteAttendanceView,
  type DeleteAcademicYearOption,
  type DeleteClassOption,
  type DeleteStudentOption,
} from '@/components/attendance/AdminDeleteAttendanceView';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { getJakartaDateISO } from '@/lib/utils/date';

export const metadata: Metadata = {
  title: 'Hapus Presensi (Admin)',
};

function DeleteSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function DeleteAttendanceContent() {
  await requireServerRole(['admin']);
  const todayIso = getJakartaDateISO();
  const supabase = await createClient();

  const [{ data: classRows }, { data: studentRows }, { data: yearRows }] =
    await Promise.all([
      supabase
        .from('classes')
        .select('id, class_name, grade')
        .order('grade', { ascending: true })
        .order('class_name', { ascending: true }),
      supabase
        .from('students')
        .select('id, nis, full_name, class_id, classes(class_name)')
        .order('full_name', { ascending: true }),
      supabase
        .from('academic_years')
        .select('id, year_name, start_date, end_date, is_active')
        .order('start_date', { ascending: false }),
    ]);

  const students: DeleteStudentOption[] = (studentRows ?? []).map((s) => {
    const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    return {
      id: s.id,
      nis: s.nis,
      full_name: s.full_name,
      class_id: s.class_id,
      class_name: cls?.class_name ?? '—',
    };
  });

  return (
    <AdminDeleteAttendanceView
      todayIso={todayIso}
      classes={(classRows ?? []) as DeleteClassOption[]}
      students={students}
      academicYears={(yearRows ?? []) as DeleteAcademicYearOption[]}
    />
  );
}

export default function AdminDeleteAttendancePage() {
  return (
    <Suspense fallback={<DeleteSkeleton />}>
      <DeleteAttendanceContent />
    </Suspense>
  );
}
