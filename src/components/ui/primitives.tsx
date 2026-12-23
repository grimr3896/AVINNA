import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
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
    sm: 'h-9 px-3.5 text-xs',
    md: 'h-10 px-4 text-sm',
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
        'w-full h-10 rounded-lg bg-[#101016] border border-white/10 px-3.5 text-sm text-[#F4F4F8] placeholder:text-[#6E6E82] transition-colors focus:outline-none focus:border-[#A78BFA] focus-visible:ring-2 focus-visible:ring-[#A78BFA]/40',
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
        'w-full h-10 rounded-lg bg-[#101016] border border-white/10 px-3 text-sm text-[#F4F4F8] transition-colors focus:outline-none focus:border-[#A78BFA] focus-visible:ring-2 focus-visible:ring-[#A78BFA]/40',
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
    <Surface className="p-10 text-center flex flex-col items-center justify-center gap-3">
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
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
}) {
  const styles = {
    info: 'bg-[#171526] border-[#8B5CF6]/30 text-[#DDD6FE]',
    warning: 'bg-[#211A10] border-[#D97706]/40 text-[#FCD34D]',
    error: 'bg-[#231217] border-[#DC2626]/40 text-[#FCA5A5]',
    success: 'bg-[#112018] border-[#16A34A]/40 text-[#86EFAC]',
  };
  return (
    <div className={cn('rounded-lg border px-4 py-3 text-sm space-y-0.5', styles[tone])}>
      <div className="font-medium">{title}</div>
      <p className="text-xs opacity-90 leading-relaxed">{message}</p>
    </div>
  );
}
