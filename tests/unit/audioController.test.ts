import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioCueDTO } from '@mafia/shared';
import {
  AudioController,
  awaitMediaElementPlayback,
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
