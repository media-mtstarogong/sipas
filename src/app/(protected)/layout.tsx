import { Suspense, type ReactNode } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { getUserCapabilities, requireServerAuth } from '@/lib/auth/session';
import { formatJakartaDateLong, getJakartaDateISO } from '@/lib/utils/date';

function ProtectedShellSkeleton() {
  return (
    <div className="min-h-screen bg-slate-50 lg:pl-72">
      <div className="h-16 border-b border-slate-200 bg-white px-6 py-4">
        <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      </div>
      <div className="mx-auto max-w-7xl space-y-6 p-6">
        <div className="h-36 w-full animate-pulse rounded-2xl bg-slate-200" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
          <div className="h-28 animate-pulse rounded-2xl bg-slate-200" />
        </div>
      </div>
    </div>
  );
}

async function ProtectedShell({ children }: { children: ReactNode }) {
  const auth = await requireServerAuth();
  const todayLabel = formatJakartaDateLong(getJakartaDateISO());

  if (!auth.isConfigured) {
    return (
      <AppShell
        userName="Pratinjau Administrator"
        userEmail="Belum terhubung ke Supabase"
        role="admin"
        todayLabel={todayLabel}
        isSupabaseConfigured={false}
      >
        {children}
      </AppShell>
    );
  }

  const capabilities = await getUserCapabilities(auth.user);

  return (
    <AppShell
      userName={auth.user.profile.full_name}
      userEmail={auth.user.email}
      role={auth.user.profile.role}
      capabilities={capabilities}
      todayLabel={todayLabel}
      isSupabaseConfigured={true}
    >
      {children}
    </AppShell>
  );
}

export default function ProtectedLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<ProtectedShellSkeleton />}>
      <ProtectedShell>{children}</ProtectedShell>
    </Suspense>
  );
}
