import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | 'bone'
    | 'vermilion'
    | 'sage'
    | 'ochre'
    | 'outline'
    | 'stealth'
    | 'stealth-vermilion'
    | 'stealth-sage'
    | 'stealth-ochre';
  size?: 'md' | 'sm';
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  bone: 'bg-ochre text-canvas border border-ochre hover:bg-bone hover:border-bone',
  ochre: 'bg-ochre text-canvas border border-ochre hover:bg-bone hover:border-bone',
  vermilion:
    'bg-danger-surface text-danger-ink border border-danger-border hover:bg-vermilion hover:text-bone',
  sage: 'bg-success-surface text-success-ink border border-success-border hover:bg-sage hover:text-bone',
  outline: 'bg-transparent text-bone border border-edge hover:bg-surface',
  stealth:
    'bg-night-surface text-night-ink border border-night-border hover:bg-night-hover hover:border-edge',
  'stealth-vermilion':
    'bg-danger-surface text-danger-ink border border-danger-border hover:bg-[#331815]',
  'stealth-sage':
    'bg-success-surface text-success-ink border border-success-border hover:bg-[#192d22]',
  'stealth-ochre':
    'bg-ochre-surface text-ochre border border-ochre-border hover:bg-[#2c2518]',
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps['size']>, string> = {
  md: 'min-h-[52px] px-4 text-[15px]',
  sm: 'min-h-[44px] px-3 text-[13px]',
};

export function Button({
  variant = 'bone',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: ButtonProps) {
  const isDisabled = Boolean(disabled) || loading;

  return (
    <button
      type={props.type ?? 'button'}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`tactile-press flex w-full items-center justify-center gap-2 rounded-panel py-2 text-center font-semibold tracking-[-0.01em] whitespace-nowrap select-none ${
        SIZE_CLASSES[size]
      } ${VARIANT_CLASSES[variant]} ${
        isDisabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </button>
  );
}
