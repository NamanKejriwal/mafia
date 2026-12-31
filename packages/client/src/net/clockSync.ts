import { useEffect, useState } from 'react';

const RTT_SMOOTH_PREV = 0.7;
const RTT_SMOOTH_NEXT = 0.3;
const SNAPSHOT_SMOOTH_PREV = 0.8;
const SNAPSHOT_SMOOTH_NEXT = 0.2;
const HARD_SNAP_THRESHOLD_MS = 5_000;
const MAX_RTT_SAMPLE_MS = 2_000;
export const COUNTDOWN_TICK_MS = 200;

export class ClockSync {
  private offsetMs = 0;
  private lastRttMs = 0;
  private hasSample = false;

  recordRttSample(sentAtMs: number, receivedAtMs: number, serverTimeMs: number): number {
    const rttMs = Math.max(0, receivedAtMs - sentAtMs);
    if (this.hasSample && rttMs > MAX_RTT_SAMPLE_MS) {
      return this.offsetMs;
    }
    this.lastRttMs = Math.min(rttMs, MAX_RTT_SAMPLE_MS);
    const midpointMs = Math.round((sentAtMs + receivedAtMs) / 2);
    const sample = serverTimeMs - midpointMs;
    this.applySample(sample, RTT_SMOOTH_PREV, RTT_SMOOTH_NEXT);
    return this.offsetMs;
  }

  recordSnapshotTime(serverTimeMs: number, localNowMs: number = Date.now()): number {
    const oneWayMs = Math.round(this.lastRttMs / 2);
    const sample = serverTimeMs - (localNowMs - oneWayMs);
    this.applySample(sample, SNAPSHOT_SMOOTH_PREV, SNAPSHOT_SMOOTH_NEXT);
    return this.offsetMs;
  }

  getOffsetMs(): number {
    return this.offsetMs;
  }

  getServerNow(localNowMs: number = Date.now()): number {
    return localNowMs + this.offsetMs;
  }

  computeRemainingMs(targetEpochMs: number | null, localNowMs: number = Date.now()): number {
    if (targetEpochMs === null) {
      return 0;
    }
    return Math.max(0, targetEpochMs - this.getServerNow(localNowMs));
  }

  computeSecondsLeft(targetEpochMs: number | null, localNowMs: number = Date.now()): number {
    const remainingMs = this.computeRemainingMs(targetEpochMs, localNowMs);
    return remainingMs === 0 ? 0 : Math.ceil(remainingMs / 1_000);
  }

  reset(): void {
    this.offsetMs = 0;
    this.lastRttMs = 0;
    this.hasSample = false;
  }

  private applySample(sample: number, prevWeight: number, nextWeight: number): void {
    if (!this.hasSample || Math.abs(sample - this.offsetMs) > HARD_SNAP_THRESHOLD_MS) {
      this.offsetMs = sample;
      this.hasSample = true;
      return;
    }
    this.offsetMs = Math.round(prevWeight * this.offsetMs + nextWeight * sample);
  }
}

export const clockSync = new ClockSync();

export function useCountdown(
  targetEpochMs: number | null,
  isPaused = false,
): { remainingMs: number; secondsLeft: number } {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    clockSync.computeSecondsLeft(targetEpochMs),
  );

  useEffect(() => {
    const update = () => {
      setSecondsLeft(clockSync.computeSecondsLeft(targetEpochMs));
    };

    update();
    if (targetEpochMs === null || isPaused) {
      return undefined;
    }

    const intervalId = window.setInterval(update, COUNTDOWN_TICK_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        update();
      }
    };
    const hasDocument = typeof document !== 'undefined';
    if (hasDocument) {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      window.clearInterval(intervalId);
      if (hasDocument) {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [targetEpochMs, isPaused]);

  return {
    remainingMs: secondsLeft * 1_000,
    secondsLeft,
  };
}
