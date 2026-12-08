import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

type AlertVariant = 'info' | 'success' | 'warning' | 'error';

interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  className?: string;
}

const VARIANT_STYLES: Record<
  AlertVariant,
  { container: string; icon: typeof Info; iconClass: string }
> = {
  info: {
    container: 'border-sky-200 bg-sky-50/90 text-sky-950',
    icon: Info,
    iconClass: 'text-sky-600',
  },
  success: {
    container: 'border-emerald-200 bg-emerald-50/90 text-emerald-950',
    icon: CheckCircle2,
    iconClass: 'text-emerald-600',
  },
  warning: {
    container: 'border-amber-200 bg-amber-50/90 text-amber-950',
    icon: AlertTriangle,
    iconClass: 'text-amber-600',
  },
  error: {
    container: 'border-rose-200 bg-rose-50/90 text-rose-950',
    icon: AlertCircle,
    iconClass: 'text-rose-600',
  },
};

export function Alert({
  variant = 'info',
  title,
  children,
  className,
}: AlertProps) {
  const style = VARIANT_STYLES[variant];
  const Icon = style.icon;

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-xl border px-4 py-3 text-sm',
        style.container,
        className
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', style.iconClass)} />
      <div className="min-w-0 flex-1 leading-relaxed">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={title ? 'mt-0.5' : undefined}>{children}</div>
      </div>
    </div>
  );
}
