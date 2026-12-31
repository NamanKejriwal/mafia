import {
  DEFAULT_GAME_CONFIG,
  getSuggestedPreset,
  type ActiveNightState,
  type ActiveVoteState,
  type GameConfig,
  type PlayerState,
  type Role,
  type RoomState,
} from '@mafia/shared';
import { hashToken, normalizeDisplayName } from '../../packages/server/src/utils/crypto.js';

export const DEFAULT_FIXTURE_NOW = 1_700_000_000_000;

export function makePlayerId(index: number): string {
  if (!Number.isInteger(index) || index < 1 || index > 999_999) {
    throw new Error(`Invalid fixture player index: ${index}`);
  }
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function makePlayer(
  index: number,
  options: {
    isHost?: boolean;
    isAlive?: boolean;
    isConnected?: boolean;
    role?: Role | null;
    nowMs: number;
  },
): PlayerState {
  const id = makePlayerId(index);
  const displayName = `Player${index}`;
  const role = options.role ?? null;
  const team = role === null ? null : role === 'KILLER' ? 'MAFIA' : role === 'JESTER' ? 'JESTER' : 'CITY';
  const isConnected = options.isConnected ?? true;

  return {
    id,
    displayName,
    normalizedName: normalizeDisplayName(displayName),
    sessionTokenHash: hashToken(`fixture-token-${index}`),
    isHost: options.isHost ?? index === 1,
    isAlive: options.isAlive ?? true,
    isConnected,
    lastSeenAt: options.nowMs,
    activeSocketId: isConnected ? `socket-${index}` : null,
    role,
    team,
    lobbyReady: false,
    roleAcked: role !== null,
    eliminatedAtNight: null,
    eliminatedAtPhase: null,
  };
}

function makeBaseRoom(config: GameConfig, players: Record<string, PlayerState>, playerOrder: string[], nowMs: number): RoomState {
  return {
    roomCode: 'MK7PZ',
    createdAt: nowMs,
    updatedAt: nowMs,
    matchStartedAt: null,
    phase: 'LOBBY',
    phaseVersion: 0,
    roundNumber: 0,
    isPaused: false,
    pausedByHostDisconnect: false,
    pausedRemainingMs: null,
    pausedWakeBufferRemainingMs: null,
    phaseStartedAt: null,
    wakeBufferEndsAt: null,
    phaseEndsAt: null,
    internalPhaseEndsAt: null,
    pausedInternalRemainingMs: null,
    phaseActiveElapsedMs: 0,
    phaseActiveResumedAt: null,
    nightTimingHistory: { KILLER: [], DOCTOR: [], POLICE: [] },
    config,
    players,
    playerOrder,
    night: null,
    vote: null,
    publicHistory: [],
    privateNightHistory: [],
    winner: null,
    lastAudioSeq: 0,
    lastAudioCue: null,
  };
}

export function makeLobbyRoom(
  playerCount: number,
  configOverrides?: Partial<GameConfig>,
  nowMs = DEFAULT_FIXTURE_NOW,
): RoomState {
  const preset = getSuggestedPreset(playerCount);
  const config: GameConfig = {
    ...DEFAULT_GAME_CONFIG,
    ...preset,
    ...configOverrides,
  };
  const players: Record<string, PlayerState> = {};
  const playerOrder: string[] = [];

  for (let i = 1; i <= playerCount; i++) {
    const player = makePlayer(i, { isHost: i === 1, nowMs });
    players[player.id] = player;
    playerOrder.push(player.id);
  }

  return makeBaseRoom(config, players, playerOrder, nowMs);
}

export interface NightRoomOptions {
  deadIndices?: readonly number[];
  disconnectedIndices?: readonly number[];
  nightNumber?: number;
  configOverrides?: Partial<GameConfig>;
  nowMs?: number;
}

export function makeNightRoom(
  roles: readonly Role[],
  phase: 'KILLER_PHASE' | 'DOCTOR_PHASE' | 'POLICE_PHASE',
  options: NightRoomOptions = {},
): RoomState {
  const nowMs = options.nowMs ?? DEFAULT_FIXTURE_NOW;
  const deadSet = new Set(options.deadIndices ?? []);
  const disconnectedSet = new Set(options.disconnectedIndices ?? []);
  const nightNumber = options.nightNumber ?? 1;

  let killerCount = 0;
  let doctorCount = 0;
  let policeCount = 0;
  const players: Record<string, PlayerState> = {};
  const playerOrder: string[] = [];

  for (let i = 0; i < roles.length; i++) {
    const role = roles[i]!;
    if (role === 'KILLER') killerCount++;
    else if (role === 'DOCTOR') doctorCount++;
    else if (role === 'POLICE') policeCount++;

    const isAlive = !deadSet.has(i);
    const player = makePlayer(i + 1, {
      isHost: i === 0,
      isAlive,
      isConnected: !disconnectedSet.has(i),
      role,
      nowMs,
    });
    if (!isAlive) {
      player.eliminatedAtNight = Math.max(1, nightNumber - 1);
      player.eliminatedAtPhase = 'NIGHT';
    }
    players[player.id] = player;
    playerOrder.push(player.id);
  }

  const config: GameConfig = {
    ...DEFAULT_GAME_CONFIG,
    killerCount,
    doctorCount,
    policeCount,
    jesterEnabled: roles.includes('JESTER'),
    ...options.configOverrides,
  };

  const night: ActiveNightState = {
    nightNumber,
    killerSelections: {},
    killerLockedTargetId: null,
    resolvedKillerTargetId: null,
    doctorSaves: {},
    policeChecks: {},
    policeResults: {},
    phaseQueue:
      phase === 'KILLER_PHASE'
        ? ['DOCTOR_PHASE', 'POLICE_PHASE']
        : phase === 'DOCTOR_PHASE'
          ? ['POLICE_PHASE']
          : [],
  };

  const room = makeBaseRoom(config, players, playerOrder, nowMs);
  room.matchStartedAt = nowMs - 10_000;
  room.phase = phase;
  room.phaseVersion = 3;
  room.roundNumber = nightNumber;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = nowMs + config.wakeBufferSec * 1000;
  room.phaseEndsAt = room.wakeBufferEndsAt + config.nightActionSec * 1000;
  room.internalPhaseEndsAt = null;
  room.phaseActiveElapsedMs = 0;
  room.phaseActiveResumedAt = nowMs;
  room.night = night;

  return room;
}

export interface VotingRoomOptions {
  playerCount?: number;
  tiedIndices?: readonly number[];
  deadIndices?: readonly number[];
  configOverrides?: Partial<GameConfig>;
  nowMs?: number;
}

export function makeVotingRoom(
  round: 1 | 2,
  mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE',
  options: VotingRoomOptions = {},
): RoomState {
  const nowMs = options.nowMs ?? DEFAULT_FIXTURE_NOW;
  const playerCount = options.playerCount ?? 6;
  const deadSet = new Set(options.deadIndices ?? []);
  const tiedIndices = options.tiedIndices ?? [1, 2];
  const preset = getSuggestedPreset(playerCount);

  const config: GameConfig = {
    ...DEFAULT_GAME_CONFIG,
    ...preset,
    ...options.configOverrides,
  };

  const players: Record<string, PlayerState> = {};
  const playerOrder: string[] = [];
  const livingIds: string[] = [];

  for (let i = 0; i < playerCount; i++) {
    const role: Role =
      i < config.killerCount
        ? 'KILLER'
        : i < config.killerCount + config.doctorCount
          ? 'DOCTOR'
          : i < config.killerCount + config.doctorCount + config.policeCount
            ? 'POLICE'
            : 'VILLAGER';
    const isAlive = !deadSet.has(i);
    const player = makePlayer(i + 1, {
      isHost: i === 0,
      isAlive,
      isConnected: true,
      role,
      nowMs,
    });
    if (!isAlive) {
      player.eliminatedAtNight = 1;
      player.eliminatedAtPhase = 'NIGHT';
    } else {
      livingIds.push(player.id);
    }
    players[player.id] = player;
    playerOrder.push(player.id);
  }

  const tiedPlayerIds =
    mode === 'INITIAL'
      ? []
      : tiedIndices
          .map((idx) => playerOrder[idx])
          .filter((id): id is string => id !== undefined && (players[id]?.isAlive ?? false));

  const eligibleCandidateIds = mode === 'RUNOFF' ? tiedPlayerIds : livingIds;

  const vote: ActiveVoteState = {
    round,
    mode,
    eligibleCandidateIds,
    allowSkip: true,
    votes: {},
    lastTally: null,
    tiedPlayerIds,
  };

  const room = makeBaseRoom(config, players, playerOrder, nowMs);
  room.matchStartedAt = nowMs - 120_000;
  room.phase = round === 1 ? 'VOTING' : 'VOTE_TIE_ROUND';
  room.phaseVersion = round === 1 ? 6 : 7;
  room.roundNumber = 1;
  room.phaseStartedAt = nowMs;
  room.wakeBufferEndsAt = null;
  room.phaseEndsAt = nowMs + config.votingSec * 1000;
  room.vote = vote;

  return room;
}
