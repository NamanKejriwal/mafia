import { describe, expect, it, vi } from 'vitest';
import {
  WakeLockManager,
  type DocumentVisibilityLike,
  type WakeLockSentinelLike,
  type WakeLockStatus,
} from '../../packages/client/src/audio/wakeLock.js';

function createFakeDoc() {
  let visibilityState: DocumentVisibilityState = 'visible';
  const listeners = new Map<string, Set<() => void>>();
  const doc: DocumentVisibilityLike = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: (type, fn) => {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
  };
  return {
    doc,
    setVisibility(next: DocumentVisibilityState) {
      visibilityState = next;
      for (const fn of listeners.get('visibilitychange') ?? []) fn();
    },
    firePointerDown() {
      for (const fn of [...(listeners.get('pointerdown') ?? [])]) fn();
    },
  };
}

describe('WakeLockManager (all-phone upgrades)', () => {
  it('reports unsupported cleanly when navigator.wakeLock is missing', async () => {
    const { doc } = createFakeDoc();
    const mgr = new WakeLockManager({
      getNavigator: () => ({}),
      getDocument: () => doc,
    });
    const statuses: WakeLockStatus[] = [];
    const unsub = mgr.subscribe((s) => statuses.push(s));

    await mgr.enable();
    expect(mgr.getStatus()).toBe('unsupported');
    expect(statuses).toEqual(['idle', 'unsupported']);

    await mgr.disable();
    expect(mgr.getStatus()).toBe('idle');
    unsub();
  });

  it('reports denied on rejection and retries cleanly on first pointerdown', async () => {
    const { doc, firePointerDown } = createFakeDoc();
    let shouldReject = true;
    let released = false;
    const request = vi.fn(async (): Promise<WakeLockSentinelLike> => {
      if (shouldReject) {
        throw new Error('Low Power Mode blocked wake lock');
      }
      released = false;
      return {
        get released() {
          return released;
        },
        release: async () => {
          released = true;
        },
      };
    });

    const mgr = new WakeLockManager({
      getNavigator: () => ({ wakeLock: { request } }),
      getDocument: () => doc,
    });

    await mgr.enable();
    expect(mgr.getStatus()).toBe('denied');
    expect(request).toHaveBeenCalledTimes(1);

    shouldReject = false;
    firePointerDown();
    await Promise.resolve();
    await Promise.resolve();
    expect(mgr.getStatus()).toBe('active');
    expect(request).toHaveBeenCalledTimes(2);

    await mgr.disable();
    expect(released).toBe(true);
    expect(mgr.getStatus()).toBe('idle');
  });

  it('re-acquires wake lock when tab returns to visible', async () => {
    const { doc, setVisibility } = createFakeDoc();
    const releaseRef: { fn: (() => void) | undefined } = { fn: undefined };
    let released = false;
    const request = vi.fn(async (): Promise<WakeLockSentinelLike> => {
      released = false;
      return {
        get released() {
          return released;
        },
        release: async () => {
          released = true;
        },
        addEventListener: (_type, fn) => {
          releaseRef.fn = fn;
        },
      };
    });

    const mgr = new WakeLockManager({
      getNavigator: () => ({ wakeLock: { request } }),
      getDocument: () => doc,
    });

    await mgr.enable();
    expect(mgr.getStatus()).toBe('active');
    expect(request).toHaveBeenCalledTimes(1);

    // Simulate OS dropping the sentinel while visible
    released = true;
    releaseRef.fn?.();
    expect(mgr.getStatus()).toBe('denied');

    // Return to visible -> re-acquires automatically
    setVisibility('visible');
    await Promise.resolve();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    expect(mgr.getStatus()).toBe('active');

    await mgr.disable();
  });
});
