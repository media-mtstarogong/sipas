import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { AuthContextUser } from '@/types/auth';
import type { Profile, UserRole } from '@/types/database';

export type ServerAuthResult =
  | { isConfigured: false; user: null }
  | { isConfigured: true; user: AuthContextUser };

/**
 * Mengambil identitas pengguna terautentikasi beserta profil dan role dari database server.
 * Jika Supabase sudah terkonfigurasi tetapi pengguna belum login atau nonaktif, langsung diarahkan ke /login.
 */
export async function requireServerAuth(): Promise<ServerAuthResult> {
  await connection();
  const { isConfigured } = getSupabasePublicEnv();

  if (!isConfigured) {
    return { isConfigured: false, user: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect('/login');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active, created_at, updated_at')
    .eq('id', user.id)
    .single<Profile>();

  if (profileError || !profile) {
    redirect('/login?error=profile_not_found');
  }

  if (!profile.is_active) {
    await supabase.auth.signOut();
    redirect('/login?error=account_inactive');
  }

  return {
    isConfigured: true,
    user: {
      id: user.id,
      email: user.email ?? '',
      profile,
    },
  };
}

/**
 * Guard khusus halaman staf (Admin, Guru, Wali Kelas, Kepala Madrasah).
 * Akun siswa/orang tua langsung diarahkan ke portal kehadirannya di /dashboard.
 */
export async function requireStaffServerAuth(): Promise<ServerAuthResult> {
  const auth = await requireServerAuth();
  if (auth.isConfigured && auth.user.profile.role === 'siswa') {
    redirect('/dashboard');
  }
  return auth;
}

/**
 * Memastikan halaman/komponen hanya dapat diakses oleh role tertentu.
 * Jika tidak sesuai, diarahkan ke /dashboard.
 */
export async function requireServerRole(
  allowedRoles: UserRole[]
): Promise<AuthContextUser> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    redirect('/login');
  }

  if (!allowedRoles.includes(auth.user.profile.role)) {
    redirect('/dashboard');
  }

  return auth.user;
}

/**
 * Memeriksa hak akses admin di sisi server tanpa redirect (untuk Server Actions / Route Handlers).
 */
export async function verifyServerAdmin(): Promise<
  | { ok: true; user: AuthContextUser }
  | { ok: false; status: number; message: string }
> {
  const { isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return {
      ok: false,
      status: 503,
      message: 'Konfigurasi Supabase belum tersedia.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      status: 401,
      message: 'Sesi login tidak valid. Silakan masuk kembali.',
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active, created_at, updated_at')
    .eq('id', user.id)
    .single<Profile>();

  if (profileError || !profile || !profile.is_active) {
    return {
      ok: false,
      status: 403,
      message: 'Akun Anda tidak aktif atau profil tidak ditemukan.',
    };
  }

  if (profile.role !== 'admin') {
    return {
      ok: false,
      status: 403,
      message: 'Akses ditolak. Hanya Administrator yang diizinkan melakukan tindakan ini.',
    };
  }

  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email ?? '',
      profile,
    },
  };
}
