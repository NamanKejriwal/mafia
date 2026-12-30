import { useEffect } from 'react';
import { Moon } from 'lucide-react';
import { useCountdown } from '../net/clockSync.js';
import { TimeBar } from './CountdownTimer.js';

export interface WakeBufferGateProps {
  roleLabel: string;
  wakeBufferEndsAt: number | null;
  wakeBufferSec: number;
  isPaused: boolean;
  onReady: () => void;
}

export function WakeBufferGate({
  roleLabel,
  wakeBufferEndsAt,
  wakeBufferSec,
  isPaused,
  onReady,
}: WakeBufferGateProps) {
  const { remainingMs, secondsLeft } = useCountdown(wakeBufferEndsAt, isPaused);

  useEffect(() => {
    if (!isPaused && wakeBufferEndsAt !== null && remainingMs === 0) {
      onReady();
    }
  }, [isPaused, wakeBufferEndsAt, remainingMs, onReady]);

  return (
    <div className="night-stealth ledger-scroll flex h-full flex-col justify-between overflow-y-auto bg-sleep">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={wakeBufferSec} accent="ochre" />

      <div className="flex flex-1 flex-col items-center justify-center px-5 py-5 text-center sm:px-6">
        <Moon className="mb-3 size-7 text-[#5e574e]" strokeWidth={1.25} aria-hidden="true" />
        <p className="mb-1.5 text-[13px] font-medium text-[#756e64]">{roleLabel}</p>
        <h2 className="font-display text-[clamp(28px,9vw,36px)] leading-none tracking-[-0.02em] text-[#a39988]">
          Wake up
        </h2>
        <div className="mt-6 flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-1 border-t border-[#221f1b] pt-5">
          <span
            aria-live="off"
            className="font-mono tabular-nums text-[clamp(26px,8vw,32px)] leading-none font-medium text-[#8a8173]"
          >
            {secondsLeft}
          </span>
          <span className="text-[13px] text-[#6b645a]">
            s until your turn starts
          </span>
        </div>
        <p className="mt-3 max-w-[240px] text-[13px] leading-relaxed text-[#6b645a]">
          Keep your phone low in your lap.
        </p>
      </div>

      <div className="safe-bottom px-4 pt-4 sm:px-5">
        <button
          type="button"
          onClick={onReady}
          className="tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-panel border border-[#3a342c] bg-[#0e0d0b] text-[15px] font-semibold text-[#a39988] hover:bg-[#161411]"
        >
          Start turn now
        </button>
      </div>
    </div>
  );
}
