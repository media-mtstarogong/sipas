import {
  BarChart3,
  BookOpenCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileBarChart2,
  LayoutDashboard,
  School,
  UserCheck,
  UserCog,
  UserSearch,
  Users,
} from 'lucide-react';
import type { NavIconName } from '@/types/auth';

interface NavIconProps {
  name: NavIconName;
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
    case 'CalendarClock':
      return <CalendarClock className={className} />;
    case 'BookOpenCheck':
      return <BookOpenCheck className={className} />;
    case 'ClipboardList':
      return <ClipboardList className={className} />;
    case 'UserCheck':
      return <UserCheck className={className} />;
    case 'FileBarChart2':
      return <FileBarChart2 className={className} />;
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
