export type WakeLockStatus = 'idle' | 'active' | 'unsupported' | 'denied';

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
  addEventListener(type: 'visibilitychange' | 'pointerdown', listener: () => void): void;
  removeEventListener(type: 'visibilitychange' | 'pointerdown', listener: () => void): void;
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
  private status: WakeLockStatus = 'idle';
  private listenerAttached = false;
  private pointerRetryAttached = false;
  private readonly listeners = new Set<(status: WakeLockStatus) => void>();

  private readonly handleVisibilityChange = (): void => {
    const doc = this.deps.getDocument();
    if (this.active && doc?.visibilityState === 'visible') {
      void this.acquire();
    }
  };

  private readonly handlePointerDownRetry = (): void => {
    this.detachPointerRetry();
    if (this.active) {
      void this.acquire();
    }
  };

  constructor(deps: WakeLockDeps = createBrowserWakeLockDeps()) {
    this.deps = deps;
  }

  getStatus(): WakeLockStatus {
    return this.status;
  }

  subscribe(listener: (status: WakeLockStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setStatus(next: WakeLockStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private attachPointerRetry(): void {
    const doc = this.deps.getDocument();
    if (!doc || this.pointerRetryAttached) return;
    doc.addEventListener('pointerdown', this.handlePointerDownRetry);
    this.pointerRetryAttached = true;
  }

  private detachPointerRetry(): void {
    const doc = this.deps.getDocument();
    if (!doc || !this.pointerRetryAttached) return;
    doc.removeEventListener('pointerdown', this.handlePointerDownRetry);
    this.pointerRetryAttached = false;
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
    this.detachPointerRetry();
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
    this.setStatus('idle');
  }

  private async acquire(): Promise<void> {
    if (!this.active) return;
    if (this.sentinel && !this.sentinel.released) {
      this.setStatus('active');
      return;
    }
    const nav = this.deps.getNavigator();
    if (!nav?.wakeLock?.request) {
      this.setStatus('unsupported');
      return;
    }
    try {
      const next = await nav.wakeLock.request('screen');
      if (!this.active) {
        await next.release().catch(() => {});
        return;
      }
      this.sentinel = next;
      this.detachPointerRetry();
      this.setStatus('active');
      next.addEventListener?.('release', () => {
        if (this.sentinel === next) {
          this.sentinel = null;
          if (this.active && this.deps.getDocument()?.visibilityState === 'visible') {
            this.setStatus('denied');
            this.attachPointerRetry();
          }
        }
      });
    } catch {
      this.setStatus('denied');
      this.attachPointerRetry();
    }
  }
}

export const wakeLockManager = new WakeLockManager();
