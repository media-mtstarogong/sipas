import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentAccountImportWizard } from '@/components/users/StudentAccountImportWizard';
import { requireServerRole } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type {
  ExistingAuthEmailLookup,
  StudentAccountTargetLookup,
} from '@/lib/validations/student-account-import';
import type { UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Impor Akun Siswa & Orang Tua',
};

function ImportAccountsSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-44 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function ImportAccountsContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();
  const adminSdk = createAdminClient();

  const [
    { data: studentRows, error: studentErr },
    { data: profileRows },
    { data: authUsersData },
  ] = await Promise.all([
    supabase
      .from('students')
      .select('id, nis, full_name, is_active, account_user_id, classes(class_name)')
      .order('full_name', { ascending: true }),
    supabase.from('profiles').select('id, role'),
    adminSdk.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  if (studentErr) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-bold">Database Perlu Migrasi Tahap Baru (0006 &amp; 0007)</p>
        <p className="mt-1">
          Jalankan file{' '}
          <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
            supabase/migrations/202612140006_add_siswa_role_enum.sql
          </code>{' '}
          lalu{' '}
          <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
            supabase/migrations/202612140007_sipas_parent_student_portal.sql
          </code>{' '}
          di Supabase SQL Editor terlebih dahulu sebelum menggunakan fitur akun siswa &amp; orang tua.
        </p>
      </div>
    );
  }

  const roleMap = new Map<string, UserRole>(
    (profileRows ?? []).map((p) => [p.id, p.role as UserRole])
  );

  const existingUsers: ExistingAuthEmailLookup[] = (authUsersData?.users ?? [])
    .filter((u) => Boolean(u.email))
    .map((u) => ({
      userId: u.id,
      email: u.email!.toLowerCase(),
      role: roleMap.get(u.id) ?? null,
    }));

  const students: StudentAccountTargetLookup[] = (studentRows ?? []).map((s) => {
    const cls = Array.isArray(s.classes) ? s.classes[0] : s.classes;
    return {
      id: s.id,
      nis: s.nis,
      full_name: s.full_name,
      class_name: cls?.class_name ?? '—',
      is_active: s.is_active,
      account_user_id: s.account_user_id ?? null,
    };
  });

  return (
    <StudentAccountImportWizard
      students={students}
      existingUsers={existingUsers}
    />
  );
}

export default function ImportStudentAccountsPage() {
  return (
    <Suspense fallback={<ImportAccountsSkeleton />}>
      <ImportAccountsContent />
    </Suspense>
  );
}
