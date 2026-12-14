'use client';

import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { resolveLoginEmail } from '@/lib/auth/constants';
import { createClient } from '@/lib/supabase/client';

interface LoginFormProps {
  isSupabaseConfigured: boolean;
}

const QUERY_ERROR_MESSAGES: Record<string, string> = {
  account_inactive:
    'Akun Anda berstatus nonaktif. Silakan hubungi Administrator madrasah.',
  profile_not_found:
    'Profil akun belum terdaftar pada sistem. Hubungi Administrator untuk melengkapi hak akses.',
};

export function LoginForm({ isSupabaseConfigured }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const queryError = searchParams.get('error');
  const nextPath = searchParams.get('next');
  const displayError =
    errorMessage ?? (queryError ? QUERY_ERROR_MESSAGES[queryError] : null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedIdentifier = email.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage('Email / NIS siswa dan kata sandi wajib diisi.');
      return;
    }

    if (!isSupabaseConfigured) {
      setErrorMessage(
        'Konfigurasi Supabase belum diisi pada file .env.local. Silakan lengkapi konfigurasi terlebih dahulu.'
      );
      return;
    }

    const authEmail = resolveLoginEmail(trimmedIdentifier);

    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password,
      });

      if (error) {
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          setErrorMessage(
            'Email / NIS atau kata sandi yang Anda masukkan salah.'
          );
        } else {
          setErrorMessage(`Gagal masuk: ${error.message}`);
        }
        return;
      }

      const safeRedirect =
        nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')
          ? nextPath
          : '/dashboard';

      router.push(safeRedirect);
      router.refresh();
    } catch {
      setErrorMessage(
        'Terjadi kendala saat menghubungi server autentikasi. Coba beberapa saat lagi.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {!isSupabaseConfigured ? (
        <Alert variant="warning" title="Konfigurasi Supabase Belum Terisi">
          <p>
            Variabel{' '}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
              NEXT_PUBLIC_SUPABASE_URL
            </code>{' '}
            dan{' '}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
              NEXT_PUBLIC_SUPABASE_ANON_KEY
            </code>{' '}
            belum diatur di{' '}
            <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-xs">
              .env.local
            </code>
            .
          </p>
          <div className="mt-2.5">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 font-semibold text-amber-900 underline underline-offset-4 hover:text-amber-700"
            >
              Lihat pratinjau desain Dashboard Tahap 1
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Alert>
      ) : null}

      {displayError ? (
        <Alert variant="error" title="Autentikasi Gagal">
          {displayError}
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-slate-700"
          >
            Email atau NIS Siswa
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="email"
              name="email"
              type="text"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Contoh: 00125 (NIS Siswa) atau email@madrasah.sch.id"
              disabled={loading}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15 disabled:bg-slate-50"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-slate-700"
          >
            Kata Sandi
          </label>
          <div className="relative mt-1.5">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Masukkan kata sandi"
              disabled={loading}
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-500/15 disabled:bg-slate-50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={
                showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'
              }
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f294a] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1e3a8a] focus:outline-none focus:ring-4 focus:ring-sky-500/25 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Memverifikasi akun...
            </>
          ) : (
            <>
              Masuk ke SIPAS
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
        <p className="font-semibold text-slate-800">
          Pendaftaran akun tidak dibuka untuk umum.
        </p>
        <p className="mt-0.5">
          Akun Guru, Wali Kelas, Kepala Madrasah, maupun akun Siswa/Orang Tua
          dikelola oleh Administrator madrasah. Orang tua dapat masuk memakai{' '}
          <strong className="text-slate-700">NIS anak</strong> atau email yang
          didaftarkan.
        </p>
      </div>
    </div>
  );
}
