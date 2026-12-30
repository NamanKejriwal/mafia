import { DemoBotRunner } from '../../packages/server/src/services/demoBotRunner.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DAY_ANNOUNCEMENT_MS,
  DOCTOR_POST_CONFIRM_MS,
  KILLER_POST_CONFIRM_MS,
  NIGHT_1_START_MS,
  NIGHT_SLEEP_MS,
  NIGHT_START_MS,
  POLICE_POST_CONFIRM_MS,
  VOTE_RESOLUTION_MS,
  VOTE_TIE_DEFENSE_MS,
} from '@mafia/shared';
import {
  DEFAULT_FIXTURE_NOW,
  makeLobbyRoom,
  makeNightRoom,
  makePlayerId,
  makeVotingRoom,
} from '../fixtures/roomFixtures.js';
import {
  ackRole,
  advancePhaseOnTimeout,
  computeDecoyDurationMs,
  doctorConfirm,
  endDiscussionEarly,
  endGame,
  forceAdvance,
  getAudioCueFallbackText,
  kickPlayer,
  killerConfirm,
  killerSelect,
  leaveRoom,
  pauseGame,
  playAgain,
  policeConfirm,
  restartToLobby,
  resumeGame,
  setLobbyReady,
  setNightPhaseOrderOverrideForTesting,
  startGame,
  updateConfig,
  voteConfirm,
} from '../../packages/server/src/engine/gameEngine.js';

function idsByRole(room: ReturnType<typeof makeLobbyRoom>, role: string): string[] {
  return room.playerOrder.filter((id) => room.players[id]!.role === role);
}

describe('GameEngine', () => {
  beforeEach(() => {
    setNightPhaseOrderOverrideForTesting(['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE']);
  });

  afterEach(() => {
    setNightPhaseOrderOverrideForTesting(null);
  });

  it('provides non-empty public fallback text for every AudioCueId', () => {
    const cueIds = [
      'NIGHT_FALL',
      'KILLERS_WAKE',
      'KILLERS_SLEEP',
      'DOCTOR_WAKE',
      'DOCTOR_SLEEP',
      'POLICE_WAKE',
      'POLICE_SLEEP',
      'DAWN_WAKE',
      'PLAYER_ELIMINATED_NIGHT',
      'NOBODY_DIED',
      'CITY_WINS',
      'MAFIA_WINS',
      'CHIME_SOFT',
    ] as const;
    for (const cueId of cueIds) {
      expect(getAudioCueFallbackText(cueId).length).toBeGreaterThan(0);
    }
    expect(getAudioCueFallbackText('PLAYER_ELIMINATED_NIGHT', 'Priya')).toContain('Priya');
  });

  it('uses edited demo timers as deadlines and still completes confirmed phases early', () => {
    let now = DEFAULT_FIXTURE_NOW;
    const room = makeLobbyRoom(4);
    const host = makePlayerId(1);
    new DemoBotRunner().createBotsForRoom(room, 4, 'RANDOM', now);
    expect(room.config).toMatchObject({
      wakeBufferSec: 3, nightActionSec: 18, discussionSec: 45, votingSec: 25,
    });
    const timers = { wakeBufferSec: 8, nightActionSec: 37, discussionSec: 77, votingSec: 41 };
    expect(updateConfig(room, host, timers, now).ok).toBe(true);
    expect(updateConfig(room, host, { gameMode: 'CLASSIC' }, now).ok).toBe(true);
    for (const id of room.playerOrder.slice(1)) setLobbyReady(room, id, true, now);
    expect(startGame(room, host, now).ok).toBe(true);
    for (const id of room.playerOrder) ackRole(room, id, now);

    const advance = (phase: string) => {
      now = room.phaseEndsAt!;
      expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
      expect(room.phase).toBe(phase);
    };
    advance('KILLER_PHASE');
    expect(room.wakeBufferEndsAt).toBe(now + 8_000);
    expect(room.phaseEndsAt).toBe(now + 45_000);
    const doctor = idsByRole(room, 'DOCTOR')[0]!;
    for (const id of idsByRole(room, 'KILLER')) {
      expect(killerSelect(room, id, { targetId: doctor, submit: true }, now + 9000).ok).toBe(true);
    }
    for (const id of idsByRole(room, 'KILLER')) {
      expect(killerConfirm(room, id, now + 10000).ok).toBe(true);
    }
    expect(room.phaseEndsAt).toBe(now + 45_000);
    expect(room.internalPhaseEndsAt).toBe(now + 9_000 + KILLER_POST_CONFIRM_MS);
    advance('NIGHT_SLEEP');
    advance('DOCTOR_PHASE');
    expect(room.phaseEndsAt).toBe(now + 45_000);
    expect(doctorConfirm(room, doctor, doctor, now + 9000).ok).toBe(true);
    expect(room.phaseEndsAt).toBe(now + 45_000);
    expect(room.internalPhaseEndsAt).toBe(now + 9_000 + DOCTOR_POST_CONFIRM_MS);
    advance('NIGHT_SLEEP');
    advance('POLICE_PHASE');
    expect(room.phaseEndsAt).toBe(now + 45_000);
    advance('NIGHT_SLEEP');
    advance('DAY_ANNOUNCEMENT');
    advance('DISCUSSION');
    expect(room.phaseEndsAt).toBe(now + 77_000);
    advance('VOTING');
    expect(room.phaseEndsAt).toBe(now + 41_000);
    for (const id of room.playerOrder) {
      expect(voteConfirm(room, id, 'SKIP', now + 1000).ok).toBe(true);
    }
    expect(room.phase).toBe('VOTE_RESOLUTION');
    advance('NIGHT_START');
    advance('KILLER_PHASE');
    expect(room.wakeBufferEndsAt).toBe(now + 8_000);
    expect(room.phaseEndsAt).toBe(now + 45_000);
    expect(room.config).toMatchObject(timers);
  });

  it.each(['KILLER_PHASE', 'DOCTOR_PHASE'] as const)('resumes the post-confirm %s wind-down', (phase) => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], phase);
    const host = makePlayerId(1);
    const doctor = makePlayerId(2);
    const now = DEFAULT_FIXTURE_NOW + 8_000;
    const postMs = phase === 'KILLER_PHASE' ? KILLER_POST_CONFIRM_MS : DOCTOR_POST_CONFIRM_MS;
    if (phase === 'KILLER_PHASE') {
      expect(killerSelect(room, host, { targetId: doctor, submit: true }, now).ok).toBe(true);
      expect(killerConfirm(room, host, now).ok).toBe(true);
    } else {
      expect(doctorConfirm(room, doctor, doctor, now).ok).toBe(true);
    }
    expect(room.phaseEndsAt).toBe(DEFAULT_FIXTURE_NOW + 23_000);
    expect(room.internalPhaseEndsAt).toBe(now + postMs);
    expect(pauseGame(room, host, now + 1_000).ok).toBe(true);
    expect(resumeGame(room, host, now + 20_000).ok).toBe(true);
    expect(room.phaseEndsAt).toBe(DEFAULT_FIXTURE_NOW + 42_000);
    expect(room.internalPhaseEndsAt).toBe(now + 19_000 + postMs);
    expect(room.wakeBufferEndsAt).toBe(now + 20_000);
  });

  it('requires a connected host but only guests need explicit readiness', () => {
    const room = makeLobbyRoom(4);
    const host = makePlayerId(1);
    const now = DEFAULT_FIXTURE_NOW;
    expect(setLobbyReady(room, host, true, now).ok).toBe(true);
    expect(room.players[host]!.lobbyReady).toBe(false);
    expect(startGame(room, host, now)).toMatchObject({ code: 'PLAYERS_NOT_READY' });
    for (const id of room.playerOrder.slice(1)) setLobbyReady(room, id, true, now);
    room.players[host]!.isConnected = false;
    expect(startGame(room, host, now)).toMatchObject({ code: 'PLAYERS_NOT_READY' });
    room.players[host]!.isConnected = true;
    expect(startGame(room, host, now).ok).toBe(true);
  });

  it('walks a complete 8-player match from LOBBY through GAME_OVER and Play Again', () => {
    let now = DEFAULT_FIXTURE_NOW;
    const room = makeLobbyRoom(8, { wakeBufferSec: 5, nightActionSec: 30, discussionSec: 120, votingSec: 45 }, now);
    const hostId = makePlayerId(1);

    // Non-host cannot update config
    const badCfg = updateConfig(room, makePlayerId(2), { gameMode: 'MASKED' }, now);
    expect(badCfg).toMatchObject({ ok: false, code: 'FORBIDDEN_HOST_ONLY' });

    const okCfg = updateConfig(room, hostId, { gameMode: 'MASKED', tieBreakRule: 'RUNOFF' }, now);
    expect(okCfg.ok).toBe(true);
    expect(room.config.gameMode).toBe('MASKED');

    // Start game
    for (const id of room.playerOrder.slice(1)) setLobbyReady(room, id, true, now);
    const started = startGame(room, hostId, now);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(room.phase).toBe('ROLE_REVEAL');
    expect(started.effects.snapshotAll).toBe(true);
    expect(started.effects.killersJoin.length).toBe(2);

    const killers = idsByRole(room, 'KILLER');
    const doctors = idsByRole(room, 'DOCTOR');
    const police = idsByRole(room, 'POLICE');
    const villagers = idsByRole(room, 'VILLAGER');
    expect(killers).toHaveLength(2);
    expect(doctors).toHaveLength(1);
    expect(police).toHaveLength(1);
    expect(villagers).toHaveLength(4);

    // Idempotent role ack; transitions only when all players ack
    for (let i = 0; i < room.playerOrder.length - 1; i++) {
      const id = room.playerOrder[i]!;
      const ack = ackRole(room, id, now);
      expect(ack.ok).toBe(true);
      expect(room.phase).toBe('ROLE_REVEAL');
    }
    const repeatAck = ackRole(room, room.playerOrder[0]!, now);
    expect(repeatAck.ok).toBe(true);
    expect(room.phase).toBe('ROLE_REVEAL');

    const lastAck = ackRole(room, room.playerOrder[room.playerOrder.length - 1]!, now);
    expect(lastAck.ok).toBe(true);
    if (!lastAck.ok) return;
    expect(room.phase).toBe('NIGHT_START');
    expect(room.roundNumber).toBe(1);
    expect(lastAck.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: NIGHT_1_START_MS,
    });
    expect(lastAck.effects.audioCues.map((c) => c.cueId)).toEqual(['NIGHT_FALL']);

    // NIGHT_START -> KILLER_PHASE (fixed 5s + 30s)
    now += NIGHT_1_START_MS;
    const toKiller = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toKiller.ok).toBe(true);
    if (!toKiller.ok) return;
    expect(toKiller.room).toBe(room);
    expect(room.phase).toBe('KILLER_PHASE');
    expect(room.wakeBufferEndsAt).toBe(now + 5_000);
    expect(room.phaseEndsAt).toBe(now + 35_000);
    expect(toKiller.effects.killerGridBroadcast).toBe(true);
    expect(toKiller.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: 35_000,
    });
    expect(toKiller.effects.audioCues.map((c) => c.cueId)).toEqual(['KILLERS_WAKE']);

    // Accept killer action during wake buffer; unanimity locks early WITHOUT shortening timer
    const targetV1 = villagers[0]!;
    const ks1 = killerSelect(room, killers[0]!, { targetId: targetV1, signal: 'POLICE_Q', submit: true }, now + 1_000);
    expect(ks1.ok).toBe(true);
    if (!ks1.ok) return;
    expect(ks1.effects.killerGridBroadcast).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();

    const savedPhaseEndsAt = room.phaseEndsAt;
    const ks2 = killerSelect(room, killers[1]!, { targetId: targetV1, submit: true }, now + 6_000);
    expect(ks2.ok).toBe(true);
    if (!ks2.ok) return;
    expect(room.night!.killerLockedTargetId).toBe(targetV1);
    expect(room.night!.killerConfirmedIds).toEqual([...killers]);
    expect(room.phaseEndsAt).toBe(savedPhaseEndsAt); // nominal clock preserved for sleepers
    expect(room.internalPhaseEndsAt).toBe(now + 6_000 + KILLER_POST_CONFIRM_MS);
    expect(ks2.effects.snapshotAll).toBe(false);
    expect(ks2.effects.snapshotTo.sort()).toEqual([...killers].sort());

    // Post-lock change rejected
    const ksLate = killerSelect(room, killers[0]!, { targetId: villagers[1]! }, now + 7_000);
    expect(ksLate).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED' });

    // Legacy killerConfirm calls are idempotent no-ops after unanimous lock auto-confirmed
    expect(ks2.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: KILLER_POST_CONFIRM_MS,
    });
    const c1 = killerConfirm(room, killers[0]!, now + 7_500);
    expect(c1.ok).toBe(true);
    const c2 = killerConfirm(room, killers[1]!, now + 8_000);
    expect(c2.ok).toBe(true);
    if (!c2.ok) return;
    expect(c2.effects.snapshotAll).toBe(false);
    expect(c2.effects.timerSpec).toBeNull();
    expect(room.phaseEndsAt).toBe(savedPhaseEndsAt);
    expect(room.internalPhaseEndsAt).toBe(now + 6_000 + KILLER_POST_CONFIRM_MS);

    // KILLER_PHASE timeout commits target, wipes selections/confirmedIds, enters NIGHT_SLEEP with KILLERS_SLEEP
    now = room.internalPhaseEndsAt!;
    const toKillerSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toKillerSleep.ok).toBe(true);
    if (!toKillerSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(room.night!.resolvedKillerTargetId).toBe(targetV1);
    expect(room.night!.killerSelections).toEqual({});
    expect(room.night!.killerLockedTargetId).toBeNull();
    expect(room.night!.killerConfirmedIds).toEqual([]);
    expect(toKillerSleep.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: NIGHT_SLEEP_MS,
    });
    expect(toKillerSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['KILLERS_SLEEP']);

    now = room.phaseEndsAt!;
    const toDoctor = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDoctor.ok).toBe(true);
    if (!toDoctor.ok) return;
    expect(room.phase).toBe('DOCTOR_PHASE');
    expect(toDoctor.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: 35_000,
    });
    expect(toDoctor.effects.audioCues.map((c) => c.cueId)).toEqual(['DOCTOR_WAKE']);

    // Doctor self-save succeeds; duplicate rejected
    const docSave = doctorConfirm(room, doctors[0]!, doctors[0]!, now + 8_000);
    expect(docSave.ok).toBe(true);
    expect(doctorConfirm(room, doctors[0]!, targetV1, now + 9_000)).toMatchObject({
      ok: false,
      code: 'ALREADY_SUBMITTED',
    });

    // DOCTOR_PHASE -> NIGHT_SLEEP (8s) -> POLICE_PHASE
    now = room.phaseEndsAt!;
    const toDoctorSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDoctorSleep.ok).toBe(true);
    if (!toDoctorSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(toDoctorSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['DOCTOR_SLEEP']);

    now = room.phaseEndsAt!;
    const toPolice = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toPolice.ok).toBe(true);
    if (!toPolice.ok) return;
    expect(room.phase).toBe('POLICE_PHASE');
    expect(toPolice.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_WAKE']);

    // Police self-check rejected
    expect(policeConfirm(room, police[0]!, police[0]!, now + 2_000)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });

    // Police checks Killer -> private policeResultTo + 8s post-confirm internal wind-down
    const polCheck = policeConfirm(room, police[0]!, killers[0]!, now + 6_000);
    expect(polCheck.ok).toBe(true);
    if (!polCheck.ok) return;
    expect(polCheck.effects.snapshotAll).toBe(false);
    expect(polCheck.effects.snapshotTo).toEqual([police[0]!]);
    expect(room.internalPhaseEndsAt).toBe(now + 6_000 + POLICE_POST_CONFIRM_MS);
    expect(polCheck.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: POLICE_POST_CONFIRM_MS,
    });
    expect(polCheck.effects.policeResultTo).toEqual({
      playerId: police[0]!,
      dto: {
        nightNumber: 1,
        targetId: killers[0]!,
        targetName: room.players[killers[0]!]!.displayName,
        isKiller: true,
      },
    });

    // POLICE_PHASE -> NIGHT_SLEEP (8s) -> DAY_ANNOUNCEMENT (targetV1 eliminated)
    now = room.phaseEndsAt!;
    const toPoliceSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toPoliceSleep.ok).toBe(true);
    if (!toPoliceSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(toPoliceSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_SLEEP']);

    now = room.phaseEndsAt!;
    const toDawn = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDawn.ok).toBe(true);
    if (!toDawn.ok) return;
    expect(room.phase).toBe('DAY_ANNOUNCEMENT');
    expect(room.players[targetV1]!.isAlive).toBe(false);
    expect(room.players[targetV1]!.eliminatedAtPhase).toBe('NIGHT');
    expect(room.players[targetV1]!.eliminatedAtNight).toBe(1);
    expect(toDawn.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: DAY_ANNOUNCEMENT_MS,
    });
    expect(toDawn.effects.audioCues.map((c) => c.cueId)).toEqual([
      'DAWN_WAKE',
      'PLAYER_ELIMINATED_NIGHT',
    ]);
    expect(toDawn.effects.audioCues[1]!.playerName).toBe(room.players[targetV1]!.displayName);

    // DAY_ANNOUNCEMENT -> DISCUSSION -> Host ends early -> VOTING
    now += DAY_ANNOUNCEMENT_MS;
    const toDisc = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDisc.ok).toBe(true);
    expect(room.phase).toBe('DISCUSSION');

    const toVote = endDiscussionEarly(room, hostId, now + 5_000);
    expect(toVote.ok).toBe(true);
    expect(room.phase).toBe('VOTING');
    expect(room.vote!.mode).toBe('INITIAL');

    // First vote ties killers[0] and villagers[1] (3 each, 1 skip) -> VOTE_TIE_DEFENSE -> VOTE_TIE_ROUND (RUNOFF)
    const living = room.playerOrder.filter((id) => room.players[id]!.isAlive);
    expect(living).toHaveLength(7);
    const v2 = villagers[1]!;
    voteConfirm(room, killers[0]!, v2, now);
    voteConfirm(room, killers[1]!, v2, now);
    voteConfirm(room, villagers[2]!, v2, now);
    voteConfirm(room, v2, killers[0]!, now);
    voteConfirm(room, doctors[0]!, killers[0]!, now);
    voteConfirm(room, police[0]!, killers[0]!, now);
    const tieTrigger = voteConfirm(room, villagers[3]!, 'SKIP', now);
    expect(tieTrigger.ok).toBe(true);
    if (!tieTrigger.ok) return;
    expect(room.phase).toBe('VOTE_TIE_DEFENSE');
    expect(tieTrigger.effects.audioCues.map((c) => c.cueId)).toEqual(['CHIME_SOFT']);
    expect(tieTrigger.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: VOTE_TIE_DEFENSE_MS,
    });
    expect(room.publicHistory[room.publicHistory.length - 1]).toMatchObject({
      kind: 'DAY_VOTE',
      number: 1,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      voteRound: 1,
      voteTally: { [v2]: 3, [killers[0]!]: 3, SKIP: 1 },
    });
    expect(room.publicHistory[room.publicHistory.length - 1]?.voteBreakdown?.[v2]).toHaveLength(3);
    expect(room.publicHistory[room.publicHistory.length - 1]?.voteBreakdown?.[killers[0]!]).toHaveLength(3);
    expect(room.publicHistory[room.publicHistory.length - 1]?.voteBreakdown?.SKIP).toHaveLength(1);
    expect(room.vote!.round).toBe(2);
    expect(room.vote!.mode).toBe('RUNOFF');
    expect(room.vote!.allowSkip).toBe(true);
    expect(room.vote!.eligibleCandidateIds.sort()).toEqual([killers[0]!, v2].sort());

    now += VOTE_TIE_DEFENSE_MS;
    const toTieRound = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toTieRound.ok).toBe(true);
    expect(room.phase).toBe('VOTE_TIE_ROUND');

    // Ineligible candidate rejected in RUNOFF
    expect(voteConfirm(room, doctors[0]!, villagers[2]!, now)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });

    // Self-vote rejected in RUNOFF
    expect(voteConfirm(room, killers[0]!, killers[0]!, now)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });

    // Eliminate killers[0] in Runoff -> VOTE_RESOLUTION -> NIGHT_START
    let lastRunoffVote;
    for (const voterId of living) {
      const target = voterId === killers[0] ? 'SKIP' : killers[0]!;
      lastRunoffVote = voteConfirm(room, voterId, target, now);
      expect(lastRunoffVote.ok).toBe(true);
    }
    expect(room.players[killers[0]!]!.isAlive).toBe(false);
    expect(room.players[killers[0]!]!.eliminatedAtPhase).toBe('DAY');
    expect(room.phase).toBe('VOTE_RESOLUTION');
    if (lastRunoffVote && lastRunoffVote.ok) {
      expect(lastRunoffVote.effects.audioCues.map((c) => c.cueId)).toEqual(['CHIME_SOFT']);
      expect(lastRunoffVote.effects.timerSpec).toEqual({
        action: 'SCHEDULE',
        phaseVersion: room.phaseVersion,
        durationMs: VOTE_RESOLUTION_MS,
      });
    }
    now += VOTE_RESOLUTION_MS;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_START');
    expect(room.roundNumber).toBe(2);

    // Eliminate final Killer -> VOTE_RESOLUTION -> CITY wins -> GAME_OVER
    room.phase = 'VOTING';
    room.phaseEndsAt = now + 60_000;
    room.vote = {
      round: 1,
      mode: 'INITIAL',
      eligibleCandidateIds: room.playerOrder.filter((id) => room.players[id]!.isAlive),
      allowSkip: true,
      votes: {},
      lastTally: null,
      tiedPlayerIds: [],
    };
    const livingNow = room.playerOrder.filter((id) => room.players[id]!.isAlive);
    for (const voterId of livingNow) {
      const target = voterId === killers[1] ? 'SKIP' : killers[1]!;
      const res = voteConfirm(room, voterId, target, now + 10_000);
      expect(res.ok).toBe(true);
    }
    expect(room.phase).toBe('VOTE_RESOLUTION');
    const toGameOver = advancePhaseOnTimeout(room, room.phaseVersion, now + 10_000 + VOTE_RESOLUTION_MS);
    expect(toGameOver.ok).toBe(true);
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('CITY');
    expect(room.night).toBeNull();
    expect(room.vote).toBeNull();
    expect(room.lastAudioCue?.cueId).toBe('CITY_WINS');

    // Play Again returns cleanly to LOBBY preserving players and config
    const replayed = playAgain(room, hostId, now + 20_000);
    expect(replayed.ok).toBe(true);
    expect(room.phase).toBe('LOBBY');
    expect(room.playerOrder).toHaveLength(8);
    expect(room.config.gameMode).toBe('MASKED');
    expect(room.winner).toBeNull();
    expect(room.night).toBeNull();
    expect(room.vote).toBeNull();
    expect(room.publicHistory).toEqual([]);
    expect(room.privateNightHistory).toEqual([]);
    expect(room.roundNumber).toBe(0);
    expect(room.playerOrder.every((id) => room.players[id]!.isAlive && room.players[id]!.role === null)).toBe(true);
  });

  it('never skips DOCTOR_PHASE or POLICE_PHASE when all Doctors and Police are dead', () => {
    const room = makeNightRoom(
      ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'],
      'KILLER_PHASE',
      { deadIndices: [1, 2], configOverrides: { wakeBufferSec: 5, nightActionSec: 30 } },
    );
    let now = room.phaseEndsAt!;

    const toKillerSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toKillerSleep.ok).toBe(true);
    if (!toKillerSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(toKillerSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['KILLERS_SLEEP']);
    now = room.phaseEndsAt!;

    const toDoc = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDoc.ok).toBe(true);
    if (!toDoc.ok) return;
    expect(room.phase).toBe('DOCTOR_PHASE');
    expect(room.phaseEndsAt).toBe(now + 35_000);
    expect(room.internalPhaseEndsAt).not.toBeNull();
    expect(toDoc.effects.timerSpec?.action).toBe('SCHEDULE');
    if (toDoc.effects.timerSpec?.action === 'SCHEDULE') {
      expect(toDoc.effects.timerSpec.durationMs).toBeGreaterThanOrEqual(8_000);
      expect(toDoc.effects.timerSpec.durationMs).toBeLessThanOrEqual(35_000);
      expect(room.internalPhaseEndsAt).toBe(now + toDoc.effects.timerSpec.durationMs);
    }
    expect(toDoc.effects.audioCues.map((c) => c.cueId)).toEqual(['DOCTOR_WAKE']);

    now = room.internalPhaseEndsAt!;
    const toDocSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDocSleep.ok).toBe(true);
    if (!toDocSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(toDocSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['DOCTOR_SLEEP']);
    now = room.phaseEndsAt!;

    const toPol = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toPol.ok).toBe(true);
    if (!toPol.ok) return;
    expect(room.phase).toBe('POLICE_PHASE');
    expect(room.phaseEndsAt).toBe(now + 35_000);
    expect(room.internalPhaseEndsAt).not.toBeNull();
    expect(toPol.effects.timerSpec?.action).toBe('SCHEDULE');
    if (toPol.effects.timerSpec?.action === 'SCHEDULE') {
      expect(toPol.effects.timerSpec.durationMs).toBeGreaterThanOrEqual(11_000);
      expect(toPol.effects.timerSpec.durationMs).toBeLessThanOrEqual(35_000);
      expect(room.internalPhaseEndsAt).toBe(now + toPol.effects.timerSpec.durationMs);
    }
    expect(toPol.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_WAKE']);

    now = room.internalPhaseEndsAt!;
    const toPolSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toPolSleep.ok).toBe(true);
    if (!toPolSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(toPolSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_SLEEP']);
    now = room.phaseEndsAt!;

    const toDawn = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(toDawn.ok).toBe(true);
    if (!toDawn.ok) return;
    expect(room.phase).toBe('DAY_ANNOUNCEMENT');
    expect(toDawn.effects.audioCues.map((c) => c.cueId)).toEqual([
      'DAWN_WAKE',
      'NOBODY_DIED',
    ]);
  });

  it('triggers MAFIA win at dawn parity and emits MAFIA_WINS cue', () => {
    const room = makeNightRoom(['KILLER', 'VILLAGER', 'VILLAGER'], 'POLICE_PHASE');
    room.night!.resolvedKillerTargetId = makePlayerId(2);
    const sleep = advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!);
    expect(sleep.ok).toBe(true);
    if (!sleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(sleep.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_SLEEP']);
    const res = advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('MAFIA');
    expect(room.night).toBeNull();
    expect(room.vote).toBeNull();
    expect(res.effects.timerSpec).toEqual({ action: 'CANCEL', phaseVersion: room.phaseVersion });
    expect(res.effects.audioCues.map((c) => c.cueId)).toEqual(['MAFIA_WINS']);
    expect(res.effects.killersLeave).toContain(makePlayerId(1));
  });

  it('enforces RBAC, dead/wrong-phase, expired-time, and stale phaseVersion guards without mutating state', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      deadIndices: [3],
    });
    const k1 = makePlayerId(1);
    const d1 = makePlayerId(2);
    const p1 = makePlayerId(3);
    const deadV = makePlayerId(4);

    // Unknown actor
    expect(ackRole(room, makePlayerId(99), DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'UNAUTHORIZED',
    });

    // Wrong role
    expect(killerSelect(room, d1, { targetId: p1 }, DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_ROLE',
    });

    // Wrong phase
    expect(doctorConfirm(room, d1, p1, DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'WRONG_PHASE',
    });

    // Dead player
    expect(killerSelect(room, deadV, { targetId: p1 }, DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'PLAYER_DEAD',
    });

    // Invalid target (self or killer or dead)
    expect(killerSelect(room, k1, { targetId: k1 }, DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });
    expect(killerSelect(room, k1, { targetId: deadV }, DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });

    // Time expired
    expect(killerSelect(room, k1, { targetId: p1 }, room.phaseEndsAt! + 1)).toMatchObject({
      ok: false,
      code: 'TIME_EXPIRED',
    });
    expect(room.night!.killerSelections).toEqual({});

    // Stale phaseVersion on timeout no-ops cleanly
    const versionBefore = room.phaseVersion;
    const stale = advancePhaseOnTimeout(room, versionBefore - 1, room.phaseEndsAt!);
    expect(stale.ok).toBe(true);
    expect(room.phase).toBe('KILLER_PHASE');
    expect(room.phaseVersion).toBe(versionBefore);
  });

  it('rejects startGame on invalid config without mutating LOBBY', () => {
    const room = makeLobbyRoom(4, { killerCount: 2 });
    const res = startGame(room, makePlayerId(1), DEFAULT_FIXTURE_NOW);
    expect(res).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(room.phase).toBe('LOBBY');
  });

  it('supports Host controls: pause/resume (including host disconnect), forceAdvance, kickPlayer, restartToLobby, endGame', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'], 'KILLER_PHASE');
    const hostId = makePlayerId(1);
    const k1 = makePlayerId(1);
    const p2 = makePlayerId(2);
    const originalEndsAt = room.phaseEndsAt!;
    const originalWakeEndsAt = room.wakeBufferEndsAt!;

    // Non-host rejected
    expect(pauseGame(room, p2, DEFAULT_FIXTURE_NOW + 1_000)).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_HOST_ONLY',
    });

    // Auto-pause from host disconnect preserves remaining wake & phase durations
    const paused = pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 2_000, { byHostDisconnect: true });
    expect(paused.ok).toBe(true);
    expect(room.isPaused).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(true);
    expect(room.pausedWakeBufferRemainingMs).toBe(originalWakeEndsAt - (DEFAULT_FIXTURE_NOW + 2_000));
    expect(room.pausedRemainingMs).toBe(originalEndsAt - (DEFAULT_FIXTURE_NOW + 2_000));

    // Timeout while paused no-ops
    const duringPause = advancePhaseOnTimeout(room, room.phaseVersion, DEFAULT_FIXTURE_NOW + 999_999);
    expect(duringPause.ok).toBe(true);
    expect(room.phase).toBe('KILLER_PHASE');

    // Resume shifts wakeBufferEndsAt and phaseEndsAt forward by paused delta
    const resumeNow = DEFAULT_FIXTURE_NOW + 12_000;
    const resumed = resumeGame(room, hostId, resumeNow);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    expect(room.isPaused).toBe(false);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(room.wakeBufferEndsAt).toBe(resumeNow + (originalWakeEndsAt - (DEFAULT_FIXTURE_NOW + 2_000)));
    expect(room.phaseEndsAt).toBe(resumeNow + (originalEndsAt - (DEFAULT_FIXTURE_NOW + 2_000)));
    expect(resumed.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: originalEndsAt - (DEFAULT_FIXTURE_NOW + 2_000),
    });

    // Force advance works when paused (advances into NIGHT_SLEEP, then DOCTOR_PHASE)
    pauseGame(room, hostId, resumeNow + 1_000);
    const forced = forceAdvance(room, hostId, resumeNow + 2_000);
    expect(forced.ok).toBe(true);
    expect(room.isPaused).toBe(false);
    expect(room.phase).toBe('NIGHT_SLEEP');
    pauseGame(room, hostId, resumeNow + 2_500);
    expect(forceAdvance(room, hostId, resumeNow + 3_000).ok).toBe(true);
    expect(room.phase).toBe('DOCTOR_PHASE');

    // Kick player while paused in active game (kicking Doctor leaves game running)
    pauseGame(room, hostId, resumeNow + 3_000);
    expect(kickPlayer(room, hostId, hostId, resumeNow + 3_000)).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });
    const kicked = kickPlayer(room, hostId, p2, resumeNow + 3_000);
    expect(kicked.ok).toBe(true);
    expect(room.players[p2]!.isAlive).toBe(false);

    // Kicking while paused in LOBBY removes player completely
    const lobby = makeLobbyRoom(6);
    const lobbyKick = kickPlayer(lobby, makePlayerId(1), makePlayerId(6), DEFAULT_FIXTURE_NOW);
    expect(lobbyKick.ok).toBe(true);
    expect(lobby.playerOrder).toHaveLength(5);
    expect(lobby.players[makePlayerId(6)]).toBeUndefined();

    // Host endGame sets winner HOST_ENDED
    const ended = endGame(room, hostId, resumeNow + 4_000);
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('HOST_ENDED');
    expect(room.night).toBeNull();
    expect(room.vote).toBeNull();
    expect(ended.effects.killersLeave).toContain(k1);

    // Host restartToLobby from active game
    const active = makeVotingRoom(1, 'INITIAL');
    const restarted = restartToLobby(active, makePlayerId(1), DEFAULT_FIXTURE_NOW + 5_000);
    expect(restarted.ok).toBe(true);
    expect(active.phase).toBe('LOBBY');
    expect(active.vote).toBeNull();
    expect(active.winner).toBeNull();
  });

  it('cleans up night/vote state on paused kick and prunes kicked players on reset', () => {
    const k1 = makePlayerId(1); // Host Killer
    const k2 = makePlayerId(2);
    const k3 = makePlayerId(3);
    const d1 = makePlayerId(4);
    const p1 = makePlayerId(5);
    const v1 = makePlayerId(6);
    const v2 = makePlayerId(7);
    const v3 = makePlayerId(8);
    const v4 = makePlayerId(9);

    // Kick in KILLER_PHASE removes kicked Killer tap, dead target lock, and triggers unanimity check
    const nightRoom = makeNightRoom(
      ['KILLER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER', 'VILLAGER', 'VILLAGER'],
      'KILLER_PHASE',
    );
    nightRoom.night!.killerSelections = {
      [k1]: { targetId: v1, signal: null, submitted: true, updatedAt: DEFAULT_FIXTURE_NOW },
      [k2]: { targetId: v2, signal: 'DANGEROUS', submitted: true, updatedAt: DEFAULT_FIXTURE_NOW },
      [k3]: { targetId: v1, signal: null, submitted: true, updatedAt: DEFAULT_FIXTURE_NOW },
    };
    nightRoom.night!.doctorSaves = { [d1]: v1 };
    nightRoom.night!.policeChecks = { [p1]: k2 };
    nightRoom.night!.policeResults = { [p1]: { targetId: k2, isKiller: true } };

    pauseGame(nightRoom, k1, DEFAULT_FIXTURE_NOW + 1_000);
    const kickK2 = kickPlayer(nightRoom, k1, k2, DEFAULT_FIXTURE_NOW + 1_500);
    expect(kickK2.ok).toBe(true);
    if (!kickK2.ok) return;
    expect(kickK2.effects.killerGridBroadcast).toBe(true);
    expect(nightRoom.players[k2]!.sessionTokenHash).toBe('');
    expect(nightRoom.night!.killerSelections[k2]).toBeUndefined();
    // Remaining living killers k1 & k3 both selected v1 -> auto-locks
    expect(nightRoom.night!.killerLockedTargetId).toBe(v1);

    // Kicking locked target unlocks and removes selections pointing to it
    const kickV1 = kickPlayer(nightRoom, k1, v1, DEFAULT_FIXTURE_NOW + 1_600);
    expect(kickV1.ok).toBe(true);
    expect(nightRoom.night!.killerLockedTargetId).toBeNull();
    expect(nightRoom.night!.killerSelections).toEqual({});

    // Kicking Doctor/Police clears their maps
    expect(kickPlayer(nightRoom, k1, d1, DEFAULT_FIXTURE_NOW + 1_700).ok).toBe(true);
    expect(nightRoom.night!.doctorSaves[d1]).toBeUndefined();
    expect(kickPlayer(nightRoom, k1, p1, DEFAULT_FIXTURE_NOW + 1_800).ok).toBe(true);
    expect(nightRoom.night!.policeChecks[p1]).toBeUndefined();
    expect(nightRoom.night!.policeResults[p1]).toBeUndefined();

    // Returning to LOBBY prunes kicked players instead of resurrecting them
    const restarted = restartToLobby(nightRoom, k1, DEFAULT_FIXTURE_NOW + 2_000);
    expect(restarted.ok).toBe(true);
    expect(nightRoom.playerOrder).toEqual([k1, k3, v2, v3, v4]);
    expect(nightRoom.players[k2]).toBeUndefined();
    expect(nightRoom.players[v1]).toBeUndefined();

    // Kick in paused VOTE_TIE_ROUND removes from eligibleCandidateIds, tiedPlayerIds, and votes by/for kicked
    const voteRoom = makeVotingRoom(2, 'RUNOFF', { playerCount: 6, tiedIndices: [1, 2] });
    const vp1 = makePlayerId(1);
    const vp2 = makePlayerId(2);
    const vp3 = makePlayerId(3);
    const vp4 = makePlayerId(4);
    voteRoom.vote!.votes = {
      [vp1]: vp2,
      [vp2]: vp3,
      [vp4]: vp2,
    };
    pauseGame(voteRoom, vp1, DEFAULT_FIXTURE_NOW + 1_000);
    const kickVp2 = kickPlayer(voteRoom, vp1, vp2, DEFAULT_FIXTURE_NOW + 1_500);
    expect(kickVp2.ok).toBe(true);
    expect(voteRoom.vote!.eligibleCandidateIds).toEqual([vp3]);
    expect(voteRoom.vote!.tiedPlayerIds).toEqual([vp3]);
    expect(voteRoom.vote!.votes).toEqual({});

    // Kicked player stays pruned on playAgain after GAME_OVER
    expect(endGame(voteRoom, vp1, DEFAULT_FIXTURE_NOW + 2_000).ok).toBe(true);
    expect(playAgain(voteRoom, vp1, DEFAULT_FIXTURE_NOW + 3_000).ok).toBe(true);
    expect(voteRoom.players[vp2]).toBeUndefined();
    expect(voteRoom.playerOrder).not.toContain(vp2);
  });

  it('handles idempotent host-disconnect pause and preserves wakeBufferEndsAt on night resume after expiry', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE', {
      configOverrides: { wakeBufferSec: 5, nightActionSec: 30 },
    });
    const hostId = makePlayerId(1);

    // Manual pause first
    const manual = pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 10_000);
    expect(manual.ok).toBe(true);
    expect(room.pausedByHostDisconnect).toBe(false);
    expect(room.pausedWakeBufferRemainingMs).toBeNull();

    // Second manual pause fails
    expect(pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 11_000)).toMatchObject({
      ok: false,
      code: 'WRONG_PHASE',
    });

    // Host disconnect auto-pause upgrades flag idempotently
    const auto = pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 12_000, { byHostDisconnect: true });
    expect(auto.ok).toBe(true);
    if (!auto.ok) return;
    expect(room.pausedByHostDisconnect).toBe(true);
    expect(auto.effects.snapshotAll).toBe(true);

    // Second auto-pause is a clean no-op
    const auto2 = pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 13_000, { byHostDisconnect: true });
    expect(auto2.ok).toBe(true);
    if (!auto2.ok) return;
    expect(auto2.effects.snapshotAll).toBe(false);

    // Resume after wake buffer already expired keeps wakeBufferEndsAt non-null (resumeNow)
    const resumeNow = DEFAULT_FIXTURE_NOW + 20_000;
    const resumed = resumeGame(room, hostId, resumeNow);
    expect(resumed.ok).toBe(true);
    expect(room.wakeBufferEndsAt).toBe(resumeNow);
    expect(room.phaseEndsAt).toBe(resumeNow + 25_000);
  });

  it('covers remaining config, role action, vote, and host control error branches', () => {
    const now = DEFAULT_FIXTURE_NOW;
    const lobby = makeLobbyRoom(6, {}, now);
    const hostId = makePlayerId(1);
    const p2 = makePlayerId(2);

    // updateConfig bounds & error cases
    expect(updateConfig(lobby, makePlayerId(99), {}, now)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    expect(updateConfig(lobby, hostId, { killerCount: 0 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { doctorCount: -1 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { policeCount: 99 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { wakeBufferSec: 1 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { nightActionSec: 5 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { discussionSec: 10 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(updateConfig(lobby, hostId, { votingSec: 5 }, now)).toMatchObject({ ok: false, code: 'INVALID_CONFIG' });
    expect(
      updateConfig(
        lobby,
        hostId,
        {
          killerCount: 2,
          doctorCount: 1,
          policeCount: 1,
          gameMode: 'CLASSIC',
          tieBreakRule: 'FULL_REVOTE',
          wakeBufferSec: 4,
          nightActionSec: 25,
          discussionSec: 90,
          votingSec: 30,
        },
        now,
      ).ok,
    ).toBe(true);

    // Non-host start / wrong phase / host control guards in LOBBY
    expect(startGame(lobby, makePlayerId(99), now)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    expect(startGame(lobby, p2, now)).toMatchObject({ ok: false, code: 'FORBIDDEN_HOST_ONLY' });
    expect(pauseGame(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(resumeGame(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(endDiscussionEarly(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(forceAdvance(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(restartToLobby(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(endGame(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(playAgain(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(kickPlayer(lobby, hostId, makePlayerId(99), now)).toMatchObject({ ok: false, code: 'INVALID_TARGET' });
    expect(ackRole(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });

    // Start game -> test startGame WRONG_PHASE and dead ackRole, forceAdvance from ROLE_REVEAL
    for (const id of lobby.playerOrder.slice(1)) setLobbyReady(lobby, id, true, now);
    expect(startGame(lobby, hostId, now).ok).toBe(true);
    expect(startGame(lobby, hostId, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(updateConfig(lobby, hostId, { killerCount: 1 }, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(kickPlayer(lobby, hostId, p2, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    lobby.players[p2]!.isAlive = false;
    expect(ackRole(lobby, p2, now)).toMatchObject({ ok: false, code: 'PLAYER_DEAD' });
    expect(forceAdvance(lobby, p2, now)).toMatchObject({ ok: false, code: 'FORBIDDEN_HOST_ONLY' });
    expect(forceAdvance(lobby, hostId, now).ok).toBe(true);
    expect(lobby.phase).toBe('NIGHT_START');

    // doctorConfirm / policeConfirm full error guards
    const docRoom = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE', {
      deadIndices: [3],
    });
    const [k1, d1, pol1, deadV] = docRoom.playerOrder as [string, string, string, string];
    expect(doctorConfirm(docRoom, makePlayerId(99), k1, now)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    expect(doctorConfirm(docRoom, k1, d1, now)).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' });
    expect(doctorConfirm(docRoom, d1, deadV, now)).toMatchObject({ ok: false, code: 'INVALID_TARGET' });
    expect(doctorConfirm(docRoom, d1, k1, docRoom.phaseEndsAt! + 1)).toMatchObject({ ok: false, code: 'TIME_EXPIRED' });
    docRoom.players[d1]!.isAlive = false;
    expect(doctorConfirm(docRoom, d1, k1, now)).toMatchObject({ ok: false, code: 'PLAYER_DEAD' });
    docRoom.players[d1]!.isAlive = true;
    pauseGame(docRoom, k1, now);
    expect(doctorConfirm(docRoom, d1, k1, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(forceAdvance(docRoom, k1, now).ok).toBe(true);
    expect(docRoom.phase).toBe('NIGHT_SLEEP');
    pauseGame(docRoom, k1, now + 50);
    expect(forceAdvance(docRoom, k1, now + 100).ok).toBe(true);
    expect(docRoom.phase).toBe('POLICE_PHASE');

    expect(policeConfirm(docRoom, makePlayerId(99), k1, now)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    expect(policeConfirm(docRoom, k1, pol1, now)).toMatchObject({ ok: false, code: 'FORBIDDEN_ROLE' });
    expect(policeConfirm(docRoom, pol1, deadV, now)).toMatchObject({ ok: false, code: 'INVALID_TARGET' });
    expect(policeConfirm(docRoom, pol1, k1, docRoom.phaseEndsAt! + 1)).toMatchObject({ ok: false, code: 'TIME_EXPIRED' });
    expect(policeConfirm(docRoom, pol1, k1, now).ok).toBe(true);
    expect(policeConfirm(docRoom, pol1, d1, now)).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED' });
    docRoom.players[pol1]!.isAlive = false;
    expect(policeConfirm(docRoom, pol1, d1, now)).toMatchObject({ ok: false, code: 'PLAYER_DEAD' });

    // CLASSIC day elimination & timeout resolution + FULL_REVOTE + SKIP
    const krVote = makeVotingRoom(1, 'INITIAL', {
      playerCount: 6,
      configOverrides: { gameMode: 'CLASSIC', tieBreakRule: 'FULL_REVOTE' },
    });
    const [a, b, c, d, e, f] = krVote.playerOrder as [string, string, string, string, string, string];
    expect(voteConfirm(krVote, makePlayerId(99), 'SKIP', now)).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    expect(voteConfirm(krVote, a, b, krVote.phaseEndsAt! + 1)).toMatchObject({ ok: false, code: 'TIME_EXPIRED' });
    pauseGame(krVote, a, now);
    expect(voteConfirm(krVote, a, b, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    expect(resumeGame(krVote, a, now).ok).toBe(true);

    // Timeout tie triggers VOTE_TIE_DEFENSE -> VOTE_TIE_ROUND (FULL_REVOTE)
    expect(voteConfirm(krVote, a, b, now).ok).toBe(true);
    expect(voteConfirm(krVote, a, c, now)).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED' });
    expect(voteConfirm(krVote, d, c, now).ok).toBe(true);
    expect(advancePhaseOnTimeout(krVote, krVote.phaseVersion, krVote.phaseEndsAt!).ok).toBe(true);
    expect(krVote.phase).toBe('VOTE_TIE_DEFENSE');
    expect(advancePhaseOnTimeout(krVote, krVote.phaseVersion, krVote.phaseEndsAt!).ok).toBe(true);
    expect(krVote.phase).toBe('VOTE_TIE_ROUND');
    expect(krVote.vote!.mode).toBe('FULL_REVOTE');

    // Eliminate non-killer c in CLASSIC
    for (const v of [a, b, d, e, f]) {
      expect(voteConfirm(krVote, v, c, now).ok).toBe(true);
    }
    expect(voteConfirm(krVote, c, 'SKIP', now).ok).toBe(true);
    const lastDayEntry = krVote.publicHistory[krVote.publicHistory.length - 1]!;
    expect(lastDayEntry.eliminatedPlayerId).toBe(c);
    expect(lastDayEntry).not.toHaveProperty('revealedRole');
    expect(krVote.phase).toBe('VOTE_RESOLUTION');
    expect(advancePhaseOnTimeout(krVote, krVote.phaseVersion, krVote.phaseEndsAt!).ok).toBe(true);
    expect(krVote.phase).toBe('NIGHT_START');
  });

  it('handles kicking the last Killer in paused game to trigger immediate CITY win', () => {
    const room = makeNightRoom(['VILLAGER', 'KILLER', 'DOCTOR', 'POLICE'], 'DOCTOR_PHASE');
    const hostId = makePlayerId(1);
    const k1 = makePlayerId(2);
    pauseGame(room, hostId, DEFAULT_FIXTURE_NOW + 1_000);
    const kicked = kickPlayer(room, hostId, k1, DEFAULT_FIXTURE_NOW + 2_000);
    expect(kicked.ok).toBe(true);
    if (!kicked.ok) return;
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('CITY');
    expect(kicked.effects.killersLeave).toContain(k1);
  });

  it('handles Round 2 double tie as no elimination and advances to next night', () => {
    const room = makeVotingRoom(2, 'RUNOFF', { playerCount: 6, tiedIndices: [1, 2] });
    const p1 = makePlayerId(1);
    const p2 = makePlayerId(2);
    const p3 = makePlayerId(3);
    const p4 = makePlayerId(4);
    const p5 = makePlayerId(5);
    const p6 = makePlayerId(6);

    voteConfirm(room, p1, p2, DEFAULT_FIXTURE_NOW);
    voteConfirm(room, p4, p2, DEFAULT_FIXTURE_NOW);
    voteConfirm(room, p5, p3, DEFAULT_FIXTURE_NOW);
    voteConfirm(room, p6, p3, DEFAULT_FIXTURE_NOW);
    voteConfirm(room, p2, p3, DEFAULT_FIXTURE_NOW);
    const last = voteConfirm(room, p3, p2, DEFAULT_FIXTURE_NOW);

    expect(last.ok).toBe(true);
    expect(room.phase).toBe('VOTE_RESOLUTION');
    expect(room.publicHistory[room.publicHistory.length - 1]).toMatchObject({
      eliminatedPlayerId: null,
      noEliminationReason: 'DOUBLE_TIE',
    });
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_START');
    expect(room.roundNumber).toBe(2);
  });

  it('SRS-ERR-001: accepts Doctor (shortening to 5s wind-down) and Police (fixed timer) during the wake buffer', () => {
    const roles = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const;

    const docRoom = makeNightRoom(roles, 'DOCTOR_PHASE');
    const docActAt = docRoom.phaseStartedAt! + 1_000;
    expect(docActAt).toBeLessThan(docRoom.wakeBufferEndsAt!);
    const docRes = doctorConfirm(docRoom, makePlayerId(2), makePlayerId(4), docActAt);
    expect(docRes.ok).toBe(true);
    if (!docRes.ok) return;
    expect(docRes.effects.snapshotAll).toBe(false);
    expect(docRes.effects.snapshotTo).toEqual([makePlayerId(2)]);
    expect(docRoom.wakeBufferEndsAt).toBe(docRoom.phaseStartedAt! + 3_000);
    expect(docRoom.phaseEndsAt).toBe(docRoom.phaseStartedAt! + 23_000);
    expect(docRoom.internalPhaseEndsAt).toBe(docActAt + DOCTOR_POST_CONFIRM_MS);
    expect(docRes.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: docRoom.phaseVersion,
      durationMs: DOCTOR_POST_CONFIRM_MS,
    });

    const polRoom = makeNightRoom(roles, 'POLICE_PHASE');
    const polEndsAt = polRoom.phaseEndsAt!;
    const polActAt = polRoom.phaseStartedAt! + 1_000;
    expect(polActAt).toBeLessThan(polRoom.wakeBufferEndsAt!);
    const polRes = policeConfirm(polRoom, makePlayerId(3), makePlayerId(1), polActAt);
    expect(polRes.ok).toBe(true);
    expect(polRoom.phaseEndsAt).toBe(polEndsAt);
    expect(polRoom.internalPhaseEndsAt).toBe(polActAt + POLICE_POST_CONFIRM_MS);
  });

  it('caps Doctor post-confirm wind-down to remaining time and waits for all living Doctors', () => {
    // Single Doctor with 2s left -> never extends past phaseEndsAt
    const single = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE');
    const lateNow = single.phaseEndsAt! - 2_000;
    const lateRes = doctorConfirm(single, makePlayerId(2), makePlayerId(4), lateNow);
    expect(lateRes.ok).toBe(true);
    if (!lateRes.ok) return;
    expect(single.internalPhaseEndsAt).toBe(lateNow + 2_000);
    expect(lateRes.effects.snapshotAll).toBe(false);
    expect(lateRes.effects.snapshotTo).toEqual([makePlayerId(2)]);
    expect(lateRes.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: single.phaseVersion,
      durationMs: 2_000,
    });

    // Two living Doctors -> only shortens to 5s once the second Doctor confirms
    const multi = makeNightRoom(['KILLER', 'DOCTOR', 'DOCTOR', 'VILLAGER', 'VILLAGER'], 'DOCTOR_PHASE');
    const originalEndsAt = multi.phaseEndsAt!;
    const firstNow = multi.phaseStartedAt! + 6_000;
    const first = doctorConfirm(multi, makePlayerId(2), makePlayerId(4), firstNow);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(multi.phaseEndsAt).toBe(originalEndsAt);
    expect(multi.internalPhaseEndsAt).toBeNull();
    expect(first.effects.snapshotAll).toBe(false);
    expect(first.effects.snapshotTo).toEqual([makePlayerId(2)]);
    expect(first.effects.timerSpec).toBeNull();

    const secondNow = multi.phaseStartedAt! + 7_000;
    const second = doctorConfirm(multi, makePlayerId(3), makePlayerId(5), secondNow);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(multi.phaseEndsAt).toBe(originalEndsAt);
    expect(multi.internalPhaseEndsAt).toBe(secondNow + DOCTOR_POST_CONFIRM_MS);
    expect(second.effects.snapshotAll).toBe(false);
    expect(second.effects.snapshotTo.sort()).toEqual([makePlayerId(2), makePlayerId(3)].sort());
    expect(second.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: multi.phaseVersion,
      durationMs: DOCTOR_POST_CONFIRM_MS,
    });
  });

  it('SRS-ERR-004 & SRS-ERR-005: keeps disconnected Killer in early-lock denominator and resolves 1v1 tie as NOBODY_DIED', () => {
    const roles = ['KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'] as const;
    const room = makeNightRoom(roles, 'KILLER_PHASE', { disconnectedIndices: [0] });
    const k1 = makePlayerId(1);
    const k2 = makePlayerId(2);
    const v1 = makePlayerId(5);
    const v2 = makePlayerId(6);

    // Offline k1 stays in denominator so k2 alone cannot early-lock
    const k2Only = killerSelect(room, k2, { targetId: v1 }, DEFAULT_FIXTURE_NOW + 1_000);
    expect(k2Only.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();

    // Split 1v1 picks resolve to no kill and wipe killerSelections immediately
    const k1Pick = killerSelect(room, k1, { targetId: v2, signal: 'DANGEROUS' }, DEFAULT_FIXTURE_NOW + 2_000);
    expect(k1Pick.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();

    let now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(room.night!.resolvedKillerTargetId).toBeNull();
    expect(room.night!.killerSelections).toEqual({});

    now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('DOCTOR_PHASE');

    now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_SLEEP');

    now = room.phaseEndsAt!;
    expect(advancePhaseOnTimeout(room, room.phaseVersion, now).ok).toBe(true);
    expect(room.phase).toBe('POLICE_PHASE');

    now = room.phaseEndsAt!;
    const polSleep = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(polSleep.ok).toBe(true);
    if (!polSleep.ok) return;
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(polSleep.effects.audioCues.map((c) => c.cueId)).toEqual(['POLICE_SLEEP']);

    now = room.phaseEndsAt!;
    const dawn = advancePhaseOnTimeout(room, room.phaseVersion, now);
    expect(dawn.ok).toBe(true);
    if (!dawn.ok) return;
    expect(room.phase).toBe('DAY_ANNOUNCEMENT');
    expect(dawn.effects.audioCues.map((c) => c.cueId)).toEqual([
      'DAWN_WAKE',
      'NOBODY_DIED',
    ]);
    expect(room.playerOrder.every((id) => room.players[id]!.isAlive)).toBe(true);
  });

  it('SRS-ERR-006: preserves submitted Doctor save and Police check when a teammate actor times out', () => {
    const roles = ['KILLER', 'DOCTOR', 'DOCTOR', 'POLICE', 'POLICE', 'VILLAGER'] as const;
    const room = makeNightRoom(roles, 'DOCTOR_PHASE');
    const k1 = makePlayerId(1);
    const d1 = makePlayerId(2);
    const p1 = makePlayerId(4);
    const v1 = makePlayerId(6);

    room.night!.resolvedKillerTargetId = v1;

    // Only Doctor 1 submits; Doctor 2 times out
    expect(doctorConfirm(room, d1, v1, DEFAULT_FIXTURE_NOW + 6_000).ok).toBe(true);
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_SLEEP');
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(room.phase).toBe('POLICE_PHASE');

    // Only Police 1 submits; Police 2 times out
    expect(policeConfirm(room, p1, k1, room.phaseStartedAt! + 6_000).ok).toBe(true);
    expect(advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!).ok).toBe(true);
    expect(room.phase).toBe('NIGHT_SLEEP');
    const dawn = advancePhaseOnTimeout(room, room.phaseVersion, room.phaseEndsAt!);
    expect(dawn.ok).toBe(true);
    if (!dawn.ok) return;

    expect(room.phase).toBe('DAY_ANNOUNCEMENT');
    expect(room.players[v1]!.isAlive).toBe(true);
    expect(room.privateNightHistory[0]?.wasSaved).toBe(true);
    expect(room.privateNightHistory[0]?.savedTargetIds).toEqual([v1]);
    expect(room.privateNightHistory[0]?.policeInvestigations).toEqual([
      { policeId: p1, targetId: k1, isKiller: true },
    ]);
  });

  it('SRS-ERR-013 & SRS-ERR-014: rejects dead player votes and treats zero votes or all-SKIP as no elimination', () => {
    const zeroVoteRoom = makeVotingRoom(1, 'INITIAL', { playerCount: 6, deadIndices: [5] });
    const deadId = makePlayerId(6);

    // Dead player voting rejected
    expect(voteConfirm(zeroVoteRoom, deadId, makePlayerId(2), DEFAULT_FIXTURE_NOW)).toMatchObject({
      ok: false,
      code: 'PLAYER_DEAD',
    });

    // Zero votes cast on timeout -> VOTE_RESOLUTION with NO_VOTES -> NIGHT_START
    expect(advancePhaseOnTimeout(zeroVoteRoom, zeroVoteRoom.phaseVersion, zeroVoteRoom.phaseEndsAt!).ok).toBe(true);
    expect(zeroVoteRoom.phase).toBe('VOTE_RESOLUTION');
    expect(zeroVoteRoom.publicHistory[zeroVoteRoom.publicHistory.length - 1]).toMatchObject({
      kind: 'DAY_VOTE',
      eliminatedPlayerId: null,
      voteTally: {},
      noEliminationReason: 'NO_VOTES',
    });
    expect(advancePhaseOnTimeout(zeroVoteRoom, zeroVoteRoom.phaseVersion, zeroVoteRoom.phaseEndsAt!).ok).toBe(true);
    expect(zeroVoteRoom.phase).toBe('NIGHT_START');

    // All living players voting SKIP -> VOTE_RESOLUTION with SKIP -> NIGHT_START
    const skipRoom = makeVotingRoom(1, 'INITIAL', { playerCount: 6, deadIndices: [5] });
    for (const id of skipRoom.playerOrder.slice(0, 5)) {
      expect(voteConfirm(skipRoom, id, 'SKIP', DEFAULT_FIXTURE_NOW).ok).toBe(true);
    }
    expect(skipRoom.phase).toBe('VOTE_RESOLUTION');
    expect(skipRoom.publicHistory[skipRoom.publicHistory.length - 1]).toMatchObject({
      kind: 'DAY_VOTE',
      eliminatedPlayerId: null,
      voteTally: { SKIP: 5 },
      noEliminationReason: 'SKIP',
    });
    expect(advancePhaseOnTimeout(skipRoom, skipRoom.phaseVersion, skipRoom.phaseEndsAt!).ok).toBe(true);
    expect(skipRoom.phase).toBe('NIGHT_START');
  });

  it('auto-confirms solo Killer lock in 2 steps and caps post-confirm wind-down to remaining time', () => {
    const roles = ['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'] as const;
    const room = makeNightRoom(roles, 'KILLER_PHASE', {
      configOverrides: { wakeBufferSec: 5, nightActionSec: 30 },
    });
    const k1 = makePlayerId(1);
    const v1 = makePlayerId(4);
    const now = DEFAULT_FIXTURE_NOW + 34_000; // only 1s left on 35s clock

    expect(killerConfirm(room, k1, now)).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    const res = killerSelect(room, k1, { targetId: v1, submit: true }, now);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(room.night!.killerLockedTargetId).toBe(v1);
    expect(room.night!.killerConfirmedIds).toEqual([k1]);
    expect(res.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: 1_000,
    });
    expect(res.effects.snapshotAll).toBe(false);
    expect(res.effects.snapshotTo).toEqual([k1]);
    expect(room.phaseEndsAt).toBe(DEFAULT_FIXTURE_NOW + 35_000);
    expect(room.internalPhaseEndsAt).toBe(now + 1_000);
  });

  it('allows unpaused forceAdvance and rejects votes during VOTE_TIE_DEFENSE and VOTE_RESOLUTION', () => {
    const room = makeVotingRoom(1, 'INITIAL', { playerCount: 4 });
    const [p1, p2, p3, p4] = room.playerOrder as [string, string, string, string];
    // Make p1 the only Killer so voting p1 out triggers a CITY win after VOTE_RESOLUTION
    room.players[p1]!.role = 'KILLER';
    room.players[p1]!.team = 'MAFIA';
    room.players[p2]!.role = 'DOCTOR';
    room.players[p2]!.team = 'CITY';
    room.players[p3]!.role = 'VILLAGER';
    room.players[p3]!.team = 'CITY';
    room.players[p4]!.role = 'VILLAGER';
    room.players[p4]!.team = 'CITY';

    const now = DEFAULT_FIXTURE_NOW;
    expect(voteConfirm(room, p1, p2, now).ok).toBe(true);
    expect(voteConfirm(room, p3, p2, now).ok).toBe(true);
    expect(voteConfirm(room, p2, p1, now).ok).toBe(true);
    expect(voteConfirm(room, p4, p1, now).ok).toBe(true);
    expect(room.phase).toBe('VOTE_TIE_DEFENSE');

    // Voting rejected during defense window
    expect(voteConfirm(room, p2, p1, now)).toMatchObject({
      ok: false,
      code: 'WRONG_PHASE',
    });

    // Non-host cannot forceAdvance
    expect(forceAdvance(room, p2, now)).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_HOST_ONLY',
    });

    // Host can forceAdvance out of VOTE_TIE_DEFENSE without pausing
    expect(forceAdvance(room, p1, now).ok).toBe(true);
    expect(room.phase).toBe('VOTE_TIE_ROUND');

    // Eliminate the last Killer (p1) -> enters VOTE_RESOLUTION before GAME_OVER
    expect(voteConfirm(room, p1, 'SKIP', now).ok).toBe(true);
    expect(voteConfirm(room, p2, p1, now).ok).toBe(true);
    expect(voteConfirm(room, p3, p1, now).ok).toBe(true);
    expect(voteConfirm(room, p4, p1, now).ok).toBe(true);
    expect(room.phase).toBe('VOTE_RESOLUTION');
    expect(room.winner).toBeNull();

    // Voting rejected during vote result window
    expect(voteConfirm(room, p2, p3, now)).toMatchObject({
      ok: false,
      code: 'WRONG_PHASE',
    });

    // Non-host cannot forceAdvance
    expect(forceAdvance(room, p2, now)).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_HOST_ONLY',
    });

    // Host forceAdvance finishes VOTE_RESOLUTION and emits winner cue
    const finish = forceAdvance(room, p1, now);
    expect(finish.ok).toBe(true);
    if (!finish.ok) return;
    expect(room.phase).toBe('GAME_OVER');
    expect(room.winner).toBe('CITY');
    expect(finish.effects.audioCues.map((c) => c.cueId)).toEqual(['CITY_WINS']);
  });

  it('supports leaveRoom in LOBBY and GAME_OVER, promotes next host, deletes empty/bot-only rooms, and blocks mid-game leave', () => {
    const now = DEFAULT_FIXTURE_NOW;

    // Non-host leaves LOBBY
    const room = makeLobbyRoom(4, {}, now);
    const p1 = makePlayerId(1);
    const p2 = makePlayerId(2);
    const p3 = makePlayerId(3);
    const p4 = makePlayerId(4);
    const nonHostLeave = leaveRoom(room, p4, now);
    expect(nonHostLeave.ok).toBe(true);
    if (!nonHostLeave.ok) return;
    expect(nonHostLeave.roomDeleted).toBe(false);
    expect(nonHostLeave.effects.snapshotAll).toBe(true);
    expect(room.players[p4]).toBeUndefined();
    expect(room.playerOrder).toEqual([p1, p2, p3]);
    expect(room.players[p1]?.isHost).toBe(true);

    // Host leaves LOBBY with other connected humans -> promotes p2
    room.players[p2]!.isConnected = true;
    const hostLeave = leaveRoom(room, p1, now);
    expect(hostLeave.ok).toBe(true);
    if (!hostLeave.ok) return;
    expect(hostLeave.roomDeleted).toBe(false);
    expect(room.players[p1]).toBeUndefined();
    expect(room.players[p2]?.isHost).toBe(true);

    // Leaving active match fails with WRONG_PHASE
    const active = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE');
    expect(leaveRoom(active, makePlayerId(4), now)).toMatchObject({
      ok: false,
      code: 'WRONG_PHASE',
    });

    // Leaving in GAME_OVER succeeds and deletes room when only bots remain
    active.phase = 'GAME_OVER';
    const botIds = new Set([makePlayerId(2), makePlayerId(3), makePlayerId(4)]);
    const lastHumanLeave = leaveRoom(active, makePlayerId(1), now, {
      isBot: (id) => botIds.has(id),
    });
    expect(lastHumanLeave.ok).toBe(true);
    if (!lastHumanLeave.ok) return;
    expect(lastHumanLeave.roomDeleted).toBe(true);
    expect(lastHumanLeave.effects.snapshotAll).toBe(false);
    expect(lastHumanLeave.effects.timerSpec?.action).toBe('CANCEL');

    // Solo host leaves LOBBY -> deletes room
    const solo = makeLobbyRoom(4, {}, now);
    solo.playerOrder = [p1];
    solo.players = { [p1]: solo.players[p1]! };
    const soloLeave = leaveRoom(solo, p1, now);
    expect(soloLeave.ok).toBe(true);
    if (!soloLeave.ok) return;
    expect(soloLeave.roomDeleted).toBe(true);

    // Unknown actor fails
    expect(leaveRoom(room, makePlayerId(99), now)).toMatchObject({
      ok: false,
      code: 'UNAUTHORIZED',
    });
  });

  it('PERF-001: tracks active night durations excluding pause time and computes randomized decoy durations around rolling average', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE', {
      configOverrides: { wakeBufferSec: 5, nightActionSec: 30 },
    });
    const host = makePlayerId(1);
    const doctor = makePlayerId(2);
    const villager = makePlayerId(4);

    // Doctor waits 4s, paused for 20s, waits 2s, confirms (+DOCTOR_POST_CONFIRM_MS) => 8s active total
    const pauseAt = DEFAULT_FIXTURE_NOW + 4_000;
    expect(pauseGame(room, host, pauseAt).ok).toBe(true);
    const resumeAt = pauseAt + 20_000;
    expect(resumeGame(room, host, resumeAt).ok).toBe(true);
    const confirmAt = resumeAt + 2_000;
    expect(doctorConfirm(room, doctor, villager, confirmAt).ok).toBe(true);
    expect(room.internalPhaseEndsAt).toBe(confirmAt + DOCTOR_POST_CONFIRM_MS);

    const sleepRes = advancePhaseOnTimeout(room, room.phaseVersion, room.internalPhaseEndsAt!);
    expect(sleepRes.ok).toBe(true);
    expect(room.nightTimingHistory?.DOCTOR).toEqual([6_000 + DOCTOR_POST_CONFIRM_MS]);

    // Decoy duration follows rolling average with jitter clamped to [minBound, totalMs]
    const lowDecoy = computeDecoyDurationMs(room, 'DOCTOR', 5_000, 30_000, () => 0);
    const highDecoy = computeDecoyDurationMs(room, 'DOCTOR', 5_000, 30_000, () => 0.9999);
    expect(lowDecoy).toBe(9_000); // floor: wakeMs(5s) + postConfirm(2s) + 2s
    expect(highDecoy).toBeGreaterThan(lowDecoy);

    // Dead Killer / Police also get bounded jittered defaults when no history exists
    const killerLow = computeDecoyDurationMs({ ...room, nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] } }, 'KILLER', 5_000, 30_000, () => 0);
    const killerHigh = computeDecoyDurationMs({ ...room, nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] } }, 'KILLER', 5_000, 30_000, () => 0.9999);
    expect(killerLow).toBeGreaterThanOrEqual(9_000);
    expect(killerHigh).toBeLessThanOrEqual(35_000);
    expect(killerHigh).toBeGreaterThan(killerLow);

    const policeLow = computeDecoyDurationMs({ ...room, nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] } }, 'POLICE', 5_000, 30_000, () => 0);
    const policeHigh = computeDecoyDurationMs({ ...room, nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] } }, 'POLICE', 5_000, 30_000, () => 0.9999);
    expect(policeLow).toBeGreaterThanOrEqual(11_000);
    expect(policeHigh).toBeLessThanOrEqual(35_000);
    expect(policeHigh).toBeGreaterThan(policeLow);
  });

  it('PERF-001 PR fix: preserves eliminatedAtPhase when kicking an already voted-out Classic Killer', () => {
    const room = makeNightRoom(['VILLAGER', 'KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'DOCTOR_PHASE', {
      configOverrides: { gameMode: 'CLASSIC' },
    });
    room.phase = 'DISCUSSION';
    const host = makePlayerId(1);
    const votedOutKiller = makePlayerId(2);
    room.players[votedOutKiller]!.isAlive = false;
    room.players[votedOutKiller]!.eliminatedAtNight = 1;
    room.players[votedOutKiller]!.eliminatedAtPhase = 'DAY';

    expect(pauseGame(room, host, DEFAULT_FIXTURE_NOW + 1_000).ok).toBe(true);
    const kicked = kickPlayer(room, host, votedOutKiller, DEFAULT_FIXTURE_NOW + 2_000);
    expect(kicked.ok).toBe(true);
    expect(room.players[votedOutKiller]!.isAlive).toBe(false);
    expect(room.players[votedOutKiller]!.eliminatedAtNight).toBe(1);
    expect(room.players[votedOutKiller]!.eliminatedAtPhase).toBe('DAY');
    expect(room.players[votedOutKiller]!.sessionTokenHash).toBe('');
  });

  it('clears shortened internal timer when kicking a confirmed locked Killer target while paused', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'KILLER_PHASE', {
      configOverrides: { wakeBufferSec: 5, nightActionSec: 30 },
    });
    const k1 = makePlayerId(1);
    const target = makePlayerId(4);
    const confirmAt = DEFAULT_FIXTURE_NOW + 6_000;

    expect(killerSelect(room, k1, { targetId: target, submit: true }, confirmAt).ok).toBe(true);
    expect(room.internalPhaseEndsAt).toBe(confirmAt + KILLER_POST_CONFIRM_MS);

    const pauseAt = confirmAt + 1_000;
    expect(pauseGame(room, k1, pauseAt).ok).toBe(true);
    expect(room.pausedInternalRemainingMs).toBe(KILLER_POST_CONFIRM_MS - 1_000);

    const kicked = kickPlayer(room, k1, target, pauseAt);
    expect(kicked.ok).toBe(true);
    expect(room.night!.killerLockedTargetId).toBeNull();
    expect(room.night!.killerConfirmedIds).toEqual([]);
    expect(room.internalPhaseEndsAt).toBeNull();
    expect(room.pausedInternalRemainingMs).toBeNull();

    const resumeAt = pauseAt + 10_000;
    const resumed = resumeGame(room, k1, resumeAt);
    expect(resumed.ok).toBe(true);
    if (!resumed.ok) return;
    // Nominal remaining was 28s (35s - 7s), NOT the stale 4s post-confirm timer
    expect(room.internalPhaseEndsAt).toBeNull();
    expect(room.phaseEndsAt).toBe(resumeAt + 28_000);
    expect(resumed.effects.timerSpec).toEqual({
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: 28_000,
    });
  });

  it('PERF-002: short-circuits no-op setLobbyReady and sets progressUpdate on mid-phase progress', () => {
    const lobby = makeLobbyRoom(4);
    const host = makePlayerId(1);
    const guest = makePlayerId(2);

    const first = setLobbyReady(lobby, guest, true, DEFAULT_FIXTURE_NOW);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.effects.snapshotAll).toBe(false);
    expect(first.effects.progressUpdate).toBe(true);

    const noop = setLobbyReady(lobby, guest, true, DEFAULT_FIXTURE_NOW + 100);
    expect(noop.ok).toBe(true);
    if (!noop.ok) return;
    expect(noop.effects.snapshotAll).toBe(false);
    expect(noop.effects.progressUpdate).toBe(false);

    const hostNoop = setLobbyReady(lobby, host, true, DEFAULT_FIXTURE_NOW + 200);
    expect(hostNoop.ok).toBe(true);
    if (!hostNoop.ok) return;
    expect(hostNoop.effects.progressUpdate).toBe(false);

    // Partial role:ack uses progressUpdate, final transitions via snapshotAll
    expect(setLobbyReady(lobby, makePlayerId(3), true, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(setLobbyReady(lobby, makePlayerId(4), true, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    expect(startGame(lobby, host, DEFAULT_FIXTURE_NOW).ok).toBe(true);
    const r1 = ackRole(lobby, host, DEFAULT_FIXTURE_NOW);
    expect(r1.ok && r1.effects.progressUpdate && !r1.effects.snapshotAll).toBe(true);
    ackRole(lobby, makePlayerId(2), DEFAULT_FIXTURE_NOW);
    ackRole(lobby, makePlayerId(3), DEFAULT_FIXTURE_NOW);
    const rLast = ackRole(lobby, makePlayerId(4), DEFAULT_FIXTURE_NOW);
    expect(rLast.ok && rLast.effects.snapshotAll && !rLast.effects.progressUpdate).toBe(true);
  });
});
