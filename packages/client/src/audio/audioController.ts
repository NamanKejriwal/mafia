import {
  AUDIO_CLIP_MAP,
  FUNNY_AUDIO_CLIP_OVERRIDES,
  FUNNY_CITY_WINS_OUTRO_CLIP,
  FUNNY_MAFIA_WINS_OUTRO_CLIP,
  FUNNY_NIGHT_ELIMINATED_OUTRO_CLIP,
  FUNNY_SPEAKER_TEST_CLIP,
  FUNNY_VOTE_ELIMINATED_CLIP,
  resolveAudioClipUrl,
  type AudioCueDTO,
  type AudioMode,
} from '@mafia/shared';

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

export type AudioStingerKind =
  | 'VOTE_OPEN'
  | 'VOTE_TIE'
  | 'KILLER_CAUGHT'
  | 'VOTE_ELIMINATED'
  | 'VOTE_NONE';

export interface AudioControllerDeps {
  playClip(url: string, volume: number): Promise<void>;
  preloadUrl(url: string): void;
  speak(text: string, volume: number, onEnd: () => void, onError: () => void): void;
  cancelSpeech(): void;
  unlockContext?(): Promise<void>;
  checkContextHealth?(): Promise<boolean>;
  setNightAmbient?(active: boolean, volume: number): void;
  setAmbientDucked?(ducked: boolean): void;
  playStinger?(kind: AudioStingerKind, volume: number): void;
}

function isNotAllowedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'NotAllowedError';
}

function createBrowserAudioDeps(): AudioControllerDeps {
  const cache = new Map<string, HTMLAudioElement>();
  const rawBufferCache = new Map<string, Promise<ArrayBuffer | null>>();
  const decodedCache = new Map<string, Promise<AudioBuffer | null>>();
  let sharedCtx: AudioContext | null = null;
  let ambientGain: GainNode | null = null;
  let ambientStopTimer: number | null = null;
  let ambientActive = false;
  let ambientDucked = false;
  let ambientVolume = 0.85;
  let ambientSources: Array<{ stop(): void; disconnect(): void }> = [];

  const getAudioContextCtor = (): typeof AudioContext | undefined => {
    if (typeof window === 'undefined') return undefined;
    return (
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    );
  };

  const ensureAudioContext = (): AudioContext | null => {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new Ctor();
    }
    return sharedCtx;
  };

  const computeAmbientTarget = (): number => {
    if (!ambientActive) return 0.0001;
    const base = ambientDucked ? 0.06 : 0.22;
    return Math.max(0.0001, base * Math.max(0, Math.min(1, ambientVolume)));
  };

  const stopAmbientNodes = (): void => {
    for (const node of ambientSources) {
      try {
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    ambientSources = [];
    if (ambientGain) {
      try {
        ambientGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      ambientGain = null;
    }
  };

  const startAmbientNodes = (): void => {
    const ctx = ensureAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    if (ambientStopTimer !== null) {
      window.clearTimeout(ambientStopTimer);
      ambientStopTimer = null;
    }
    if (ambientGain && ambientSources.length > 0) {
      ambientGain.gain.setTargetAtTime(computeAmbientTarget(), ctx.currentTime, 0.25);
      return;
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.connect(ctx.destination);
    ambientGain = masterGain;

    // 4-second click-free warm brown/pink noise loop through 280 Hz low-pass filter
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 2.2;
    }
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.25), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i += 1) {
      const t = i / fadeSamples;
      data[i] = (data[i] ?? 0) * t + (data[length - fadeSamples + i] ?? 0) * (1 - t);
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, ctx.currentTime);
    filter.Q.setValueAtTime(0.7, ctx.currentTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.55, ctx.currentTime);
    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(masterGain);

    // Subtle dark-room fifth drone (A2 + E3)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(110, ctx.currentTime);
    const osc1Gain = ctx.createGain();
    osc1Gain.gain.setValueAtTime(0.11, ctx.currentTime);
    osc1.connect(osc1Gain);
    osc1Gain.connect(masterGain);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(164.81, ctx.currentTime);
    const osc2Gain = ctx.createGain();
    osc2Gain.gain.setValueAtTime(0.06, ctx.currentTime);
    osc2.connect(osc2Gain);
    osc2Gain.connect(masterGain);

    noiseSrc.start();
    osc1.start();
    osc2.start();
    ambientSources = [noiseSrc, osc1, osc2];
    masterGain.gain.setTargetAtTime(computeAmbientTarget(), ctx.currentTime, 0.5);
  };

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

  const fetchRawBuffer = (url: string): Promise<ArrayBuffer | null> => {
    const existing = rawBufferCache.get(url);
    if (existing) return existing;
    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    rawBufferCache.set(url, promise);
    return promise;
  };

  const getDecodedBuffer = (ctx: AudioContext, url: string): Promise<AudioBuffer | null> => {
    const existing = decodedCache.get(url);
    if (existing) return existing;
    const promise = fetchRawBuffer(url).then(async (raw) => {
      if (!raw) return null;
      try {
        // Clone buffer because decodeAudioData detaches it in some browsers
        return await ctx.decodeAudioData(raw.slice(0));
      } catch {
        return null;
      }
    });
    decodedCache.set(url, promise);
    return promise;
  };

  return {
    preloadUrl: (url) => {
      if (typeof fetch === 'function') {
        void fetchRawBuffer(url);
      }
      if (typeof Audio === 'undefined') return;
      try {
        const el = getElement(url);
        el.load();
      } catch {
        // Ignore preload errors in restricted browsers
      }
    },

    playClip: async (url, volume) => {
      const clampedVol = Math.max(0, Math.min(1, volume));
      const ctx = ensureAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // Fall through to HTMLAudioElement
          }
        }
        if (ctx.state === 'running') {
          const audioBuf = await getDecodedBuffer(ctx, url);
          if (audioBuf) {
            const src = ctx.createBufferSource();
            src.buffer = audioBuf;
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(clampedVol, ctx.currentTime);
            src.connect(gain);
            gain.connect(ctx.destination);
            await new Promise<void>((resolve) => {
              let settled = false;
              const done = () => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timerId);
                try {
                  src.disconnect();
                  gain.disconnect();
                } catch {
                  // Ignore disconnect errors
                }
                resolve();
              };
              const timerId = window.setTimeout(
                done,
                Math.min(MEDIA_END_SAFETY_TIMEOUT_MS, Math.ceil(audioBuf.duration * 1000) + 500),
              );
              src.onended = done;
              try {
                src.start(0);
              } catch {
                done();
              }
            });
            return;
          }
        }
      }

      if (typeof Audio === 'undefined') return;
      const el = getElement(url);
      el.volume = clampedVol;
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

    unlockContext: async () => {
      try {
        const ctx = ensureAudioContext();
        if (ctx && ctx.state === 'suspended') {
          await ctx.resume();
        }
      } catch {
        // Ignore AudioContext resume errors in restricted browsers
      }
    },

    checkContextHealth: async () => {
      if (!sharedCtx) {
        return true;
      }
      const state = sharedCtx.state as AudioContextState | 'interrupted';
      if (state === 'suspended' || state === 'interrupted') {
        try {
          await sharedCtx.resume();
        } catch {
          return false;
        }
      }
      return sharedCtx.state === 'running';
    },

    setNightAmbient: (active, volume) => {
      ambientActive = active;
      ambientVolume = volume;
      const ctx = sharedCtx;
      if (active) {
        if (ctx && ctx.state === 'suspended') {
          void ctx.resume().then(() => {
            if (ambientActive) startAmbientNodes();
          }).catch(() => {});
          return;
        }
        startAmbientNodes();
        return;
      }
      if (ambientGain && ctx && ctx.state === 'running') {
        ambientGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
        if (ambientStopTimer !== null) {
          window.clearTimeout(ambientStopTimer);
        }
        ambientStopTimer = window.setTimeout(() => {
          ambientStopTimer = null;
          if (!ambientActive) {
            stopAmbientNodes();
          }
        }, 400);
      } else {
        stopAmbientNodes();
      }
    },

    setAmbientDucked: (ducked) => {
      ambientDucked = ducked;
      if (ambientGain && sharedCtx && sharedCtx.state === 'running' && ambientActive) {
        ambientGain.gain.setTargetAtTime(
          computeAmbientTarget(),
          sharedCtx.currentTime,
          ducked ? 0.08 : 0.2,
        );
      }
    },

    playStinger: (kind, volume) => {
      // Strictly reuse already-unlocked AudioContext (zero autoplay prompts or errors)
      const ctx = sharedCtx;
      if (!ctx || ctx.state !== 'running') return;
      const clampedVol = Math.max(0, Math.min(1, volume));
      if (clampedVol <= 0) return;

      const scheduleTone = (
        freq: number,
        startOffset: number,
        duration: number,
        type: OscillatorType,
        gainPeak: number,
        endFreq?: number,
      ) => {
        try {
          const t0 = ctx.currentTime + startOffset;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, t0);
          if (endFreq !== undefined) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
          }
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak * clampedVol), t0 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0);
          osc.stop(t0 + duration + 0.02);
          osc.onended = () => {
            try {
              osc.disconnect();
              gain.disconnect();
            } catch {
              // Ignore disconnect errors
            }
          };
        } catch {
          // Never interrupt gameplay for optional stinger synthesis errors
        }
      };

      switch (kind) {
        case 'VOTE_OPEN':
          scheduleTone(440, 0, 0.14, 'triangle', 0.09);
          scheduleTone(587.33, 0.08, 0.22, 'triangle', 0.08);
          break;
        case 'VOTE_TIE':
          // Tense low minor-second bell interval
          scheduleTone(293.66, 0, 0.38, 'triangle', 0.09);
          scheduleTone(311.13, 0.02, 0.38, 'sine', 0.07);
          break;
        case 'KILLER_CAUGHT':
          // Warm resolved triad chime
          scheduleTone(293.66, 0, 0.24, 'triangle', 0.09);
          scheduleTone(440, 0.09, 0.28, 'triangle', 0.09);
          scheduleTone(587.33, 0.18, 0.42, 'sine', 0.1);
          break;
        case 'VOTE_ELIMINATED':
          // Deep somber gavel thud (used for Classic miss & Masked mode — zero role leak)
          scheduleTone(146.83, 0, 0.36, 'triangle', 0.14, 73.42);
          scheduleTone(110, 0.06, 0.42, 'sine', 0.08, 82.41);
          break;
        case 'VOTE_NONE':
          scheduleTone(392, 0, 0.28, 'sine', 0.08);
          break;
      }
    },
  };
}

export class AudioController {
  private readonly deps: AudioControllerDeps;
  private isHost = false;
  private volume = 0.85;
  private chimeEnabled = true;
  private audioMode: AudioMode = 'CLASSIC';
  private unlocked = false;
  private ambientActive = false;
  private highestSeenSeq = 0;
  private lastStingerKey: string | null = null;
  private queue: AudioCueDTO[] = [];
  private processing = false;
  private preloaded = false;
  private funnyPreloaded = false;
  private onAudioBlocked: ((blocked: boolean) => void) | null = null;

  constructor(deps: AudioControllerDeps = createBrowserAudioDeps()) {
    this.deps = deps;
  }

  setHostMode(isHost: boolean): void {
    const wasHost = this.isHost;
    this.isHost = isHost;
    if (!isHost) {
      if (wasHost || this.queue.length > 0 || this.processing) {
        this.clearQueue();
      }
      if (wasHost || this.ambientActive) {
        this.ambientActive = false;
        this.deps.setNightAmbient?.(false, this.volume);
      }
    } else {
      if (!this.preloaded) {
        this.preloadClips();
      }
      if (this.audioMode === 'FUNNY' && !this.funnyPreloaded) {
        this.preloadFunnyClips();
      }
    }
  }

  setNightAmbient(active: boolean): void {
    const next = this.isHost && active;
    if (this.ambientActive === next) return;
    this.ambientActive = next;
    this.deps.setNightAmbient?.(next, this.volume);
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.ambientActive && this.isHost) {
      this.deps.setNightAmbient?.(true, this.volume);
    }
  }

  setChimeEnabled(enabled: boolean): void {
    this.chimeEnabled = enabled;
  }

  setAudioMode(mode: AudioMode): void {
    this.audioMode = mode === 'FUNNY' ? 'FUNNY' : 'CLASSIC';
    if (this.isHost && this.audioMode === 'FUNNY' && !this.funnyPreloaded) {
      this.preloadFunnyClips();
    }
  }

  setOnAudioBlocked(cb: ((blocked: boolean) => void) | null): void {
    this.onAudioBlocked = cb;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  async checkAudioHealth(): Promise<boolean> {
    if (!this.isHost) {
      return true;
    }
    const healthy = this.deps.checkContextHealth ? await this.deps.checkContextHealth() : true;
    if (!healthy) {
      this.unlocked = false;
      this.onAudioBlocked?.(true);
      return false;
    }
    return true;
  }

  preloadClips(): void {
    const uniqueUrls = new Set(Object.values(AUDIO_CLIP_MAP));
    for (const url of uniqueUrls) {
      this.deps.preloadUrl(url);
    }
    this.preloaded = true;
  }

  private preloadFunnyClips(): void {
    const uniqueUrls = new Set<string>([
      FUNNY_SPEAKER_TEST_CLIP,
      FUNNY_NIGHT_ELIMINATED_OUTRO_CLIP,
      FUNNY_VOTE_ELIMINATED_CLIP,
      FUNNY_MAFIA_WINS_OUTRO_CLIP,
      FUNNY_CITY_WINS_OUTRO_CLIP,
      ...Object.values(FUNNY_AUDIO_CLIP_OVERRIDES).filter(
        (url): url is string => typeof url === 'string',
      ),
    ]);
    for (const url of uniqueUrls) {
      this.deps.preloadUrl(url);
    }
    this.funnyPreloaded = true;
  }

  async unlockAudio(): Promise<boolean> {
    return this.unlockWithClip(resolveAudioClipUrl('CHIME_SOFT', this.audioMode));
  }

  async testSpeakerAudio(): Promise<boolean> {
    const clipUrl =
      this.audioMode === 'FUNNY'
        ? FUNNY_SPEAKER_TEST_CLIP
        : resolveAudioClipUrl('CHIME_SOFT', 'CLASSIC');
    return this.unlockWithClip(clipUrl);
  }

  private async unlockWithClip(clipUrl: string): Promise<boolean> {
    try {
      await this.deps.unlockContext?.();
      await this.deps.playClip(clipUrl, this.volume);
      this.unlocked = true;
      this.onAudioBlocked?.(false);
      if (this.ambientActive && this.isHost) {
        this.deps.setNightAmbient?.(true, this.volume);
      }
      return true;
    } catch (err) {
      if (isNotAllowedError(err)) {
        this.unlocked = false;
        this.onAudioBlocked?.(true);
        return false;
      }
      this.unlocked = true;
      this.onAudioBlocked?.(false);
      if (this.ambientActive && this.isHost) {
        this.deps.setNightAmbient?.(true, this.volume);
      }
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
    this.lastStingerKey = null;
    this.clearQueue();
  }

  /**
   * Plays a short, finite Host-only procedural stinger for public phase events.
   * Strictly gated by isHost + unlocked + chimeEnabled and deduplicated by eventKey.
   */
  playStinger(kind: AudioStingerKind, eventKey: string, playerName?: string | null): boolean {
    if (!this.isHost || !this.unlocked || !this.chimeEnabled) {
      return false;
    }
    if (!eventKey || this.lastStingerKey === eventKey) {
      return false;
    }
    this.lastStingerKey = eventKey;
    if (this.audioMode === 'FUNNY' && kind === 'VOTE_ELIMINATED') {
      void (async () => {
        try {
          if (playerName) {
            await this.speakWithTimeout(`${playerName} voted out.`);
          }
          await this.deps.playClip(FUNNY_VOTE_ELIMINATED_CLIP, this.volume);
        } catch {
          // Never interrupt gameplay for optional stinger errors
        }
      })();
      return true;
    }
    try {
      this.deps.playStinger?.(kind, this.volume);
    } catch {
      return false;
    }
    return true;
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
    const clipUrl = resolveAudioClipUrl(cue.cueId, this.audioMode);
    const chimeUrl = resolveAudioClipUrl('CHIME_SOFT', this.audioMode);
    this.deps.setAmbientDucked?.(true);
    try {
      if (this.chimeEnabled && cue.cueId !== 'CHIME_SOFT') {
        await this.deps.playClip(chimeUrl, this.volume);
      }
      if (
        this.audioMode === 'FUNNY' &&
        cue.cueId === 'PLAYER_ELIMINATED_NIGHT' &&
        cue.playerName
      ) {
        await this.speakWithTimeout(`${cue.playerName} died.`);
        await this.deps.playClip(FUNNY_NIGHT_ELIMINATED_OUTRO_CLIP, this.volume);
      } else {
        await this.deps.playClip(clipUrl, this.volume);
        if (cue.cueId === 'PLAYER_ELIMINATED_NIGHT' && cue.playerName) {
          await this.speakWithTimeout(cue.fallbackText);
        } else if (this.audioMode === 'FUNNY' && cue.cueId === 'MAFIA_WINS') {
          await this.deps.playClip(FUNNY_MAFIA_WINS_OUTRO_CLIP, this.volume);
        } else if (this.audioMode === 'FUNNY' && cue.cueId === 'CITY_WINS') {
          await this.deps.playClip(FUNNY_CITY_WINS_OUTRO_CLIP, this.volume);
        }
      }
      this.onAudioBlocked?.(false);
    } catch (err) {
      if (isNotAllowedError(err)) {
        this.unlocked = false;
        this.onAudioBlocked?.(true);
      }
      // All other failures fall back silently to on-screen headlines
    } finally {
      this.deps.setAmbientDucked?.(false);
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
