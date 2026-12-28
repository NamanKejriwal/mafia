import { useEffect } from 'react';
import { useCountdown } from '../net/clockSync.js';
import { Button } from './Button.js';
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
    <div className="flex h-full flex-col justify-between bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={wakeBufferSec} accent="ochre" />

      <div className="flex flex-1 flex-col justify-center px-6">
        <h2 className="font-display text-[48px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
          {roleLabel} wake up.
        </h2>
        <div className="mt-8 flex items-baseline gap-3 border-t border-[#282622] pt-6">
          <span
            aria-live="off"
            className="font-mono tabular-nums text-[64px] leading-none font-medium text-[#f2ede4]"
          >
            {secondsLeft}
          </span>
          <span className="text-[14px] text-[#a19b91]">
            seconds before screen opens automatically
          </span>
        </div>
        <p className="mt-4 max-w-[260px] text-[14px] leading-relaxed text-[#a19b91]">
          Check that no one nearby can see your screen.
        </p>
      </div>

      <div className="safe-bottom px-5 pt-4">
        <Button variant="bone" onClick={onReady}>
          Ready to act
        </Button>
      </div>
    </div>
  );
}
