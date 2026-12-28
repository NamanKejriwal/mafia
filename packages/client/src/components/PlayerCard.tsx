import type { ReactNode } from 'react';
import { Check, WifiOff } from 'lucide-react';

export interface PlayerCardProps {
  name: string;
  selected?: boolean;
  offline?: boolean;
  subtitle?: string | undefined;
  index?: number;
  tone?: 'vermilion' | 'sage' | 'ochre' | 'bone';
  trailing?: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}

const INDICATOR_SELECTED: Record<NonNullable<PlayerCardProps['tone']>, string> = {
  vermilion: 'border-[#d43b2c] bg-[#d43b2c] text-[#f2ede4]',
  sage: 'border-[#3b8c5e] bg-[#3b8c5e] text-[#f2ede4]',
  ochre: 'border-[#c89b3c] bg-[#c89b3c] text-[#111110]',
  bone: 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]',
};

const RAIL_COLOR: Record<NonNullable<PlayerCardProps['tone']>, string> = {
  vermilion: 'bg-[#d43b2c]',
  sage: 'bg-[#3b8c5e]',
  ochre: 'bg-[#c89b3c]',
  bone: 'bg-[#f2ede4]',
};

export function PlayerCard({
  name,
  selected = false,
  offline = false,
  subtitle,
  index,
  tone = 'bone',
  trailing,
  children,
  disabled = false,
  onClick,
}: PlayerCardProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={`tactile-press hover-surface relative flex min-h-[54px] w-full flex-col gap-1.5 border-b border-[#282622] px-4 py-3 text-left select-none ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${selected ? 'bg-[#1f1d1a]' : 'bg-transparent'}`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className={`animate-rail-in pointer-events-none absolute inset-y-0 left-0 w-[2px] ${RAIL_COLOR[tone]}`}
        />
      )}

      <div className="flex w-full items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150 ${
              selected
                ? INDICATOR_SELECTED[tone]
                : 'border-[#44403a] bg-transparent text-transparent'
            }`}
          >
            <Check
              className={`h-3.5 w-3.5 transition-transform duration-150 ${
                selected ? 'scale-100 opacity-100' : 'scale-75 opacity-0'
              }`}
              strokeWidth={2.5}
            />
          </span>

          {typeof index === 'number' && (
            <span className="font-mono tabular-nums w-5 shrink-0 text-[11px] text-[#6e6a62]">
              {String(index + 1).padStart(2, '0')}
            </span>
          )}

          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`truncate text-[16px] tracking-[-0.01em] transition-colors duration-150 ${
                selected ? 'font-semibold text-[#f2ede4]' : 'font-medium text-[#e6e0d6]'
              }`}
            >
              {name}
            </span>
            {subtitle && (
              <span className="shrink-0 text-[12px] text-[#a19b91]">{subtitle}</span>
            )}
            {offline && (
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#c89b3c]">
                <WifiOff className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                offline
              </span>
            )}
          </div>
        </div>
        {trailing}
      </div>
      {children}
    </button>
  );
}
