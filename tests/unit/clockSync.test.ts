import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reactMockState = vi.hoisted(() => {
  let stateValue: unknown;
  let stateSetCalls = 0;
  let effectCleanup: (() => void) | undefined;
  return {
    reset() {
      stateValue = undefined;
      stateSetCalls = 0;
      effectCleanup?.();
      effectCleanup = undefined;
    },
    getValue: () => stateValue,
    getSetCalls: () => stateSetCalls,
    useState<T>(init: () => T): [T, (next: T) => void] {
      if (stateValue === undefined) {
        stateValue = init();
      }
      const setState = (next: T) => {
        if (!Object.is(stateValue, next)) {
          stateValue = next;
          stateSetCalls += 1;
        }
      };
      return [stateValue as T, setState];
    },
    useEffect(fn: () => void | (() => void)) {
      effectCleanup?.();
      const res = fn();
      effectCleanup = typeof res === 'function' ? res : undefined;
    },
    cleanup() {
      effectCleanup?.();
      effectCleanup = undefined;
    },
  };
});

vi.mock('react', () => ({
  useState: reactMockState.useState,
  useEffect: reactMockState.useEffect,
}));

import {
  COUNTDOWN_TICK_MS,
  ClockSync,
  clockSync,
  useCountdown,
} from '../../packages/client/src/net/clockSync.js';

describe('ClockSync', () => {
  let sync: ClockSync;

  beforeEach(() => {
    sync = new ClockSync();
  });

  it('starts at zero offset before any sample', () => {
    expect(sync.getOffsetMs()).toBe(0);
    expect(sync.getServerNow(1_000)).toBe(1_000);
  });

  it('snaps to midpoint RTT offset on the first sample', () => {
    // sent=1000, received=1200 => midpoint=1100, server=2100 => offset=+1000
    expect(sync.recordRttSample(1_000, 1_200, 2_100)).toBe(1_000);
    expect(sync.getOffsetMs()).toBe(1_000);
    expect(sync.getServerNow(5_000)).toBe(6_000);
  });

  it('smooths subsequent small RTT samples (0.7 prev + 0.3 sample)', () => {
    sync.recordRttSample(1_000, 1_100, 2_050); // +1000
    // next midpoint=2000, server=3200 => sample=+1200 => 0.7*1000 + 0.3*1200 = 1060
    expect(sync.recordRttSample(1_950, 2_050, 3_200)).toBe(1_060);
    expect(sync.getOffsetMs()).toBe(1_060);
  });

  it('snaps immediately on large RTT clock jumps (> 5000ms)', () => {
    sync.recordRttSample(1_000, 1_000, 2_000); // +1000
    // device woke from sleep: sample = +10000 (delta = 9000 > 5000)
    expect(sync.recordRttSample(5_000, 5_000, 15_000)).toBe(10_000);
    expect(sync.getOffsetMs()).toBe(10_000);
  });

  it('snaps first snapshot time and smooths subsequent small snapshot samples (0.8 / 0.2)', () => {
    expect(sync.recordSnapshotTime(5_500, 5_000)).toBe(500);
    // sample = 1000 => 0.8*500 + 0.2*1000 = 600
    expect(sync.recordSnapshotTime(11_000, 10_000)).toBe(600);
  });

  it('snaps immediately on large snapshot jumps (> 5000ms)', () => {
    sync.recordSnapshotTime(5_500, 5_000); // +500
    expect(sync.recordSnapshotTime(20_000, 5_000)).toBe(15_000);
  });

  it('computes clamped remaining ms and ceiling seconds left using offset', () => {
    sync.recordRttSample(0, 0, 1_000); // offset = +1000
    // local=4000 => serverNow=5000; target=7100 => remaining=2100 => secondsLeft=3
    expect(sync.computeRemainingMs(7_100, 4_000)).toBe(2_100);
    expect(sync.computeSecondsLeft(7_100, 4_000)).toBe(3);

    // past target clamps to 0
    expect(sync.computeRemainingMs(4_500, 4_000)).toBe(0);
    expect(sync.computeSecondsLeft(4_500, 4_000)).toBe(0);

    // null target returns 0
    expect(sync.computeRemainingMs(null, 4_000)).toBe(0);
    expect(sync.computeSecondsLeft(null, 4_000)).toBe(0);
  });

  it('resets back to unsynced zero state', () => {
    sync.recordRttSample(0, 0, 2_500);
    sync.reset();
    expect(sync.getOffsetMs()).toBe(0);
    expect(sync.recordSnapshotTime(4_200, 4_000)).toBe(200);
  });
});

describe('useCountdown (PERF-006)', () => {
  const origWindow = globalThis.window;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    clockSync.reset();
    reactMockState.reset();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
      },
    });
  });

  afterEach(() => {
    reactMockState.cleanup();
    vi.useRealTimers();
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });

  it('samples every 200ms, only updates state on integer-second changes, and hits exact zero', () => {
    expect(COUNTDOWN_TICK_MS).toBe(200);
    const target = 15_000; // 5 seconds ahead

    const initial = useCountdown(target, false);
    expect(initial).toEqual({ remainingMs: 5_000, secondsLeft: 5 });
    expect(reactMockState.getSetCalls()).toBe(0);

    // Advance 800ms inside second 5 (4 ticks) -> still secondsLeft=5, zero state updates
    vi.advanceTimersByTime(800);
    expect(reactMockState.getSetCalls()).toBe(0);

    // Cross into second 4 (at t=10_200..11_000) -> 1 state update
    vi.advanceTimersByTime(200);
    expect(reactMockState.getValue()).toBe(4);
    expect(reactMockState.getSetCalls()).toBe(1);

    // Advance remaining 4 seconds to target=15_000
    vi.advanceTimersByTime(4_000);
    expect(reactMockState.getValue()).toBe(0);
    expect(reactMockState.getSetCalls()).toBe(5); // exactly 1 update per second instead of 25

    const done = useCountdown(target, false);
    expect(done).toEqual({ remainingMs: 0, secondsLeft: 0 });
  });

  it('does not start an interval when paused or target is null', () => {
    const spy = vi.spyOn(globalThis, 'setInterval');
    expect(useCountdown(null, false)).toEqual({ remainingMs: 0, secondsLeft: 0 });
    expect(useCountdown(15_000, true)).toEqual({ remainingMs: 0, secondsLeft: 0 });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('refreshes immediately on visibilitychange to visible and cleans up listener', () => {
    const origDocument = globalThis.document;
    const listeners = new Map<string, Set<() => void>>();
    let visibilityState: DocumentVisibilityState = 'hidden';

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        get visibilityState() {
          return visibilityState;
        },
        addEventListener: (type: string, fn: () => void) => {
          const set = listeners.get(type) ?? new Set();
          set.add(fn);
          listeners.set(type, set);
        },
        removeEventListener: (type: string, fn: () => void) => {
          listeners.get(type)?.delete(fn);
        },
      },
    });

    try {
      const target = 20_000; // 10 seconds ahead from t=10_000
      useCountdown(target, false);
      expect(reactMockState.getValue()).toBe(10);
      expect(listeners.get('visibilitychange')?.size).toBe(1);

      // Simulate device lock/background where system clock jumped 6s without interval firing
      vi.setSystemTime(16_000);
      visibilityState = 'visible';
      for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
      expect(reactMockState.getValue()).toBe(4);

      // Hidden transition does not force an update when clock jumps further
      vi.setSystemTime(19_000);
      visibilityState = 'hidden';
      for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
      expect(reactMockState.getValue()).toBe(4);

      // Unlocking again snaps immediately to remaining time
      visibilityState = 'visible';
      for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
      expect(reactMockState.getValue()).toBe(1);

      // Cleanup removes listener
      reactMockState.cleanup();
      expect(listeners.get('visibilitychange')?.size ?? 0).toBe(0);
    } finally {
      if (origDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: origDocument,
        });
      }
    }
  });
});
