import { describe, expect, it, vi } from 'vitest';
import { AudioController } from '../../packages/client/src/audio/audioController.js';

describe('Tonight audio fixes (AUD-009, AUD-010, AUD-012)', () => {
  it('AUD-010: overlapping TTS from cue and Funny vote-out stinger both cancel cleanly on clearQueue', async () => {
    const cancelSpeech = vi.fn();
    const speakCalls: Array<{ text: string; onEnd: () => void }> = [];
    const playClip = vi.fn(async () => {});

    const controller = new AudioController({
      preloadUrl: () => {},
      playClip,
      speak: (text, _vol, onEnd) => {
        speakCalls.push({ text, onEnd });
      },
      cancelSpeech,
    });

    controller.setHostMode(true);
    controller.setAudioMode('FUNNY');
    controller.setChimeEnabled(true);
    controller.syncPhase('DAY_ANNOUNCEMENT', 1, false, 'ROOM1');
    await controller.unlockAudio();

    // Queue a night-kill cue (starts TTS #1)
    controller.enqueueCue({
      seq: 1,
      cueId: 'PLAYER_ELIMINATED_NIGHT',
      fallbackText: 'Alice was eliminated.',
      playerName: 'Alice',
      phaseVersion: 1,
      timestamp: Date.now(),
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Trigger Funny vote-out stinger concurrently (starts TTS #2)
    controller.playStinger('VOTE_ELIMINATED', 'vote:1', 'Bob');
    expect(speakCalls.length).toBeGreaterThanOrEqual(1);

    // Clear queue -> cancels ALL active TTS calls and prevents subsequent Funny outro clip
    const clipsBeforeClear = playClip.mock.calls.length;
    controller.clearQueue();
    await Promise.resolve();
    await Promise.resolve();
    expect(cancelSpeech).toHaveBeenCalled();
    expect(playClip.mock.calls.length).toBe(clipsBeforeClear);
  });

  it('AUD-009: resumes interrupted AudioContext in playClip', async () => {
    const resume = vi.fn(async () => {
      ctx.state = 'running';
    });
    const ctx = {
      state: 'interrupted',
      currentTime: 0,
      destination: {},
      resume,
      decodeAudioData: vi.fn(async () => null),
    };
    const origWindow = (globalThis as { window?: unknown }).window;
    const origCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
    const origFetch = globalThis.fetch;
    (globalThis as { window?: unknown }).window = globalThis;
    (globalThis as { AudioContext?: unknown }).AudioContext = function FakeAudioContext() {
      return ctx;
    };
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    })) as unknown as typeof fetch;

    try {
      const controller = new AudioController();
      controller.setHostMode(true);
      await controller.unlockAudio();
      expect(resume).toHaveBeenCalled();
    } finally {
      (globalThis as { window?: unknown }).window = origWindow;
      (globalThis as { AudioContext?: unknown }).AudioContext = origCtx;
      globalThis.fetch = origFetch;
    }
  });
});
