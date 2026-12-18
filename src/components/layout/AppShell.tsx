'use client';

import {
  CalendarDays,
  LogOut,
  Menu,
  ShieldCheck,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  APP_INFO,
  ROLE_BADGE_CLASSES,
  ROLE_LABELS,
  STUDENT_INTERNAL_EMAIL_DOMAIN,
  getNavItemsForCapabilities,
  getNavItemsForRole,
} from '@/lib/auth/constants';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils/cn';
import type { UserCapabilities } from '@/types/auth';
import type { UserRole } from '@/types/database';
import { NavIcon } from './NavIcon';

interface AppShellProps {
  userName: string;
  userEmail: string;
  role: UserRole;
  capabilities?: UserCapabilities;
  todayLabel: string;
  isSupabaseConfigured: boolean;
  children: ReactNode;
}

export function AppShell({
  userName,
  userEmail,
  role,
  capabilities,
  todayLabel,
  isSupabaseConfigured,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const navItems = capabilities
    ? getNavItemsForCapabilities(capabilities)
    : getNavItemsForRole(role);

  const combinedBadges: string[] = [ROLE_LABELS[role]];
  if (capabilities && !capabilities.isAdmin && !capabilities.isPrincipal) {
    if (capabilities.isGuruMapel && role !== 'guru') {
      combinedBadges.push('Guru Mapel');
    }
    if (capabilities.isWaliKelas && role !== 'wali') {
      combinedBadges.push('Wali Kelas');
    }
    if (capabilities.isGuruPiket && role !== 'piket') {
      combinedBadges.push('Guru Piket');
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      if (isSupabaseConfigured) {
        const supabase = createClient();
        await supabase.auth.signOut();
      }
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0f294a] text-white">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <Link
          href="/dashboard"
          onClick={() => setMobileMenuOpen(false)}
          className="flex items-center gap-3"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-xs">
            <Image
              src="/images/logo-mts.png"
              alt="Logo MTs Muhammadiyah Tarogong"
              width={36}
              height={36}
              className="h-full w-full object-contain"
              priority
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-white">
                {APP_INFO.shortName}
              </span>
              <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                v1.0
              </span>
            </div>
            <p className="truncate text-xs text-sky-200/80">
              {APP_INFO.schoolName}
            </p>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup menu navigasi"
          className="rounded-lg p-1.5 text-sky-200 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Navigasi utama"
        className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
      >
        {navItems.map((item, idx) => {
          const prevSection = idx > 0 ? navItems[idx - 1].section : null;
          const showSectionHeader =
            Boolean(item.section) && item.section !== prevSection;
          const isActive =
            item.href === '/laporan'
              ? pathname === '/laporan' ||
                pathname === '/laporan/bulanan' ||
                pathname === '/laporan/semester'
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <div
              key={item.href}
              className={
                showSectionHeader && idx > 0
                  ? 'mt-3 border-t border-white/10 pt-2'
                  : undefined
              }
            >
              {showSectionHeader ? (
                <p className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-sky-300/60">
                  {item.section}
                </p>
              ) : null}
              <Link
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition',
                  isActive
                    ? 'bg-sky-500/20 text-white shadow-sm ring-1 ring-sky-400/30'
                    : 'text-sky-100/80 hover:bg-white/10 hover:text-white'
                )}
              >
                <NavIcon
                  name={item.icon}
                  className={cn(
                    'h-4 w-4 shrink-0 transition',
                    isActive
                      ? 'text-emerald-300'
                      : 'text-sky-300/75 group-hover:text-white'
                  )}
                />
                <span className="truncate">
                  {role === 'siswa' && item.href === '/dashboard'
                    ? 'Portal Kehadiran Anak'
                    : item.label}
                </span>
              </Link>
            </div>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className="border-t border-white/10 p-4">
        <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-400/20 text-xs font-bold text-sky-100">
              {userName
                .split(' ')
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase() ?? '')
                .join('') || 'SP'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">
                {userName}
              </p>
              <p className="truncate text-xs text-sky-200/75">
                {userEmail.endsWith(`@${STUDENT_INTERNAL_EMAIL_DOMAIN}`)
                  ? `Login NIS: ${userEmail.slice(0, userEmail.indexOf('@'))}`
                  : userEmail}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span
              title={combinedBadges.join(' • ')}
              className="inline-flex min-w-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200"
            >
              <ShieldCheck className="h-3 w-3 shrink-0" />
              <span className="truncate">{combinedBadges.join(' • ')}</span>
            </span>
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-72 lg:flex-col print:hidden">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-col lg:pl-72 print:pl-0">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur print:hidden">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka menu navigasi"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {APP_INFO.fullName}
                </p>
                <p className="hidden text-xs text-slate-500 sm:block">
                  {APP_INFO.schoolName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-2 rounded-xl border border-sky-100 bg-sky-50/70 px-3 py-1.5 text-xs font-medium text-sky-900 md:flex">
                <CalendarDays className="h-3.5 w-3.5 text-sky-700" />
                <span>{todayLabel}</span>
              </div>
              <span
                className={cn(
                  'inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold',
                  ROLE_BADGE_CLASSES[role]
                )}
              >
                {combinedBadges.join(' • ')}
              </span>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Keluar dari SIPAS?"
        description="Sesi Anda akan diakhiri. Anda perlu masuk kembali menggunakan email dan kata sandi untuk mengakses data presensi."
        confirmLabel="Ya, Keluar"
        cancelLabel="Batal"
        variant="danger"
        loading={loggingOut}
        onConfirm={handleLogout}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
