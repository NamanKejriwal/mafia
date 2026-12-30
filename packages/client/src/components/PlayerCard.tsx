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
  vermilion: 'border-vermilion bg-vermilion text-bone',
  sage: 'border-sage bg-sage text-bone',
  ochre: 'border-ochre bg-ochre text-canvas',
  bone: 'border-bone bg-bone text-canvas',
};

const RAIL_COLOR: Record<NonNullable<PlayerCardProps['tone']>, string> = {
  vermilion: 'bg-vermilion',
  sage: 'bg-sage',
  ochre: 'bg-ochre',
  bone: 'bg-bone',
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
      className={`tactile-press hover-surface relative flex min-h-[54px] w-full flex-col gap-1.5 border-b border-hairline px-4 py-3 text-left select-none ${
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
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ${
              selected
                ? INDICATOR_SELECTED[tone]
                : 'border-control bg-transparent text-transparent'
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
            <span aria-hidden="true" className="font-mono tabular-nums w-5 shrink-0 text-[11px] text-dim">
              {String(index + 1).padStart(2, '0')}
            </span>
          )}

          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`truncate text-[16px] tracking-[-0.01em] transition-colors duration-150 ${
                selected ? 'font-semibold text-bone' : 'font-medium text-[#e6e0d6]'
              }`}
            >
              {name}
            </span>
            {subtitle && (
              <span className="shrink-0 text-[12px] text-stone">{subtitle}</span>
            )}
            {offline && (
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-ochre">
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
