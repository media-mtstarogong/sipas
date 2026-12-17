import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getSupabasePublicEnv } from '@/lib/supabase/config';
import { createClient } from '@/lib/supabase/server';
import type { AuthContextUser, UserCapabilities } from '@/types/auth';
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
 * Guard khusus halaman staf (Admin, Guru, Wali Kelas, Guru Piket, Kepala Madrasah).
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
 * Menghitung gabungan hak akses pengguna dari role utama + seluruh penugasan aktifnya
 * (Wali Kelas, Guru Mata Pelajaran di jadwal / pengganti, serta jadwal Guru Piket).
 */
export async function getUserCapabilities(
  user: AuthContextUser
): Promise<UserCapabilities> {
  const role = user.profile.role;
  const isAdmin = role === 'admin';
  const isPrincipal = role === 'kepala';
  const isStudent = role === 'siswa';

  if (isStudent) {
    return {
      role,
      isAdmin: false,
      isPrincipal: false,
      isGuruMapel: false,
      isWaliKelas: false,
      isGuruPiket: false,
      isStudent: true,
      homeroomClassIds: [],
      piketDays: [],
      teachingScheduleCount: 0,
    };
  }

  const supabase = await createClient();

  const [homeroomRes, scheduleRes, piketRes, subRes] = await Promise.all([
    supabase
      .from('classes')
      .select('id')
      .eq('homeroom_teacher_id', user.id),
    supabase
      .from('lesson_schedules')
      .select('id', { count: 'exact', head: true })
      .eq('teacher_id', user.id)
      .eq('is_active', true),
    supabase
      .from('piket_assignments')
      .select('day_of_week')
      .eq('teacher_id', user.id)
      .eq('is_active', true),
    supabase
      .from('teacher_monitoring_records')
      .select('id', { count: 'exact', head: true })
      .eq('substitute_teacher_id', user.id)
      .eq('status', 'digantikan'),
  ]);

  const homeroomClassIds = (homeroomRes.data ?? []).map((c) => c.id);
  const teachingScheduleCount = scheduleRes.count ?? 0;
  const subCount = subRes.count ?? 0;
  const piketDays = Array.from(
    new Set((piketRes.data ?? []).map((p) => Number(p.day_of_week)))
  ).sort((a, b) => a - b);

  const isWaliKelas = role === 'wali' || homeroomClassIds.length > 0;
  const isGuruMapel =
    role === 'guru' || teachingScheduleCount > 0 || subCount > 0;
  const isGuruPiket = role === 'piket' || piketDays.length > 0;

  return {
    role,
    isAdmin,
    isPrincipal,
    isGuruMapel,
    isWaliKelas,
    isGuruPiket,
    isStudent: false,
    homeroomClassIds,
    piketDays,
    teachingScheduleCount,
  };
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
 * Memastikan halaman/komponen hanya dapat diakses jika pengguna memenuhi gabungan kapabilitas tertentu.
 */
export async function requireServerCapability(
  predicate: (caps: UserCapabilities) => boolean
): Promise<{ user: AuthContextUser; capabilities: UserCapabilities }> {
  const auth = await requireServerAuth();
  if (!auth.isConfigured) {
    redirect('/login');
  }

  const capabilities = await getUserCapabilities(auth.user);
  if (!predicate(capabilities)) {
    redirect('/dashboard');
  }

  return { user: auth.user, capabilities };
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
      message:
        'Akses ditolak. Hanya Administrator yang diizinkan melakukan tindakan ini.',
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
