export interface WakeLockSentinelLike {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
}

export interface NavigatorWithWakeLock {
  readonly wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export interface DocumentVisibilityLike {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface WakeLockDeps {
  getNavigator(): NavigatorWithWakeLock | undefined;
  getDocument(): DocumentVisibilityLike | undefined;
}

function createBrowserWakeLockDeps(): WakeLockDeps {
  return {
    getNavigator: () =>
      typeof navigator !== 'undefined' ? (navigator as NavigatorWithWakeLock) : undefined,
    getDocument: () => (typeof document !== 'undefined' ? document : undefined),
  };
}

export class WakeLockManager {
  private readonly deps: WakeLockDeps;
  private sentinel: WakeLockSentinelLike | null = null;
  private active = false;
  private listenerAttached = false;
  private readonly handleVisibilityChange = (): void => {
    const doc = this.deps.getDocument();
    if (this.active && doc?.visibilityState === 'visible') {
      void this.acquire();
    }
  };

  constructor(deps: WakeLockDeps = createBrowserWakeLockDeps()) {
    this.deps = deps;
  }

  async enable(): Promise<void> {
    this.active = true;
    const doc = this.deps.getDocument();
    if (doc && !this.listenerAttached) {
      doc.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.listenerAttached = true;
    }
    await this.acquire();
  }

  async disable(): Promise<void> {
    this.active = false;
    const doc = this.deps.getDocument();
    if (doc && this.listenerAttached) {
      doc.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.listenerAttached = false;
    }
    const current = this.sentinel;
    this.sentinel = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // Ignore release errors when browser already dropped lock
      }
    }
  }

  private async acquire(): Promise<void> {
    if (!this.active) return;
    if (this.sentinel && !this.sentinel.released) return;
    const nav = this.deps.getNavigator();
    if (!nav?.wakeLock?.request) return;
    try {
      const next = await nav.wakeLock.request('screen');
      if (!this.active) {
        await next.release().catch(() => {});
        return;
      }
      this.sentinel = next;
      next.addEventListener?.('release', () => {
        if (this.sentinel === next) {
          this.sentinel = null;
        }
      });
    } catch {
      // Graceful no-op when unsupported, low battery, or insecure HTTP LAN context
    }
  }
}

export const wakeLockManager = new WakeLockManager();
