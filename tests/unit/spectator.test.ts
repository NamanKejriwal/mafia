import { describe, expect, it } from 'vitest';
import { getElimination, spectatorPhase } from '../../packages/client/src/screens/spectator.js';
import { projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { DEFAULT_FIXTURE_NOW, makeNightRoom, makePlayerId } from '../fixtures/roomFixtures.js';

function eliminatedPlayer(role: 'KILLER' | 'VILLAGER', cause: 'DAY' | 'NIGHT') {
  const room = makeNightRoom([role, 'KILLER', 'DOCTOR', 'VILLAGER'], 'KILLER_PHASE', {
    deadIndices: [0],
  });
  const id = makePlayerId(1);
  room.players[id]!.eliminatedAtPhase = cause;
  room.roundNumber = 3;
  room.publicHistory = [
    { kind: cause === 'DAY' ? 'DAY_VOTE' : 'NIGHT_OUTCOME', number: 1,
      eliminatedPlayerId: id, eliminatedPlayerName: 'Player1' },
    { kind: 'DAY_VOTE', number: 2, eliminatedPlayerId: makePlayerId(4), eliminatedPlayerName: 'Player4' },
  ];
  return projectRoomForPlayer(room, id, DEFAULT_FIXTURE_NOW);
}

describe('Personal spectator screens', () => {
  it('restores the original elimination cause and round from later snapshots', () => {
    expect(getElimination(eliminatedPlayer('VILLAGER', 'NIGHT'))).toEqual({ kind: 'candle', round: 1 });
    expect(getElimination(eliminatedPlayer('VILLAGER', 'DAY'))).toEqual({ kind: 'ballot', round: 1 });
    expect(getElimination(eliminatedPlayer('KILLER', 'DAY'))).toEqual({ kind: 'caught', round: 1 });
  });

  it('uses the same Masked view even with stale Classic reveal data', () => {
    for (const role of ['KILLER', 'VILLAGER'] as const) {
      const snap = eliminatedPlayer(role, 'DAY');
      snap.config.gameMode = 'MASKED';
      expect(getElimination(snap)).toEqual({ kind: 'masked', round: 1 });
    }
  });

  it('never replaces game over, a new lobby or a living player screen', () => {
    const snap = eliminatedPlayer('KILLER', 'DAY');
    expect(getElimination({ ...snap, phase: 'GAME_OVER' })).toBeNull();
    expect(getElimination({ ...snap, phase: 'LOBBY' })).toBeNull();
    expect(getElimination({ ...snap, me: { ...snap.me, isAlive: true } })).toBeNull();
  });

  it('hides which role is acting at night', () => {
    for (const phase of ['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE'] as const) {
      expect(spectatorPhase(phase)).toBe('Night');
    }
    expect(spectatorPhase('VOTING')).toBe('Voting');
  });
});
