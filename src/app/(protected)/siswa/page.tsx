import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  StudentManagement,
  type ClassOption,
  type StudentRowItem,
} from '@/components/students/StudentManagement';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { formatNisnForRole, isValidUuid } from '@/lib/validations/master';

export const metadata: Metadata = {
  title: 'Data Siswa',
};

const PAGE_SIZE = 20;

interface StudentsPageProps {
  searchParams: Promise<{
    q?: string;
    kelas?: string;
    status?: string;
    page?: string;
  }>;
}

function StudentsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-20 w-full animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-96 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

interface StudentQueryRow {
  id: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: 'L' | 'P' | null;
  class_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  classes: { class_name: string } | { class_name: string }[] | null;
}

async function StudentsContent({ searchParams }: StudentsPageProps) {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) {
    return null;
  }

  const sp = await searchParams;
  const queryText = (sp.q ?? '').trim();
  const classFilter = isValidUuid(sp.kelas) ? sp.kelas.trim() : '';
  const statusFilter =
    sp.status === 'active' || sp.status === 'inactive' ? sp.status : 'all';
  const parsedPage = Number.parseInt(sp.page ?? '1', 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const supabase = await createClient();

  const { data: classRows } = await supabase
    .from('classes')
    .select('id, class_name, grade')
    .order('grade', { ascending: true })
    .order('class_name', { ascending: true });

  const classes: ClassOption[] = (classRows ?? []) as ClassOption[];

  let query = supabase
    .from('students')
    .select(
      'id, nis, nisn, full_name, gender, class_id, is_active, created_at, updated_at, classes(class_name)',
      { count: 'exact' }
    )
    .order('full_name', { ascending: true });

  if (classFilter) {
    query = query.eq('class_id', classFilter);
  }
  if (statusFilter === 'active') {
    query = query.eq('is_active', true);
  } else if (statusFilter === 'inactive') {
    query = query.eq('is_active', false);
  }

  if (queryText) {
    const safePattern = queryText.replace(/[,%()]/g, '');
    if (safePattern) {
      query = query.or(
        `nis.ilike.%${safePattern}%,nisn.ilike.%${safePattern}%,full_name.ilike.%${safePattern}%`
      );
    }
  }

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;
  query = query.range(from, to);

  const { data: studentRows, count } = await query;

  const role = auth.user.profile.role;
  const students: StudentRowItem[] = ((studentRows ?? []) as StudentQueryRow[]).map(
    (row) => {
      const clsObj = Array.isArray(row.classes) ? row.classes[0] : row.classes;
      return {
        id: row.id,
        nis: row.nis,
        nisnDisplay: formatNisnForRole(row.nisn, role),
        nisnRaw: role === 'admin' ? row.nisn : null,
        full_name: row.full_name,
        gender: row.gender,
        class_id: row.class_id,
        class_name: clsObj?.class_name ?? '—',
        is_active: row.is_active,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    }
  );

  return (
    <StudentManagement
      role={role}
      students={students}
      classes={classes}
      totalCount={count ?? 0}
      page={page}
      pageSize={PAGE_SIZE}
      initialQuery={queryText}
      initialClassId={classFilter}
      initialStatus={statusFilter}
    />
  );
}

export default function StudentsPage(props: StudentsPageProps) {
  return (
    <Suspense fallback={<StudentsSkeleton />}>
      <StudentsContent searchParams={props.searchParams} />
    </Suspense>
  );
}
