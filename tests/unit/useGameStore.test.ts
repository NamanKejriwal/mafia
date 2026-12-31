import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  type ClientGameSnapshot,
  type KillerGridDTO,
  type PoliceResultDTO,
} from '@mafia/shared';
import { applyStateProgress, useGameStore } from '../../packages/client/src/store/useGameStore.js';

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
    store.setAudioMode('FUNNY');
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
    expect(next.audioPrefs).toEqual({ volume: 0.4, chimeEnabled: false, mode: 'FUNNY' });
  });

  it('PERF-002: applies matching state:progress patches, ignores stale ones, and applies own progress acks', () => {
    const store = useGameStore.getState();

    // LOBBY progress + stale phaseVersion ignored
    store.setSnapshot(
      makeSnapshot({
        phase: 'LOBBY',
        phaseVersion: 2,
        me: { id: 'p2', isHost: false, role: null, team: null },
        players: [
          { id: 'p1', displayName: 'Host', isHost: true, isAlive: true, isConnected: true },
          { id: 'p2', displayName: 'Guest', isHost: false, isAlive: true, isConnected: true, lobbyReady: false },
          { id: 'p3', displayName: 'Peer', isHost: false, isAlive: true, isConnected: true, lobbyReady: false },
        ],
      }),
    );

    store.applyProgress({
      roomCode: 'MK7P4',
      serverTimeMs: 2_000,
      phase: 'LOBBY',
      phaseVersion: 1, // stale
      lobbyReadyById: { p2: true, p3: true },
    });
    expect(useGameStore.getState().snapshot?.players[1]?.lobbyReady).toBe(false);

    // Immediate own ack updates local state
    store.applyOwnProgressAck({ kind: 'ROOM_READY', ready: true, phaseVersion: 2 });
    expect(useGameStore.getState().snapshot?.players[1]?.lobbyReady).toBe(true);

    // Mismatched ack phaseVersion ignored
    store.applyOwnProgressAck({ kind: 'ROOM_READY', ready: false, phaseVersion: 1 });
    expect(useGameStore.getState().snapshot?.players[1]?.lobbyReady).toBe(true);

    // Matching progress updates peer
    store.applyProgress({
      roomCode: 'MK7P4',
      serverTimeMs: 2_100,
      phase: 'LOBBY',
      phaseVersion: 2,
      lobbyReadyById: { p2: true, p3: true },
    });
    expect(useGameStore.getState().snapshot?.players[2]?.lobbyReady).toBe(true);
    expect(useGameStore.getState().snapshot?.serverTimeMs).toBe(2_100);

    // ROLE_REVEAL progress & own ack
    store.setSnapshot(
      makeSnapshot({
        phase: 'ROLE_REVEAL',
        phaseVersion: 3,
        me: { id: 'p1', isHost: true, hasSubmittedCurrentAction: false },
        players: [
          { id: 'p1', displayName: 'Host', isHost: true, isAlive: true, isConnected: true, roleAcked: false },
          { id: 'p2', displayName: 'Guest', isHost: false, isAlive: true, isConnected: true, roleAcked: false },
        ],
      }),
    );
    store.applyOwnProgressAck({ kind: 'ROLE_ACK', phaseVersion: 3 });
    expect(useGameStore.getState().snapshot?.me.hasSubmittedCurrentAction).toBe(true);
    expect(useGameStore.getState().snapshot?.players[0]?.roleAcked).toBe(true);
    store.applyProgress({
      roomCode: 'MK7P4',
      serverTimeMs: 3_000,
      phase: 'ROLE_REVEAL',
      phaseVersion: 3,
      roleAckedById: { p1: true, p2: true },
    });
    expect(useGameStore.getState().snapshot?.players[1]?.roleAcked).toBe(true);

    // VOTING progress & own ack
    const voteSnap = makeSnapshot({
      phase: 'VOTING',
      phaseVersion: 5,
      voteContext: {
        round: 1,
        mode: 'INITIAL',
        eligibleCandidateIds: ['p1', 'p2', 'p3'],
        allowSkip: true,
        submittedCount: 0,
        totalLivingCount: 3,
        revealedTally: null,
      },
      me: { id: 'p1', hasSubmittedCurrentAction: false },
    });
    store.setSnapshot(voteSnap);
    store.applyOwnProgressAck({ kind: 'DAY_VOTE_CONFIRM', phaseVersion: 5 });
    expect(useGameStore.getState().snapshot?.me.hasSubmittedCurrentAction).toBe(true);
    expect(useGameStore.getState().snapshot?.voteContext?.submittedCount).toBe(1);

    // Mismatched roomCode ignored
    expect(
      applyStateProgress(voteSnap, {
        roomCode: 'OTHER',
        serverTimeMs: 4_000,
        phase: 'VOTING',
        phaseVersion: 5,
        voteSubmittedCount: 2,
        voteTotalLivingCount: 3,
      }),
    ).toBeNull();

    store.applyProgress({
      roomCode: 'MK7P4',
      serverTimeMs: 4_000,
      phase: 'VOTING',
      phaseVersion: 5,
      voteSubmittedCount: 2,
      voteTotalLivingCount: 3,
    });
    expect(useGameStore.getState().snapshot?.voteContext?.submittedCount).toBe(2);

    // DAY_VOTE_CONFIRM ack arriving after an in-flight state:progress does NOT double-increment submittedCount
    store.setSnapshot({
      ...voteSnap,
      serverTimeMs: 5_000,
      me: { ...voteSnap.me, hasSubmittedCurrentAction: false },
      voteContext: { ...voteSnap.voteContext!, submittedCount: 0 },
    });
    store.applyProgress({
      roomCode: 'MK7P4',
      serverTimeMs: 5_100,
      phase: 'VOTING',
      phaseVersion: 5,
      voteSubmittedCount: 1,
      voteTotalLivingCount: 3,
    });
    store.applyOwnProgressAck({
      kind: 'DAY_VOTE_CONFIRM',
      phaseVersion: 5,
      serverTimeAtSend: 5_000,
    });
    expect(useGameStore.getState().snapshot?.me.hasSubmittedCurrentAction).toBe(true);
    expect(useGameStore.getState().snapshot?.voteContext?.submittedCount).toBe(1);
  });

  it('persists dismissed Jester notice across reload-equivalent store re-init, clears on new timestamp/clear, and scopes to roomCode', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const mem = new Map<string, string>();
    const fakeSessionStorage = {
      getItem: (key: string) => mem.get(key) ?? null,
      setItem: (key: string, value: string) => {
        mem.set(key, value);
      },
      removeItem: (key: string) => {
        mem.delete(key);
      },
    };
    (globalThis as { window?: unknown }).window = { sessionStorage: fakeSessionStorage };

    try {
      const store = useGameStore.getState();
      const t1 = 1_700_000_001_000;
      const t2 = 1_700_000_002_000;

      // Room A receives auto-disable at T1 and Host dismisses it
      store.setSnapshot(makeSnapshot({ roomCode: 'ROOMA', jesterAutoDisabledAt: t1 }));
      store.dismissJesterNotice(t1);
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBe(t1);

      // Simulate full page reload: wipe in-memory store state without clearing sessionStorage
      useGameStore.setState({ snapshot: null, dismissedJesterNoticeAt: null });

      // Room A reconnects with same T1 -> stays dismissed
      store.setSnapshot(makeSnapshot({ roomCode: 'ROOMA', jesterAutoDisabledAt: t1 }));
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBe(t1);

      // New auto-disable event T2 in Room A -> clears obsolete persistence and shows notice again
      store.setSnapshot(makeSnapshot({ roomCode: 'ROOMA', jesterAutoDisabledAt: t2 }));
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBeNull();
      expect(mem.size).toBe(0);

      // Dismiss T2, then switch to Room B with identical timestamp T2 -> Room B is NOT suppressed
      store.dismissJesterNotice(t2);
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBe(t2);
      store.setSnapshot(makeSnapshot({ roomCode: 'ROOMB', jesterAutoDisabledAt: t2 }));
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBeNull();
      expect(mem.size).toBe(0);

      // Clearing jesterAutoDisabledAt (7th player joins / game starts) clears obsolete persistence
      store.dismissJesterNotice(t2);
      store.setSnapshot(makeSnapshot({ roomCode: 'ROOMB' }));
      expect(useGameStore.getState().dismissedJesterNoticeAt).toBeNull();
      expect(mem.size).toBe(0);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('rejects stale snapshots with lower phaseVersion in the same room and allows room change or reset', () => {
    const store = useGameStore.getState();

    // Advance to phaseVersion 5 in room MK7P4
    store.setSnapshot(makeSnapshot({ roomCode: 'MK7P4', phase: 'DISCUSSION', phaseVersion: 5, roundNumber: 1 }));
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(5);
    expect(useGameStore.getState().snapshot?.phase).toBe('DISCUSSION');

    // Out-of-order stale snapshot from same room is rejected
    store.setSnapshot(makeSnapshot({ roomCode: 'MK7P4', phase: 'KILLER_PHASE', phaseVersion: 3, roundNumber: 1 }));
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(5);
    expect(useGameStore.getState().snapshot?.phase).toBe('DISCUSSION');

    // Same phaseVersion update (e.g. pause toggle) is accepted
    store.setSnapshot(makeSnapshot({ roomCode: 'MK7P4', phase: 'DISCUSSION', phaseVersion: 5, isPaused: true }));
    expect(useGameStore.getState().snapshot?.isPaused).toBe(true);

    // Newer phaseVersion is accepted
    store.setSnapshot(makeSnapshot({ roomCode: 'MK7P4', phase: 'VOTING', phaseVersion: 6, isPaused: false }));
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(6);
    expect(useGameStore.getState().snapshot?.phase).toBe('VOTING');

    // Different roomCode allows lower phaseVersion
    store.setSnapshot(makeSnapshot({ roomCode: 'NEW99', phase: 'LOBBY', phaseVersion: 1, roundNumber: 0 }));
    expect(useGameStore.getState().snapshot?.roomCode).toBe('NEW99');
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(1);

    // After resetSession(), any phaseVersion is accepted
    store.resetSession();
    store.setSnapshot(makeSnapshot({ roomCode: 'MK7P4', phase: 'LOBBY', phaseVersion: 0, roundNumber: 0 }));
    expect(useGameStore.getState().snapshot?.roomCode).toBe('MK7P4');
    expect(useGameStore.getState().snapshot?.phaseVersion).toBe(0);
  });
});
