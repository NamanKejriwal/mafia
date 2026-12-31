export type Role = 'KILLER' | 'DOCTOR' | 'POLICE' | 'VILLAGER' | 'JESTER';
export type NightRoleKey = 'KILLER' | 'DOCTOR' | 'POLICE';
export type NightRolePhase = 'KILLER_PHASE' | 'DOCTOR_PHASE' | 'POLICE_PHASE';

export interface NightTimingHistory {
  KILLER: number[];
  DOCTOR: number[];
  POLICE: number[];
}
export type Team = 'MAFIA' | 'CITY' | 'JESTER';
export type GameMode = 'CLASSIC' | 'MASKED';
export type VoteVisibility = 'REVEALED' | 'ANONYMOUS';
export type TieBreakRule = 'RUNOFF' | 'FULL_REVOTE';
export type KillerSignal = 'POLICE_Q' | 'DOCTOR_Q' | 'DANGEROUS' | 'TRUST_ME';
export type VoteNoEliminationReason = 'NO_VOTES' | 'SKIP' | 'DOUBLE_TIE';
export type Winner = Team | 'HOST_ENDED';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'NIGHT_START'
  | 'NIGHT_SLEEP'
  | 'KILLER_PHASE'
  | 'DOCTOR_PHASE'
  | 'POLICE_PHASE'
  | 'NIGHT_RESOLUTION'
  | 'DAY_ANNOUNCEMENT'
  | 'DISCUSSION'
  | 'VOTING'
  | 'VOTE_TIE_DEFENSE'
  | 'VOTE_TIE_ROUND'
  | 'VOTE_RESOLUTION'
  | 'GAME_OVER';

export type ErrorCode =
  | 'INVALID_PAYLOAD'
  | 'UNAUTHORIZED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'GAME_ALREADY_STARTED'
  | 'PLAYERS_NOT_READY'
  | 'INVALID_CONFIG'
  | 'WRONG_PHASE'
  | 'PLAYER_DEAD'
  | 'FORBIDDEN_ROLE'
  | 'FORBIDDEN_HOST_ONLY'
  | 'INVALID_TARGET'
  | 'ALREADY_SUBMITTED'
  | 'TIME_EXPIRED'
  | 'RATE_LIMITED';

export type AudioCueId =
  | 'NIGHT_FALL'
  | 'KILLERS_WAKE'
  | 'KILLERS_SLEEP'
  | 'DOCTOR_WAKE'
  | 'DOCTOR_SLEEP'
  | 'POLICE_WAKE'
  | 'POLICE_SLEEP'
  | 'DAWN_WAKE'
  | 'PLAYER_ELIMINATED_NIGHT'
  | 'NOBODY_DIED'
  | 'CITY_WINS'
  | 'MAFIA_WINS'
  | 'JESTER_WINS'
  | 'CHIME_SOFT';

export type AudioMode = 'CLASSIC' | 'FUNNY';

export interface RolePreset {
  readonly killerCount: number;
  readonly doctorCount: number;
  readonly policeCount: number;
}

export interface GameConfig {
  killerCount: number;
  doctorCount: number;
  policeCount: number;
  jesterEnabled: boolean;
  gameMode: GameMode;
  voteVisibility: VoteVisibility;
  tieBreakRule: TieBreakRule;
  wakeBufferSec: number;
  nightActionSec: number;
  discussionSec: number;
  votingSec: number;
  maxPlayers: number;
}

export interface PlayerState {
  id: string;
  displayName: string;
  normalizedName: string;
  sessionTokenHash: string;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  isAway?: boolean;
  lastSeenAt: number;
  activeSocketId: string | null;
  role: Role | null;
  team: Team | null;
  lobbyReady: boolean;
  isBot?: boolean;
  roleAcked: boolean;
  eliminatedAtNight: number | null;
  eliminatedAtPhase: 'NIGHT' | 'DAY' | null;
}

export interface KillerSelection {
  targetId: string;
  signal: KillerSignal | null;
  submitted?: boolean;
  updatedAt: number;
}

export interface ActiveNightState {
  nightNumber: number;
  killerSelections: Record<string, KillerSelection>;
  killerLockedTargetId: string | null;
  killerConfirmedIds?: string[];
  resolvedKillerTargetId: string | null;
  doctorSaves: Record<string, string>;
  policeChecks: Record<string, string>;
  policeResults: Record<string, { targetId: string; isKiller: boolean }>;
  phaseQueue: NightRolePhase[];
  nextPhaseAfterSleep?: NightRolePhase | 'NIGHT_RESOLUTION' | null;
}

export interface ActiveVoteState {
  round: 1 | 2;
  mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
  eligibleCandidateIds: string[];
  allowSkip: true;
  votes: Record<string, string | 'SKIP'>;
  lastTally: Record<string, number> | null;
  lastBreakdown?: Record<string, string[]> | null;
  tiedPlayerIds: string[];
}

export interface PublicHistoryEntry {
  kind: 'NIGHT_OUTCOME' | 'DAY_VOTE' | 'GAME_END';
  number: number;
  eliminatedPlayerId: string | null;
  eliminatedPlayerName: string | null;
  revealedRole?: Role;
  voteRound?: 1 | 2;
  voteTally?: Record<string, number>;
  voteBreakdown?: Record<string, string[]>;
  noEliminationReason?: VoteNoEliminationReason;
}

export interface PrivateNightRecord {
  nightNumber: number;
  killerTargetId: string | null;
  savedTargetIds: string[];
  wasSaved: boolean;
  policeInvestigations: Array<{
    policeId: string;
    targetId: string;
    isKiller: boolean;
  }>;
}

export interface AudioCueDTO {
  seq: number;
  cueId: AudioCueId;
  fallbackText: string;
  playerName?: string;
  phaseVersion: number;
  timestamp: number;
}

export interface RoomState {
  roomCode: string;
  createdAt: number;
  updatedAt: number;
  matchStartedAt: number | null;
  phase: GamePhase;
  phaseVersion: number;
  roundNumber: number;
  isPaused: boolean;
  pausedByHostDisconnect: boolean;
  hostDisconnectedAt?: number | null;
  jesterAutoDisabledAt?: number | null;
  pausedRemainingMs: number | null;
  pausedWakeBufferRemainingMs: number | null;
  phaseStartedAt: number | null;
  wakeBufferEndsAt: number | null;
  phaseEndsAt: number | null;
  internalPhaseEndsAt?: number | null;
  pausedInternalRemainingMs?: number | null;
  phaseActiveElapsedMs?: number;
  phaseActiveResumedAt?: number | null;
  nightTimingHistory?: NightTimingHistory;
  config: GameConfig;
  hasCustomRoleCounts?: boolean;
  players: Record<string, PlayerState>;
  playerOrder: string[];
  night: ActiveNightState | null;
  vote: ActiveVoteState | null;
  publicHistory: PublicHistoryEntry[];
  privateNightHistory: PrivateNightRecord[];
  winner: Winner | null;
  gameOverSummary?: GameOverSummary | null;
  lastAudioSeq: number;
  lastAudioCue: AudioCueDTO | null;
}

export interface PublicPlayerDTO {
  id: string;
  displayName: string;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  isAway?: boolean;
  lobbyReady?: boolean;
  roleAcked?: boolean;
  revealedRole?: Role;
}

export interface KillerGridDTO {
  nightNumber: number;
  selections: Record<string, { targetId: string; signal: KillerSignal | null; submitted?: boolean }>;
  isLocked: boolean;
  lockedTargetId: string | null;
  confirmedIds?: string[];
  allConfirmed?: boolean;
}

export interface PoliceResultDTO {
  nightNumber: number;
  targetId: string;
  targetName: string;
  isKiller: boolean;
}

export interface GameOverSummary {
  winner: Winner;
  durationSec: number;
  totalNights: number;
  players: Array<{
    id: string;
    displayName: string;
    role: Role;
    team: Team;
    isAlive: boolean;
    eliminatedAtNight: number | null;
    eliminatedAtPhase: 'NIGHT' | 'DAY' | null;
  }>;
  nightRecords: Array<{
    nightNumber: number;
    killerTargetName: string | null;
    savedTargetNames: string[];
    wasSaved: boolean;
    policeInvestigations: Array<{
      policeName: string;
      targetName: string;
      isKiller: boolean;
    }>;
  }>;
  voteHistory: PublicHistoryEntry[];
}

export interface ClientGameSnapshot {
  roomCode: string;
  serverTimeMs: number;
  phase: GamePhase;
  phaseVersion: number;
  roundNumber: number;
  isPaused: boolean;
  pausedByHostDisconnect: boolean;
  hostDisconnectedAt?: number | null;
  jesterAutoDisabledAt?: number;
  phaseStartedAt: number | null;
  wakeBufferEndsAt: number | null;
  phaseEndsAt: number | null;
  config: GameConfig;
  players: PublicPlayerDTO[];
  me: {
    id: string;
    displayName: string;
    isHost: boolean;
    isAlive: boolean;
    role: Role | null;
    team: Team | null;
    fellowKillerIds?: string[];
    myInvestigations?: PoliceResultDTO[];
    hasSubmittedCurrentAction: boolean;
  };
  voteContext: {
    round: 1 | 2;
    mode: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
    eligibleCandidateIds: string[];
    allowSkip: true;
    submittedCount: number;
    totalLivingCount: number;
    revealedTally: Record<string, number> | null;
    revealedBreakdown?: Record<string, string[]> | null;
    tiedPlayerIds?: string[];
  } | null;
  publicHistory: PublicHistoryEntry[];
  gameOver: GameOverSummary | null;
}

export interface StateProgressDTO {
  roomCode: string;
  serverTimeMs: number;
  phase: 'LOBBY' | 'ROLE_REVEAL' | 'VOTING' | 'VOTE_TIE_ROUND';
  phaseVersion: number;
  lobbyReadyById?: Record<string, boolean>;
  roleAckedById?: Record<string, boolean>;
  voteSubmittedCount?: number;
  voteTotalLivingCount?: number;
}

export type AckResponse<T = undefined> =
  | { ok: true; serverTimeMs: number; data?: T }
  | { ok: false; code: ErrorCode; message: string; serverTimeMs: number };
