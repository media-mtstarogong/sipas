import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  Download,
  LayoutDashboard,
  School,
  UserCog,
  UserSearch,
  Users,
} from 'lucide-react';
import type { NavItem } from '@/types/auth';

interface NavIconProps {
  name: NavItem['icon'];
  className?: string;
}

export function NavIcon({ name, className }: NavIconProps) {
  switch (name) {
    case 'LayoutDashboard':
      return <LayoutDashboard className={className} />;
    case 'Users':
      return <Users className={className} />;
    case 'School':
      return <School className={className} />;
    case 'ClipboardCheck':
      return <ClipboardCheck className={className} />;
    case 'CalendarDays':
      return <CalendarDays className={className} />;
    case 'BarChart3':
      return <BarChart3 className={className} />;
    case 'UserSearch':
      return <UserSearch className={className} />;
    case 'Download':
      return <Download className={className} />;
    case 'UserCog':
      return <UserCog className={className} />;
    case 'CalendarRange':
      return <CalendarRange className={className} />;
  }
}
