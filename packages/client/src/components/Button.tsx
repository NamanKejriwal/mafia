import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'bone' | 'vermilion' | 'sage' | 'ochre' | 'outline';
  loading?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  bone: 'bg-[#f2ede4] text-[#111110] border border-[#f2ede4] hover:bg-[#e7e0d3]',
  vermilion: 'bg-[#d43b2c] text-[#f2ede4] border border-[#d43b2c] hover:bg-[#c03325]',
  sage: 'bg-[#3b8c5e] text-[#f2ede4] border border-[#3b8c5e] hover:bg-[#337a51]',
  ochre: 'bg-[#c89b3c] text-[#111110] border border-[#c89b3c] hover:bg-[#b58b33]',
  outline: 'bg-transparent text-[#f2ede4] border border-[#38342e] hover:bg-[#1a1917]',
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
      className={`tactile-press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-semibold tracking-[-0.01em] select-none ${
        VARIANT_CLASSES[variant]
      } ${isDisabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} aria-hidden="true" />}
      {children}
    </button>
  );
}
