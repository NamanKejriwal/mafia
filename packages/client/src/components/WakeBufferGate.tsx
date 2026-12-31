import { useEffect } from 'react';
import { useCountdown } from '../net/clockSync.js';
import { Button } from './Button.js';
import { CountdownDial } from './CountdownDial.js';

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
      <div className="animate-fade-up flex flex-1 flex-col items-center justify-center px-6 py-6 text-center">
        <p className="mb-4 text-[12px] font-semibold tracking-[0.12em] text-night-muted uppercase">
          {roleLabel}
        </p>

        <CountdownDial
          secondsLeft={secondsLeft}
          totalSeconds={wakeBufferSec}
          phaseLabel="Eyes open"
          isPaused={isPaused}
          urgentThresholdSec={-1}
          stealth
        />

        <h1 className="mt-6 font-display text-balance text-[clamp(28px,8.5vw,36px)] leading-tight font-semibold text-night-ink">
          Wake up
        </h1>
        <p className="mt-2 max-w-[240px] text-[15px] leading-relaxed text-night-muted">
          Keep your phone low in your lap.
        </p>
      </div>

      <footer className="safe-bottom shrink-0 px-4 pt-4">
        <Button variant="stealth" onClick={onReady}>
          Start turn now
        </Button>
      </footer>
    </div>
  );
}
