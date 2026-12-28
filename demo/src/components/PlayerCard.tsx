import React from 'react';
import { motion } from 'motion/react';
import { Check, WifiOff } from 'lucide-react';

interface PlayerCardProps {
  name: string;
  selected?: boolean;
  offline?: boolean;
  subtitle?: string;
  index?: number;
  selectionGroupId?: string;
  tone?: 'vermilion' | 'sage' | 'ochre' | 'bone';
  trailing?: React.ReactNode;
  children?: React.ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}

const INDICATOR_SELECTED = {
  vermilion: 'border-[#d43b2c] bg-[#d43b2c] text-[#f2ede4]',
  sage: 'border-[#3b8c5e] bg-[#3b8c5e] text-[#f2ede4]',
  ochre: 'border-[#c89b3c] bg-[#c89b3c] text-[#111110]',
  bone: 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]',
};

const RAIL_COLOR = {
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
  selectionGroupId,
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
      className={`tactile-press hover-surface relative flex min-h-[54px] w-full flex-col gap-1.5 border-b border-[#282622] px-4 py-3 text-left select-none ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${selected ? 'bg-[#1f1d1a]' : 'bg-transparent'}`}
    >
      {/* Gliding 2px left accent rail driven by Motion layoutId */}
      {selected && selectionGroupId && (
        <motion.span
          layoutId={selectionGroupId}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className={`pointer-events-none absolute inset-y-0 left-0 w-[2px] ${RAIL_COLOR[tone]}`}
        />
      )}

      <div className="flex w-full items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150 ${
              selected
                ? INDICATOR_SELECTED[tone]
                : 'border-[#44403a] bg-transparent text-transparent'
            }`}
          >
            <motion.span
              initial={false}
              animate={{
                scale: selected ? 1 : 0.82,
                opacity: selected ? 1 : 0,
              }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
              className="flex items-center justify-center"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            </motion.span>
          </span>

          {typeof index === 'number' && (
            <span className="font-mono tabular-nums w-5 text-[11px] text-[#6e6a62]">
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
              <span className="text-[12px] text-[#a19b91]">{subtitle}</span>
            )}
            {offline && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#c89b3c]">
                <WifiOff className="h-3 w-3" strokeWidth={1.75} /> offline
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
