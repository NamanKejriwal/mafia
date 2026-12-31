import { describe, expect, it, vi } from 'vitest';
import { AUDIO_CLIP_MAP, type AudioCueId } from '@mafia/shared';
import {
  AudioCueDispatcher,
  type HostSocketEmitter,
} from '../../packages/server/src/services/audioCueDispatcher.js';
import { getAudioCueFallbackText } from '../../packages/server/src/engine/gameEngine.js';
import { makeLobbyRoom } from '../fixtures/roomFixtures.js';

describe('AudioCueDispatcher', () => {
  it('createCue increments seq monotonically, saves lastAudioCue, and covers all 14 AudioCueIds', () => {
    const room = makeLobbyRoom(4);
    let now = 1_700_000_000_000;
    const dispatcher = new AudioCueDispatcher(() => now);
    const cueIds = Object.keys(AUDIO_CLIP_MAP) as AudioCueId[];
    expect(cueIds).toHaveLength(14);

    cueIds.forEach((cueId, index) => {
      now += 100;
      const cue =
        cueId === 'PLAYER_ELIMINATED_NIGHT'
          ? dispatcher.createCue(room, cueId, 'Priya')
          : dispatcher.createCue(room, cueId);

      expect(cue.seq).toBe(index + 1);
      expect(room.lastAudioSeq).toBe(index + 1);
      expect(room.lastAudioCue).toEqual(cue);
      expect(cue.cueId).toBe(cueId);
      expect(cue.phaseVersion).toBe(room.phaseVersion);
      expect(cue.timestamp).toBe(now);
      expect(cue.fallbackText.length).toBeGreaterThan(0);

      if (cueId === 'PLAYER_ELIMINATED_NIGHT') {
        expect(cue.playerName).toBe('Priya');
        expect(cue.fallbackText).toBe(getAudioCueFallbackText(cueId, 'Priya'));
      } else {
        expect('playerName' in cue).toBe(false);
        expect(cue.fallbackText).toBe(getAudioCueFallbackText(cueId));
      }
    });

    // Dynamic cue without playerName still works cleanly
    const unnamed = dispatcher.createCue(room, 'PLAYER_ELIMINATED_NIGHT');
    expect(unnamed.fallbackText).toBe(getAudioCueFallbackText('PLAYER_ELIMINATED_NIGHT'));
    expect('playerName' in unnamed).toBe(false);
  });

  it('emitCueToHost emits audio:cue strictly to the connected Host activeSocketId', () => {
    const room = makeLobbyRoom(4);
    const dispatcher = new AudioCueDispatcher(() => 1_700_000_000_500);
    const cue = dispatcher.createCue(room, 'NIGHT_FALL');

    const emitted: Array<{ target: string; event: string; payload: unknown }> = [];
    const io: HostSocketEmitter = {
      to(target: string) {
        return {
          emit(event: 'audio:cue', payload: unknown) {
            emitted.push({ target, event, payload });
          },
        };
      },
    };

    const sent = dispatcher.emitCueToHost(io, room, cue);
    expect(sent).toBe(true);
    expect(emitted).toEqual([{ target: 'socket-1', event: 'audio:cue', payload: cue }]);
  });

  it('emitCueToHost skips safely when Host is disconnected or missing', () => {
    const room = makeLobbyRoom(4);
    const hostId = room.playerOrder[0]!;
    const host = room.players[hostId]!;
    const dispatcher = new AudioCueDispatcher();
    const cue = dispatcher.createCue(room, 'DAWN_WAKE');

    const toSpy = vi.fn(() => ({ emit: vi.fn() }));
    const io: HostSocketEmitter = { to: toSpy };

    // Disconnected Host with null socket
    host.isConnected = false;
    host.activeSocketId = null;
    expect(dispatcher.emitCueToHost(io, room, cue)).toBe(false);
    expect(toSpy).not.toHaveBeenCalled();

    // Missing Host flag
    host.isHost = false;
    host.isConnected = true;
    host.activeSocketId = 'socket-1';
    expect(dispatcher.emitCueToHost(io, room, cue)).toBe(false);
    expect(toSpy).not.toHaveBeenCalled();
  });

  it('emitCuesToHost emits each cue sequentially to the Host only', () => {
    const room = makeLobbyRoom(4);
    const dispatcher = new AudioCueDispatcher();
    const c1 = dispatcher.createCue(room, 'KILLERS_SLEEP');
    const c2 = dispatcher.createCue(room, 'DOCTOR_WAKE');

    const emitSpy = vi.fn();
    const toSpy = vi.fn(() => ({ emit: emitSpy }));
    dispatcher.emitCuesToHost({ to: toSpy }, room, [c1, c2]);

    expect(toSpy).toHaveBeenCalledTimes(2);
    expect(toSpy).toHaveBeenNthCalledWith(1, 'socket-1');
    expect(toSpy).toHaveBeenNthCalledWith(2, 'socket-1');
    expect(emitSpy).toHaveBeenNthCalledWith(1, 'audio:cue', c1);
    expect(emitSpy).toHaveBeenNthCalledWith(2, 'audio:cue', c2);
  });
});
