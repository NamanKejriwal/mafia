import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  JESTER_MIN_PLAYERS,
  gameConfigPatchSchema,
  getSuggestedPreset,
  validateGameConfig,
  type Role,
  type RoomState,
} from '@mafia/shared';
import {
  advancePhaseOnTimeout,
  doctorConfirm,
  endGame,
  forceAdvance,
  kickPlayer,
  killerSelect,
  leaveRoom,
  pauseGame,
  playAgain,
  policeConfirm,
  startGame,
  updateConfig,
  voteConfirm,
} from '../../packages/server/src/engine/gameEngine.js';
import { assignRoles, getTeamForRole } from '../../packages/server/src/engine/roleAssigner.js';
import { evaluateWinCondition } from '../../packages/server/src/engine/winChecker.js';
import { projectGameOverSummary, projectRoomForPlayer } from '../../packages/server/src/projection/stateProjector.js';
import { getVillagersDisplayState } from '../../packages/client/src/screens/lobbyVillagers.js';
import {
  DEFAULT_FIXTURE_NOW,
  makeLobbyRoom,
  makeNightRoom,
  makePlayerId,
  makeVotingRoom,
} from '../fixtures/roomFixtures.js';

function markAllReady(room: RoomState): void {
  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (p) {
      p.isConnected = true;
      p.lobbyReady = p.isHost ? false : true;
    }
  }
}

function advanceThroughNightToDayAnnouncement(room: RoomState, startMs: number): number {
  let now = startMs;
  for (let i = 0; i < 20; i += 1) {
    if (
      room.phase !== 'KILLER_PHASE' &&
      room.phase !== 'DOCTOR_PHASE' &&
      room.phase !== 'POLICE_PHASE' &&
      room.phase !== 'NIGHT_SLEEP'
    ) {
      break;
    }
    now += 30_000;
    const res = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(res.ok).toBe(true);
  }
  return now;
}

describe('Jester role configuration & validation', () => {
  it('defaults to disabled', () => {
    expect(DEFAULT_GAME_CONFIG.jesterEnabled).toBe(false);
    expect(JESTER_MIN_PLAYERS).toBe(7);
  });

  it('parses jesterEnabled in gameConfigPatchSchema', () => {
    expect(gameConfigPatchSchema.safeParse({ jesterEnabled: true }).success).toBe(true);
    expect(gameConfigPatchSchema.safeParse({ jesterEnabled: false }).success).toBe(true);
    expect(gameConfigPatchSchema.safeParse({ jesterEnabled: 'yes' }).success).toBe(false);
  });

  it('allows enabling at 7 players and rejects at 4-6 players', () => {
    for (const n of [4, 5, 6]) {
      const preset = getSuggestedPreset(n);
      const res = validateGameConfig(n, { ...DEFAULT_GAME_CONFIG, ...preset, jesterEnabled: true });
      expect(res.valid).toBe(false);

      const room = makeLobbyRoom(n);
      const updateRes = updateConfig(room, room.playerOrder[0]!, { jesterEnabled: true }, DEFAULT_FIXTURE_NOW);
      expect(updateRes.ok).toBe(false);
      if (!updateRes.ok) {
        expect(updateRes.code).toBe('INVALID_CONFIG');
      }
    }

    const preset7 = getSuggestedPreset(7);
    expect(
      validateGameConfig(7, { ...DEFAULT_GAME_CONFIG, ...preset7, jesterEnabled: true }),
    ).toEqual({ valid: true });

    const room7 = makeLobbyRoom(7);
    const updateRes = updateConfig(room7, room7.playerOrder[0]!, { jesterEnabled: true }, DEFAULT_FIXTURE_NOW);
    expect(updateRes.ok).toBe(true);
    expect(room7.config.jesterEnabled).toBe(true);
  });

  it('excludes Jester from City count during start-of-game Mafia parity validation', () => {
    // 7 players with 3 Killers + 1 Jester leaves only 3 City players -> instant Mafia win (3 >= 3)
    expect(
      validateGameConfig(7, {
        ...DEFAULT_GAME_CONFIG,
        killerCount: 3,
        doctorCount: 0,
        policeCount: 0,
        jesterEnabled: true,
      }).valid,
    ).toBe(false);

    // 7 players with 3 Killers and Jester OFF has 4 City players -> valid
    expect(
      validateGameConfig(7, {
        ...DEFAULT_GAME_CONFIG,
        killerCount: 3,
        doctorCount: 0,
        policeCount: 0,
        jesterEnabled: false,
      }),
    ).toEqual({ valid: true });

    // 7 players with 2 Killers + 1 Jester leaves 4 City players -> valid (2 < 4)
    expect(
      validateGameConfig(7, {
        ...DEFAULT_GAME_CONFIG,
        killerCount: 2,
        doctorCount: 1,
        policeCount: 1,
        jesterEnabled: true,
      }),
    ).toEqual({ valid: true });
  });

  it('subtracts Jester from Villager count in getVillagersDisplayState', () => {
    expect(getVillagersDisplayState(7, 1, 1, 1, false).rawCount).toBe(4);
    expect(getVillagersDisplayState(7, 1, 1, 1, true).rawCount).toBe(3);
  });
});

describe('Jester role assignment', () => {
  it('assigns exactly one Jester and reduces Villager count by one', () => {
    const playerIds = Array.from({ length: 7 }, (_, i) => makePlayerId(i + 1));
    const config = {
      ...DEFAULT_GAME_CONFIG,
      ...getSuggestedPreset(7),
      jesterEnabled: true,
    };

    const assignments = assignRoles(playerIds, config);
    const counts: Record<Role, number> = {
      KILLER: 0,
      DOCTOR: 0,
      POLICE: 0,
      VILLAGER: 0,
      JESTER: 0,
    };
    for (const entry of Object.values(assignments)) {
      counts[entry.role]++;
      expect(entry.team).toBe(getTeamForRole(entry.role));
    }

    expect(counts.JESTER).toBe(1);
    expect(counts.KILLER).toBe(config.killerCount);
    expect(counts.DOCTOR).toBe(config.doctorCount);
    expect(counts.POLICE).toBe(config.policeCount);
    expect(counts.VILLAGER).toBe(7 - (config.killerCount + config.doctorCount + config.policeCount + 1));
    expect(Object.keys(assignments)).toHaveLength(7);
  });

  it('assigns zero Jesters when jesterEnabled is false', () => {
    const playerIds = Array.from({ length: 7 }, (_, i) => makePlayerId(i + 1));
    const config = {
      ...DEFAULT_GAME_CONFIG,
      ...getSuggestedPreset(7),
      jesterEnabled: false,
    };

    const assignments = assignRoles(playerIds, config);
    const jesterCount = Object.values(assignments).filter((a) => a.role === 'JESTER').length;
    expect(jesterCount).toBe(0);
  });
});

describe('Jester Mafia parity & win conditions', () => {
  it('does not count a living Jester as a City player for Mafia parity or City victory', () => {
    // 1 Killer, 1 Villager, 1 Jester -> 1 Killer >= 1 City => MAFIA wins immediately
    const parityRoom = makeNightRoom(['KILLER', 'VILLAGER', 'JESTER'], 'KILLER_PHASE');
    expect(evaluateWinCondition(parityRoom.players)).toBe('MAFIA');

    // 1 Killer, 2 City, 1 Jester -> 1 Killer < 2 City => game continues
    const activeRoom = makeNightRoom(['KILLER', 'DOCTOR', 'VILLAGER', 'JESTER'], 'KILLER_PHASE');
    expect(evaluateWinCondition(activeRoom.players)).toBeNull();

    // 0 Killers, 1 Villager, 1 Jester -> CITY wins (Jester loses while alive)
    const cityWinRoom = makeNightRoom(['VILLAGER', 'JESTER'], 'KILLER_PHASE');
    expect(evaluateWinCondition(cityWinRoom.players)).toBe('CITY');

    // 1 Killer, 0 City, 1 Jester -> MAFIA wins (Jester loses while alive)
    const mafiaWinRoom = makeNightRoom(['KILLER', 'JESTER'], 'KILLER_PHASE');
    expect(evaluateWinCondition(mafiaWinRoom.players)).toBe('MAFIA');
  });

  it('awards solo Jester victory immediately when eliminated by daytime vote', () => {
    const room = makeVotingRoom(1, 'INITIAL', {
      playerCount: 7,
      configOverrides: { jesterEnabled: true },
    });
    const jesterId = room.playerOrder[6]!;
    room.players[jesterId]!.role = 'JESTER';
    room.players[jesterId]!.team = 'JESTER';

    // Everyone else votes for Jester; Jester votes for another player (cannot self-vote)
    const selfVote = voteConfirm(room, jesterId, jesterId, DEFAULT_FIXTURE_NOW);
    expect(selfVote.ok).toBe(false);

    for (const id of room.playerOrder) {
      if (id === jesterId) {
        const res = voteConfirm(room, id, room.playerOrder[0]!, DEFAULT_FIXTURE_NOW);
        expect(res.ok).toBe(true);
      } else {
        const res = voteConfirm(room, id, jesterId, DEFAULT_FIXTURE_NOW);
        expect(res.ok).toBe(true);
        if (id === room.playerOrder[room.playerOrder.length - 1] && res.ok) {
          // Verify exactly one JESTER_WINS cue is emitted on the completing vote
          expect(res.effects.audioCues).toHaveLength(1);
          expect(res.effects.audioCues[0]?.cueId).toBe('JESTER_WINS');
          expect(res.effects.audioCues[0]?.fallbackText).toBe('The Jester wins!');
        }
      }
    }

    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('JESTER');
    expect(room.players[jesterId]!.isAlive).toBe(false);
    expect(room.players[jesterId]!.eliminatedAtPhase).toBe('DAY');
    expect(room.publicHistory.at(-1)?.kind).toBe('DAY_VOTE');
    expect(room.publicHistory.at(-1)?.eliminatedPlayerId).toBe(jesterId);

    // Subsequent timeout or forceAdvance cannot overwrite Jester victory
    const afterTimeout = advancePhaseOnTimeout(room, room.phaseVersion, DEFAULT_FIXTURE_NOW + 60_000);
    expect(afterTimeout.ok).toBe(true);
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('JESTER');

    const afterForce = forceAdvance(room, room.playerOrder[0]!, DEFAULT_FIXTURE_NOW + 60_000);
    expect(afterForce.ok).toBe(false);
    expect(room.winner).toBe('JESTER');
  });

  it('awards Jester victory even when Jester vote-out would coincide with Mafia parity', () => {
    // 1 Killer, 1 City, 1 Jester alive during daytime vote
    const room = makeVotingRoom(1, 'INITIAL', {
      playerCount: 7,
      deadIndices: [1, 2, 3, 4],
      configOverrides: { jesterEnabled: true },
    });
    const killerId = room.playerOrder[0]!;
    const cityId = room.playerOrder[5]!;
    const jesterId = room.playerOrder[6]!;
    room.players[killerId]!.role = 'KILLER';
    room.players[killerId]!.team = 'MAFIA';
    room.players[cityId]!.role = 'VILLAGER';
    room.players[cityId]!.team = 'CITY';
    room.players[jesterId]!.role = 'JESTER';
    room.players[jesterId]!.team = 'JESTER';

    expect(voteConfirm(room, killerId, jesterId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, cityId, jesterId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, jesterId, cityId, DEFAULT_FIXTURE_NOW).ok).toBe(true);

    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('JESTER');
  });

  it('does not award Jester victory on ties, revotes, or skips', () => {
    const room = makeVotingRoom(1, 'INITIAL', {
      playerCount: 7,
      configOverrides: { jesterEnabled: true },
    });
    const jesterId = room.playerOrder[6]!;
    const otherId = room.playerOrder[5]!;
    room.players[jesterId]!.role = 'JESTER';
    room.players[jesterId]!.team = 'JESTER';

    // Round 1 tie between Jester (3) and other (3) + Skip (1)
    expect(voteConfirm(room, room.playerOrder[0]!, jesterId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[1]!, jesterId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[2]!, jesterId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[3]!, otherId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[4]!, otherId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, jesterId, otherId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(voteConfirm(room, otherId, 'SKIP', DEFAULT_FIXTURE_NOW).ok).toBe(true);

    expect(room.phase).toBe('VOTE_TIE_DEFENSE');
    expect(room.winner).toBeNull();
    expect(room.players[jesterId]!.isAlive).toBe(true);

    // Move to revote and force a double tie
    expect(forceAdvance(room, room.playerOrder[0]!, DEFAULT_FIXTURE_NOW + 1_000).ok).toBe(true);
    expect(room.phase).toBe('VOTE_TIE_ROUND');

    expect(voteConfirm(room, room.playerOrder[0]!, jesterId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[1]!, jesterId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[2]!, jesterId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[3]!, otherId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, room.playerOrder[4]!, otherId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, jesterId, otherId, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(voteConfirm(room, otherId, 'SKIP', DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);

    expect(room.phase).toBe('VOTE_RESOLUTION');
    expect(room.winner).toBeNull();
    expect(room.players[jesterId]!.isAlive).toBe(true);
  });

  it('does not award Jester victory when killed at night, and allows Doctor save', () => {
    const roles: Role[] = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER', 'JESTER'];

    // Night kill without save
    const killRoom = makeNightRoom(roles, 'KILLER_PHASE');
    const killerId = killRoom.playerOrder[0]!;
    const jesterId = killRoom.playerOrder[6]!;
    expect(
      killerSelect(killRoom, killerId, { targetId: jesterId, submit: true }, DEFAULT_FIXTURE_NOW).ok,
    ).toBe(true);
    advanceThroughNightToDayAnnouncement(killRoom, DEFAULT_FIXTURE_NOW);

    expect(killRoom.phase).toBe('DAY_ANNOUNCEMENT');
    expect(killRoom.winner).toBeNull();
    expect(killRoom.players[jesterId]!.isAlive).toBe(false);
    expect(killRoom.players[jesterId]!.eliminatedAtPhase).toBe('NIGHT');

    // Night kill WITH Doctor save protects Jester
    const saveRoom = makeNightRoom(roles, 'KILLER_PHASE');
    const sKillerId = saveRoom.playerOrder[0]!;
    const sDoctorId = saveRoom.playerOrder[1]!;
    const sJesterId = saveRoom.playerOrder[6]!;
    expect(
      killerSelect(saveRoom, sKillerId, { targetId: sJesterId, submit: true }, DEFAULT_FIXTURE_NOW).ok,
    ).toBe(true);
    let now = DEFAULT_FIXTURE_NOW + 5_000;
    advancePhaseOnTimeout(saveRoom, saveRoom.phaseVersion, now); // NIGHT_SLEEP
    now += 10_000;
    advancePhaseOnTimeout(saveRoom, saveRoom.phaseVersion, now); // DOCTOR_PHASE
    expect(saveRoom.phase).toBe('DOCTOR_PHASE');
    expect(doctorConfirm(saveRoom, sDoctorId, sJesterId, now).ok).toBe(true);
    advanceThroughNightToDayAnnouncement(saveRoom, now);

    expect(saveRoom.phase).toBe('DAY_ANNOUNCEMENT');
    expect(saveRoom.winner).toBeNull();
    expect(saveRoom.players[sJesterId]!.isAlive).toBe(true);
  });

  it('reports Not a Killer (isKiller: false) when Police investigates Jester', () => {
    const roles: Role[] = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER', 'JESTER'];
    const room = makeNightRoom(roles, 'POLICE_PHASE');
    const policeId = room.playerOrder[2]!;
    const jesterId = room.playerOrder[6]!;

    const res = policeConfirm(room, policeId, jesterId, DEFAULT_FIXTURE_NOW);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.effects.policeResultTo?.dto.isKiller).toBe(false);
      expect(res.effects.policeResultTo?.dto.targetId).toBe(jesterId);
    }
  });

  it('does not award Jester victory when kicked while paused or when host ends game', () => {
    const roles: Role[] = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER', 'JESTER'];
    const room = makeNightRoom(roles, 'KILLER_PHASE');
    const hostId = room.playerOrder[0]!;
    const jesterId = room.playerOrder[6]!;

    expect(pauseGame(room, hostId, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    const kickRes = kickPlayer(room, hostId, jesterId, DEFAULT_FIXTURE_NOW + 100);
    expect(kickRes.ok).toBe(true);
    expect(room.winner).toBeNull();
    expect(room.players[jesterId]!.isAlive).toBe(false);
    // Active game config must NOT be silently modified when dropping below 7
    expect(room.config.jesterEnabled).toBe(true);

    const endRes = endGame(room, hostId, DEFAULT_FIXTURE_NOW + 200);
    expect(endRes.ok).toBe(true);
    expect(room.winner).toBe('HOST_ENDED');

    // Returning to lobby with fewer than 7 players automatically disables Jester
    const backRes = playAgain(room, hostId, DEFAULT_FIXTURE_NOW + 300);
    expect(backRes.ok).toBe(true);
    expect(room.phase).toBe('LOBBY');
    expect(room.playerOrder.length).toBe(6);
    expect(room.config.jesterEnabled).toBe(false);
  });
});

describe('Lobby auto-disable & state projection', () => {
  it('automatically disables Jester and broadcasts snapshot when lobby drops below 7 via leave or kick', () => {
    const roomLeave = makeLobbyRoom(7, { jesterEnabled: true });
    const leaveRes = leaveRoom(roomLeave, roomLeave.playerOrder[6]!, DEFAULT_FIXTURE_NOW);
    expect(leaveRes.ok).toBe(true);
    if (leaveRes.ok) {
      expect(roomLeave.playerOrder).toHaveLength(6);
      expect(roomLeave.config.jesterEnabled).toBe(false);
      expect(roomLeave.jesterAutoDisabledAt).toBe(DEFAULT_FIXTURE_NOW);
      expect(leaveRes.effects.snapshotAll).toBe(true);
      expect(projectRoomForPlayer(roomLeave, roomLeave.playerOrder[0]!, DEFAULT_FIXTURE_NOW).jesterAutoDisabledAt).toBe(DEFAULT_FIXTURE_NOW);
      expect(projectRoomForPlayer(roomLeave, roomLeave.playerOrder[1]!, DEFAULT_FIXTURE_NOW).jesterAutoDisabledAt).toBeUndefined();
    }

    const roomKick = makeLobbyRoom(7, { jesterEnabled: true });
    const kickRes = kickPlayer(roomKick, roomKick.playerOrder[0]!, roomKick.playerOrder[6]!, DEFAULT_FIXTURE_NOW);
    expect(kickRes.ok).toBe(true);
    if (kickRes.ok) {
      expect(roomKick.playerOrder).toHaveLength(6);
      expect(roomKick.config.jesterEnabled).toBe(false);
      expect(roomKick.jesterAutoDisabledAt).toBe(DEFAULT_FIXTURE_NOW);
      expect(kickRes.effects.snapshotAll).toBe(true);
    }
  });

  it('preserves Jester role, team, and config in reconnect snapshots without leaking private info', () => {
    const room = makeLobbyRoom(7, { ...getSuggestedPreset(7), jesterEnabled: true });
    markAllReady(room);
    const startRes = startGame(room, room.playerOrder[0]!, DEFAULT_FIXTURE_NOW);
    expect(startRes.ok).toBe(true);

    const jesterId = room.playerOrder.find((id) => room.players[id]?.role === 'JESTER')!;
    expect(jesterId).toBeTruthy();

    const snap = projectRoomForPlayer(room, jesterId, DEFAULT_FIXTURE_NOW);
    expect(snap.config.jesterEnabled).toBe(true);
    expect(snap.me.role).toBe('JESTER');
    expect(snap.me.team).toBe('JESTER');
    expect(snap.me.fellowKillerIds).toBeUndefined();
    expect(snap.me.myInvestigations).toBeUndefined();

    // Non-jester players must not see Jester's role during active match
    const otherId = room.playerOrder.find((id) => id !== jesterId)!;
    const otherSnap = projectRoomForPlayer(room, otherId, DEFAULT_FIXTURE_NOW);
    const jesterPublic = otherSnap.players.find((p) => p.id === jesterId);
    expect(jesterPublic?.revealedRole).toBeUndefined();

    // On GAME_OVER, GameOverSummary includes Jester role, team, and winner
    room.phase = 'GAME_OVER';
    room.winner = 'JESTER';
    const summary = projectGameOverSummary(room);
    expect(summary.winner).toBe('JESTER');
    expect(summary.players.find((p) => p.id === jesterId)).toMatchObject({
      role: 'JESTER',
      team: 'JESTER',
    });
  });
});
