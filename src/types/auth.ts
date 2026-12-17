import type { Profile, UserRole } from './database';

export interface AuthContextUser {
  id: string;
  email: string;
  profile: Profile;
}

export interface UserCapabilities {
  role: UserRole;
  isAdmin: boolean;
  isPrincipal: boolean;
  isGuruMapel: boolean;
  isWaliKelas: boolean;
  isGuruPiket: boolean;
  isStudent: boolean;
  homeroomClassIds: string[];
  piketDays: number[]; // 1..5 (Senin..Jumat), atau [] jika tidak bertugas piket (atau semua hari jika role='piket' tanpa pembatasan hari)
  teachingScheduleCount: number;
}

export type NavIconName =
  | 'LayoutDashboard'
  | 'Users'
  | 'School'
  | 'ClipboardCheck'
  | 'CalendarDays'
  | 'CalendarClock'
  | 'BookOpenCheck'
  | 'ClipboardList'
  | 'UserCheck'
  | 'FileBarChart2'
  | 'BarChart3'
  | 'UserSearch'
  | 'Download'
  | 'UserCog'
  | 'CalendarRange';

export interface NavItem {
  label: string;
  href: string;
  icon: NavIconName;
  section?: string;
  roles: UserRole[];
  canAccess?: (caps: UserCapabilities) => boolean;
  badge?: string;
}
