import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentImportWizard } from '@/components/students/StudentImportWizard';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type {
  ClassLookupItem,
  ExistingStudentLookup,
} from '@/lib/validations/student-import';

export const metadata: Metadata = {
  title: 'Impor Siswa Excel',
};

function ImportSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-44 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function ImportStudentsContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();

  const [{ data: classes }, { data: existingStudents }] = await Promise.all([
    supabase
      .from('classes')
      .select('id, class_name')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase.from('students').select('id, nis, nisn'),
  ]);

  return (
    <StudentImportWizard
      classes={(classes ?? []) as ClassLookupItem[]}
      existingStudents={(existingStudents ?? []) as ExistingStudentLookup[]}
    />
  );
}

export default function ImportStudentsPage() {
  return (
    <Suspense fallback={<ImportSkeleton />}>
      <ImportStudentsContent />
    </Suspense>
  );
}
