import type { Profile, UserRole } from './database';

export interface AuthContextUser {
  id: string;
  email: string;
  profile: Profile;
}

export interface NavItem {
  label: string;
  href: string;
  icon:
    | 'LayoutDashboard'
    | 'Users'
    | 'School'
    | 'ClipboardCheck'
    | 'CalendarDays'
    | 'BarChart3'
    | 'UserSearch'
    | 'Download'
    | 'UserCog'
    | 'CalendarRange';
  roles: UserRole[];
  badge?: string;
}
