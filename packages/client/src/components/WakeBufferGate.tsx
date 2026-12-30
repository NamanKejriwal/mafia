import { useEffect } from 'react';
import { Moon } from 'lucide-react';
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
    <div className="ledger-scroll flex h-full flex-col justify-between overflow-y-auto bg-sleep">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={wakeBufferSec} accent="ochre" />

      <div className="flex flex-1 flex-col items-center justify-center px-6 py-5 text-center">
        <Moon className="mb-4 size-9 text-stone" strokeWidth={1.25} aria-hidden="true" />
        <p className="mb-2 text-sm font-semibold text-stone">{roleLabel}</p>
        <h2 className="font-display text-[48px] leading-[0.98] tracking-[-0.02em] text-bone">
          Wake up
        </h2>
        <div className="mt-8 flex items-baseline gap-3 border-t border-hairline pt-6">
          <span
            aria-live="off"
            className="font-mono tabular-nums text-[64px] leading-none font-medium text-bone"
          >
            {secondsLeft}
          </span>
          <span className="text-[14px] text-stone">
            seconds until your turn starts
          </span>
        </div>
        <p className="mt-4 max-w-[260px] text-[14px] leading-relaxed text-stone">
          Shield your screen.
        </p>
      </div>

      <div className="safe-bottom px-5 pt-4">
        <Button variant="outline" onClick={onReady}>
          Start turn now
        </Button>
      </div>
    </div>
  );
}
