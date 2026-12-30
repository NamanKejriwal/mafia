import { describe, expect, it } from 'vitest';
import type { ClientGameSnapshot, KillerGridDTO } from '@mafia/shared';
import {
  deriveAppShellState,
  isActiveMatchPhase,
  isNightPhase,
  type AppShellStateInput,
} from '../../packages/client/src/appShellState.js';
import { getElimination } from '../../packages/client/src/screens/spectator.js';
import { projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { DEFAULT_FIXTURE_NOW, makeNightRoom, makePlayerId } from '../fixtures/roomFixtures.js';

function makeInput(
  snapshot: ClientGameSnapshot | null,
  overrides: Partial<AppShellStateInput> = {},
) {
  return {
    snapshot,
    killerGrid: null,
    elimination: snapshot ? getElimination(snapshot) : null,
    superseded: false,
    sessionExpired: false,
    hostMenuOpen: false,
    audioBlocked: false,
    actionError: null,
    ...overrides,
  };
}

function makeSnapshotForPlayer(
  playerIndex: number,
  phase: ClientGameSnapshot['phase'],
  options?: { deadIndices?: number[]; isPaused?: boolean; isHost?: boolean },
): ClientGameSnapshot {
  const room = makeNightRoom(
    ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'],
    'KILLER_PHASE',
    options?.deadIndices ? { deadIndices: options.deadIndices } : {},
  );
  room.phase = phase;
  room.isPaused = options?.isPaused ?? false;
  const playerId = makePlayerId(playerIndex);
  if (options?.isHost !== undefined) {
    for (const id of Object.keys(room.players)) {
      room.players[id]!.isHost = id === playerId && options.isHost;
    }
  }
  if (options?.deadIndices?.includes(playerIndex - 1)) {
    room.players[playerId]!.eliminatedAtPhase = 'NIGHT';
    room.publicHistory = [
      {
        kind: 'NIGHT_OUTCOME',
        number: 1,
        eliminatedPlayerId: playerId,
        eliminatedPlayerName: `Player${playerIndex}`,
      },
    ];
  }
  return projectRoomForPlayer(room, playerId, DEFAULT_FIXTURE_NOW);
}

describe('appShellState', () => {
  it('classifies night and active match phases accurately', () => {
    expect(isNightPhase('NIGHT_START')).toBe(true);
    expect(isNightPhase('NIGHT_SLEEP')).toBe(true);
    expect(isNightPhase('KILLER_PHASE')).toBe(true);
    expect(isNightPhase('DOCTOR_PHASE')).toBe(true);
    expect(isNightPhase('POLICE_PHASE')).toBe(true);
    expect(isNightPhase('NIGHT_RESOLUTION')).toBe(true);
    expect(isNightPhase('ROLE_REVEAL')).toBe(false);
    expect(isNightPhase('DISCUSSION')).toBe(false);

    expect(isActiveMatchPhase('LOBBY')).toBe(false);
    expect(isActiveMatchPhase('GAME_OVER')).toBe(false);
    expect(isActiveMatchPhase('ROLE_REVEAL')).toBe(true);
    expect(isActiveMatchPhase('KILLER_PHASE')).toBe(true);
    expect(isActiveMatchPhase('DISCUSSION')).toBe(true);
  });

  it('shows Host audio recovery banner during ROLE_REVEAL, night, and day phases when unblocked', () => {
    for (const phase of ['ROLE_REVEAL', 'NIGHT_START', 'KILLER_PHASE', 'DISCUSSION'] as const) {
      const hostSnap = makeSnapshotForPlayer(1, phase, { isHost: true });
      expect(deriveAppShellState(makeInput(hostSnap, { audioBlocked: true })).showAudioRecoveryBanner).toBe(true);

      const guestSnap = makeSnapshotForPlayer(4, phase, { isHost: false });
      expect(deriveAppShellState(makeInput(guestSnap, { audioBlocked: true })).showAudioRecoveryBanner).toBe(false);
    }

    for (const phase of ['LOBBY', 'GAME_OVER'] as const) {
      const hostSnap = makeSnapshotForPlayer(1, phase, { isHost: true });
      expect(deriveAppShellState(makeInput(hostSnap, { audioBlocked: true })).showAudioRecoveryBanner).toBe(false);
    }

    const hostSnap = makeSnapshotForPlayer(1, 'KILLER_PHASE', { isHost: true });
    expect(deriveAppShellState(makeInput(hostSnap, { audioBlocked: true, hostMenuOpen: true })).showAudioRecoveryBanner).toBe(false);
    expect(deriveAppShellState(makeInput(hostSnap, { audioBlocked: true, superseded: true })).showAudioRecoveryBanner).toBe(false);
    expect(deriveAppShellState(makeInput(hostSnap, { audioBlocked: true, sessionExpired: true })).showAudioRecoveryBanner).toBe(false);

    const pausedHost = makeSnapshotForPlayer(1, 'KILLER_PHASE', { isHost: true, isPaused: true });
    expect(deriveAppShellState(makeInput(pausedHost, { audioBlocked: true })).showAudioRecoveryBanner).toBe(false);
  });

  it('shows ConnectionBadge for active night actors and day spectators, but hides it for sleepers and night spectators', () => {
    const awakeKiller = makeSnapshotForPlayer(1, 'KILLER_PHASE');
    expect(deriveAppShellState(makeInput(awakeKiller)).showConnectionBadge).toBe(true);

    const confirmedGrid: KillerGridDTO = {
      nightNumber: awakeKiller.roundNumber,
      selections: {},
      isLocked: true,
      lockedTargetId: makePlayerId(4),
      confirmedIds: [makePlayerId(1)],
      allConfirmed: false,
    };
    expect(deriveAppShellState(makeInput(awakeKiller, { killerGrid: confirmedGrid })).showConnectionBadge).toBe(false);

    const awakeDoctor = makeSnapshotForPlayer(2, 'DOCTOR_PHASE');
    expect(deriveAppShellState(makeInput(awakeDoctor)).showConnectionBadge).toBe(true);

    const submittedDoctor: ClientGameSnapshot = {
      ...awakeDoctor,
      me: { ...awakeDoctor.me, hasSubmittedCurrentAction: true },
    };
    expect(deriveAppShellState(makeInput(submittedDoctor)).showConnectionBadge).toBe(false);

    const awakePolice = makeSnapshotForPlayer(3, 'POLICE_PHASE');
    expect(deriveAppShellState(makeInput(awakePolice)).showConnectionBadge).toBe(true);

    const sleepingVillager = makeSnapshotForPlayer(4, 'KILLER_PHASE');
    expect(deriveAppShellState(makeInput(sleepingVillager)).showConnectionBadge).toBe(false);

    const nightSpectator = makeSnapshotForPlayer(4, 'KILLER_PHASE', { deadIndices: [3] });
    expect(deriveAppShellState(makeInput(nightSpectator)).showConnectionBadge).toBe(false);

    const daySpectator = makeSnapshotForPlayer(4, 'DISCUSSION', { deadIndices: [3] });
    expect(deriveAppShellState(makeInput(daySpectator)).showConnectionBadge).toBe(true);
  });

  it('surfaces action errors during ROLE_REVEAL, active night turns, and when paused', () => {
    const roleReveal = makeSnapshotForPlayer(1, 'ROLE_REVEAL');
    expect(deriveAppShellState(makeInput(roleReveal, { actionError: 'Oops' })).showActionErrorBanner).toBe(true);

    const awakeKiller = makeSnapshotForPlayer(1, 'KILLER_PHASE');
    expect(deriveAppShellState(makeInput(awakeKiller, { actionError: 'Oops' })).showActionErrorBanner).toBe(true);
    expect(deriveAppShellState(makeInput(awakeKiller, { actionError: 'Oops', hostMenuOpen: true })).showActionErrorBanner).toBe(false);

    const sleepingVillager = makeSnapshotForPlayer(4, 'KILLER_PHASE');
    expect(deriveAppShellState(makeInput(sleepingVillager, { actionError: 'Oops' })).showActionErrorBanner).toBe(false);

    const lobby = makeSnapshotForPlayer(1, 'LOBBY');
    expect(deriveAppShellState(makeInput(lobby, { actionError: 'Oops' })).showActionErrorBanner).toBe(false);

    const paused = makeSnapshotForPlayer(1, 'DISCUSSION', { isPaused: true });
    const pausedState = deriveAppShellState(makeInput(paused, { actionError: 'Resume failed' }));
    expect(pausedState.showActionErrorBanner).toBe(false);
    expect(pausedState.showPausedActionError).toBe(true);
  });

  it('hides private phases only when paused during ROLE_REVEAL or night phases', () => {
    for (const phase of ['ROLE_REVEAL', 'NIGHT_START', 'NIGHT_SLEEP', 'KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE', 'NIGHT_RESOLUTION'] as const) {
      const paused = makeSnapshotForPlayer(1, phase, { isPaused: true });
      expect(deriveAppShellState(makeInput(paused)).hidePrivatePhase).toBe(true);

      const active = makeSnapshotForPlayer(1, phase, { isPaused: false });
      expect(deriveAppShellState(makeInput(active)).hidePrivatePhase).toBe(false);
    }

    for (const phase of ['DISCUSSION', 'VOTING', 'VOTE_RESOLUTION'] as const) {
      const paused = makeSnapshotForPlayer(1, phase, { isPaused: true });
      expect(deriveAppShellState(makeInput(paused)).hidePrivatePhase).toBe(false);
    }
  });
});
