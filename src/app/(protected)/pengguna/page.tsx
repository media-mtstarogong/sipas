import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  UserManagement,
  type ClassRefOption,
  type UserRowItem,
} from '@/components/users/UserManagement';
import { requireServerRole } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { Profile, UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Manajemen Pengguna',
};

function UsersSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-72 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function UsersContent() {
  const adminUser = await requireServerRole(['admin']);
  const supabase = await createClient();
  const adminSdk = createAdminClient();

  const [
    { data: profileRows },
    { data: classRows },
    { data: teacherLinks },
    { data: authUsersData },
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, full_name, role, is_active, created_at, updated_at')
      .order('full_name', { ascending: true }),
    supabase
      .from('classes')
      .select('id, class_name, grade, homeroom_teacher_id')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase.from('class_teachers').select('teacher_id, class_id'),
    adminSdk.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  const emailById = new Map<string, string>();
  for (const u of authUsersData?.users ?? []) {
    if (u.email) emailById.set(u.id, u.email);
  }

  const classes = (classRows ?? []) as ClassRefOption[];
  const classNameMap = new Map(classes.map((c) => [c.id, c.class_name]));

  const teachingByUser = new Map<string, string[]>();
  for (const link of teacherLinks ?? []) {
    const list = teachingByUser.get(link.teacher_id) ?? [];
    list.push(link.class_id);
    teachingByUser.set(link.teacher_id, list);
  }

  const homeroomByUser = new Map<string, string[]>();
  for (const cls of classes) {
    if (!cls.homeroom_teacher_id) continue;
    const list = homeroomByUser.get(cls.homeroom_teacher_id) ?? [];
    list.push(cls.id);
    homeroomByUser.set(cls.homeroom_teacher_id, list);
  }

  const users: UserRowItem[] = ((profileRows ?? []) as Profile[]).map((p) => {
    const tIds = teachingByUser.get(p.id) ?? [];
    const hIds = homeroomByUser.get(p.id) ?? [];
    return {
      id: p.id,
      email: emailById.get(p.id) ?? '—',
      full_name: p.full_name,
      role: p.role as UserRole,
      is_active: p.is_active,
      teachingClassIds: tIds,
      teachingClassNames: tIds
        .map((cid) => classNameMap.get(cid))
        .filter((name): name is string => Boolean(name)),
      homeroomClassIds: hIds,
      homeroomClassNames: hIds
        .map((cid) => classNameMap.get(cid))
        .filter((name): name is string => Boolean(name)),
    };
  });

  return (
    <UserManagement
      currentUserId={adminUser.id}
      users={users}
      classes={classes}
    />
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<UsersSkeleton />}>
      <UsersContent />
    </Suspense>
  );
}
