import {
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/format';
import { Icon, type IconName } from './Icon';

export function Card({
  children,
  className,
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return (
    <Tag className={cn('rounded-xl border border-white/5 bg-ink-900/80', className)}>
      {children}
    </Tag>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/5 px-5 py-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[10px] uppercase tracking-[0.2em] text-brass-400">{eyebrow}</p>
        )}
        <h2 className="font-display text-xl text-ink-50">{title}</h2>
        {description && <p className="mt-1 max-w-2xl text-xs text-ink-400">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brass-400 text-ink-950 hover:bg-brass-300 disabled:bg-brass-400/40 disabled:text-ink-800',
  secondary:
    'border border-ink-600 bg-ink-900 text-ink-200 hover:border-ink-500 hover:text-ink-50 disabled:opacity-50',
  ghost: 'text-ink-300 hover:bg-ink-800 hover:text-ink-50 disabled:opacity-50',
  danger:
    'border border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20 disabled:opacity-50',
};

export function Button({
  variant = 'primary',
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none disabled:cursor-not-allowed',
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({
  name,
  label,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { name: IconName; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cn(
        'rounded-md p-1.5 text-ink-500 transition hover:bg-ink-800 hover:text-ink-200 disabled:opacity-40',
        className,
      )}
    >
      <Icon name={name} className="h-4 w-4" />
    </button>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={htmlFor} className="block text-[11px] font-medium text-ink-300">
        {label}
        {required && <span className="ml-0.5 text-brass-400">*</span>}
      </label>
      {children}
      {hint && <p className="text-[10px] leading-relaxed text-ink-500">{hint}</p>}
    </div>
  );
}

export const inputClass =
  'w-full rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 text-xs text-ink-100 placeholder:text-ink-500 focus:border-brass-400 focus:outline-none disabled:opacity-60';

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(inputClass, className)} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cn(inputClass, 'appearance-none', className)}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn(inputClass, 'min-h-[84px] resize-y', className)} />;
}

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brass';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'border-ink-600 bg-ink-800 text-ink-300',
  success: 'border-sage-400/30 bg-sage-400/10 text-sage-400',
  warning: 'border-brass-400/30 bg-brass-400/10 text-brass-300',
  danger: 'border-red-500/30 bg-red-500/10 text-red-300',
  info: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  brass: 'border-brass-400/25 bg-brass-400/[0.08] text-brass-300',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-ink-600 border-t-brass-400',
        className,
      )}
    />
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 px-5 py-14 text-xs text-ink-400">
      <Spinner />
      {label}
    </div>
  );
}

export function EmptyState({
  icon = 'search',
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-14 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full border border-ink-700 bg-ink-950 text-ink-500">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <div>
        <p className="text-sm font-medium text-ink-200">{title}</p>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-ink-500">{message}</p>
      </div>
      {action}
    </div>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-xs text-red-200">
      <Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="leading-relaxed">{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-1.5 text-[11px] font-semibold text-red-100 underline underline-offset-2"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/80 p-4 backdrop-blur-sm sm:items-center">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default"
        tabIndex={-1}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative z-10 w-full rounded-xl border border-ink-700 bg-ink-900 shadow-2xl',
          wide ? 'max-w-3xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/5 px-5 py-4">
          <div>
            <h2 className="font-display text-xl text-ink-50">{title}</h2>
            {description && <p className="mt-1 text-xs text-ink-400">{description}</p>}
          </div>
          <IconButton name="logout" label="Close" onClick={onClose} className="rotate-180" />
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/5 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<{ key: T; label: string; count?: number }>;
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1">
      {tabs.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition',
              active
                ? 'bg-ink-800 text-ink-50 shadow-[inset_0_-2px_0_0_var(--color-brass-400)]'
                : 'text-ink-400 hover:bg-ink-850 hover:text-ink-200',
            )}
          >
            {tab.label}
            {typeof tab.count === 'number' && (
              <span className="rounded-full bg-ink-700 px-1.5 text-[10px] text-ink-300">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function StatCard({
  label,
  value,
  detail,
  tone = 'brass',
}: {
  label: string;
  value: string | number;
  detail: string;
  tone?: 'brass' | 'sage' | 'neutral';
}) {
  const dot =
    tone === 'sage' ? 'bg-sage-400' : tone === 'brass' ? 'bg-brass-400' : 'bg-ink-400';
  return (
    <div className="rounded-xl border border-white/5 bg-ink-900/80 p-5 transition hover:border-ink-600">
      <div className="flex items-center justify-between">
        <p className="text-[11px] uppercase tracking-[0.16em] text-ink-400">{label}</p>
        <span className={cn('h-1.5 w-1.5 rounded-full', dot)} />
      </div>
      <p className="mt-2 font-display text-3xl tabular-nums text-ink-50">{value}</p>
      <p className="mt-1 text-[11px] text-ink-500">{detail}</p>
    </div>
  );
}

export function Avatar({ name, className }: { name: string | null | undefined; className?: string }) {
  const label = (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
  return (
    <span
      className={cn(
        'grid h-7 w-7 shrink-0 place-items-center rounded-full border border-ink-600 bg-ink-800 text-[10px] font-semibold text-brass-300',
        className,
      )}
      title={name ?? undefined}
    >
      {label || '?'}
    </span>
  );
}
