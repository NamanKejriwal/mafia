import { AUDIO_CLIP_MAP, type AudioCueDTO } from '@mafia/shared';

const TTS_SAFETY_TIMEOUT_MS = 4_000;
const MEDIA_END_SAFETY_TIMEOUT_MS = 10_000;
const CHIME_URL = AUDIO_CLIP_MAP.CHIME_SOFT;

export interface MediaElementEventsLike {
  addEventListener(type: 'ended' | 'error', listener: () => void): void;
  removeEventListener(type: 'ended' | 'error', listener: () => void): void;
}

export function awaitMediaElementPlayback(
  el: MediaElementEventsLike,
  timeoutMs: number = MEDIA_END_SAFETY_TIMEOUT_MS,
): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timerId);
      el.removeEventListener('ended', done);
      el.removeEventListener('error', done);
      resolve();
    };
    const timerId = globalThis.setTimeout(done, timeoutMs);
    el.addEventListener('ended', done);
    el.addEventListener('error', done);
  });
}

export interface AudioControllerDeps {
  playClip(url: string, volume: number): Promise<void>;
  preloadUrl(url: string): void;
  speak(text: string, volume: number, onEnd: () => void, onError: () => void): void;
  cancelSpeech(): void;
}

function isNotAllowedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'NotAllowedError';
}

function createBrowserAudioDeps(): AudioControllerDeps {
  const cache = new Map<string, HTMLAudioElement>();

  const getElement = (url: string): HTMLAudioElement => {
    const existing = cache.get(url);
    if (existing) return existing;
    const el = new Audio(url);
    el.preload = 'auto';
    cache.set(url, el);
    return el;
  };

  const playWebAudioFallbackTone = async (volume: number): Promise<void> => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.1 * Math.max(0.05, volume), now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
        resolve();
      }, 420);
    });
  };

  return {
    preloadUrl: (url) => {
      if (typeof Audio === 'undefined') return;
      try {
        const el = getElement(url);
        el.load();
      } catch {
        // Ignore preload errors in restricted browsers
      }
    },

    playClip: async (url, volume) => {
      if (typeof Audio === 'undefined') return;
      const el = getElement(url);
      el.volume = Math.max(0, Math.min(1, volume));
      el.currentTime = 0;
      try {
        await el.play();
        await awaitMediaElementPlayback(el);
      } catch (err) {
        if (isNotAllowedError(err)) {
          throw err;
        }
        // Fallback chime only for non-autoplay decoding errors on placeholder clips
        await playWebAudioFallbackTone(volume);
      }
    },

    speak: (text, volume, onEnd, onError) => {
      try {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          onError();
          return;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 0.94;
        utterance.pitch = 0.92;
        utterance.volume = Math.max(0, Math.min(1, volume));
        utterance.onend = () => onEnd();
        utterance.onerror = () => onError();
        window.speechSynthesis.speak(utterance);
      } catch {
        onError();
      }
    },

    cancelSpeech: () => {
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore cancel failures
      }
    },
  };
}

export class AudioController {
  private readonly deps: AudioControllerDeps;
  private isHost = false;
  private volume = 0.85;
  private chimeEnabled = true;
  private unlocked = false;
  private highestSeenSeq = 0;
  private queue: AudioCueDTO[] = [];
  private processing = false;
  private preloaded = false;
  private onAudioBlocked: ((blocked: boolean) => void) | null = null;

  constructor(deps: AudioControllerDeps = createBrowserAudioDeps()) {
    this.deps = deps;
  }

  setHostMode(isHost: boolean): void {
    this.isHost = isHost;
    if (!isHost) {
      this.clearQueue();
    } else if (!this.preloaded) {
      this.preloadClips();
    }
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.max(0, Math.min(1, volume));
  }

  setChimeEnabled(enabled: boolean): void {
    this.chimeEnabled = enabled;
  }

  setOnAudioBlocked(cb: ((blocked: boolean) => void) | null): void {
    this.onAudioBlocked = cb;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  preloadClips(): void {
    const uniqueUrls = new Set(Object.values(AUDIO_CLIP_MAP));
    for (const url of uniqueUrls) {
      this.deps.preloadUrl(url);
    }
    this.preloaded = true;
  }

  async unlockAudio(): Promise<boolean> {
    try {
      await this.deps.playClip(CHIME_URL, this.volume);
      this.unlocked = true;
      this.onAudioBlocked?.(false);
      return true;
    } catch (err) {
      if (isNotAllowedError(err)) {
        this.unlocked = false;
        this.onAudioBlocked?.(true);
        return false;
      }
      this.unlocked = true;
      this.onAudioBlocked?.(false);
      return true;
    }
  }

  enqueueCue(cue: AudioCueDTO): void {
    if (!this.isHost) {
      return;
    }
    if (cue.seq <= this.highestSeenSeq) {
      return;
    }
    this.highestSeenSeq = cue.seq;
    this.queue.push(cue);
    if (!this.processing) {
      void this.drainQueue();
    }
  }

  clearQueue(): void {
    this.queue = [];
    this.deps.cancelSpeech();
  }

  resetSeq(): void {
    this.highestSeenSeq = 0;
    this.clearQueue();
  }

  private async drainQueue(): Promise<void> {
    this.processing = true;
    try {
      while (this.queue.length > 0 && this.isHost) {
        const cue = this.queue.shift();
        if (!cue) break;
        await this.playSingleCue(cue);
      }
    } finally {
      this.processing = false;
    }
  }

  private async playSingleCue(cue: AudioCueDTO): Promise<void> {
    const clipUrl = AUDIO_CLIP_MAP[cue.cueId];
    try {
      if (cue.cueId === 'PLAYER_ELIMINATED_NIGHT') {
        await this.deps.playClip(CHIME_URL, this.volume);
        this.onAudioBlocked?.(false);
        const text = cue.playerName
          ? `Last night, ${cue.playerName} was eliminated.`
          : cue.fallbackText;
        await this.speakWithTimeout(text);
        return;
      }

      if (this.chimeEnabled && cue.cueId !== 'CHIME_SOFT') {
        await this.deps.playClip(CHIME_URL, this.volume);
      }
      await this.deps.playClip(clipUrl, this.volume);
      this.onAudioBlocked?.(false);
    } catch (err) {
      if (isNotAllowedError(err)) {
        this.unlocked = false;
        this.onAudioBlocked?.(true);
      }
      // All other failures fall back silently to on-screen headlines
    }
  }

  private speakWithTimeout(text: string): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timerId);
        resolve();
      };

      const timerId = globalThis.setTimeout(() => {
        this.deps.cancelSpeech();
        done();
      }, TTS_SAFETY_TIMEOUT_MS);

      try {
        this.deps.speak(text, this.volume, done, done);
      } catch {
        done();
      }
    });
  }
}

export const audioController = new AudioController();
