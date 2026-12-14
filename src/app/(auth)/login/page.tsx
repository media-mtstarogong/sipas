import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import { Suspense } from 'react';
import { LoginForm } from '@/components/auth/LoginForm';
import { APP_INFO } from '@/lib/auth/constants';
import { getSupabasePublicEnv } from '@/lib/supabase/config';

export const metadata: Metadata = {
  title: 'Masuk',
};

function LoginFormSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
      <div className="h-11 w-full animate-pulse rounded-xl bg-slate-200" />
    </div>
  );
}

export default function LoginPage() {
  const { isConfigured } = getSupabasePublicEnv();

  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-gradient-to-br from-slate-100 via-sky-50/70 to-slate-100 p-4 sm:p-6 lg:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl lg:grid-cols-12">
        {/* Brand Panel */}
        <section className="relative flex flex-col justify-between bg-gradient-to-br from-[#0f294a] via-[#143763] to-[#1e3a8a] p-8 text-white sm:p-10 lg:col-span-5">
          <div>
            <div className="inline-flex items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-white/20">
                <Image
                  src="/images/logo-mts.png"
                  alt="Logo MTs Muhammadiyah Tarogong"
                  width={48}
                  height={48}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>
              <div>
                <p className="text-xl font-bold tracking-tight">
                  {APP_INFO.shortName}
                </p>
                <p className="text-xs text-sky-200/90">
                  {APP_INFO.schoolName}
                </p>
              </div>
            </div>

            <h1 className="mt-8 text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
              {APP_INFO.fullName}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-sky-100/85">
              Aplikasi digital resmi untuk pencatatan presensi harian siswa,
              pemantauan kehadiran per kelas, dan pelaporan terstruktur.
            </p>
          </div>

          <div className="mt-8 space-y-3 rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Hak Akses Terkendali
            </div>
            <ul className="space-y-1.5 text-xs text-sky-100/90">
              <li>• Administrator: kelola master data, presensi, & finalisasi</li>
              <li>• Wali Kelas: pantau & unduh laporan kelas perwalian</li>
              <li>• Guru: kelola presensi jam pertama kelas tugas</li>
              <li>• Kepala Madrasah: pantau statistik seluruh madrasah</li>
              <li>• Siswa / Orang Tua: pantau kehadiran anak secara real-time</li>
            </ul>
          </div>
        </section>

        {/* Login Form Panel */}
        <section className="flex flex-col justify-center p-8 sm:p-10 lg:col-span-7">
          <div className="mx-auto w-full max-w-md">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
              Portal Masuk Pengguna
            </p>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
              Masuk ke Akun SIPAS
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Masuk menggunakan email madrasah atau NIS siswa yang terdaftar.
            </p>

            <div className="mt-6">
              <Suspense fallback={<LoginFormSkeleton />}>
                <LoginForm isSupabaseConfigured={isConfigured} />
              </Suspense>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
