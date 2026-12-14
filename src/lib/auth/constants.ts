import type { NavItem } from '@/types/auth';
import type { AttendanceStatus, UserRole } from '@/types/database';

export const APP_INFO = {
  shortName: 'SIPAS',
  fullName: 'Sistem Informasi Presensi Siswa',
  schoolName: 'MTs Muhammadiyah Tarogong',
} as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  guru: 'Guru',
  wali: 'Wali Kelas',
  kepala: 'Kepala Madrasah',
  siswa: 'Siswa / Orang Tua',
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  admin: 'bg-blue-100 text-blue-900 border-blue-200',
  guru: 'bg-sky-100 text-sky-900 border-sky-200',
  wali: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  kepala: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  siswa: 'bg-teal-100 text-teal-900 border-teal-200',
};

export const STUDENT_INTERNAL_EMAIL_DOMAIN = 'siswa.sipas.local';

/**
 * Mengubah input login (Email atau NIS Siswa) menjadi format email autentikasi Supabase.
 * Jika input tidak mengandung '@', dianggap NIS dan dipetakan ke `<nis>@siswa.sipas.local`.
 */
export function resolveLoginEmail(identifier: string): string {
  const clean = identifier.trim();
  if (!clean) return '';
  if (clean.includes('@')) return clean.toLowerCase();
  const normalizedNis = clean.replace(/\s+/g, '').toLowerCase();
  return `${normalizedNis}@${STUDENT_INTERNAL_EMAIL_DOMAIN}`;
}

export const ATTENDANCE_STATUS_META: Record<
  AttendanceStatus,
  { label: string; shortLabel: string; colorClass: string; bgClass: string }
> = {
  H: {
    label: 'Hadir',
    shortLabel: 'H',
    colorClass: 'text-emerald-700',
    bgClass: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  },
  S: {
    label: 'Sakit',
    shortLabel: 'S',
    colorClass: 'text-amber-700',
    bgClass: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  I: {
    label: 'Izin',
    shortLabel: 'I',
    colorClass: 'text-sky-700',
    bgClass: 'bg-sky-50 border-sky-200 text-sky-800',
  },
  A: {
    label: 'Alpa',
    shortLabel: 'A',
    colorClass: 'text-rose-700',
    bgClass: 'bg-rose-50 border-rose-200 text-rose-800',
  },
  T: {
    label: 'Terlambat',
    shortLabel: 'T',
    colorClass: 'text-orange-700',
    bgClass: 'bg-orange-50 border-orange-200 text-orange-800',
  },
};

export const NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    icon: 'LayoutDashboard',
    roles: ['admin', 'guru', 'wali', 'kepala', 'siswa'],
  },
  {
    label: 'Presensi Hari Ini',
    href: '/absensi',
    icon: 'ClipboardCheck',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Data Siswa',
    href: '/siswa',
    icon: 'Users',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Rekap Bulanan',
    href: '/laporan/bulanan',
    icon: 'CalendarDays',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Rekap Semester',
    href: '/laporan/semester',
    icon: 'BarChart3',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Detail Presensi Siswa',
    href: '/laporan/detail-siswa',
    icon: 'UserSearch',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Unduh Laporan',
    href: '/laporan',
    icon: 'Download',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Data Kelas',
    href: '/kelas',
    icon: 'School',
    roles: ['admin', 'guru', 'wali', 'kepala'],
  },
  {
    label: 'Pengguna',
    href: '/pengguna',
    icon: 'UserCog',
    roles: ['admin'],
  },
  {
    label: 'Tahun Pelajaran',
    href: '/tahun-pelajaran',
    icon: 'CalendarRange',
    roles: ['admin'],
  },
];

export function getNavItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
