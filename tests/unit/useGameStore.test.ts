import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  type ClientGameSnapshot,
  type KillerGridDTO,
  type PoliceResultDTO,
} from '@mafia/shared';
import { useGameStore } from '../../packages/client/src/store/useGameStore.js';

function makeSnapshot(
  overrides: Omit<Partial<ClientGameSnapshot>, 'me'> & {
    me?: Partial<ClientGameSnapshot['me']>;
  } = {},
): ClientGameSnapshot {
  const { me, ...rest } = overrides;
  return {
    roomCode: 'MK7P4',
    serverTimeMs: 1_000,
    phase: 'LOBBY',
    phaseVersion: 1,
    roundNumber: 1,
    isPaused: false,
    pausedByHostDisconnect: false,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    config: { ...DEFAULT_GAME_CONFIG },
    players: [],
    me: {
      id: 'p1',
      displayName: 'Aarav',
      isHost: true,
      isAlive: true,
      role: 'KILLER',
      team: 'MAFIA',
      fellowKillerIds: ['p2'],
      hasSubmittedCurrentAction: false,
      ...me,
    },
    voteContext: null,
    publicHistory: [],
    gameOver: null,
    ...rest,
  };
}

const SAMPLE_GRID: KillerGridDTO = {
  nightNumber: 1,
  selections: {
    p1: { targetId: 'p3', signal: 'POLICE_Q' },
  },
  isLocked: false,
  lockedTargetId: null,
};

const SAMPLE_POLICE_RESULT: PoliceResultDTO = {
  nightNumber: 1,
  targetId: 'p2',
  targetName: 'Rahul',
  isKiller: true,
};

describe('useGameStore ephemeral state hygiene', () => {
  beforeEach(() => {
    useGameStore.getState().resetSession();
  });

  it('stores killerGrid only during KILLER_PHASE for a living Killer and wipes it on phase exit', () => {
    const store = useGameStore.getState();
    store.setSnapshot(makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 1 }));
    store.setKillerGrid(SAMPLE_GRID);
    expect(useGameStore.getState().killerGrid).toEqual(SAMPLE_GRID);

    // Exiting KILLER_PHASE immediately wipes killerGrid
    store.setSnapshot(makeSnapshot({ phase: 'DOCTOR_PHASE', roundNumber: 1 }));
    expect(useGameStore.getState().killerGrid).toBeNull();

    // Late killerGrid update outside KILLER_PHASE is ignored
    store.setKillerGrid(SAMPLE_GRID);
    expect(useGameStore.getState().killerGrid).toBeNull();
  });

  it('wipes killerGrid if player dies, role is not KILLER, or nightNumber mismatches', () => {
    const store = useGameStore.getState();
    store.setSnapshot(makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 1 }));
    store.setKillerGrid(SAMPLE_GRID);
    expect(useGameStore.getState().killerGrid).not.toBeNull();

    // Dead Killer snapshot wipes grid
    store.setSnapshot(
      makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 1, me: { isAlive: false } }),
    );
    expect(useGameStore.getState().killerGrid).toBeNull();

    // Non-Killer snapshot ignores grid
    store.setSnapshot(
      makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 1, me: { role: 'DOCTOR', team: 'CITY' } }),
    );
    store.setKillerGrid(SAMPLE_GRID);
    expect(useGameStore.getState().killerGrid).toBeNull();

    // Night mismatch wiped
    store.setSnapshot(makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 1 }));
    store.setKillerGrid(SAMPLE_GRID);
    store.setSnapshot(makeSnapshot({ phase: 'KILLER_PHASE', roundNumber: 2 }));
    expect(useGameStore.getState().killerGrid).toBeNull();
  });

  it('stores policeResult only during POLICE_PHASE for a living Police and wipes it on phase exit', () => {
    const store = useGameStore.getState();
    store.setSnapshot(
      makeSnapshot({
        phase: 'POLICE_PHASE',
        roundNumber: 1,
        me: { role: 'POLICE', team: 'CITY', fellowKillerIds: [] },
      }),
    );
    store.setPoliceResult(SAMPLE_POLICE_RESULT);
    expect(useGameStore.getState().policeResult).toEqual(SAMPLE_POLICE_RESULT);

    // Phase exit wipes policeResult immediately
    store.setSnapshot(
      makeSnapshot({
        phase: 'DAY_ANNOUNCEMENT',
        roundNumber: 1,
        me: { role: 'POLICE', team: 'CITY', fellowKillerIds: [] },
      }),
    );
    expect(useGameStore.getState().policeResult).toBeNull();

    // Late update outside POLICE_PHASE is ignored
    store.setPoliceResult(SAMPLE_POLICE_RESULT);
    expect(useGameStore.getState().policeResult).toBeNull();
  });

  it('resets ephemeral state, errors, and flags cleanly on resetSession while preserving audioPrefs', () => {
    const store = useGameStore.getState();
    store.setAudioVolume(0.4);
    store.setChimeEnabled(false);
    store.setSnapshot(makeSnapshot({ phase: 'KILLER_PHASE' }));
    store.setKillerGrid(SAMPLE_GRID);
    store.setSuperseded(true);
    store.setSessionExpired(true);
    store.setActionError('Boom');
    store.setAudioBlocked(true);

    store.resetSession();
    const next = useGameStore.getState();
    expect(next.snapshot).toBeNull();
    expect(next.killerGrid).toBeNull();
    expect(next.policeResult).toBeNull();
    expect(next.superseded).toBe(false);
    expect(next.sessionExpired).toBe(false);
    expect(next.actionError).toBeNull();
    expect(next.audioBlocked).toBe(false);
    expect(next.audioPrefs).toEqual({ volume: 0.4, chimeEnabled: false });
  });
});
