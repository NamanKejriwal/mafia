import { randomInt } from 'node:crypto';
import {
  CONFIG_BOUNDS,
  DAY_ANNOUNCEMENT_MS,
  DOCTOR_POST_CONFIRM_MS,
  HOST_CLAIM_UNLOCK_MS,
  JESTER_MIN_PLAYERS,
  KILLER_POST_CONFIRM_MS,
  MIN_PLAYERS,
  NIGHT_1_START_MS,
  NIGHT_SLEEP_MS,
  NIGHT_START_MS,
  POLICE_POST_CONFIRM_MS,
  VOTE_RESOLUTION_MS,
  VOTE_TIE_DEFENSE_MS,
  getSuggestedPreset,
  validateGameConfig,
  type ActiveNightState,
  type AudioCueDTO,
  type AudioCueId,
  type ErrorCode,
  type GameConfig,
  type GamePhase,
  type KillerSelectPayload,
  type NightRoleKey,
  type NightRolePhase,
  type NightTimingHistory,
  type PlayerState,
  type PoliceResultDTO,
  type PublicHistoryEntry,
  type RoomConfigUpdatePayload,
  type RoomState,
  type Winner,
} from '@mafia/shared';
import { assignRoles } from './roleAssigner.js';
import { checkKillerUnanimity, resolveKillerTarget, resolveNight } from './nightResolver.js';
import { createInitialVote, createNextTieVote, resolveVotes } from './voteResolver.js';
import { evaluateWinCondition } from './winChecker.js';
import { projectGameOverSummary } from '../projection/stateProjector.js';

export type TimerSpec =
  | { action: 'SCHEDULE'; phaseVersion: number; durationMs: number }
  | { action: 'CANCEL'; phaseVersion: number };

export interface EngineEffects {
  snapshotAll: boolean;
  snapshotTo: string[];
  progressUpdate: boolean;
  killerGridBroadcast: boolean;
  policeResultTo: { playerId: string; dto: PoliceResultDTO } | null;
  audioCues: AudioCueDTO[];
  timerSpec: TimerSpec | null;
  killersJoin: string[];
  killersLeave: string[];
}

export type EngineResult =
  | { ok: true; room: RoomState; effects: EngineEffects }
  | { ok: false; code: ErrorCode; message: string };

export type LeaveRoomResult =
  | { ok: true; room: RoomState; roomDeleted: boolean; effects: EngineEffects }
  | { ok: false; code: ErrorCode; message: string };

const STATIC_AUDIO_TEXT: Readonly<Record<Exclude<AudioCueId, 'PLAYER_ELIMINATED_NIGHT'>, string>> = {
  NIGHT_FALL: 'Night has fallen. Everyone, close your eyes and go to sleep.',
  KILLERS_WAKE: 'Killers, wake up.',
  KILLERS_SLEEP: 'Killers, go back to sleep.',
  DOCTOR_WAKE: 'Doctor, wake up.',
  DOCTOR_SLEEP: 'Doctor, go back to sleep.',
  POLICE_WAKE: 'Police, wake up.',
  POLICE_SLEEP: 'Police, go back to sleep.',
  DAWN_WAKE: 'Everyone, wake up.',
  NOBODY_DIED: 'Nobody was eliminated last night.',
  CITY_WINS: 'The City wins!',
  MAFIA_WINS: 'The Mafia wins!',
  JESTER_WINS: 'The Jester wins!',
  CHIME_SOFT: 'Attention.',
};

export function getAudioCueFallbackText(cueId: AudioCueId, playerName?: string): string {
  if (cueId === 'PLAYER_ELIMINATED_NIGHT') {
    return playerName
      ? `Last night, ${playerName} was eliminated.`
      : 'A player was eliminated last night.';
  }
  return STATIC_AUDIO_TEXT[cueId];
}

function emptyEffects(): EngineEffects {
  return {
    snapshotAll: false,
    snapshotTo: [],
    progressUpdate: false,
    killerGridBroadcast: false,
    policeResultTo: null,
    audioCues: [],
    timerSpec: null,
    killersJoin: [],
    killersLeave: [],
  };
}

const MAX_TIMING_SAMPLES = 10;

function createEmptyNightTimingHistory(): NightTimingHistory {
  return {
    KILLER: [],
    DOCTOR: [],
    POLICE: [],
  };
}

function phaseToNightRole(phase: RoomState['phase']): NightRoleKey | null {
  switch (phase) {
    case 'KILLER_PHASE':
      return 'KILLER';
    case 'DOCTOR_PHASE':
      return 'DOCTOR';
    case 'POLICE_PHASE':
      return 'POLICE';
    default:
      return null;
  }
}

function postConfirmMsForRole(role: NightRoleKey): number {
  switch (role) {
    case 'KILLER':
      return KILLER_POST_CONFIRM_MS;
    case 'DOCTOR':
      return DOCTOR_POST_CONFIRM_MS;
    case 'POLICE':
      return POLICE_POST_CONFIRM_MS;
  }
}

export function applyAutoPresetIfEligible(room: RoomState): void {
  if (room.phase !== 'LOBBY' || room.hasCustomRoleCounts === true) {
    return;
  }
  if (room.playerOrder.length < MIN_PLAYERS) {
    return;
  }
  const suggested = getSuggestedPreset(room.playerOrder.length);
  room.config.killerCount = suggested.killerCount;
  room.config.doctorCount = suggested.doctorCount;
  room.config.policeCount = suggested.policeCount;
}

export function enforceLobbyJesterEligibility(room: RoomState, nowMs?: number): boolean {
  if (room.phase !== 'LOBBY') {
    return false;
  }
  if (room.config.jesterEnabled && room.playerOrder.length < JESTER_MIN_PLAYERS) {
    room.config.jesterEnabled = false;
    room.jesterAutoDisabledAt = nowMs ?? room.updatedAt;
    return true;
  }
  return false;
}

export function computeDecoyDurationMs(
  room: Readonly<RoomState>,
  role: NightRoleKey,
  wakeMs: number,
  actionMs: number,
  randomUnitFn?: () => number,
): number {
  const totalMs = wakeMs + actionMs;
  const postConfirmMs = postConfirmMsForRole(role);
  const minBoundMs = Math.min(totalMs, wakeMs + postConfirmMs + 2_000);
  if (minBoundMs >= totalMs) {
    return totalMs;
  }

  const samples = room.nightTimingHistory?.[role] ?? [];
  let centerMs: number;
  if (samples.length > 0) {
    const sum = samples.reduce((acc, v) => acc + v, 0);
    centerMs = sum / samples.length;
  } else {
    const fraction = role === 'KILLER' ? 0.35 : 0.22;
    centerMs = wakeMs + Math.round(actionMs * fraction) + postConfirmMs;
  }
  centerMs = Math.max(minBoundMs, Math.min(totalMs, centerMs));

  const jitterMs = Math.min(3_500, Math.max(1_500, Math.round(centerMs * 0.2)));
  const low = Math.max(minBoundMs, Math.round(centerMs - jitterMs));
  const high = Math.min(totalMs, Math.round(centerMs + jitterMs));
  if (high <= low) {
    return low;
  }

  if (randomUnitFn !== undefined) {
    const unit = Math.max(0, Math.min(0.999999, randomUnitFn()));
    return low + Math.floor(unit * (high - low + 1));
  }
  return randomInt(low, high + 1);
}

function recordNightRoleDuration(room: RoomState, role: NightRoleKey, nowMs: number): void {
  const activeSegment =
    room.phaseActiveResumedAt != null
      ? Math.max(0, nowMs - room.phaseActiveResumedAt)
      : room.phaseStartedAt != null
        ? Math.max(0, nowMs - room.phaseStartedAt)
        : 0;
  const totalActiveMs = (room.phaseActiveElapsedMs ?? 0) + activeSegment;
  const maxMs = (room.config.wakeBufferSec + room.config.nightActionSec) * 1000;
  const clamped = Math.max(1_000, Math.min(maxMs, Math.round(totalActiveMs)));

  if (!room.nightTimingHistory) {
    room.nightTimingHistory = createEmptyNightTimingHistory();
  }
  const bucket = room.nightTimingHistory[role];
  bucket.push(clamped);
  if (bucket.length > MAX_TIMING_SAMPLES) {
    bucket.splice(0, bucket.length - MAX_TIMING_SAMPLES);
  }
}

function clearNightPhaseTiming(room: RoomState): void {
  room.internalPhaseEndsAt = null;
  room.phaseActiveElapsedMs = 0;
  room.phaseActiveResumedAt = null;
}

function fail(code: ErrorCode, message: string): EngineResult {
  return { ok: false, code, message };
}

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function getPlayer(room: RoomState, playerId: string): PlayerState | undefined {
  return hasOwn(room.players, playerId) ? room.players[playerId] : undefined;
}

function isActiveGamePhase(room: RoomState): boolean {
  return room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER';
}

function isNightRolePhase(phase: RoomState['phase']): boolean {
  return phase === 'KILLER_PHASE' || phase === 'DOCTOR_PHASE' || phase === 'POLICE_PHASE';
}

function emitCue(
  room: RoomState,
  effects: EngineEffects,
  cueId: AudioCueId,
  nowMs: number,
  playerName?: string,
): void {
  room.lastAudioSeq += 1;
  const cue: AudioCueDTO = {
    seq: room.lastAudioSeq,
    cueId,
    fallbackText: getAudioCueFallbackText(cueId, playerName),
    phaseVersion: room.phaseVersion,
    timestamp: nowMs,
  };
  if (playerName !== undefined) {
    cue.playerName = playerName;
  }
  room.lastAudioCue = cue;
  effects.audioCues.push(cue);
}

function getLivingIdsByRole(room: RoomState, role?: PlayerState['role']): string[] {
  const ids: string[] = [];
  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (!p?.isAlive) continue;
    if (role !== undefined && p.role !== role) continue;
    ids.push(id);
  }
  return ids;
}

function getAllKillerIds(room: RoomState): string[] {
  const ids: string[] = [];
  for (const id of room.playerOrder) {
    if (room.players[id]?.role === 'KILLER') {
      ids.push(id);
    }
  }
  return ids;
}

const NIGHT_PHASES: ReadonlySet<GamePhase> = new Set([
  'NIGHT_START',
  'KILLER_PHASE',
  'DOCTOR_PHASE',
  'POLICE_PHASE',
  'NIGHT_SLEEP',
  'NIGHT_RESOLUTION',
]);

let nightPhaseOrderOverride: ReadonlyArray<NightRolePhase> | null = null;

export function setNightPhaseOrderOverrideForTesting(
  order: ReadonlyArray<NightRolePhase> | null,
): void {
  nightPhaseOrderOverride = order ? [...order] : null;
}

function createNightPhaseQueue(config: Readonly<GameConfig>): NightRolePhase[] {
  if (nightPhaseOrderOverride !== null) {
    return [...nightPhaseOrderOverride];
  }
  const phases: NightRolePhase[] = ['KILLER_PHASE'];
  if (config.doctorCount > 0) {
    phases.push('DOCTOR_PHASE');
  }
  if (config.policeCount > 0) {
    phases.push('POLICE_PHASE');
  }
  for (let i = phases.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = phases[i]!;
    phases[i] = phases[j]!;
    phases[j] = tmp;
  }
  return phases;
}

function wakeCueForPhase(phase: NightRolePhase): AudioCueId {
  switch (phase) {
    case 'KILLER_PHASE':
      return 'KILLERS_WAKE';
    case 'DOCTOR_PHASE':
      return 'DOCTOR_WAKE';
    case 'POLICE_PHASE':
      return 'POLICE_WAKE';
  }
}

function clearPauseState(room: RoomState): void {
  room.isPaused = false;
  room.pausedByHostDisconnect = false;
  room.hostDisconnectedAt = null;
  room.pausedRemainingMs = null;
  room.pausedInternalRemainingMs = null;
  room.pausedWakeBufferRemainingMs = null;
}

function createNightState(nightNumber: number, config: Readonly<GameConfig>): ActiveNightState {
  return {
    nightNumber,
    killerSelections: {},
    killerLockedTargetId: null,
    killerConfirmedIds: [],
    resolvedKillerTargetId: null,
    doctorSaves: {},
    policeChecks: {},
    policeResults: {},
    phaseQueue: createNightPhaseQueue(config),
    nextPhaseAfterSleep: null,
  };
}

function enterNightSleep(
  room: RoomState,
  effects: EngineEffects,
  sleepCue: AudioCueId,
  nextPhase: NightRolePhase | 'NIGHT_RESOLUTION',
  nowMs: number,
): void {
  clearPauseState(room);
  clearNightPhaseTiming(room);
  room.phase = 'NIGHT_SLEEP';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + NIGHT_SLEEP_MS;
  room.updatedAt = nowMs;
  if (room.night) {
    room.night.nextPhaseAfterSleep = nextPhase;
  }

  emitCue(room, effects, sleepCue, nowMs);
  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs: NIGHT_SLEEP_MS };
  effects.snapshotAll = true;
}

function enterNightStart(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  clearNightPhaseTiming(room);
  room.roundNumber += 1;
  const durationMs = room.roundNumber === 1 ? NIGHT_1_START_MS : NIGHT_START_MS;
  room.phase = 'NIGHT_START';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + durationMs;
  room.vote = null;
  room.night = null;
  room.updatedAt = nowMs;

  emitCue(room, effects, 'NIGHT_FALL', nowMs);
  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs };
  effects.snapshotAll = true;
}

function enterNightRolePhase(
  room: RoomState,
  effects: EngineEffects,
  phase: 'KILLER_PHASE' | 'DOCTOR_PHASE' | 'POLICE_PHASE',
  wakeCue: AudioCueId,
  nowMs: number,
): void {
  clearPauseState(room);
  const wakeMs = room.config.wakeBufferSec * 1000;
  const actionMs = room.config.nightActionSec * 1000;
  const totalMs = wakeMs + actionMs;

  room.phase = phase;
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = nowMs + wakeMs;
  room.phaseEndsAt = nowMs + totalMs;
  room.phaseActiveElapsedMs = 0;
  room.phaseActiveResumedAt = nowMs;
  room.updatedAt = nowMs;

  const role = phaseToNightRole(phase)!;
  const livingActors = getLivingIdsByRole(room, role);
  let timerDurationMs: number;
  if (livingActors.length > 0) {
    room.internalPhaseEndsAt = null;
    timerDurationMs = totalMs;
  } else {
    timerDurationMs = computeDecoyDurationMs(room, role, wakeMs, actionMs);
    room.internalPhaseEndsAt = nowMs + timerDurationMs;
  }

  emitCue(room, effects, wakeCue, nowMs);
  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs: timerDurationMs };
  effects.snapshotAll = true;
}

function enterGameOver(
  room: RoomState,
  effects: EngineEffects,
  winner: Winner,
  nowMs: number,
): void {
  clearPauseState(room);
  clearNightPhaseTiming(room);
  room.phase = 'GAME_OVER';
  room.phaseVersion += 1;
  room.winner = winner;
  room.phaseStartedAt = null;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = null;
  room.updatedAt = nowMs;

  // Wipe ephemeral night & vote state on GAME_OVER
  if (room.night) {
    room.night.killerSelections = {};
    room.night.killerLockedTargetId = null;
    room.night.killerConfirmedIds = [];
  }
  room.night = null;
  room.vote = null;

  for (const killerId of getAllKillerIds(room)) {
    effects.killersLeave.push(killerId);
  }

  if (winner === 'CITY') {
    emitCue(room, effects, 'CITY_WINS', nowMs);
  } else if (winner === 'MAFIA') {
    emitCue(room, effects, 'MAFIA_WINS', nowMs);
  } else if (winner === 'JESTER') {
    emitCue(room, effects, 'JESTER_WINS', nowMs);
  }

  effects.timerSpec = { action: 'CANCEL', phaseVersion: room.phaseVersion };
  room.gameOverSummary = projectGameOverSummary(room);
  effects.snapshotAll = true;
}

function runNightResolution(room: RoomState, effects: EngineEffects, nowMs: number): void {
  const result = resolveNight(room);
  room.privateNightHistory.push(result.privateRecord);
  room.publicHistory.push(result.publicEntry);

  let eliminatedName: string | undefined;
  if (result.eliminatedPlayerId !== null) {
    const eliminated = room.players[result.eliminatedPlayerId];
    if (eliminated) {
      eliminated.isAlive = false;
      eliminated.eliminatedAtNight = room.roundNumber;
      eliminated.eliminatedAtPhase = 'NIGHT';
      eliminatedName = eliminated.displayName;
      if (eliminated.role === 'KILLER') {
        effects.killersLeave.push(eliminated.id);
      }
    }
  }

  room.night = null;

  const winner = evaluateWinCondition(room.players);
  if (winner !== null) {
    enterGameOver(room, effects, winner, nowMs);
    return;
  }

  clearPauseState(room);
  room.phase = 'DAY_ANNOUNCEMENT';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + DAY_ANNOUNCEMENT_MS;
  room.updatedAt = nowMs;

  emitCue(room, effects, 'DAWN_WAKE', nowMs);
  if (eliminatedName !== undefined) {
    emitCue(room, effects, 'PLAYER_ELIMINATED_NIGHT', nowMs, eliminatedName);
  } else {
    emitCue(room, effects, 'NOBODY_DIED', nowMs);
  }

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs: DAY_ANNOUNCEMENT_MS };
  effects.snapshotAll = true;
}

function enterDiscussion(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  const durationMs = room.config.discussionSec * 1000;
  room.phase = 'DISCUSSION';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + durationMs;
  room.updatedAt = nowMs;

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs };
  effects.snapshotAll = true;
}

function enterVoting(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  const durationMs = room.config.votingSec * 1000;
  room.phase = 'VOTING';
  room.phaseVersion += 1;
  room.vote = createInitialVote(room);
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + durationMs;
  room.updatedAt = nowMs;

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs };
  effects.snapshotAll = true;
}

function enterVoteTieDefense(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  room.phase = 'VOTE_TIE_DEFENSE';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + VOTE_TIE_DEFENSE_MS;
  room.updatedAt = nowMs;

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs: VOTE_TIE_DEFENSE_MS };
  effects.snapshotAll = true;
}

function enterVoteTieRound(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  const durationMs = room.config.votingSec * 1000;
  room.phase = 'VOTE_TIE_ROUND';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + durationMs;
  room.updatedAt = nowMs;

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs };
  effects.snapshotAll = true;
}

function enterVoteResolution(room: RoomState, effects: EngineEffects, nowMs: number): void {
  clearPauseState(room);
  room.phase = 'VOTE_RESOLUTION';
  room.phaseVersion += 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + VOTE_RESOLUTION_MS;
  room.updatedAt = nowMs;

  effects.timerSpec = { action: 'SCHEDULE', phaseVersion: room.phaseVersion, durationMs: VOTE_RESOLUTION_MS };
  effects.snapshotAll = true;
}

function runVoteResolution(room: RoomState, effects: EngineEffects, nowMs: number): void {
  const vote = room.vote;
  if (vote === null) {
    enterNightStart(room, effects, nowMs);
    return;
  }

  const resolution = resolveVotes(vote, room.playerOrder);
  if (resolution.outcome === 'TIE_ROUND') {
    room.publicHistory.push({
      kind: 'DAY_VOTE',
      number: room.roundNumber,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      voteRound: vote.round,
      voteTally: { ...resolution.tally },
      voteBreakdown: Object.fromEntries(
        Object.entries(resolution.breakdown).map(([k, v]) => [k, [...v]]),
      ),
    });

    room.vote = createNextTieVote(
      room,
      resolution.tiedPlayerIds,
      resolution.tally,
      resolution.breakdown,
    );
    enterVoteTieDefense(room, effects, nowMs);
    return;
  }

  const entry: PublicHistoryEntry = {
    kind: 'DAY_VOTE',
    number: room.roundNumber,
    eliminatedPlayerId: null,
    eliminatedPlayerName: null,
    voteRound: vote.round,
    voteTally: { ...resolution.tally },
    voteBreakdown: Object.fromEntries(
      Object.entries(resolution.breakdown).map(([k, v]) => [k, [...v]]),
    ),
  };

  if (resolution.outcome === 'ELIMINATE') {
    const eliminated = room.players[resolution.playerId];
    if (eliminated) {
      eliminated.isAlive = false;
      eliminated.eliminatedAtNight = room.roundNumber;
      eliminated.eliminatedAtPhase = 'DAY';
      entry.eliminatedPlayerId = eliminated.id;
      entry.eliminatedPlayerName = eliminated.displayName;
      // Preserve the public verdict if the player leaves after game over.
      if (room.config.gameMode === 'CLASSIC' && eliminated.role === 'KILLER') {
        entry.revealedRole = 'KILLER';
      }
      if (eliminated.role === 'KILLER') {
        effects.killersLeave.push(eliminated.id);
      }
      room.publicHistory.push(entry);
      room.vote = null;
      if (eliminated.role === 'JESTER') {
        // Jester victory is awarded strictly after a confirmed daytime elimination.
        enterGameOver(room, effects, 'JESTER', nowMs);
        return;
      }
      enterVoteResolution(room, effects, nowMs);
      return;
    }
  } else {
    entry.noEliminationReason = resolution.reason;
  }

  room.publicHistory.push(entry);
  room.vote = null;

  enterVoteResolution(room, effects, nowMs);
}

function advanceCurrentPhase(
  room: RoomState,
  effects: EngineEffects,
  nowMs: number,
  fromTimeout = false,
): void {
  switch (room.phase) {
    case 'ROLE_REVEAL':
      enterNightStart(room, effects, nowMs);
      return;
    case 'NIGHT_START': {
      room.night = createNightState(room.roundNumber, room.config);
      const firstPhase = room.night.phaseQueue.shift() ?? 'KILLER_PHASE';
      enterNightRolePhase(room, effects, firstPhase, wakeCueForPhase(firstPhase), nowMs);
      if (firstPhase === 'KILLER_PHASE') {
        effects.killerGridBroadcast = true;
      }
      return;
    }
    case 'KILLER_PHASE': {
      if (fromTimeout && getLivingIdsByRole(room, 'KILLER').length > 0) {
        recordNightRoleDuration(room, 'KILLER', nowMs);
      }
      clearNightPhaseTiming(room);
      if (room.night) {
        room.night.resolvedKillerTargetId = resolveKillerTarget(room.night);
        // Zero-retention wipe of Killer taps and Signal Chips immediately on phase exit
        room.night.killerSelections = {};
        room.night.killerLockedTargetId = null;
        room.night.killerConfirmedIds = [];
      }
      const nextPhase = room.night?.phaseQueue.shift() ?? 'NIGHT_RESOLUTION';
      enterNightSleep(room, effects, 'KILLERS_SLEEP', nextPhase, nowMs);
      return;
    }
    case 'DOCTOR_PHASE': {
      if (fromTimeout && getLivingIdsByRole(room, 'DOCTOR').length > 0) {
        recordNightRoleDuration(room, 'DOCTOR', nowMs);
      }
      clearNightPhaseTiming(room);
      const nextPhase = room.night?.phaseQueue.shift() ?? 'NIGHT_RESOLUTION';
      enterNightSleep(room, effects, 'DOCTOR_SLEEP', nextPhase, nowMs);
      return;
    }
    case 'POLICE_PHASE': {
      if (fromTimeout && getLivingIdsByRole(room, 'POLICE').length > 0) {
        recordNightRoleDuration(room, 'POLICE', nowMs);
      }
      clearNightPhaseTiming(room);
      const nextPhase = room.night?.phaseQueue.shift() ?? 'NIGHT_RESOLUTION';
      enterNightSleep(room, effects, 'POLICE_SLEEP', nextPhase, nowMs);
      return;
    }
    case 'NIGHT_SLEEP': {
      const next = room.night?.nextPhaseAfterSleep ?? 'NIGHT_RESOLUTION';
      if (room.night) {
        room.night.nextPhaseAfterSleep = null;
      }
      if (next === 'KILLER_PHASE' || next === 'DOCTOR_PHASE' || next === 'POLICE_PHASE') {
        enterNightRolePhase(room, effects, next, wakeCueForPhase(next), nowMs);
        if (next === 'KILLER_PHASE') {
          effects.killerGridBroadcast = true;
        }
      } else {
        runNightResolution(room, effects, nowMs);
      }
      return;
    }
    case 'DAY_ANNOUNCEMENT':
      enterDiscussion(room, effects, nowMs);
      return;
    case 'DISCUSSION':
      enterVoting(room, effects, nowMs);
      return;
    case 'VOTING':
    case 'VOTE_TIE_ROUND':
      runVoteResolution(room, effects, nowMs);
      return;
    case 'VOTE_TIE_DEFENSE':
      if (room.vote === null) {
        enterNightStart(room, effects, nowMs);
        return;
      }
      enterVoteTieRound(room, effects, nowMs);
      return;
    case 'VOTE_RESOLUTION': {
      const winner = evaluateWinCondition(room.players);
      if (winner !== null) {
        enterGameOver(room, effects, winner, nowMs);
        return;
      }
      enterNightStart(room, effects, nowMs);
      return;
    }
    case 'LOBBY':
    case 'NIGHT_RESOLUTION':
    case 'GAME_OVER':
      return;
  }
}

function resetRoomToLobby(room: RoomState, effects: EngineEffects, nowMs: number): void {
  for (const killerId of getAllKillerIds(room)) {
    effects.killersLeave.push(killerId);
  }

  clearPauseState(room);
  clearNightPhaseTiming(room);
  room.nightTimingHistory = createEmptyNightTimingHistory();
  room.phase = 'LOBBY';
  room.phaseVersion += 1;
  room.roundNumber = 0;
  room.matchStartedAt = null;
  room.phaseStartedAt = null;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = null;
  room.night = null;
  room.vote = null;
  room.publicHistory = [];
  room.privateNightHistory = [];
  room.winner = null;
  room.gameOverSummary = null;
  room.jesterAutoDisabledAt = null;
  room.updatedAt = nowMs;

  const retainedOrder: string[] = [];
  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (!p) continue;
    // Prune players explicitly kicked during an active match
    if (p.sessionTokenHash === '') {
      delete room.players[id];
      continue;
    }
    p.isAlive = true;
    p.role = null;
    p.team = null;
    p.lobbyReady = p.isHost ? false : true;
    p.roleAcked = false;
    p.eliminatedAtNight = null;
    p.eliminatedAtPhase = null;
    retainedOrder.push(id);
  }
  room.playerOrder = retainedOrder;
  applyAutoPresetIfEligible(room);
  enforceLobbyJesterEligibility(room, nowMs);

  effects.timerSpec = { action: 'CANCEL', phaseVersion: room.phaseVersion };
  room.gameOverSummary = projectGameOverSummary(room);
  effects.snapshotAll = true;
}

function isIntInBounds(value: number, bounds: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= bounds.min && value <= bounds.max;
}

export function updateConfig(
  room: RoomState,
  actorId: string,
  patch: RoomConfigUpdatePayload,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can update settings');
  if (room.phase !== 'LOBBY') return fail('WRONG_PHASE', 'Settings can only be changed in the lobby');

  if (patch.killerCount !== undefined && !isIntInBounds(patch.killerCount, CONFIG_BOUNDS.killerCount)) {
    return fail('INVALID_CONFIG', 'Killer count is out of bounds');
  }
  if (patch.doctorCount !== undefined && !isIntInBounds(patch.doctorCount, CONFIG_BOUNDS.doctorCount)) {
    return fail('INVALID_CONFIG', 'Doctor count is out of bounds');
  }
  if (patch.policeCount !== undefined && !isIntInBounds(patch.policeCount, CONFIG_BOUNDS.policeCount)) {
    return fail('INVALID_CONFIG', 'Police count is out of bounds');
  }
  if (patch.jesterEnabled === true && room.playerOrder.length < JESTER_MIN_PLAYERS) {
    return fail('INVALID_CONFIG', `Jester requires at least ${JESTER_MIN_PLAYERS} players`);
  }
  if (patch.wakeBufferSec !== undefined && !isIntInBounds(patch.wakeBufferSec, CONFIG_BOUNDS.wakeBufferSec)) {
    return fail('INVALID_CONFIG', 'Wake buffer timer is out of bounds');
  }
  if (patch.nightActionSec !== undefined && !isIntInBounds(patch.nightActionSec, CONFIG_BOUNDS.nightActionSec)) {
    return fail('INVALID_CONFIG', 'Night action timer is out of bounds');
  }
  if (patch.discussionSec !== undefined && !isIntInBounds(patch.discussionSec, CONFIG_BOUNDS.discussionSec)) {
    return fail('INVALID_CONFIG', 'Discussion timer is out of bounds');
  }
  if (patch.votingSec !== undefined && !isIntInBounds(patch.votingSec, CONFIG_BOUNDS.votingSec)) {
    return fail('INVALID_CONFIG', 'Voting timer is out of bounds');
  }

  if (patch.killerCount !== undefined) room.config.killerCount = patch.killerCount;
  if (patch.doctorCount !== undefined) room.config.doctorCount = patch.doctorCount;
  if (patch.policeCount !== undefined) room.config.policeCount = patch.policeCount;
  if (patch.jesterEnabled !== undefined) {
    room.config.jesterEnabled = patch.jesterEnabled;
    room.jesterAutoDisabledAt = null;
  }
  if (
    patch.killerCount !== undefined ||
    patch.doctorCount !== undefined ||
    patch.policeCount !== undefined
  ) {
    const suggested = getSuggestedPreset(room.playerOrder.length);
    room.hasCustomRoleCounts = !(
      room.config.killerCount === suggested.killerCount &&
      room.config.doctorCount === suggested.doctorCount &&
      room.config.policeCount === suggested.policeCount
    );
  }
  if (patch.gameMode !== undefined) room.config.gameMode = patch.gameMode;
  if (patch.voteVisibility !== undefined) room.config.voteVisibility = patch.voteVisibility;
  if (patch.tieBreakRule !== undefined) room.config.tieBreakRule = patch.tieBreakRule;
  if (patch.wakeBufferSec !== undefined) room.config.wakeBufferSec = patch.wakeBufferSec;
  if (patch.nightActionSec !== undefined) room.config.nightActionSec = patch.nightActionSec;
  if (patch.discussionSec !== undefined) room.config.discussionSec = patch.discussionSec;
  if (patch.votingSec !== undefined) room.config.votingSec = patch.votingSec;

  room.updatedAt = nowMs;
  const effects = emptyEffects();
  effects.snapshotAll = true;
  return { ok: true, room, effects };
}

export function setLobbyReady(room: RoomState, actorId: string, ready: boolean, nowMs: number): EngineResult {
  const player = getPlayer(room, actorId);
  if (!player?.isConnected) return fail('UNAUTHORIZED', 'Player is not connected');
  if (room.phase !== 'LOBBY') return fail('WRONG_PHASE', 'Ready checks are only available in the lobby');

  if (player.isHost || player.lobbyReady === ready) {
    return { ok: true, room, effects: emptyEffects() };
  }
  player.lobbyReady = ready;
  room.updatedAt = nowMs;
  const effects = emptyEffects();
  effects.progressUpdate = true;
  return { ok: true, room, effects };
}

export function startGame(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can start the game');
  if (room.phase !== 'LOBBY') return fail('WRONG_PHASE', 'Game has already started');

  const validation = validateGameConfig(room.playerOrder.length, room.config);
  if (!validation.valid) {
    return fail('INVALID_CONFIG', validation.reason);
  }

  if (!room.playerOrder.every((id) => {
    const player = room.players[id];
    return player?.isConnected && (player.isHost || player.lobbyReady);
  })) {
    return fail('PLAYERS_NOT_READY', 'Everyone must be connected and all non-host players ready.');
  }

  const assignments = assignRoles(room.playerOrder, room.config);
  const effects = emptyEffects();

  clearPauseState(room);
  clearNightPhaseTiming(room);
  room.nightTimingHistory = createEmptyNightTimingHistory();
  room.matchStartedAt = nowMs;
  room.phase = 'ROLE_REVEAL';
  room.phaseVersion += 1;
  room.roundNumber = 0;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = null;
  room.night = null;
  room.vote = null;
  room.publicHistory = [];
  room.privateNightHistory = [];
  room.winner = null;
  room.gameOverSummary = null;
  room.jesterAutoDisabledAt = null;
  room.updatedAt = nowMs;

  for (const id of room.playerOrder) {
    const player = room.players[id];
    const assigned = assignments[id];
    if (!player || !assigned) continue;
    player.isAlive = true;
    player.role = assigned.role;
    player.team = assigned.team;
    player.roleAcked = false;
    player.eliminatedAtNight = null;
    player.eliminatedAtPhase = null;
    if (assigned.role === 'KILLER') {
      effects.killersJoin.push(id);
    }
  }

  effects.snapshotAll = true;
  return { ok: true, room, effects };
}

export function ackRole(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (room.phase !== 'ROLE_REVEAL') return fail('WRONG_PHASE', 'Not in role reveal phase');
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot acknowledge roles');

  const effects = emptyEffects();
  if (actor.roleAcked) {
    return { ok: true, room, effects };
  }

  actor.roleAcked = true;
  room.updatedAt = nowMs;

  const allAcked = room.playerOrder.every((id) => {
    const p = room.players[id];
    return !p?.isAlive || p.roleAcked;
  });

  if (allAcked) {
    enterNightStart(room, effects, nowMs);
  } else {
    effects.progressUpdate = true;
  }

  return { ok: true, room, effects };
}

export function killerSelect(
  room: RoomState,
  actorId: string,
  payload: KillerSelectPayload,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (room.phase !== 'KILLER_PHASE' || room.night === null) {
    return fail('WRONG_PHASE', 'Not in Killer phase');
  }
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot act');
  if (actor.role !== 'KILLER') return fail('FORBIDDEN_ROLE', 'Only Killers can select a target');
  if (room.isPaused) return fail('WRONG_PHASE', 'Game is currently paused');
  const effectiveEndsAt = room.internalPhaseEndsAt ?? room.phaseEndsAt;
  if (effectiveEndsAt !== null && nowMs > effectiveEndsAt) {
    return fail('TIME_EXPIRED', 'Action window has expired');
  }
  if (room.night.killerLockedTargetId !== null) {
    return fail('ALREADY_SUBMITTED', 'Target is already locked for this night');
  }

  const target = getPlayer(room, payload.targetId);
  if (!target || !target.isAlive || target.role === 'KILLER') {
    return fail('INVALID_TARGET', 'Must select a living non-Killer player');
  }

  room.night.killerSelections[actorId] = {
    targetId: target.id,
    signal: payload.signal ?? null,
    submitted: payload.submit === true,
    updatedAt: nowMs,
  };
  room.updatedAt = nowMs;

  const livingKillerIds = getLivingIdsByRole(room, 'KILLER');
  const unanimousTargetId = checkKillerUnanimity(livingKillerIds, room.night.killerSelections);

  const effects = emptyEffects();
  if (unanimousTargetId !== null) {
    room.night.killerLockedTargetId = unanimousTargetId;
    room.night.killerConfirmedIds = [...livingKillerIds];
    const remainingMs =
      room.phaseEndsAt !== null ? Math.max(0, room.phaseEndsAt - nowMs) : KILLER_POST_CONFIRM_MS;
    const nextDurationMs = Math.min(remainingMs, KILLER_POST_CONFIRM_MS);
    // Keep public phaseVersion and nominal phaseEndsAt untouched so sleeping players cannot infer early lock
    room.internalPhaseEndsAt = nowMs + nextDurationMs;
    effects.timerSpec = {
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: nextDurationMs,
    };
    // Notify only authorized living Killers — never broadcast to sleeping players
    effects.snapshotTo = livingKillerIds;
  }
  effects.killerGridBroadcast = true;
  return { ok: true, room, effects };
}

export function killerConfirm(
  room: RoomState,
  actorId: string,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (room.phase !== 'KILLER_PHASE' || room.night === null) {
    return fail('WRONG_PHASE', 'Not in Killer phase');
  }
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot act');
  if (actor.role !== 'KILLER') return fail('FORBIDDEN_ROLE', 'Only Killers can confirm');
  if (room.isPaused) return fail('WRONG_PHASE', 'Game is currently paused');
  const effectiveEndsAt = room.internalPhaseEndsAt ?? room.phaseEndsAt;
  if (effectiveEndsAt !== null && nowMs > effectiveEndsAt) {
    return fail('TIME_EXPIRED', 'Action window has expired');
  }
  if (room.night.killerLockedTargetId === null) {
    return fail('WRONG_PHASE', 'Target must be locked before confirming');
  }

  const livingKillerIds = getLivingIdsByRole(room, 'KILLER');
  const confirmed = room.night.killerConfirmedIds ?? [];
  const wasAlreadyAllConfirmed =
    livingKillerIds.length > 0 && livingKillerIds.every((id) => confirmed.includes(id));

  if (!confirmed.includes(actorId)) {
    confirmed.push(actorId);
    room.updatedAt = nowMs;
  }
  room.night.killerConfirmedIds = confirmed;

  const isNowAllConfirmed =
    livingKillerIds.length > 0 && livingKillerIds.every((id) => confirmed.includes(id));

  const effects = emptyEffects();
  if (isNowAllConfirmed && !wasAlreadyAllConfirmed) {
    const remainingMs =
      room.phaseEndsAt !== null ? Math.max(0, room.phaseEndsAt - nowMs) : KILLER_POST_CONFIRM_MS;
    const nextDurationMs = Math.min(remainingMs, KILLER_POST_CONFIRM_MS);
    // Keep public phaseVersion and nominal phaseEndsAt untouched so sleeping players cannot infer early confirm
    room.internalPhaseEndsAt = nowMs + nextDurationMs;
    effects.timerSpec = {
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: nextDurationMs,
    };
    effects.snapshotTo = livingKillerIds;
  }
  effects.killerGridBroadcast = true;
  return { ok: true, room, effects };
}

export function doctorConfirm(
  room: RoomState,
  actorId: string,
  targetId: string,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (room.phase !== 'DOCTOR_PHASE' || room.night === null) {
    return fail('WRONG_PHASE', 'Not in Doctor phase');
  }
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot act');
  if (actor.role !== 'DOCTOR') return fail('FORBIDDEN_ROLE', 'Only Doctors can protect players');
  if (room.isPaused) return fail('WRONG_PHASE', 'Game is currently paused');
  const effectiveEndsAt = room.internalPhaseEndsAt ?? room.phaseEndsAt;
  if (effectiveEndsAt !== null && nowMs > effectiveEndsAt) {
    return fail('TIME_EXPIRED', 'Action window has expired');
  }
  if (hasOwn(room.night.doctorSaves, actorId)) {
    return fail('ALREADY_SUBMITTED', 'You have already submitted your save');
  }

  const target = getPlayer(room, targetId);
  if (!target || !target.isAlive) {
    return fail('INVALID_TARGET', 'Must select a living player');
  }

  room.night.doctorSaves[actorId] = target.id;
  room.updatedAt = nowMs;

  const livingDoctorIds = getLivingIdsByRole(room, 'DOCTOR');
  const allDoctorsSaved =
    livingDoctorIds.length > 0 &&
    livingDoctorIds.every((id) => hasOwn(room.night!.doctorSaves, id));

  const effects = emptyEffects();
  if (allDoctorsSaved) {
    const remainingMs =
      room.phaseEndsAt !== null
        ? Math.max(0, room.phaseEndsAt - nowMs)
        : DOCTOR_POST_CONFIRM_MS;
    const nextDurationMs = Math.min(remainingMs, DOCTOR_POST_CONFIRM_MS);
    // Keep public phaseVersion and nominal phaseEndsAt untouched so sleeping players cannot infer early save
    room.internalPhaseEndsAt = nowMs + nextDurationMs;
    effects.timerSpec = {
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: nextDurationMs,
    };
    effects.snapshotTo = livingDoctorIds;
  } else {
    effects.snapshotTo = [actorId];
  }
  return { ok: true, room, effects };
}

export function policeConfirm(
  room: RoomState,
  actorId: string,
  targetId: string,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (room.phase !== 'POLICE_PHASE' || room.night === null) {
    return fail('WRONG_PHASE', 'Not in Police phase');
  }
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot act');
  if (actor.role !== 'POLICE') return fail('FORBIDDEN_ROLE', 'Only Police can investigate players');
  if (room.isPaused) return fail('WRONG_PHASE', 'Game is currently paused');
  const effectiveEndsAt = room.internalPhaseEndsAt ?? room.phaseEndsAt;
  if (effectiveEndsAt !== null && nowMs > effectiveEndsAt) {
    return fail('TIME_EXPIRED', 'Action window has expired');
  }
  if (hasOwn(room.night.policeChecks, actorId)) {
    return fail('ALREADY_SUBMITTED', 'You have already submitted your investigation');
  }

  const target = getPlayer(room, targetId);
  if (!target || !target.isAlive || target.id === actorId) {
    return fail('INVALID_TARGET', 'Must select a living player other than yourself');
  }

  const isKiller = target.role === 'KILLER';
  room.night.policeChecks[actorId] = target.id;
  room.night.policeResults[actorId] = { targetId: target.id, isKiller };
  room.updatedAt = nowMs;

  const livingPoliceIds = getLivingIdsByRole(room, 'POLICE');
  const allPoliceChecked =
    livingPoliceIds.length > 0 &&
    livingPoliceIds.every((id) => hasOwn(room.night!.policeChecks, id));

  const effects = emptyEffects();
  if (allPoliceChecked) {
    const remainingMs =
      room.phaseEndsAt !== null
        ? Math.max(0, room.phaseEndsAt - nowMs)
        : POLICE_POST_CONFIRM_MS;
    const nextDurationMs = Math.min(remainingMs, POLICE_POST_CONFIRM_MS);
    // Keep public phaseVersion and nominal phaseEndsAt untouched so sleeping players cannot infer early investigation
    room.internalPhaseEndsAt = nowMs + nextDurationMs;
    effects.timerSpec = {
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: nextDurationMs,
    };
    effects.snapshotTo = livingPoliceIds;
  } else {
    effects.snapshotTo = [actorId];
  }
  effects.policeResultTo = {
    playerId: actorId,
    dto: {
      nightNumber: room.night.nightNumber,
      targetId: target.id,
      targetName: target.displayName,
      isKiller,
    },
  };
  return { ok: true, room, effects };
}

export function voteConfirm(
  room: RoomState,
  actorId: string,
  targetId: string | 'SKIP',
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if ((room.phase !== 'VOTING' && room.phase !== 'VOTE_TIE_ROUND') || room.vote === null) {
    return fail('WRONG_PHASE', 'Not in voting phase');
  }
  if (!actor.isAlive) return fail('PLAYER_DEAD', 'Eliminated players cannot vote');
  if (room.isPaused) return fail('WRONG_PHASE', 'Game is currently paused');
  if (room.phaseEndsAt !== null && nowMs > room.phaseEndsAt) {
    return fail('TIME_EXPIRED', 'Voting time has expired');
  }
  if (hasOwn(room.vote.votes, actorId)) {
    return fail('ALREADY_SUBMITTED', 'Your vote is already locked');
  }

  if (targetId !== 'SKIP') {
    const target = getPlayer(room, targetId);
    if (!target || !target.isAlive || target.id === actorId) {
      return fail('INVALID_TARGET', 'Must vote for another living player or SKIP');
    }
    if (!room.vote.eligibleCandidateIds.includes(target.id)) {
      return fail('INVALID_TARGET', 'Target is not eligible in this voting round');
    }
  }

  room.vote.votes[actorId] = targetId;
  room.updatedAt = nowMs;

  const effects = emptyEffects();
  const livingIds = getLivingIdsByRole(room);
  const allVoted = livingIds.every((id) => hasOwn(room.vote!.votes, id));

  if (allVoted) {
    runVoteResolution(room, effects, nowMs);
  } else {
    effects.progressUpdate = true;
  }

  return { ok: true, room, effects };
}

export function advancePhaseOnTimeout(
  room: RoomState,
  expectedPhaseVersion: number,
  nowMs: number,
): EngineResult {
  const effects = emptyEffects();
  if (room.isPaused || room.phaseVersion !== expectedPhaseVersion) {
    return { ok: true, room, effects };
  }
  advanceCurrentPhase(room, effects, nowMs, true);
  return { ok: true, room, effects };
}

export function pauseGame(
  room: RoomState,
  actorId: string,
  nowMs: number,
  options?: { byHostDisconnect?: boolean },
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can pause the game');
  if (!isActiveGamePhase(room)) return fail('WRONG_PHASE', 'No active game to pause');
  if (room.isPaused) {
    if (options?.byHostDisconnect === true) {
      const effects = emptyEffects();
      if (!room.pausedByHostDisconnect) {
        room.pausedByHostDisconnect = true;
        room.hostDisconnectedAt = room.hostDisconnectedAt ?? nowMs;
        room.updatedAt = nowMs;
        effects.snapshotAll = true;
      }
      return { ok: true, room, effects };
    }
    return fail('WRONG_PHASE', 'Game is already paused');
  }

  if (isNightRolePhase(room.phase) && room.phaseActiveResumedAt != null) {
    room.phaseActiveElapsedMs =
      (room.phaseActiveElapsedMs ?? 0) + Math.max(0, nowMs - room.phaseActiveResumedAt);
    room.phaseActiveResumedAt = null;
  }

  room.isPaused = true;
  room.pausedByHostDisconnect = options?.byHostDisconnect === true;
  room.hostDisconnectedAt = options?.byHostDisconnect === true ? nowMs : null;
  room.pausedRemainingMs =
    room.phaseEndsAt !== null ? Math.max(0, room.phaseEndsAt - nowMs) : null;
  room.pausedInternalRemainingMs =
    room.internalPhaseEndsAt != null ? Math.max(0, room.internalPhaseEndsAt - nowMs) : null;
  room.pausedWakeBufferRemainingMs =
    room.wakeBufferEndsAt !== null && room.wakeBufferEndsAt > nowMs
      ? room.wakeBufferEndsAt - nowMs
      : null;
  room.phaseVersion += 1;
  room.updatedAt = nowMs;

  const effects = emptyEffects();
  effects.timerSpec = { action: 'CANCEL', phaseVersion: room.phaseVersion };
  effects.snapshotAll = true;
  return { ok: true, room, effects };
}

export function resumeGame(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can resume the game');
  if (!isActiveGamePhase(room) || !room.isPaused) {
    return fail('WRONG_PHASE', 'Game is not paused');
  }

  const remainingMs = room.pausedRemainingMs;
  const internalRemainingMs = room.pausedInternalRemainingMs ?? null;
  const wakeRemainingMs = room.pausedWakeBufferRemainingMs;

  clearPauseState(room);
  room.phaseVersion += 1;
  room.updatedAt = nowMs;

  const effects = emptyEffects();
  if (
    room.phase === 'ROLE_REVEAL' &&
    room.playerOrder.every((id) => !room.players[id]?.isAlive || room.players[id]?.roleAcked)
  ) {
    enterNightStart(room, effects, nowMs);
    return { ok: true, room, effects };
  }
  if ((room.phase === 'VOTING' || room.phase === 'VOTE_TIE_ROUND') && room.vote !== null) {
    const livingIds = getLivingIdsByRole(room);
    if (livingIds.length > 0 && livingIds.every((id) => hasOwn(room.vote!.votes, id))) {
      runVoteResolution(room, effects, nowMs);
      return { ok: true, room, effects };
    }
  }
  if (remainingMs !== null) {
    room.phaseEndsAt = nowMs + remainingMs;
    room.internalPhaseEndsAt =
      internalRemainingMs !== null ? nowMs + internalRemainingMs : null;
    room.wakeBufferEndsAt =
      wakeRemainingMs !== null
        ? nowMs + wakeRemainingMs
        : isNightRolePhase(room.phase) && room.wakeBufferEndsAt !== null
          ? nowMs
          : null;
    if (isNightRolePhase(room.phase)) {
      room.phaseActiveResumedAt = nowMs;
    }
    effects.timerSpec = {
      action: 'SCHEDULE',
      phaseVersion: room.phaseVersion,
      durationMs: internalRemainingMs ?? remainingMs,
    };
  }
  effects.snapshotAll = true;
  return { ok: true, room, effects };
}

export function endDiscussionEarly(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can end discussion early');
  if (room.phase !== 'DISCUSSION') return fail('WRONG_PHASE', 'Not in discussion phase');

  const effects = emptyEffects();
  enterVoting(room, effects, nowMs);
  return { ok: true, room, effects };
}

export function forceAdvance(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can force advance');

  const allowed =
    room.phase === 'ROLE_REVEAL' ||
    room.phase === 'DAY_ANNOUNCEMENT' ||
    room.phase === 'VOTE_TIE_DEFENSE' ||
    room.phase === 'VOTE_RESOLUTION' ||
    (isActiveGamePhase(room) && room.isPaused);
  if (!allowed) {
    return fail('WRONG_PHASE', 'Force advance is only allowed during role reveal, announcement, or while paused');
  }

  const effects = emptyEffects();
  advanceCurrentPhase(room, effects, nowMs);
  return { ok: true, room, effects };
}

export function kickPlayer(
  room: RoomState,
  actorId: string,
  targetPlayerId: string,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can kick players');
  if (actorId === targetPlayerId) {
    return fail('INVALID_TARGET', 'Host cannot kick themselves');
  }

  const allowed = room.phase === 'LOBBY' || (isActiveGamePhase(room) && room.isPaused);
  if (!allowed) {
    return fail('WRONG_PHASE', 'Players can only be kicked in the lobby or while paused');
  }

  const target = getPlayer(room, targetPlayerId);
  if (!target) {
    return fail('INVALID_TARGET', 'Player not found in room');
  }

  const effects = emptyEffects();
  if (room.phase === 'LOBBY') {
    delete room.players[targetPlayerId];
    room.playerOrder = room.playerOrder.filter((id) => id !== targetPlayerId);
    applyAutoPresetIfEligible(room);
    enforceLobbyJesterEligibility(room, nowMs);
    room.updatedAt = nowMs;
    effects.snapshotAll = true;
    return { ok: true, room, effects };
  }

  if (target.isAlive) {
    target.isAlive = false;
    target.eliminatedAtNight = room.roundNumber > 0 ? room.roundNumber : null;
    target.eliminatedAtPhase = null;
  }
  target.isConnected = false;
  target.activeSocketId = null;
  target.sessionTokenHash = '';
  room.updatedAt = nowMs;

  if (target.role === 'KILLER') {
    effects.killersLeave.push(target.id);
  }

  if (room.night !== null) {
    delete room.night.killerSelections[targetPlayerId];
    for (const [killerId, sel] of Object.entries(room.night.killerSelections)) {
      if (sel.targetId === targetPlayerId) {
        delete room.night.killerSelections[killerId];
      }
    }
    if (room.night.killerLockedTargetId === targetPlayerId) {
      room.night.killerLockedTargetId = null;
      room.night.killerConfirmedIds = [];
      if (room.phase === 'KILLER_PHASE') {
        room.internalPhaseEndsAt = null;
        room.pausedInternalRemainingMs = null;
      }
    } else if (room.night.killerConfirmedIds) {
      room.night.killerConfirmedIds = room.night.killerConfirmedIds.filter(
        (id) => id !== targetPlayerId,
      );
    }
    if (room.phase === 'KILLER_PHASE') {
      if (room.night.killerLockedTargetId === null) {
        const livingKillerIds = getLivingIdsByRole(room, 'KILLER');
        const unanimous = checkKillerUnanimity(
          livingKillerIds,
          room.night.killerSelections,
        );
        if (unanimous !== null) {
          room.night.killerLockedTargetId = unanimous;
          room.night.killerConfirmedIds = [...livingKillerIds];
          room.pausedInternalRemainingMs =
            room.pausedRemainingMs !== null
              ? Math.min(room.pausedRemainingMs, KILLER_POST_CONFIRM_MS)
              : KILLER_POST_CONFIRM_MS;
        }
      }
      effects.killerGridBroadcast = true;
    }
    delete room.night.doctorSaves[targetPlayerId];
    delete room.night.policeChecks[targetPlayerId];
    delete room.night.policeResults[targetPlayerId];
  }

  if (room.vote !== null) {
    room.vote.eligibleCandidateIds = room.vote.eligibleCandidateIds.filter((id) => id !== targetPlayerId);
    room.vote.tiedPlayerIds = room.vote.tiedPlayerIds.filter((id) => id !== targetPlayerId);
    delete room.vote.votes[targetPlayerId];
    for (const [voterId, choice] of Object.entries(room.vote.votes)) {
      if (choice === targetPlayerId) {
        delete room.vote.votes[voterId];
      }
    }
  }

  const winner = evaluateWinCondition(room.players);
  if (winner !== null) {
    enterGameOver(room, effects, winner, nowMs);
    return { ok: true, room, effects };
  }

  effects.snapshotAll = true;
  return { ok: true, room, effects };
}

export function restartToLobby(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can restart to lobby');
  if (!isActiveGamePhase(room)) {
    return fail('WRONG_PHASE', 'No active game to restart');
  }

  const effects = emptyEffects();
  resetRoomToLobby(room, effects, nowMs);
  return { ok: true, room, effects };
}

export function endGame(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can end the game');
  if (!isActiveGamePhase(room)) {
    return fail('WRONG_PHASE', 'No active game to end');
  }

  const effects = emptyEffects();
  enterGameOver(room, effects, 'HOST_ENDED', nowMs);
  return { ok: true, room, effects };
}

export function playAgain(room: RoomState, actorId: string, nowMs: number): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor) return fail('UNAUTHORIZED', 'Player not in room');
  if (!actor.isHost) return fail('FORBIDDEN_HOST_ONLY', 'Only the Host can start a new game');
  if (room.phase !== 'GAME_OVER') {
    return fail('WRONG_PHASE', 'Play again is only available after the game ends');
  }

  const effects = emptyEffects();
  resetRoomToLobby(room, effects, nowMs);
  return { ok: true, room, effects };
}

export function leaveRoom(
  room: RoomState,
  actorId: string,
  nowMs: number,
  options?: { isBot?: (playerId: string) => boolean },
): LeaveRoomResult {
  const actor = getPlayer(room, actorId);
  if (!actor) {
    return { ok: false, code: 'UNAUTHORIZED', message: 'Player not in room' };
  }
  if (room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER') {
    return {
      ok: false,
      code: 'WRONG_PHASE',
      message: 'You can only leave in the lobby or after the game ends',
    };
  }

  const wasHost = actor.isHost;
  delete room.players[actorId];
  room.playerOrder = room.playerOrder.filter((id) => id !== actorId);

  const remainingHumans = room.playerOrder.filter((id) => !options?.isBot?.(id));
  const effects = emptyEffects();

  if (remainingHumans.length === 0) {
    effects.timerSpec = { action: 'CANCEL', phaseVersion: room.phaseVersion };
    return { ok: true, room, roomDeleted: true, effects };
  }

  if (wasHost) {
    const nextHostId =
      remainingHumans.find((id) => room.players[id]?.isConnected) ?? remainingHumans[0]!;
    const nextHost = room.players[nextHostId];
    if (nextHost) {
      nextHost.isHost = true;
      nextHost.lobbyReady = false;
    }
  }

  applyAutoPresetIfEligible(room);
  enforceLobbyJesterEligibility(room, nowMs);
  room.updatedAt = nowMs;
  effects.snapshotAll = true;
  return { ok: true, room, roomDeleted: false, effects };
}

export function setPlayerPresence(
  room: RoomState,
  actorId: string,
  away: boolean,
  nowMs: number,
): EngineResult {
  const actor = getPlayer(room, actorId);
  if (!actor || !actor.isConnected) {
    return fail('UNAUTHORIZED', 'Player is not connected');
  }

  const effects = emptyEffects();
  const clearedHostDisconnect =
    actor.isHost && !away && (room.pausedByHostDisconnect || room.hostDisconnectedAt != null);
  if (Boolean(actor.isAway) === away && !clearedHostDisconnect) {
    return { ok: true, room, effects };
  }

  actor.isAway = away;
  if (clearedHostDisconnect) {
    room.pausedByHostDisconnect = false;
    room.hostDisconnectedAt = null;
  }
  room.updatedAt = nowMs;

  if (!NIGHT_PHASES.has(room.phase) || clearedHostDisconnect) {
    effects.snapshotAll = true;
  }
  return { ok: true, room, effects };
}

export function claimHost(
  room: RoomState,
  actorId: string,
  nowMs: number,
): EngineResult {
  const claimant = getPlayer(room, actorId);
  if (!claimant || !claimant.isConnected) {
    return fail('UNAUTHORIZED', 'Player is not connected');
  }
  const currentHost = room.playerOrder
    .map((id) => room.players[id])
    .find((p) => p?.isHost);
  const canClaimActive =
    isActiveGamePhase(room) &&
    room.isPaused &&
    room.pausedByHostDisconnect &&
    (!currentHost || !currentHost.isConnected || currentHost.isAway === true);
  const canClaimInactive =
    (room.phase === 'LOBBY' || room.phase === 'GAME_OVER') && !currentHost?.isConnected;
  if (!canClaimActive && !canClaimInactive) {
    return fail('WRONG_PHASE', 'Host cannot be claimed right now');
  }
  if (claimant.isHost) {
    return fail('INVALID_TARGET', 'You are already the Host');
  }
  if (
    room.hostDisconnectedAt == null ||
    nowMs - room.hostDisconnectedAt < HOST_CLAIM_UNLOCK_MS
  ) {
    return fail('WRONG_PHASE', 'Host takeover is not available yet');
  }

  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (p?.isHost) {
      p.isHost = false;
    }
  }
  claimant.isHost = true;
  room.pausedByHostDisconnect = false;
  room.hostDisconnectedAt = null;
  room.phaseVersion += 1;
  room.updatedAt = nowMs;

  const effects = emptyEffects();
  effects.snapshotAll = true;
  return { ok: true, room, effects };
}
