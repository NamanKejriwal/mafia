import { useEffect } from 'react';
import { useCountdown } from '../net/clockSync.js';
import { CountdownDial } from './CountdownDial.js';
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

      <div className="flex flex-1 flex-col items-center justify-center px-5 py-6 text-center sm:px-6">
        <span className="mb-5 inline-flex items-center rounded-full border border-[#26231e] bg-[#0a0908] px-3.5 py-1 text-[11px] font-semibold tracking-[0.14em] text-[#756e64] uppercase">
          {roleLabel}
        </span>

        <CountdownDial
          secondsLeft={secondsLeft}
          totalSeconds={wakeBufferSec}
          phaseLabel="Eyes open"
          isPaused={isPaused}
          urgentThresholdSec={-1}
          stealth
        />

        <h2 className="mt-5 font-cinzel text-[clamp(28px,8.5vw,34px)] leading-none font-semibold tracking-[0.06em] text-[#a39988]">
          Wake up
        </h2>
        <p className="mt-3 max-w-[240px] text-[13.5px] leading-relaxed text-[#6b645a]">
          Keep your phone low in your lap.
        </p>
      </div>

      <div className="safe-bottom px-4 pt-4 sm:px-5">
        <button
          type="button"
          onClick={onReady}
          className="tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#332e27] bg-[#0d0c0a] text-[15px] font-semibold text-[#a39988] hover:border-[#463f35] hover:bg-[#14120f]"
        >
          Start turn now
        </button>
      </div>
    </div>
  );
}
