import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  ClassManagement,
  type ClassCardItem,
  type ClassStudentPreview,
  type TeacherOption,
} from '@/components/classes/ClassManagement';
import { requireStaffServerAuth } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import type { UserRole } from '@/types/database';

export const metadata: Metadata = {
  title: 'Data Kelas',
};

function ClassesSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-64 animate-pulse rounded-2xl bg-slate-200" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    </div>
  );
}

async function ClassesContent() {
  const auth = await requireStaffServerAuth();
  if (!auth.isConfigured) {
    return null;
  }

  const role = auth.user.profile.role;
  const supabase = await createClient();

  const [
    { data: classRows },
    { data: studentRows },
    { data: teacherLinks },
    { data: profileRows },
  ] = await Promise.all([
    supabase
      .from('classes')
      .select('id, class_name, grade, homeroom_teacher_id')
      .order('grade', { ascending: true })
      .order('class_name', { ascending: true }),
    supabase
      .from('students')
      .select('id, nis, full_name, gender, class_id, is_active')
      .order('full_name', { ascending: true }),
    supabase.from('class_teachers').select('teacher_id, class_id'),
    supabase
      .from('profiles')
      .select('id, full_name, role, is_active')
      .eq('is_active', true)
      .order('full_name', { ascending: true }),
  ]);

  const profileMap = new Map<string, { full_name: string; role: UserRole }>();
  for (const p of profileRows ?? []) {
    profileMap.set(p.id, { full_name: p.full_name, role: p.role as UserRole });
  }

  const studentsByClass = new Map<string, ClassStudentPreview[]>();
  for (const st of studentRows ?? []) {
    const list = studentsByClass.get(st.class_id) ?? [];
    list.push({
      id: st.id,
      nis: st.nis,
      full_name: st.full_name,
      gender: st.gender as 'L' | 'P' | null,
      is_active: st.is_active,
    });
    studentsByClass.set(st.class_id, list);
  }

  const teachersByClass = new Map<string, string[]>();
  for (const link of teacherLinks ?? []) {
    const teacherName = profileMap.get(link.teacher_id)?.full_name;
    if (!teacherName) continue;
    const list = teachersByClass.get(link.class_id) ?? [];
    list.push(teacherName);
    teachersByClass.set(link.class_id, list);
  }

  const classes: ClassCardItem[] = (classRows ?? []).map((cls) => {
    const classStudents = studentsByClass.get(cls.id) ?? [];
    const activeCount = classStudents.filter((s) => s.is_active).length;
    const homeroomName = cls.homeroom_teacher_id
      ? profileMap.get(cls.homeroom_teacher_id)?.full_name ??
        (cls.homeroom_teacher_id === auth.user.id
          ? auth.user.profile.full_name
          : 'Wali Kelas Terdaftar')
      : null;

    return {
      id: cls.id,
      class_name: cls.class_name,
      grade: cls.grade as 7 | 8 | 9,
      homeroom_teacher_id: cls.homeroom_teacher_id,
      homeroom_teacher_name: homeroomName,
      teacher_names: teachersByClass.get(cls.id) ?? [],
      active_count: activeCount,
      total_count: classStudents.length,
      students: classStudents,
    };
  });

  const homeroomCandidates: TeacherOption[] = (profileRows ?? [])
    .filter((p) => p.role === 'wali' || p.role === 'guru')
    .map((p) => ({
      id: p.id,
      full_name: p.full_name,
      role: p.role as UserRole,
    }));

  return (
    <ClassManagement
      role={role}
      classes={classes}
      homeroomCandidates={homeroomCandidates}
    />
  );
}

export default function ClassesPage() {
  return (
    <Suspense fallback={<ClassesSkeleton />}>
      <ClassesContent />
    </Suspense>
  );
}
