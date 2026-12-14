import type { Metadata } from 'next';
import { Suspense } from 'react';
import {
  ClassPromotionManager,
  type PromotionClassOption,
  type PromotionStudentItem,
} from '@/components/classes/ClassPromotionManager';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Kenaikan Kelas & Kelulusan',
};

function PromotionSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-80 w-full animate-pulse rounded-2xl bg-slate-200" />
    </div>
  );
}

async function ClassPromotionContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();

  const [{ data: classRows }, { data: studentRows, error: stuErr }] =
    await Promise.all([
      supabase
        .from('classes')
        .select('id, class_name, grade')
        .order('grade', { ascending: true })
        .order('class_name', { ascending: true }),
      supabase
        .from('students')
        .select('id, nis, full_name, class_id, is_active, account_user_id')
        .order('full_name', { ascending: true }),
    ]);

  if (stuErr) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-bold">Database Perlu Migrasi Terbaru</p>
        <p className="mt-1">
          Pastikan file migrasi SQL 0006, 0007, dan 0008 di folder{' '}
          <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
            supabase/migrations/
          </code>{' '}
          sudah dijalankan di Supabase SQL Editor.
        </p>
      </div>
    );
  }

  const classes = (classRows ?? []) as PromotionClassOption[];
  const students: PromotionStudentItem[] = (studentRows ?? []).map((s) => ({
    id: s.id,
    nis: s.nis,
    full_name: s.full_name,
    class_id: s.class_id,
    is_active: s.is_active,
    has_account: Boolean(s.account_user_id),
  }));

  return <ClassPromotionManager classes={classes} students={students} />;
}

export default function ClassPromotionPage() {
  return (
    <Suspense fallback={<PromotionSkeleton />}>
      <ClassPromotionContent />
    </Suspense>
  );
}
