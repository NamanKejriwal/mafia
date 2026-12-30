import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'bone' | 'vermilion' | 'sage' | 'ochre' | 'outline';
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  bone: 'bg-ochre text-canvas border border-ochre hover:bg-bone hover:border-bone',
  vermilion: 'bg-[#47251f] text-danger-ink border border-[#aa7465] hover:bg-[#5b2e28]',
  sage: 'bg-[#233c30] text-success-ink border border-[#648b73] hover:bg-[#2c4b3b]',
  ochre: 'bg-ochre text-canvas border border-ochre hover:bg-bone',
  outline: 'bg-transparent text-bone border border-edge hover:bg-surface',
};

export function Button({
  variant = 'bone',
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
      className={`tactile-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-panel px-4 py-2 text-center text-[15px] leading-snug font-semibold tracking-[-0.01em] select-none sm:px-5 ${
        VARIANT_CLASSES[variant]
      } ${isDisabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
      {children}
    </button>
  );
}
