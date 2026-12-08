import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { Suspense } from 'react';
import {
  StudentQrManagement,
  type QrClassOption,
  type StudentQrItem,
} from '@/components/students/StudentQrManagement';
import { decryptQrToken } from '@/lib/auth/qr-crypto';
import { requireServerRole } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = {
  title: 'QR Code & Kartu Siswa',
};

function QrSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-2xl bg-slate-200" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />
      </div>
    </div>
  );
}

async function StudentQrContent() {
  await requireServerRole(['admin']);
  const supabase = await createClient();

  const [{ data: classes }, { data: students }, { data: tokens }] =
    await Promise.all([
      supabase
        .from('classes')
        .select('id, class_name')
        .order('grade', { ascending: true })
        .order('class_name', { ascending: true }),
      supabase
        .from('students')
        .select('id, nis, full_name, class_id')
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      supabase
        .from('student_qr_tokens')
        .select('student_id, token_encrypted, created_at')
        .eq('is_active', true),
    ]);

  const classMap = new Map(
    (classes ?? []).map((c) => [c.id, c.class_name])
  );
  const tokenMap = new Map(
    (tokens ?? []).map((t) => [t.student_id, t])
  );

  const items: StudentQrItem[] = await Promise.all(
    (students ?? []).map(async (st) => {
      const tok = tokenMap.get(st.id);
      let qrDataUrl: string | null = null;
      if (tok) {
        try {
          const rawToken = decryptQrToken(tok.token_encrypted);
          qrDataUrl = await QRCode.toDataURL(rawToken, {
            width: 220,
            margin: 1,
            errorCorrectionLevel: 'M',
          });
        } catch {
          qrDataUrl = null;
        }
      }

      return {
        studentId: st.id,
        nis: st.nis,
        fullName: st.full_name,
        classId: st.class_id,
        className: classMap.get(st.class_id) ?? '—',
        hasActiveQr: Boolean(tok && qrDataUrl),
        qrDataUrl,
        qrCreatedAt: tok?.created_at ?? null,
      };
    })
  );

  return (
    <StudentQrManagement
      items={items}
      classes={(classes ?? []) as QrClassOption[]}
    />
  );
}

export default function StudentQrPage() {
  return (
    <Suspense fallback={<QrSkeleton />}>
      <StudentQrContent />
    </Suspense>
  );
}
