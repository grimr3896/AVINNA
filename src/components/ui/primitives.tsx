import {
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils.ts';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...props
}: ButtonProps) {
  const variants = {
    primary:
      'bg-[#8B5CF6] text-white hover:bg-[#7C3AED] border border-[#A78BFA]/40 shadow-sm',
    secondary:
      'bg-[#1B1B24] text-[#F4F4F8] hover:bg-[#242430] border border-white/10',
    ghost:
      'bg-transparent text-[#B4B4C6] hover:text-white hover:bg-white/[0.06] border border-transparent',
    danger:
      'bg-[#2A1419] text-[#FCA5A5] hover:bg-[#3A1920] border border-[#DC2626]/40',
  };

  const sizes = {
    sm: 'min-h-[38px] sm:min-h-[36px] h-9 px-3.5 text-xs',
    md: 'min-h-[42px] sm:min-h-[40px] h-10 px-4 text-sm',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full min-h-[42px] sm:min-h-[40px] h-10 rounded-lg bg-[#101016] border border-white/10 px-3.5 text-sm text-[#F4F4F8] placeholder:text-[#6E6E82] transition-colors focus:outline-none focus:border-[#A78BFA] focus-visible:ring-2 focus-visible:ring-[#A78BFA]/40',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg bg-[#101016] border border-white/10 px-3.5 py-2.5 text-sm text-[#F4F4F8] placeholder:text-[#6E6E82] leading-relaxed transition-colors focus:outline-none focus:border-[#A78BFA] focus-visible:ring-2 focus-visible:ring-[#A78BFA]/40',
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'w-full min-h-[42px] sm:min-h-[40px] h-10 rounded-lg bg-[#101016] border border-white/10 px-3 text-sm text-[#F4F4F8] transition-colors focus:outline-none focus:border-[#A78BFA] focus-visible:ring-2 focus-visible:ring-[#A78BFA]/40',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Surface({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-xl bg-[#14141C] border border-white/[0.08]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-white/[0.06]', className)} />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Surface className="p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-3">
      <div className="w-11 h-11 rounded-lg bg-[#1E1B2E] border border-[#A78BFA]/20 text-[#C4B5FD] flex items-center justify-center">
        {icon}
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-base font-semibold text-white">{title}</h3>
        <p className="text-sm text-[#9898AC] leading-relaxed">{description}</p>
      </div>
      {action ? <div className="pt-2">{action}</div> : null}
    </Surface>
  );
}

export function InlineBanner({
  tone = 'info',
  title,
  message,
  action,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  action?: ReactNode;
}) {
  const styles = {
    info: 'bg-[#171526] border-[#8B5CF6]/30 text-[#DDD6FE]',
    warning: 'bg-[#211A10] border-[#D97706]/40 text-[#FCD34D]',
    error: 'bg-[#231217] border-[#DC2626]/40 text-[#FCA5A5]',
    success: 'bg-[#112018] border-[#16A34A]/40 text-[#86EFAC]',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-lg border px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        styles[tone],
      )}
    >
      <div className="space-y-0.5 min-w-0">
        <div className="font-medium">{title}</div>
        <p className="text-xs opacity-90 leading-relaxed break-words">{message}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  isPending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  isPending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, isPending, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isPending) onCancel();
      }}
    >
      <Surface
        className="w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl"
      >
        <div
          className="space-y-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <h3
              id="confirm-dialog-title"
              className="font-display text-lg font-semibold text-white"
            >
              {title}
            </h3>
            <button
              type="button"
              aria-label="Close dialog"
              disabled={isPending}
              onClick={onCancel}
              className="p-2 -mr-1 -mt-1 rounded-lg text-[#9898AC] hover:text-white hover:bg-white/[0.06] cursor-pointer disabled:opacity-45"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-[#A6A6BA] leading-relaxed">{description}</p>
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-white/[0.08]">
            <Button
              type="button"
              variant="ghost"
              disabled={isPending}
              onClick={onCancel}
            >
              {cancelLabel}
            </Button>
            <Button
              type="button"
              variant={tone === 'danger' ? 'danger' : 'primary'}
              disabled={isPending}
              onClick={onConfirm}
            >
              {isPending ? 'Processing...' : confirmLabel}
            </Button>
          </div>
        </div>
      </Surface>
    </div>
  );
}

