import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioCueDTO } from '@mafia/shared';
import {
  AudioController,
  awaitMediaElementPlayback,
  createBrowserAudioDeps,
} from '../../packages/client/src/audio/audioController.js';
import { WakeLockManager } from '../../packages/client/src/audio/wakeLock.js';

function makeCue(overrides: Partial<AudioCueDTO> & { seq: number }): AudioCueDTO {
  return {
    cueId: 'KILLERS_WAKE',
    fallbackText: 'Killers, wake up.',
    phaseVersion: 1,
    timestamp: 1_000,
    ...overrides,
  };
}

function createFakeAudioDeps() {
  const played: Array<{ url: string; volume: number }> = [];
  const spoken: string[] = [];
  let cancelled = 0;
  let shouldThrowOnPlay: Error | null = null;
  let hangSpeech = false;
  let errorSpeech = false;

  const playClip = vi.fn(async (url: string, volume: number) => {
    played.push({ url, volume });
    if (shouldThrowOnPlay) {
      throw shouldThrowOnPlay;
    }
  });

  const speak = vi.fn(
    (
      text: string,
      _volume: number,
      onEnd: () => void,
      onError: () => void,
    ) => {
      spoken.push(text);
      if (hangSpeech) return;
      if (errorSpeech) {
        onError();
        return;
      }
      onEnd();
    },
  );

  const cancelSpeech = vi.fn(() => {
    cancelled++;
  });

  const controller = new AudioController({
    playClip,
    preloadUrl: vi.fn(),
    speak,
    cancelSpeech,
  });

  return {
    controller,
    played,
    spoken,
    getCancelled: () => cancelled,
    setPlayError: (err: Error | null) => {
      shouldThrowOnPlay = err;
    },
    setHangSpeech: (v: boolean) => {
      hangSpeech = v;
    },
    setErrorSpeech: (v: boolean) => {
      errorSpeech = v;
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('AudioController', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('strictly ignores cues when not in Host mode', async () => {
    const { controller, played, spoken } = createFakeAudioDeps();
    controller.setHostMode(false);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE' }));
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'PLAYER_ELIMINATED_NIGHT', playerName: 'Neha' }));
    await flushMicrotasks();

    expect(played).toHaveLength(0);
    expect(spoken).toHaveLength(0);
  });

  it('deduplicates monotonic seq numbers and processes cues in FIFO order', async () => {
    const { controller, played } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(false);

    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL' }));
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL' })); // duplicate
    controller.enqueueCue(makeCue({ seq: 0, cueId: 'KILLERS_WAKE' })); // older
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'KILLERS_WAKE' }));
    controller.enqueueCue(makeCue({ seq: 3, cueId: 'KILLERS_SLEEP' }));

    await flushMicrotasks();
    expect(played.map((p) => p.url)).toEqual([
      '/audio/night_fall.mp3',
      '/audio/killers_wake.mp3',
      '/audio/killers_sleep.mp3',
    ]);
  });

  it('preloads all 14 unique audio clip URLs', () => {
    const preloadUrl = vi.fn();
    const controller = new AudioController({
      playClip: vi.fn(async () => {}),
      preloadUrl,
      speak: vi.fn(),
      cancelSpeech: vi.fn(),
    });

    controller.preloadClips();
    const urls = preloadUrl.mock.calls.map((c) => c[0] as string);
    expect(new Set(urls).size).toBe(14);
    expect(urls).toContain('/audio/chime_soft.mp3');
    expect(urls).toContain('/audio/player_eliminated.mp3');
    expect(urls).toContain('/audio/mafia_wins.mp3');
    expect(urls).toContain('/audio/jester_wins.mp3');
  });

  it('unlocks audio on gesture and surfaces audioBlocked on NotAllowedError', async () => {
    const { controller, setPlayError, played } = createFakeAudioDeps();
    const blockedEvents: boolean[] = [];
    controller.setOnAudioBlocked((blocked) => blockedEvents.push(blocked));

    const blockedErr = new Error('Autoplay prevented');
    blockedErr.name = 'NotAllowedError';
    setPlayError(blockedErr);

    const failed = await controller.unlockAudio();
    expect(failed).toBe(false);
    expect(controller.isUnlocked()).toBe(false);
    expect(blockedEvents).toEqual([true]);

    setPlayError(null);
    const ok = await controller.unlockAudio();
    expect(ok).toBe(true);
    expect(controller.isUnlocked()).toBe(true);
    expect(blockedEvents).toEqual([true, false]);
    expect(played[played.length - 1]?.url).toBe('/audio/chime_soft.mp3');
  });

  it('plays static player_eliminated.mp3 and announces playerName via TTS for PLAYER_ELIMINATED_NIGHT', async () => {
    const { controller, played, spoken } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(true);

    controller.enqueueCue(
      makeCue({ seq: 1, cueId: 'PLAYER_ELIMINATED_NIGHT', playerName: 'Neha', fallbackText: 'Last night, Neha was eliminated.' }),
    );
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'DAWN_WAKE' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played.map((p) => p.url)).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/player_eliminated.mp3',
      '/audio/chime_soft.mp3',
      '/audio/dawn_wake.mp3',
    ]);
    expect(spoken).toEqual(['Last night, Neha was eliminated.']);
  });
});

describe('awaitMediaElementPlayback', () => {
  function makeFakeEl() {
    const listeners = new Map<string, Set<() => void>>();
    return {
      listeners,
      addEventListener: (type: string, fn: () => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn);
      },
      fire(type: string) {
        for (const fn of [...(listeners.get(type) ?? [])]) fn();
      },
    };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves only after the ended event fires and removes listeners', async () => {
    const el = makeFakeEl();
    let done = false;
    const p = awaitMediaElementPlayback(el, 10_000).then(() => {
      done = true;
    });
    await flushMicrotasks();
    expect(done).toBe(false);
    el.fire('ended');
    await p;
    expect(done).toBe(true);
    expect(el.listeners.get('ended')?.size ?? 0).toBe(0);
    expect(el.listeners.get('error')?.size ?? 0).toBe(0);
  });

  it('resolves on error event', async () => {
    const el = makeFakeEl();
    const p = awaitMediaElementPlayback(el, 10_000);
    el.fire('error');
    await expect(p).resolves.toBeUndefined();
  });

  it('resolves on safety timeout when no event fires', async () => {
    vi.useFakeTimers();
    const el = makeFakeEl();
    let done = false;
    const p = awaitMediaElementPlayback(el, 500).then(() => {
      done = true;
    });
    vi.advanceTimersByTime(499);
    await flushMicrotasks();
    expect(done).toBe(false);
    vi.advanceTimersByTime(1);
    await p;
    expect(done).toBe(true);
    expect(el.listeners.get('ended')?.size ?? 0).toBe(0);
  });
});

describe('AudioController extra paths', () => {
  it('plays soft pre-chime before non-chime cues when chime is enabled, never doubling CHIME_SOFT', async () => {
    const { controller, played } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(true);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'DOCTOR_WAKE' }));
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'CHIME_SOFT' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played.map((p) => p.url)).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/doctor_wake.mp3',
      '/audio/chime_soft.mp3',
    ]);
  });

  it('clamps volume and passes it to playback', async () => {
    const { controller, played } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.setVolume(3);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL' }));
    await flushMicrotasks();
    expect(played[0]?.volume).toBe(1);
    controller.setVolume(-1);
    controller.setVolume(Number.NaN);
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'NIGHT_FALL' }));
    await flushMicrotasks();
    expect(played[1]?.volume).toBe(0);
  });

  it('surfaces audioBlocked when a queued cue hits NotAllowedError', async () => {
    const { controller, setPlayError } = createFakeAudioDeps();
    const events: boolean[] = [];
    controller.setOnAudioBlocked((b) => events.push(b));
    controller.setHostMode(true);
    const err = new Error('blocked');
    err.name = 'NotAllowedError';
    setPlayError(err);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE' }));
    await flushMicrotasks();
    expect(events).toEqual([true]);
    expect(controller.isUnlocked()).toBe(false);
  });

  it('resetSeq allows lower seq numbers again for a fresh room and cancels speech', async () => {
    const { controller, played, getCancelled } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.enqueueCue(makeCue({ seq: 5, cueId: 'NIGHT_FALL' }));
    await flushMicrotasks();
    controller.resetSeq();
    expect(getCancelled()).toBeGreaterThanOrEqual(1);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'DAWN_WAKE' }));
    await flushMicrotasks();
    expect(played.map((p) => p.url)).toEqual(['/audio/night_fall.mp3', '/audio/dawn_wake.mp3']);
  });

  it('switching out of Host mode clears pending queue', async () => {
    const { controller, played } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.setHostMode(false);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL' }));
    await flushMicrotasks();
    expect(played).toHaveLength(0);
  });

  it('plays static mp3 even when eliminated cue has no playerName', async () => {
    const { controller, played, spoken } = createFakeAudioDeps();
    controller.setHostMode(true);
    controller.enqueueCue(
      makeCue({ seq: 1, cueId: 'PLAYER_ELIMINATED_NIGHT', fallbackText: 'Someone was eliminated.' }),
    );
    await flushMicrotasks();
    expect(played.map((p) => p.url)).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/player_eliminated.mp3',
    ]);
    expect(spoken).toEqual([]);
  });
});

describe('WakeLockManager', () => {
  it('acquires wake lock, re-acquires on visibilitychange, and releases on disable', async () => {
    let released = false;
    const release = vi.fn(async () => {
      released = true;
    });
    const request = vi.fn(async () => {
      released = false;
      return {
        get released() {
          return released;
        },
        release,
        addEventListener: vi.fn(),
      };
    });
    const listeners = new Map<string, Set<() => void>>();
    let visibilityState: DocumentVisibilityState = 'visible';

    const manager = new WakeLockManager({
      getNavigator: () => ({ wakeLock: { request } }),
      getDocument: () => ({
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
      }),
    });

    await manager.enable();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('screen');

    // Simulating OS auto-releasing wake lock when tab goes hidden -> re-acquires on visible
    visibilityState = 'hidden';
    released = true;
    for (const fn of listeners.get('visibilitychange') ?? []) fn();
    expect(request).toHaveBeenCalledTimes(1);

    visibilityState = 'visible';
    for (const fn of listeners.get('visibilitychange') ?? []) fn();
    await flushMicrotasks();
    expect(request).toHaveBeenCalledTimes(2);

    await manager.disable();
    expect(release).toHaveBeenCalledTimes(1);
    expect(listeners.get('visibilitychange')?.size ?? 0).toBe(0);
  });

  it('gracefully no-ops when wakeLock API is missing or rejected', async () => {
    const unsupported = new WakeLockManager({
      getNavigator: () => ({}),
      getDocument: () => undefined,
    });
    await expect(unsupported.enable()).resolves.toBeUndefined();
    await expect(unsupported.disable()).resolves.toBeUndefined();

    const rejected = new WakeLockManager({
      getNavigator: () => ({
        wakeLock: {
          request: async () => {
            throw new Error('NotAllowedError');
          },
        },
      }),
      getDocument: () => undefined,
    });
    await expect(rejected.enable()).resolves.toBeUndefined();
    await expect(rejected.disable()).resolves.toBeUndefined();
  });
});

describe('AudioController night ambient bed', () => {
  it('enables night ambient only for Host, updates volume, ducks during cues, and stops for non-Host', async () => {
    const ambientCalls: Array<{ active: boolean; volume: number }> = [];
    const duckCalls: boolean[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async () => {}),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      setNightAmbient: (active, volume) => {
        ambientCalls.push({ active, volume });
      },
      setAmbientDucked: (ducked) => {
        duckCalls.push(ducked);
      },
    });

    // Non-Host cannot enable ambient (no redundant call when already non-Host)
    controller.setHostMode(false);
    controller.setNightAmbient(true);
    expect(ambientCalls).toEqual([]);

    // Host enables ambient and ducks around cue playback
    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.setNightAmbient(true);
    controller.setVolume(0.5);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL' }));
    await flushMicrotasks();

    expect(ambientCalls).toEqual([
      { active: true, volume: 0.85 },
      { active: true, volume: 0.5 },
    ]);
    expect(duckCalls).toEqual([true, false]);

    // Switching off Host stops ambient
    controller.setHostMode(false);
    expect(ambientCalls[ambientCalls.length - 1]).toEqual({ active: false, volume: 0.5 });
  });

  it('PERF-008: skips redundant cancelSpeech on repeated non-Host snapshots and cancels on Host demotion', () => {
    const { controller, getCancelled } = createFakeAudioDeps();

    // Repeated non-Host updates must not invoke cancelSpeech()
    controller.setHostMode(false);
    controller.setHostMode(false);
    controller.setHostMode(false);
    expect(getCancelled()).toBe(0);

    // Promoting to Host then demoting cancels speech once
    controller.setHostMode(true);
    expect(getCancelled()).toBe(0);
    controller.setHostMode(false);
    expect(getCancelled()).toBe(1);

    // Subsequent non-Host updates remain no-ops
    controller.setHostMode(false);
    expect(getCancelled()).toBe(1);

    // Explicit resetSeq() still cancels speech for room leave / cleanup
    controller.resetSeq();
    expect(getCancelled()).toBe(2);
  });

  it('plays funny speaker test clip only during testSpeakerAudio in FUNNY mode', async () => {
    const preloadUrl = vi.fn();
    const played: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl,
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    expect(preloadUrl.mock.calls.map((c) => c[0])).not.toContain('/audio/funny/speaker_test.mp3');

    // Classic mode speaker check uses soft chime
    await controller.testSpeakerAudio();
    expect(played).toEqual(['/audio/chime_soft.mp3']);

    // Switching to FUNNY mode in Host mode preloads all funny clips
    controller.setAudioMode('FUNNY');
    const funnyPreloadedUrls = preloadUrl.mock.calls.map((c) => c[0]);
    expect(funnyPreloadedUrls).toContain('/audio/funny/speaker_test.mp3');
    expect(funnyPreloadedUrls).toContain('/audio/funny/night_eliminated_outro.mp3');
    expect(funnyPreloadedUrls).toContain('/audio/funny/vote_eliminated.mp3');
    expect(funnyPreloadedUrls).toContain('/audio/funny/mafia_wins_outro.mp3');
    expect(funnyPreloadedUrls).toContain('/audio/funny/city_wins_outro.mp3');

    // testSpeakerAudio uses funny clip
    await controller.testSpeakerAudio();
    expect(played[played.length - 1]).toBe('/audio/funny/speaker_test.mp3');

    // unlockAudio and in-game cues keep normal clips (no funny speaker clip leaks)
    await controller.unlockAudio();
    controller.setChimeEnabled(true);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'CHIME_SOFT' }));
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'KILLERS_WAKE' }));
    await flushMicrotasks();
    await flushMicrotasks();

    expect(played).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/funny/speaker_test.mp3',
      '/audio/chime_soft.mp3',
      '/audio/chime_soft.mp3',
      '/audio/chime_soft.mp3',
      '/audio/killers_wake.mp3',
    ]);
  });

  it('in FUNNY mode speaks "<name> died." and plays night_eliminated_outro.mp3 instead of player_eliminated.mp3', async () => {
    const events: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        events.push(`clip:${url}`);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((text: string, _volume: number, onEnd: () => void) => {
        events.push(`tts:${text}`);
        onEnd();
      }),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(true);
    controller.setAudioMode('FUNNY');

    controller.enqueueCue(
      makeCue({
        seq: 1,
        cueId: 'PLAYER_ELIMINATED_NIGHT',
        playerName: 'Neha',
        fallbackText: 'Last night, Neha was eliminated.',
      }),
    );
    await flushMicrotasks();
    await flushMicrotasks();

    expect(events).toEqual([
      'clip:/audio/chime_soft.mp3',
      'tts:Neha died.',
      'clip:/audio/funny/night_eliminated_outro.mp3',
    ]);
  });

  it('plays Host-only procedural stingers once per eventKey and honors unlock/chime guards', async () => {
    const playStinger = vi.fn();
    const controller = new AudioController({
      playClip: vi.fn(async () => {}),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      playStinger,
    });

    // Non-host or locked never plays
    expect(controller.playStinger('VOTE_OPEN', 'MK7P4:VOTING:1')).toBe(false);
    controller.setHostMode(true);
    expect(controller.playStinger('VOTE_OPEN', 'MK7P4:VOTING:1')).toBe(false);
    expect(playStinger).not.toHaveBeenCalled();

    // Unlock audio -> plays once per eventKey
    await controller.unlockAudio();
    controller.setVolume(0.6);
    expect(controller.playStinger('VOTE_OPEN', 'MK7P4:VOTING:1')).toBe(true);
    expect(controller.playStinger('VOTE_OPEN', 'MK7P4:VOTING:1')).toBe(false);
    expect(playStinger).toHaveBeenCalledTimes(1);
    expect(playStinger).toHaveBeenCalledWith('VOTE_OPEN', 0.6);

    // New eventKey plays again
    expect(controller.playStinger('KILLER_CAUGHT', 'MK7P4:VOTE_RESOLUTION:2')).toBe(true);
    expect(playStinger).toHaveBeenCalledTimes(2);

    // Muted chimes blocks stinger
    controller.setChimeEnabled(false);
    expect(controller.playStinger('VOTE_TIE', 'MK7P4:VOTE_TIE_DEFENSE:3')).toBe(false);
    expect(playStinger).toHaveBeenCalledTimes(2);

    // resetSeq allows replaying key for a new room/match
    controller.setChimeEnabled(true);
    controller.resetSeq();
    expect(controller.playStinger('KILLER_CAUGHT', 'MK7P4:VOTE_RESOLUTION:2')).toBe(true);
    expect(playStinger).toHaveBeenCalledTimes(3);
  });

  it('in FUNNY mode speaks "<name> voted out." then plays vote_eliminated.mp3 for VOTE_ELIMINATED while keeping stingers for KILLER_CAUGHT and CLASSIC mode', async () => {
    const events: string[] = [];
    const playClip = vi.fn(async (url: string) => {
      events.push(`clip:${url}`);
    });
    const speak = vi.fn((text: string, _v: number, onEnd: () => void) => {
      events.push(`tts:${text}`);
      onEnd();
    });
    const playStinger = vi.fn();
    const controller = new AudioController({
      playClip,
      preloadUrl: vi.fn(),
      speak,
      cancelSpeech: vi.fn(),
      playStinger,
    });

    controller.setHostMode(true);
    await controller.unlockAudio();
    playClip.mockClear();
    events.length = 0;

    // CLASSIC mode uses synthesized stinger
    controller.setAudioMode('CLASSIC');
    expect(controller.playStinger('VOTE_ELIMINATED', 'MK7P4:VOTE_RESOLUTION:1', 'Neha')).toBe(true);
    expect(playStinger).toHaveBeenCalledTimes(1);
    expect(playStinger).toHaveBeenCalledWith('VOTE_ELIMINATED', 0.85);
    expect(playClip).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();

    // FUNNY mode speaks "<name> voted out." then plays vote_eliminated.mp3 for VOTE_ELIMINATED
    controller.setAudioMode('FUNNY');
    controller.setVolume(0.7);
    expect(controller.playStinger('VOTE_ELIMINATED', 'MK7P4:VOTE_RESOLUTION:2', 'Neha')).toBe(true);
    await flushMicrotasks();
    expect(events).toEqual([
      'tts:Neha voted out.',
      'clip:/audio/funny/vote_eliminated.mp3',
    ]);
    expect(playClip).toHaveBeenCalledTimes(1);
    expect(playClip).toHaveBeenCalledWith('/audio/funny/vote_eliminated.mp3', 0.7);
    expect(playStinger).toHaveBeenCalledTimes(1);

    // FUNNY mode still uses synthesized stinger for KILLER_CAUGHT
    expect(controller.playStinger('KILLER_CAUGHT', 'MK7P4:VOTE_RESOLUTION:3', 'Neha')).toBe(true);
    expect(playStinger).toHaveBeenCalledTimes(2);
    expect(playStinger).toHaveBeenCalledWith('KILLER_CAUGHT', 0.7);
  });

  it('in FUNNY mode plays mafia_wins_outro.mp3 after mafia_wins.mp3 while CLASSIC mode only plays mafia_wins.mp3', async () => {
    const played: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(true);

    controller.setAudioMode('CLASSIC');
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'MAFIA_WINS', fallbackText: 'The Mafia wins!' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played).toEqual(['/audio/chime_soft.mp3', '/audio/mafia_wins.mp3']);

    played.length = 0;
    controller.setAudioMode('FUNNY');
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'MAFIA_WINS', fallbackText: 'The Mafia wins!' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/mafia_wins.mp3',
      '/audio/funny/mafia_wins_outro.mp3',
    ]);
  });

  it('in FUNNY mode plays city_wins_outro.mp3 after city_wins.mp3 while CLASSIC mode only plays city_wins.mp3', async () => {
    const played: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(true);

    controller.setAudioMode('CLASSIC');
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'CITY_WINS', fallbackText: 'The City wins!' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played).toEqual(['/audio/chime_soft.mp3', '/audio/city_wins.mp3']);

    played.length = 0;
    controller.setAudioMode('FUNNY');
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'CITY_WINS', fallbackText: 'The City wins!' }));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(played).toEqual([
      '/audio/chime_soft.mp3',
      '/audio/city_wins.mp3',
      '/audio/funny/city_wins_outro.mp3',
    ]);
  });
});

describe('awaitMediaElementPlayback AbortSignal cancellation', () => {
  it('resolves immediately when signal aborts and cleans up listeners', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const el = {
      addEventListener: (type: string, fn: () => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn);
      },
    };
    const ac = new AbortController();
    let done = false;
    const p = awaitMediaElementPlayback(el, 10_000, ac.signal).then(() => {
      done = true;
    });
    await flushMicrotasks();
    expect(done).toBe(false);

    ac.abort();
    await p;
    expect(done).toBe(true);
    expect(listeners.get('ended')?.size ?? 0).toBe(0);
    expect(listeners.get('error')?.size ?? 0).toBe(0);
  });

  it('returns immediately if signal is already aborted', async () => {
    const addEventListener = vi.fn();
    const el = { addEventListener, removeEventListener: vi.fn() };
    const ac = new AbortController();
    ac.abort();
    await awaitMediaElementPlayback(el, 10_000, ac.signal);
    expect(addEventListener).not.toHaveBeenCalled();
  });
});

describe('AudioController cancellable & phase-aware lifecycle', () => {
  it('clearQueue stops active playback, cancels queued cues, and aborts in-flight TTS immediately', async () => {
    let resolveClip: (() => void) | null = null;
    const played: string[] = [];
    const stopActivePlayback = vi.fn(() => {
      resolveClip?.();
      resolveClip = null;
    });
    const cancelSpeech = vi.fn();
    const duckCalls: boolean[] = [];

    const controller = new AudioController({
      playClip: vi.fn(
        (url: string) =>
          new Promise<void>((resolve) => {
            played.push(url);
            resolveClip = resolve;
          }),
      ),
      preloadUrl: vi.fn(),
      speak: vi.fn(), // intentionally hangs until cancelled
      cancelSpeech,
      stopActivePlayback,
      setAmbientDucked: (ducked) => duckCalls.push(ducked),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(true);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE', phaseVersion: 2 }));
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'KILLERS_SLEEP', phaseVersion: 2 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/chime_soft.mp3']);

    // Cancel while pre-chime is in flight: main clip and queued cue must never play
    controller.clearQueue();
    await flushMicrotasks();
    expect(stopActivePlayback).toHaveBeenCalledTimes(1);
    expect(cancelSpeech).toHaveBeenCalledTimes(1);
    expect(played).toEqual(['/audio/chime_soft.mp3']);
    expect(duckCalls[duckCalls.length - 1]).toBe(false);
  });

  it('aborts in-flight TTS on phase advance (no audio leakage into next phase)', async () => {
    const played: string[] = [];
    const spoken: string[] = [];
    const cancelSpeech = vi.fn();
    const stopActivePlayback = vi.fn();

    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((text: string) => {
        spoken.push(text);
        // Never calls onEnd; simulates TTS speaking across phase boundary
      }),
      cancelSpeech,
      stopActivePlayback,
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.syncPhase('DAY_ANNOUNCEMENT', 10, false);
    controller.enqueueCue(
      makeCue({
        seq: 1,
        cueId: 'PLAYER_ELIMINATED_NIGHT',
        playerName: 'Neha',
        fallbackText: 'Last night, Neha was eliminated.',
        phaseVersion: 10,
      }),
    );
    await flushMicrotasks();
    expect(spoken).toEqual(['Last night, Neha was eliminated.']);

    // Host force-advances to DISCUSSION (phaseVersion 11) during TTS
    controller.syncPhase('DISCUSSION', 11, false);
    await flushMicrotasks();
    expect(stopActivePlayback).toHaveBeenCalledTimes(1);
    expect(cancelSpeech).toHaveBeenCalledTimes(1);

    // Queue for phase 11 plays cleanly right after cancellation (not stuck behind hung TTS)
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'DAWN_WAKE', phaseVersion: 11 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/player_eliminated.mp3', '/audio/dawn_wake.mp3']);
  });

  it('filters stale cues from previous phaseVersions and ignores out-of-order syncPhase', async () => {
    const played: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.syncPhase('DISCUSSION', 5, false);

    // Out-of-order older syncPhase is ignored
    controller.syncPhase('KILLER_PHASE', 3, false);

    // Stale cue from phaseVersion 4 is rejected
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE', phaseVersion: 4 }));
    await flushMicrotasks();
    expect(played).toEqual([]);

    // Current phaseVersion 5 cue plays
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'DAWN_WAKE', phaseVersion: 5 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/dawn_wake.mp3']);
  });

  it('does not interrupt active playback on ordinary same-phase snapshots', async () => {
    const stopActivePlayback = vi.fn();
    const deferred: { resolve: (() => void) | null } = { resolve: null };
    const controller = new AudioController({
      playClip: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            deferred.resolve = resolve;
          }),
      ),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      stopActivePlayback,
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.syncPhase('NIGHT_START', 4, false);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'NIGHT_FALL', phaseVersion: 4 }));
    await flushMicrotasks();

    // Ordinary snapshot with same phase/version/unpaused must not interrupt
    controller.syncPhase('NIGHT_START', 4, false);
    controller.syncPhase('NIGHT_START', 4, false);
    expect(stopActivePlayback).not.toHaveBeenCalled();

    deferred.resolve?.();
    await flushMicrotasks();
  });

  it('preserves a newer-phase cue that arrives right before its phase snapshot', async () => {
    let resolveOld: (() => void) | null = null;
    const played: string[] = [];
    const stopActivePlayback = vi.fn(() => {
      resolveOld?.();
      resolveOld = null;
    });

    const controller = new AudioController({
      playClip: vi.fn((url: string) => {
        played.push(url);
        if (url === '/audio/killers_wake.mp3') {
          return new Promise<void>((resolve) => {
            resolveOld = resolve;
          });
        }
        return Promise.resolve();
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      stopActivePlayback,
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.syncPhase('KILLER_PHASE', 6, false);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE', phaseVersion: 6 }));
    await flushMicrotasks();

    // Cue for phase 7 arrives just before snapshot for phase 7
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'KILLERS_SLEEP', phaseVersion: 7 }));
    controller.syncPhase('NIGHT_SLEEP', 7, false);
    await flushMicrotasks();
    await flushMicrotasks();

    expect(stopActivePlayback).toHaveBeenCalledTimes(1);
    expect(played).toEqual(['/audio/killers_wake.mp3', '/audio/killers_sleep.mp3']);
  });

  it('stops playback on pause, rejects cues while paused, and cleans up on restart/GAME_OVER/leave', async () => {
    const stopActivePlayback = vi.fn();
    const played: string[] = [];
    const deferred: { resolve: (() => void) | null } = { resolve: null };

    const controller = new AudioController({
      playClip: vi.fn((url: string) => {
        played.push(url);
        return new Promise<void>((resolve) => {
          deferred.resolve = resolve;
        });
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      stopActivePlayback,
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);
    controller.syncPhase('DOCTOR_PHASE', 8, false);
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'DOCTOR_WAKE', phaseVersion: 8 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/doctor_wake.mp3']);

    // Host pauses during sound
    controller.syncPhase('DOCTOR_PHASE', 8, true);
    expect(stopActivePlayback).toHaveBeenCalledTimes(1);
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'DOCTOR_SLEEP', phaseVersion: 8 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/doctor_wake.mp3']);

    // Resume and enter GAME_OVER, then restart to LOBBY, then leave (null)
    controller.syncPhase('DOCTOR_PHASE', 8, false);
    controller.syncPhase('GAME_OVER', 9, false);
    expect(stopActivePlayback).toHaveBeenCalledTimes(2);
    controller.syncPhase('LOBBY', 10, false);
    expect(stopActivePlayback).toHaveBeenCalledTimes(3);
    controller.syncPhase(null, 0, false);
    expect(stopActivePlayback).toHaveBeenCalledTimes(4);
    deferred.resolve?.();
  });

  it('forwards live volume/mute changes to active playback via updateActiveVolume', () => {
    const updateActiveVolume = vi.fn();
    const controller = new AudioController({
      playClip: vi.fn(async () => {}),
      preloadUrl: vi.fn(),
      speak: vi.fn(),
      cancelSpeech: vi.fn(),
      updateActiveVolume,
    });

    controller.setVolume(0.3);
    controller.setVolume(0);
    controller.setVolume(2);
    expect(updateActiveVolume.mock.calls).toEqual([[0.3], [0], [1]]);
  });

  it('switches from Room A phaseVersion 10 to Room B phaseVersion 1 and rejects old-room cues', async () => {
    const played: string[] = [];
    const stopActivePlayback = vi.fn();
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
      stopActivePlayback,
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);

    // Room A at phaseVersion 10
    controller.syncPhase('VOTING', 10, false, 'ROOMA');
    controller.enqueueCue(makeCue({ seq: 5, cueId: 'NIGHT_FALL', phaseVersion: 10 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/night_fall.mp3']);

    // Switch immediately to Room B at phaseVersion 1
    controller.syncPhase('LOBBY', 1, false, 'ROOMB');
    expect(stopActivePlayback).toHaveBeenCalledTimes(1);

    // Room B cue with lower seq (1) and phaseVersion (1) MUST be accepted
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'DAWN_WAKE', phaseVersion: 1 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/night_fall.mp3', '/audio/dawn_wake.mp3']);

    // Advance Room B to phaseVersion 2, then verify stale cue from phaseVersion 1 is rejected
    controller.syncPhase('ROLE_REVEAL', 2, false, 'ROOMB');
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'KILLERS_WAKE', phaseVersion: 1 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/night_fall.mp3', '/audio/dawn_wake.mp3']);
  });

  it('handles reconnect during phase transition by rejecting delayed old cues and playing current cue', async () => {
    const played: string[] = [];
    const controller = new AudioController({
      playClip: vi.fn(async (url: string) => {
        played.push(url);
      }),
      preloadUrl: vi.fn(),
      speak: vi.fn((_t, _v, onEnd) => onEnd()),
      cancelSpeech: vi.fn(),
    });

    controller.setHostMode(true);
    controller.setChimeEnabled(false);

    // Before disconnect: phaseVersion 5
    controller.syncPhase('KILLER_PHASE', 5, false, 'RECON');
    // Reconnect snapshot jumps to phaseVersion 6
    controller.syncPhase('DOCTOR_PHASE', 6, false, 'RECON');

    // Delayed cue from phaseVersion 5 arrives after reconnect
    controller.enqueueCue(makeCue({ seq: 1, cueId: 'KILLERS_WAKE', phaseVersion: 5 }));
    await flushMicrotasks();
    expect(played).toEqual([]);

    // Valid cue for phaseVersion 6 plays cleanly
    controller.enqueueCue(makeCue({ seq: 2, cueId: 'DOCTOR_WAKE', phaseVersion: 6 }));
    await flushMicrotasks();
    expect(played).toEqual(['/audio/doctor_wake.mp3']);
  });
});

describe('createBrowserAudioDeps cancellation, cleanup, and stinger fallback', () => {
  const origWindow = globalThis.window;
  const origAudio = globalThis.Audio;
  const origFetch = globalThis.fetch;

  function installBrowserMocks(opts: {
    ctxState?: AudioContextState | 'interrupted';
    resumeImpl?: () => Promise<void>;
    decodeImpl?: () => Promise<AudioBuffer>;
    audioPlayImpl?: () => Promise<void>;
  }) {
    let ctxCreated = 0;
    const sources: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; onended: (() => void) | null }> = [];
    const oscillators: Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; onended: (() => void) | null; frequency: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> }; type: OscillatorType }> = [];
    const gains: Array<{ disconnect: ReturnType<typeof vi.fn>; gain: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn>; setTargetAtTime: ReturnType<typeof vi.fn> } }> = [];
    const audioElements: Array<{ src: string; volume: number; currentTime: number; preload: string; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn>; removeEventListener: ReturnType<typeof vi.fn> }> = [];

    const mockCtx = {
      state: opts.ctxState ?? 'running',
      currentTime: 0,
      sampleRate: 44100,
      destination: {},
      resume: vi.fn(opts.resumeImpl ?? (async () => { mockCtx.state = 'running'; })),
      close: vi.fn(async () => { mockCtx.state = 'closed'; }),
      decodeAudioData: vi.fn(opts.decodeImpl ?? (async () => ({ duration: 1 } as AudioBuffer))),
      createBufferSource: vi.fn(() => {
        const src = {
          buffer: null as AudioBuffer | null,
          loop: false,
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        sources.push(src);
        return src;
      }),
      createOscillator: vi.fn(() => {
        const osc = {
          type: 'sine' as OscillatorType,
          onended: null as (() => void) | null,
          frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(osc);
        return osc;
      }),
      createGain: vi.fn(() => {
        const gain = {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        gains.push(gain);
        return gain;
      }),
    };

    class FakeAudioContext {
      constructor() {
        ctxCreated += 1;
        return mockCtx;
      }
    }

    class FakeAudio {
      src: string;
      volume = 1;
      currentTime = 0;
      preload = 'auto';
      play = vi.fn(opts.audioPlayImpl ?? (async () => {}));
      pause = vi.fn();
      load = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      constructor(url: string) {
        this.src = url;
        audioElements.push(this);
      }
    }

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        AudioContext: FakeAudioContext,
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
      },
    });
    Object.defineProperty(globalThis, 'Audio', { configurable: true, value: FakeAudio });
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })),
    });

    return { mockCtx, getCtxCreated: () => ctxCreated, sources, oscillators, gains, audioElements };
  }

  afterEach(() => {
    vi.useRealTimers();
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    if (origAudio === undefined) delete (globalThis as { Audio?: unknown }).Audio;
    else Object.defineProperty(globalThis, 'Audio', { configurable: true, value: origAudio });
    if (origFetch === undefined) delete (globalThis as { fetch?: unknown }).fetch;
    else Object.defineProperty(globalThis, 'fetch', { configurable: true, value: origFetch });
  });

  it('cancels playClip while ctx.resume() is pending so AudioBufferSourceNode never starts', async () => {
    const resumeDeferred: { resolve: (() => void) | null } = { resolve: null };
    const env = installBrowserMocks({
      ctxState: 'suspended',
      resumeImpl: () =>
        new Promise<void>((resolve) => {
          resumeDeferred.resolve = () => {
            env.mockCtx.state = 'running';
            resolve();
          };
        }),
    });

    const deps = createBrowserAudioDeps();
    const playPromise = deps.playClip('/audio/night_fall.mp3', 0.8);
    await flushMicrotasks();

    deps.stopActivePlayback?.();
    resumeDeferred.resolve?.();
    await playPromise;

    expect(env.sources).toHaveLength(0);
    expect(env.audioElements).toHaveLength(0);
  });

  it('cancels playClip while getDecodedBuffer() is pending so AudioBufferSourceNode never starts', async () => {
    const decodeDeferred: { resolve: ((b: AudioBuffer) => void) | null } = { resolve: null };
    const env = installBrowserMocks({
      ctxState: 'running',
      decodeImpl: () =>
        new Promise<AudioBuffer>((resolve) => {
          decodeDeferred.resolve = resolve;
        }),
    });

    const deps = createBrowserAudioDeps();
    const playPromise = deps.playClip('/audio/killers_wake.mp3', 0.8);
    await flushMicrotasks();

    deps.stopActivePlayback?.();
    decodeDeferred.resolve?.({ duration: 2 } as AudioBuffer);
    await playPromise;

    expect(env.sources).toHaveLength(0);
    expect(env.audioElements).toHaveLength(0);
  });

  it('pauses and resets HTMLAudioElement if stopActivePlayback() fires while el.play() is pending', async () => {
    const playDeferred: { resolve: (() => void) | null } = { resolve: null };
    const env = installBrowserMocks({
      ctxState: 'suspended',
      resumeImpl: async () => {
        throw new Error('resume blocked');
      },
      audioPlayImpl: () =>
        new Promise<void>((resolve) => {
          playDeferred.resolve = resolve;
        }),
    });

    const deps = createBrowserAudioDeps();
    const playPromise = deps.playClip('/audio/dawn_wake.mp3', 0.7);
    await flushMicrotasks();
    expect(env.audioElements).toHaveLength(1);
    const el = env.audioElements[0]!;
    el.currentTime = 1.5;

    deps.stopActivePlayback?.();
    playDeferred.resolve?.();
    await playPromise;

    expect(el.pause).toHaveBeenCalled();
    expect(el.currentTime).toBe(0);
    expect(env.oscillators).toHaveLength(0);
  });

  it('stops and disconnects both oscillator and GainNode for active stingers idempotently', async () => {
    const env = installBrowserMocks({ ctxState: 'running' });
    const deps = createBrowserAudioDeps();
    await deps.unlockContext?.();

    deps.playStinger?.('VOTE_OPEN', 0.6);
    expect(env.oscillators).toHaveLength(2);
    expect(env.gains).toHaveLength(2);

    // Early cancellation stops and disconnects both osc and gain
    deps.stopActivePlayback?.();
    for (const osc of env.oscillators) {
      expect(osc.stop).toHaveBeenCalledTimes(2); // scheduled stop + immediate stop
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const gain of env.gains) {
      expect(gain.disconnect).toHaveBeenCalledTimes(1);
    }

    // Calling stopActivePlayback again is idempotent (no duplicate disconnects)
    deps.stopActivePlayback?.();
    for (const osc of env.oscillators) {
      expect(osc.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const gain of env.gains) {
      expect(gain.disconnect).toHaveBeenCalledTimes(1);
    }

    // Normal onended completion also cleans up both osc and gain
    deps.playStinger?.('VOTE_NONE', 0.5);
    const osc = env.oscillators[2]!;
    const gain = env.gains[2]!;
    osc.onended?.();
    osc.onended?.(); // idempotent
    expect(osc.disconnect).toHaveBeenCalledTimes(1);
    expect(gain.disconnect).toHaveBeenCalledTimes(1);
  });

  it('falls back to HTMLAudioElement CHIME_SOFT when AudioContext is suspended without creating a new AudioContext', async () => {
    const env = installBrowserMocks({ ctxState: 'suspended' });
    const deps = createBrowserAudioDeps();

    // Suspended/no unlocked context -> HTMLAudioElement fallback, zero AudioContexts created
    deps.playStinger?.('VOTE_TIE', 0.8);
    expect(env.getCtxCreated()).toBe(0);
    expect(env.audioElements).toHaveLength(1);
    expect(env.audioElements[0]!.src).toBe('/audio/chime_soft.mp3');
    expect(env.audioElements[0]!.play).toHaveBeenCalledTimes(1);
    expect(env.oscillators).toHaveLength(0);

    // Once context is running, procedural stinger plays without HTMLAudioElement fallback
    env.mockCtx.state = 'running';
    await deps.unlockContext?.();
    deps.playStinger?.('VOTE_OPEN', 0.7);
    expect(env.getCtxCreated()).toBe(1);
    expect(env.oscillators).toHaveLength(2);
    expect(env.audioElements).toHaveLength(1);
  });

  it('cancels CHIME_SOFT stinger fallback after el.play() has resolved while clip is still playing', async () => {
    const env = installBrowserMocks({ ctxState: 'suspended' });
    const deps = createBrowserAudioDeps();

    deps.playStinger?.('VOTE_TIE', 0.8);
    await flushMicrotasks();

    expect(env.audioElements).toHaveLength(1);
    const el = env.audioElements[0]!;
    expect(el.play).toHaveBeenCalledTimes(1);
    el.currentTime = 0.6;

    // Phase change / room switch fires after play() resolved but before 'ended'
    deps.stopActivePlayback?.();
    await flushMicrotasks();

    expect(el.pause).toHaveBeenCalledTimes(1);
    expect(el.currentTime).toBe(0);
  });
});
