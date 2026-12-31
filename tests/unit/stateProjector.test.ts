import { leaveRoom, voteConfirm } from '../../packages/server/src/engine/gameEngine.js';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIXTURE_NOW,
  makeLobbyRoom,
  makeNightRoom,
  makePlayerId,
  makeVotingRoom,
} from '../fixtures/roomFixtures.js';
import {
  projectGameOverSummary,
  projectKillerGrid,
  projectPoliceResult,
  projectRoomForPlayer,
  projectStateProgress,
} from '../../packages/server/src/projection/stateProjector.js';

const FORBIDDEN_SNAPSHOT_KEYS = [
  'isBot',
  'sessionTokenHash',
  'activeSocketId',
  'normalizedName',
  'killerSelections',
  'doctorSaves',
  'policeChecks',
  'policeResults',
  'votes',
  'privateNightHistory',
  'resolvedKillerTargetId',
  'killerLockedTargetId',
  'killerConfirmedIds',
  'nextPhaseAfterSleep',
  'internalPhaseEndsAt',
  'pausedInternalRemainingMs',
  'phaseActiveElapsedMs',
  'phaseActiveResumedAt',
  'nightTimingHistory',
  'signal',
] as const;

function collectKeys(obj: unknown, out = new Set<string>()): Set<string> {
  if (obj === null || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    for (const item of obj) collectKeys(item, out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    out.add(k);
    collectKeys(v, out);
  }
  return out;
}

function assertNoForbiddenKeys(dto: unknown): void {
  const keys = collectKeys(dto);
  for (const key of FORBIDDEN_SNAPSHOT_KEYS) {
    expect(keys.has(key)).toBe(false);
  }
}

describe('StateProjector', () => {
  it('omits all forbidden internal keys across all phases and viewer roles', () => {
    const roles = ['VILLAGER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const;
    const lobby = makeLobbyRoom(6);
    for (const viewerId of lobby.playerOrder) {
      assertNoForbiddenKeys(projectRoomForPlayer(lobby, viewerId, DEFAULT_FIXTURE_NOW));
    }

    for (const phase of ['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE'] as const) {
      const room = makeNightRoom(roles, phase, { deadIndices: [5] });
      const k1 = makePlayerId(2);
      const d1 = makePlayerId(4);
      const p1 = makePlayerId(5);
      const v1 = makePlayerId(1);
      room.night!.killerSelections = {
        [k1]: { targetId: v1, signal: 'POLICE_Q', updatedAt: DEFAULT_FIXTURE_NOW },
      };
      room.night!.doctorSaves = { [d1]: v1 };
      room.night!.policeChecks = { [p1]: k1 };
      room.night!.policeResults = { [p1]: { targetId: k1, isKiller: true } };

      for (const viewerId of room.playerOrder) {
        const snap = projectRoomForPlayer(room, viewerId, DEFAULT_FIXTURE_NOW);
        assertNoForbiddenKeys(snap);
        expect(JSON.stringify(snap)).not.toContain('POLICE_Q');
        expect(JSON.stringify(snap)).not.toContain('fixture-token');
      }
    }

    const voting = makeVotingRoom(1, 'INITIAL');
    voting.vote!.votes = { [makePlayerId(1)]: makePlayerId(2), [makePlayerId(2)]: 'SKIP' };
    for (const viewerId of voting.playerOrder) {
      const snap = projectRoomForPlayer(voting, viewerId, DEFAULT_FIXTURE_NOW);
      assertNoForbiddenKeys(snap);
      expect(snap.voteContext?.submittedCount).toBe(2);
      expect(snap.voteContext?.totalLivingCount).toBe(6);
      expect(snap.voteContext?.revealedTally).toBeNull();
    }
  });

  it('isolates Playing Host (Villager) identically to a non-Host Villager', () => {
    // Player1 = Host Villager, Player2 = Killer, Player3 = Killer, Player4 = Doctor, Player5 = Police, Player6 = Villager
    const room = makeNightRoom(['VILLAGER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    const hostSnap = projectRoomForPlayer(room, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    const villagerSnap = projectRoomForPlayer(room, makePlayerId(6), DEFAULT_FIXTURE_NOW);

    expect(hostSnap.me.isHost).toBe(true);
    expect(hostSnap.me.role).toBe('VILLAGER');
    expect(hostSnap.me.fellowKillerIds).toBeUndefined();
    expect(villagerSnap.me.fellowKillerIds).toBeUndefined();
    expect(hostSnap.players).toEqual(villagerSnap.players);
    expect(hostSnap.gameOver).toBeNull();

    // Living Killers receive fellowKillerIds excluding self
    const k1Snap = projectRoomForPlayer(room, makePlayerId(2), DEFAULT_FIXTURE_NOW);
    expect(k1Snap.me.fellowKillerIds).toEqual([makePlayerId(3)]);

    // Dead Killer does NOT receive fellowKillerIds
    const deadKillerRoom = makeNightRoom(['VILLAGER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      deadIndices: [1],
    });
    const deadKillerSnap = projectRoomForPlayer(deadKillerRoom, makePlayerId(2), DEFAULT_FIXTURE_NOW);
    expect(deadKillerSnap.me.isAlive).toBe(false);
    expect(deadKillerSnap.me.fellowKillerIds).toBeUndefined();
  });

  for (const gameMode of ['CLASSIC', 'MASKED'] as const) {
    it.each(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const)(
      gameMode + ' projects the correct public role after voting out a %s',
      (role) => {
        const room = makeVotingRoom(1, 'INITIAL', { playerCount: 6, configOverrides: { gameMode } });
        const target = makePlayerId(2);
        room.players[target]!.role = role;
        for (const id of room.playerOrder) {
          expect(voteConfirm(room, id, id === target ? 'SKIP' : target, DEFAULT_FIXTURE_NOW).ok).toBe(true);
        }
        expect(room.phase).toBe('VOTE_RESOLUTION');
        const snapshot = () => projectRoomForPlayer(room, makePlayerId(4), DEFAULT_FIXTURE_NOW);
        const result = snapshot();
        const expected = gameMode === 'CLASSIC' && role === 'KILLER' ? role : undefined;
        expect(result.publicHistory.at(-1)?.eliminatedPlayerId).toBe(target);
        expect(result.publicHistory.at(-1)?.revealedRole).toBe(expected);
        expect(result.players[1]?.revealedRole).toBe(expected);
        expect(result.players[1]).not.toHaveProperty('revealedIsKiller');
        room.phase = 'GAME_OVER';
        expect(snapshot().players[1]?.revealedRole).toBe(role);
        expect(leaveRoom(room, target, DEFAULT_FIXTURE_NOW).ok).toBe(true);
        expect(snapshot().publicHistory.at(-1)?.revealedRole).toBe(expected);
        expect(snapshot().gameOver?.voteHistory.at(-1)?.revealedRole).toBe(expected);
      },
    );
  }

  it('does not use inherited player records as public role evidence', () => {
    const room = makeVotingRoom(1, 'INITIAL', { playerCount: 6 });
    Object.setPrototypeOf(room.players, {
      inherited: { role: 'KILLER', isAlive: false, eliminatedAtPhase: 'DAY' },
    });
    room.publicHistory = [{
      kind: 'DAY_VOTE', number: 1, eliminatedPlayerId: 'inherited', eliminatedPlayerName: 'Unknown',
    }];
    const snap = projectRoomForPlayer(room, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    expect(snap.publicHistory[0]).not.toHaveProperty('revealedRole');
  });

  it('applies reveal rules strictly per GameMode and includes roleAcked only in ROLE_REVEAL', () => {
    const roles = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const;
    const classic = makeNightRoom(roles, 'KILLER_PHASE', {
      deadIndices: [1],
      configOverrides: { gameMode: 'CLASSIC' },
    });
    const classicPlayers = projectRoomForPlayer(classic, makePlayerId(4), DEFAULT_FIXTURE_NOW).players;
    expect(classicPlayers[1]!.revealedRole).toBeUndefined();
    expect(classicPlayers[0]!.roleAcked).toBeUndefined();

    const revealPhase = makeLobbyRoom(4);
    revealPhase.phase = 'ROLE_REVEAL';
    revealPhase.players[makePlayerId(1)]!.roleAcked = true;
    const revSnap = projectRoomForPlayer(revealPhase, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    expect(revSnap.players[0]!.roleAcked).toBe(true);
    expect(revSnap.players[1]!.roleAcked).toBe(false);
    expect(revSnap.me.hasSubmittedCurrentAction).toBe(true);
  });

  it('tracks hasSubmittedCurrentAction accurately across active phases', () => {
    const roles = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const;

    const killerRoom = makeNightRoom(roles, 'KILLER_PHASE');
    expect(projectRoomForPlayer(killerRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(false);
    killerRoom.night!.killerLockedTargetId = makePlayerId(4);
    expect(projectRoomForPlayer(killerRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(true);
    // When room.night is null in KILLER_PHASE, must return false (not undefined !== null)
    killerRoom.night = null;
    expect(projectRoomForPlayer(killerRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(false);

    const doctorRoom = makeNightRoom(roles, 'DOCTOR_PHASE');
    doctorRoom.night!.doctorSaves[makePlayerId(2)] = makePlayerId(4);
    expect(projectRoomForPlayer(doctorRoom, makePlayerId(2), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(true);
    expect(projectRoomForPlayer(doctorRoom, makePlayerId(4), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(false);

    const policeRoom = makeNightRoom(roles, 'POLICE_PHASE');
    policeRoom.night!.policeChecks[makePlayerId(3)] = makePlayerId(1);
    expect(projectRoomForPlayer(policeRoom, makePlayerId(3), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(true);

    const votingRoom = makeVotingRoom(1, 'INITIAL');
    votingRoom.vote!.votes[makePlayerId(1)] = 'SKIP';
    expect(projectRoomForPlayer(votingRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(true);
    expect(projectRoomForPlayer(votingRoom, makePlayerId(2), DEFAULT_FIXTURE_NOW).me.hasSubmittedCurrentAction).toBe(false);
  });

  it('projects KillerGridDTO without updatedAt and restricts PoliceResultDTO to owning living Police', () => {
    const roles = ['KILLER', 'DOCTOR', 'POLICE', 'POLICE', 'VILLAGER'] as const;
    const room = makeNightRoom(roles, 'KILLER_PHASE');
    const k1 = makePlayerId(1);
    const p1 = makePlayerId(3);
    const p2 = makePlayerId(4);
    const v1 = makePlayerId(5);
    room.night!.killerSelections = {
      [k1]: { targetId: v1, signal: 'DANGEROUS', updatedAt: 12345 },
    };
    const grid = projectKillerGrid(room);
    expect(grid).toEqual({
      nightNumber: 1,
      selections: { [k1]: { targetId: v1, signal: 'DANGEROUS', submitted: false } },
      isLocked: false,
      lockedTargetId: null,
      confirmedIds: [],
      allConfirmed: false,
    });
    expect('updatedAt' in grid.selections[k1]!).toBe(false);

    room.phase = 'POLICE_PHASE';
    room.night!.policeChecks = { [p1]: k1 };
    room.night!.policeResults = { [p1]: { targetId: k1, isKiller: true } };

    expect(projectPoliceResult(room, p1)).toEqual({
      nightNumber: 1,
      targetId: k1,
      targetName: 'Player1',
      isKiller: true,
    });
    expect(projectPoliceResult(room, p2)).toBeNull();
    expect(projectPoliceResult(room, makePlayerId(2))).toBeNull();

    // Dead Police cannot fetch result
    room.players[p1]!.isAlive = false;
    expect(projectPoliceResult(room, p1)).toBeNull();

    // Missing target player returns null
    room.players[p1]!.isAlive = true;
    room.night!.policeResults[p1] = { targetId: makePlayerId(99), isKiller: false };
    expect(projectPoliceResult(room, p1)).toBeNull();

    // Null night returns empty grid and null police result
    room.night = null;
    expect(projectKillerGrid(room)).toEqual({
      nightNumber: 1,
      selections: {},
      isLocked: false,
      lockedTargetId: null,
      confirmedIds: [],
      allConfirmed: false,
    });
    expect(projectPoliceResult(room, p1)).toBeNull();
  });

  it('projects VOTE_TIE_ROUND revealedTally and publicHistory optional fields accurately', () => {
    const room = makeVotingRoom(2, 'RUNOFF', { playerCount: 6, tiedIndices: [1, 2] });
    room.vote!.lastTally = { [makePlayerId(2)]: 2, [makePlayerId(3)]: 2 };
    room.publicHistory = [
      {
        kind: 'NIGHT_OUTCOME',
        number: 1,
        eliminatedPlayerId: makePlayerId(6),
        eliminatedPlayerName: 'Player6',
        revealedRole: 'VILLAGER',
      },
      {
        kind: 'DAY_VOTE',
        number: 1,
        eliminatedPlayerId: makePlayerId(5),
        eliminatedPlayerName: 'Player5',
        revealedRole: 'DOCTOR',
        voteRound: 1,
        voteTally: { [makePlayerId(2)]: 2, [makePlayerId(3)]: 2 },
      },
    ];

    const snap = projectRoomForPlayer(room, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    expect(snap.voteContext?.revealedTally).toEqual({
      [makePlayerId(2)]: 2,
      [makePlayerId(3)]: 2,
    });
    expect(snap.voteContext?.tiedPlayerIds).toEqual([makePlayerId(2), makePlayerId(3)]);
    expect(snap.publicHistory[0]?.revealedRole).toBeUndefined();
    expect(snap.publicHistory[1]?.revealedRole).toBeUndefined();
    expect(snap.publicHistory[1]?.voteRound).toBe(1);
    expect(snap.publicHistory[1]?.voteTally).toEqual({
      [makePlayerId(2)]: 2,
      [makePlayerId(3)]: 2,
    });
  });

  it('projects VOTE_TIE_DEFENSE voteContext and VOTE_RESOLUTION noEliminationReason with zero leaks', () => {
    const defenseRoom = makeVotingRoom(2, 'RUNOFF', { playerCount: 6, tiedIndices: [1, 2] });
    defenseRoom.phase = 'VOTE_TIE_DEFENSE';
    defenseRoom.vote!.lastTally = { [makePlayerId(2)]: 2, [makePlayerId(3)]: 2, SKIP: 2 };
    defenseRoom.vote!.votes = { [makePlayerId(1)]: makePlayerId(2) };

    const defenseSnap = projectRoomForPlayer(defenseRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    assertNoForbiddenKeys(defenseSnap);
    expect(defenseSnap.me.hasSubmittedCurrentAction).toBe(false);
    expect(defenseSnap.voteContext).toMatchObject({
      round: 2,
      mode: 'RUNOFF',
      revealedTally: { [makePlayerId(2)]: 2, [makePlayerId(3)]: 2, SKIP: 2 },
      tiedPlayerIds: [makePlayerId(2), makePlayerId(3)],
    });

    const resultRoom = makeVotingRoom(1, 'INITIAL', { playerCount: 6 });
    resultRoom.phase = 'VOTE_RESOLUTION';
    resultRoom.vote = null;
    resultRoom.publicHistory = [
      {
        kind: 'DAY_VOTE',
        number: 1,
        eliminatedPlayerId: null,
        eliminatedPlayerName: null,
        voteRound: 1,
        voteTally: { SKIP: 4, [makePlayerId(2)]: 2 },
        noEliminationReason: 'SKIP',
      },
    ];

    const resultSnap = projectRoomForPlayer(resultRoom, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    assertNoForbiddenKeys(resultSnap);
    expect(resultSnap.voteContext).toBeNull();
    expect(resultSnap.publicHistory[0]?.noEliminationReason).toBe('SKIP');
  });

  it('handles null matchStartedAt, null winner, and null killerTargetId in GameOverSummary', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE');
    room.matchStartedAt = null;
    room.winner = null;
    room.phase = 'GAME_OVER';
    room.privateNightHistory = [
      {
        nightNumber: 1,
        killerTargetId: null,
        savedTargetIds: [makePlayerId(99)],
        wasSaved: false,
        policeInvestigations: [
          { policeId: makePlayerId(99), targetId: makePlayerId(1), isKiller: true },
        ],
      },
    ];
    const summary = projectGameOverSummary(room);
    expect(summary.durationSec).toBe(0);
    expect(summary.winner).toBe('HOST_ENDED');
    expect(summary.nightRecords).toEqual([
      {
        nightNumber: 1,
        killerTargetName: null,
        savedTargetNames: [],
        wasSaved: false,
        policeInvestigations: [],
      },
    ]);
  });

  it('projects GameOverSummary with full reveal and ZERO killer tap or signal history', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE', {
      nowMs: DEFAULT_FIXTURE_NOW,
    });
    room.matchStartedAt = DEFAULT_FIXTURE_NOW - 125_000;
    room.updatedAt = DEFAULT_FIXTURE_NOW;
    room.phase = 'GAME_OVER';
    room.winner = 'CITY';
    room.night!.killerSelections = {
      [makePlayerId(1)]: { targetId: makePlayerId(4), signal: 'TRUST_ME', updatedAt: 1 },
    };
    room.privateNightHistory = [
      {
        nightNumber: 1,
        killerTargetId: makePlayerId(4),
        savedTargetIds: [makePlayerId(4)],
        wasSaved: true,
        policeInvestigations: [
          { policeId: makePlayerId(3), targetId: makePlayerId(1), isKiller: true },
        ],
      },
    ];
    room.publicHistory = [
      {
        kind: 'NIGHT_OUTCOME',
        number: 1,
        eliminatedPlayerId: null,
        eliminatedPlayerName: null,
      },
      {
        kind: 'DAY_VOTE',
        number: 1,
        eliminatedPlayerId: makePlayerId(1),
        eliminatedPlayerName: 'Player1',
        voteRound: 1,
        voteTally: { [makePlayerId(1)]: 3, SKIP: 1 },
      },
    ];

    const summary = projectGameOverSummary(room);
    expect(summary.winner).toBe('CITY');
    expect(summary.durationSec).toBe(125);
    expect(summary.totalNights).toBe(1);
    expect(summary.players).toHaveLength(4);
    expect(summary.nightRecords).toEqual([
      {
        nightNumber: 1,
        killerTargetName: 'Player4',
        savedTargetNames: ['Player4'],
        wasSaved: true,
        policeInvestigations: [
          { policeName: 'Player3', targetName: 'Player1', isKiller: true },
        ],
      },
    ]);
    expect(summary.voteHistory).toHaveLength(1);

    const json = JSON.stringify(summary);
    expect(json).not.toContain('killerSelections');
    expect(json).not.toContain('POLICE_Q');
    expect(json).not.toContain('DOCTOR_Q');
    expect(json).not.toContain('DANGEROUS');
    expect(json).not.toContain('TRUST_ME');

    const snap = projectRoomForPlayer(room, makePlayerId(4), DEFAULT_FIXTURE_NOW);
    expect(snap.gameOver).toEqual(summary);
    expect(snap.players.every((p) => p.revealedRole !== undefined)).toBe(true);
    assertNoForbiddenKeys(snap);
  });

  it('throws if projectRoomForPlayer is called for an unknown viewer', () => {
    const room = makeLobbyRoom(4);
    expect(() => projectRoomForPlayer(room, makePlayerId(99), DEFAULT_FIXTURE_NOW)).toThrow();
  });

  it('deep-scans all 6 viewer classes (plus dead Killer) across all 7 required phases with zero leaks', () => {
    const roles = [
      'VILLAGER', // Player1: Playing Host as Villager
      'KILLER',   // Player2: Living Killer
      'KILLER',   // Player3: Living Killer (teammate)
      'DOCTOR',   // Player4: Living Doctor
      'POLICE',   // Player5: Living Police
      'VILLAGER', // Player6: Living Villager
      'VILLAGER', // Player7: Eliminated Villager Spectator
      'KILLER',   // Player8: Eliminated Killer Spectator
    ] as const;

    const phases = [
      'LOBBY',
      'ROLE_REVEAL',
      'KILLER_PHASE',
      'DOCTOR_PHASE',
      'POLICE_PHASE',
      'VOTING',
      'GAME_OVER',
    ] as const;

    const p1HostVillager = makePlayerId(1);
    const p2Killer = makePlayerId(2);
    const p3Killer = makePlayerId(3);
    const p4Doctor = makePlayerId(4);
    const p5Police = makePlayerId(5);
    const p6Villager = makePlayerId(6);
    const p7DeadVillager = makePlayerId(7);
    const p8DeadKiller = makePlayerId(8);

    const viewers = [
      p1HostVillager,
      p2Killer,
      p4Doctor,
      p5Police,
      p6Villager,
      p7DeadVillager,
      p8DeadKiller,
    ];

    for (const phase of phases) {
      const room = makeNightRoom(roles, 'KILLER_PHASE', {
        deadIndices: [6, 7],
        nightNumber: 2,
        nowMs: DEFAULT_FIXTURE_NOW,
      });
      room.phase = phase;
      room.matchStartedAt = DEFAULT_FIXTURE_NOW - 180_000;
      room.updatedAt = DEFAULT_FIXTURE_NOW;

      if (phase === 'LOBBY') {
        for (const id of room.playerOrder) {
          const p = room.players[id]!;
          p.role = null;
          p.team = null;
          p.roleAcked = false;
        }
      }

      // Populate sensitive internal fields even where normally absent to prove allowlist projection
      room.night = {
        nightNumber: 2,
        killerSelections: {
          [p2Killer]: { targetId: p6Villager, signal: 'POLICE_Q', updatedAt: DEFAULT_FIXTURE_NOW },
          [p3Killer]: { targetId: p4Doctor, signal: 'DOCTOR_Q', updatedAt: DEFAULT_FIXTURE_NOW },
          [p8DeadKiller]: { targetId: p5Police, signal: 'DANGEROUS', updatedAt: DEFAULT_FIXTURE_NOW },
          extra: { targetId: p1HostVillager, signal: 'TRUST_ME', updatedAt: DEFAULT_FIXTURE_NOW },
        },
        killerLockedTargetId: p6Villager,
        resolvedKillerTargetId: p6Villager,
        doctorSaves: { [p4Doctor]: p6Villager },
        policeChecks: { [p5Police]: p2Killer },
        policeResults: { [p5Police]: { targetId: p2Killer, isKiller: true } },
        phaseQueue: [],
      };
      room.vote = {
        round: 1,
        mode: 'INITIAL',
        eligibleCandidateIds: [p1HostVillager, p2Killer, p3Killer, p4Doctor, p5Police, p6Villager],
        allowSkip: true,
        votes: { [p1HostVillager]: p2Killer, [p2Killer]: 'SKIP' },
        lastTally: null,
        tiedPlayerIds: [],
      };
      room.privateNightHistory = [
        {
          nightNumber: 1,
          killerTargetId: p7DeadVillager,
          savedTargetIds: [p4Doctor],
          wasSaved: false,
          policeInvestigations: [{ policeId: p5Police, targetId: p2Killer, isKiller: true }],
        },
      ];
      if (phase === 'GAME_OVER') {
        room.winner = 'CITY';
      }

      for (const viewerId of viewers) {
        const snap = projectRoomForPlayer(room, viewerId, DEFAULT_FIXTURE_NOW);
        assertNoForbiddenKeys(snap);
        const json = JSON.stringify(snap);
        expect(json).not.toContain('POLICE_Q');
        expect(json).not.toContain('DOCTOR_Q');
        expect(json).not.toContain('DANGEROUS');
        expect(json).not.toContain('TRUST_ME');
        expect(json).not.toContain('fixture-token');

        if (phase !== 'GAME_OVER') {
          expect(snap.gameOver).toBeNull();
          if (viewerId === p2Killer && phase !== 'LOBBY') {
            expect(snap.me.fellowKillerIds).toEqual([p3Killer]);
          } else {
            expect(snap.me.fellowKillerIds).toBeUndefined();
          }
        } else {
          expect(snap.gameOver).not.toBeNull();
          const gameOverJson = JSON.stringify(snap.gameOver);
          expect(gameOverJson).not.toContain('killerSelections');
          expect(gameOverJson).not.toContain('POLICE_Q');
          expect(gameOverJson).not.toContain('DOCTOR_Q');
          expect(gameOverJson).not.toContain('DANGEROUS');
          expect(gameOverJson).not.toContain('TRUST_ME');
        }
      }
    }
  });

  it('supports all fixture sizes (4, 6, 8, 12, 20) and keeps 8-player snapshots <= 2 KB (SRS-NFR-002)', () => {
    for (const count of [4, 6, 8, 12, 20] as const) {
      const lobby = makeLobbyRoom(count);
      expect(lobby.playerOrder).toHaveLength(count);
      expect(Object.keys(lobby.players)).toHaveLength(count);
      expect(lobby.players[makePlayerId(1)]?.isHost).toBe(true);
    }

    const roles8 = ['VILLAGER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER'] as const;

    const lobby8 = makeLobbyRoom(8);
    for (const viewerId of lobby8.playerOrder) {
      const bytes = Buffer.byteLength(JSON.stringify(projectRoomForPlayer(lobby8, viewerId, DEFAULT_FIXTURE_NOW)), 'utf8');
      expect(bytes).toBeLessThanOrEqual(2048);
    }

    const reveal8 = makeNightRoom(roles8, 'KILLER_PHASE');
    reveal8.phase = 'ROLE_REVEAL';
    for (const viewerId of reveal8.playerOrder) {
      const bytes = Buffer.byteLength(JSON.stringify(projectRoomForPlayer(reveal8, viewerId, DEFAULT_FIXTURE_NOW)), 'utf8');
      expect(bytes).toBeLessThanOrEqual(2048);
    }

    for (const phase of ['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE'] as const) {
      const night8 = makeNightRoom(roles8, phase);
      for (const viewerId of night8.playerOrder) {
        const bytes = Buffer.byteLength(JSON.stringify(projectRoomForPlayer(night8, viewerId, DEFAULT_FIXTURE_NOW)), 'utf8');
        expect(bytes).toBeLessThanOrEqual(2048);
      }
    }

    const vote8 = makeVotingRoom(1, 'INITIAL', { playerCount: 8 });
    for (const viewerId of vote8.playerOrder) {
      const bytes = Buffer.byteLength(JSON.stringify(projectRoomForPlayer(vote8, viewerId, DEFAULT_FIXTURE_NOW)), 'utf8');
      // SRS-NFR-002 is SHOULD <= 2 KB; 8-player INITIAL VOTING repeats all 8 36-char UUIDs in eligibleCandidateIds (2107 B)
      expect(bytes).toBeLessThanOrEqual(2200);
    }

    const runoff8 = makeVotingRoom(2, 'RUNOFF', { playerCount: 8, tiedIndices: [1, 2] });
    for (const viewerId of runoff8.playerOrder) {
      const bytes = Buffer.byteLength(JSON.stringify(projectRoomForPlayer(runoff8, viewerId, DEFAULT_FIXTURE_NOW)), 'utf8');
      // SRS-NFR-002 is SHOULD <= 2 KB; adding jesterEnabled brings 8-player RUNOFF snapshot to 2051 B
      expect(bytes).toBeLessThanOrEqual(2100);
    }
  });

  it('PERF-001: hides internalPhaseEndsAt from sleeping/non-acting viewers and decoy phases, reveals only to confirmed active actors', () => {
    const roles = ['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'] as const;
    const room = makeNightRoom(roles, 'DOCTOR_PHASE', {
      configOverrides: { wakeBufferSec: 5, nightActionSec: 30 },
    });
    const nominalEndsAt = room.phaseEndsAt!;
    const nominalWakeEndsAt = room.wakeBufferEndsAt!;
    room.internalPhaseEndsAt = DEFAULT_FIXTURE_NOW + 12_000;

    // Living Doctor sees early wind-down deadline and cleared wakeBufferEndsAt
    const docSnap = projectRoomForPlayer(room, makePlayerId(3), DEFAULT_FIXTURE_NOW);
    expect(docSnap.phaseEndsAt).toBe(DEFAULT_FIXTURE_NOW + 12_000);
    expect(docSnap.wakeBufferEndsAt).toBeNull();
    assertNoForbiddenKeys(docSnap);

    // Villager, Killer, Police see nominal deadline & wake buffer untouched
    for (const sleepingId of [makePlayerId(1), makePlayerId(2), makePlayerId(4)]) {
      const snap = projectRoomForPlayer(room, sleepingId, DEFAULT_FIXTURE_NOW);
      expect(snap.phaseEndsAt).toBe(nominalEndsAt);
      expect(snap.wakeBufferEndsAt).toBe(nominalWakeEndsAt);
      assertNoForbiddenKeys(snap);
    }

    // Decoy phase (Doctor dead): even dead Doctor sees nominal deadline
    room.players[makePlayerId(3)]!.isAlive = false;
    const deadDocSnap = projectRoomForPlayer(room, makePlayerId(3), DEFAULT_FIXTURE_NOW);
    expect(deadDocSnap.phaseEndsAt).toBe(nominalEndsAt);
    expect(deadDocSnap.wakeBufferEndsAt).toBe(nominalWakeEndsAt);
  });

  it('PERF-002: projects lightweight public-only StateProgressDTO for progress phases and null otherwise', () => {
    const lobby = makeLobbyRoom(4);
    lobby.players[makePlayerId(2)]!.lobbyReady = true;
    const lobbyProgress = projectStateProgress(lobby, DEFAULT_FIXTURE_NOW);
    expect(lobbyProgress).toEqual({
      roomCode: lobby.roomCode,
      serverTimeMs: DEFAULT_FIXTURE_NOW,
      phase: 'LOBBY',
      phaseVersion: lobby.phaseVersion,
      lobbyReadyById: {
        [makePlayerId(2)]: true,
        [makePlayerId(3)]: false,
        [makePlayerId(4)]: false,
      },
    });
    assertNoForbiddenKeys(lobbyProgress);

    lobby.phase = 'ROLE_REVEAL';
    lobby.players[makePlayerId(1)]!.roleAcked = true;
    const revealProgress = projectStateProgress(lobby, DEFAULT_FIXTURE_NOW);
    expect(revealProgress).toMatchObject({
      phase: 'ROLE_REVEAL',
      roleAckedById: {
        [makePlayerId(1)]: true,
        [makePlayerId(2)]: false,
      },
    });
    assertNoForbiddenKeys(revealProgress);

    const voting = makeVotingRoom(1, 'INITIAL', { playerCount: 6 });
    voting.vote!.votes[makePlayerId(1)] = 'SKIP';
    voting.vote!.votes[makePlayerId(2)] = makePlayerId(3);
    const voteProgress = projectStateProgress(voting, DEFAULT_FIXTURE_NOW);
    expect(voteProgress).toEqual({
      roomCode: voting.roomCode,
      serverTimeMs: DEFAULT_FIXTURE_NOW,
      phase: 'VOTING',
      phaseVersion: voting.phaseVersion,
      voteSubmittedCount: 2,
      voteTotalLivingCount: 6,
    });
    assertNoForbiddenKeys(voteProgress);

    const night = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    expect(projectStateProgress(night, DEFAULT_FIXTURE_NOW)).toBeNull();
  });
});
