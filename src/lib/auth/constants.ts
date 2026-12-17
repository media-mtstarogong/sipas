import type { NavItem, UserCapabilities } from '@/types/auth';
import type {
  AttendanceStatus,
  TeacherMonitoringStatus,
  UserRole,
} from '@/types/database';

export const APP_INFO = {
  shortName: 'SIPAS',
  fullName: 'Sistem Informasi Presensi Siswa',
  schoolName: 'MTs Muhammadiyah Tarogong',
} as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  guru: 'Guru Mata Pelajaran',
  wali: 'Wali Kelas',
  piket: 'Guru Piket',
  kepala: 'Kepala Madrasah',
  siswa: 'Siswa / Orang Tua',
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  admin: 'bg-blue-100 text-blue-900 border-blue-200',
  guru: 'bg-sky-100 text-sky-900 border-sky-200',
  wali: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  piket: 'bg-amber-100 text-amber-900 border-amber-200',
  kepala: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  siswa: 'bg-teal-100 text-teal-900 border-teal-200',
};

export const STUDENT_INTERNAL_EMAIL_DOMAIN = 'siswa.sipas.local';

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

export const TEACHER_MONITORING_STATUS_META: Record<
  TeacherMonitoringStatus,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  hadir: {
    label: 'Hadir Mengajar',
    shortLabel: 'Hadir',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    dotClass: 'bg-emerald-500',
  },
  terlambat: {
    label: 'Terlambat',
    shortLabel: 'Terlambat',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-800',
    dotClass: 'bg-orange-500',
  },
  tidak_hadir: {
    label: 'Tidak Hadir',
    shortLabel: 'Tidak Hadir',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    dotClass: 'bg-rose-500',
  },
  digantikan: {
    label: 'Digantikan Guru Lain',
    shortLabel: 'Digantikan',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
    dotClass: 'bg-sky-500',
  },
  kosong: {
    label: 'Jam Pelajaran Kosong',
    shortLabel: 'Jam Kosong',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    dotClass: 'bg-amber-500',
  },
  dibatalkan: {
    label: 'Jadwal Dibatalkan',
    shortLabel: 'Dibatalkan',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
    dotClass: 'bg-slate-500',
  },
};

export const SCHOOL_DAY_OPTIONS = [
  { value: 1, label: 'Senin', shortLabel: 'Sen' },
  { value: 2, label: 'Selasa', shortLabel: 'Sel' },
  { value: 3, label: 'Rabu', shortLabel: 'Rab' },
  { value: 4, label: 'Kamis', shortLabel: 'Kam' },
  { value: 5, label: 'Jumat', shortLabel: 'Jum' },
] as const;

export const SCHOOL_DAY_LABELS: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

export const NAV_ITEMS: NavItem[] = [
  {
    label: 'Dashboard',
    href: '/dashboard',
    icon: 'LayoutDashboard',
    section: 'Menu Utama',
    roles: ['admin', 'guru', 'wali', 'piket', 'kepala', 'siswa'],
    canAccess: () => true,
  },
  {
    label: 'Jadwal Pelajaran',
    href: '/jadwal',
    icon: 'CalendarClock',
    section: 'Presensi & Jadwal',
    roles: ['admin', 'guru', 'wali', 'piket', 'kepala'],
    canAccess: (c) => !c.isStudent,
  },
  {
    label: 'Presensi Per Mata Pelajaran',
    href: '/absensi',
    icon: 'ClipboardCheck',
    section: 'Presensi & Jadwal',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Rekap Per Mata Pelajaran',
    href: '/laporan/mapel',
    icon: 'BookOpenCheck',
    section: 'Rekapitulasi Siswa',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Rekap Harian Sekolah',
    href: '/laporan/harian-sekolah',
    icon: 'ClipboardList',
    section: 'Rekapitulasi Siswa',
    roles: ['admin', 'wali', 'kepala'],
    canAccess: (c) => c.isAdmin || c.isPrincipal || c.isWaliKelas,
  },
  {
    label: 'Monitoring Kehadiran Guru',
    href: '/monitoring-guru',
    icon: 'UserCheck',
    section: 'Monitoring Guru Piket',
    roles: ['admin', 'piket', 'kepala'],
    canAccess: (c) => c.isAdmin || c.isPrincipal || c.isGuruPiket,
  },
  {
    label: 'Rekap Kehadiran Guru',
    href: '/laporan/guru',
    icon: 'FileBarChart2',
    section: 'Monitoring Guru Piket',
    roles: ['admin', 'piket', 'kepala'],
    canAccess: (c) => c.isAdmin || c.isPrincipal || c.isGuruPiket,
  },
  {
    label: 'Data Siswa',
    href: '/siswa',
    icon: 'Users',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Detail Presensi Siswa',
    href: '/laporan/detail-siswa',
    icon: 'UserSearch',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Rekap Bulanan (Arsip)',
    href: '/laporan/bulanan',
    icon: 'CalendarDays',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Rekap Semester (Arsip)',
    href: '/laporan/semester',
    icon: 'BarChart3',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Unduh Laporan (Arsip)',
    href: '/laporan',
    icon: 'Download',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'kepala'],
    canAccess: (c) =>
      c.isAdmin || c.isPrincipal || c.isGuruMapel || c.isWaliKelas,
  },
  {
    label: 'Data Kelas',
    href: '/kelas',
    icon: 'School',
    section: 'Arsip & Master Data',
    roles: ['admin', 'guru', 'wali', 'piket', 'kepala'],
    canAccess: (c) => !c.isStudent,
  },
  {
    label: 'Pengguna',
    href: '/pengguna',
    icon: 'UserCog',
    section: 'Pengaturan Admin',
    roles: ['admin'],
    canAccess: (c) => c.isAdmin,
  },
  {
    label: 'Tahun Pelajaran',
    href: '/tahun-pelajaran',
    icon: 'CalendarRange',
    section: 'Pengaturan Admin',
    roles: ['admin'],
    canAccess: (c) => c.isAdmin,
  },
];

export function getNavItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function getNavItemsForCapabilities(caps: UserCapabilities): NavItem[] {
  return NAV_ITEMS.filter((item) =>
    item.canAccess ? item.canAccess(caps) : item.roles.includes(caps.role)
  );
}
