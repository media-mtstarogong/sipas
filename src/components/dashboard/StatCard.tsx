import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  tone?: 'navy' | 'sky' | 'emerald' | 'amber';
}

const TONE_CLASSES: Record<
  NonNullable<StatCardProps['tone']>,
  { iconBg: string; iconText: string; accentBorder: string }
> = {
  navy: {
    iconBg: 'bg-[#0f294a]/10',
    iconText: 'text-[#0f294a]',
    accentBorder: 'border-t-[#0f294a]',
  },
  sky: {
    iconBg: 'bg-sky-50',
    iconText: 'text-sky-700',
    accentBorder: 'border-t-sky-600',
  },
  emerald: {
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    accentBorder: 'border-t-emerald-600',
  },
  amber: {
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    accentBorder: 'border-t-amber-500',
  },
};

export function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'navy',
}: StatCardProps) {
  const styles = TONE_CLASSES[tone];

  return (
    <div
      className={cn(
        'rounded-2xl border border-slate-200 border-t-4 bg-white p-5 shadow-xs transition hover:shadow-sm',
        styles.accentBorder
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {title}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {value}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <div
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
            styles.iconBg,
            styles.iconText
          )}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}
