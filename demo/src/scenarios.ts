import {
  DAY_ANNOUNCEMENT_MS,
  DEFAULT_GAME_CONFIG,
  DOCTOR_POST_CONFIRM_MS,
  KILLER_POST_CONFIRM_MS,
  POLICE_POST_CONFIRM_MS,
  VOTE_RESOLUTION_MS,
  VOTE_TIE_DEFENSE_MS,
  type ClientGameSnapshot,
  type GameConfig,
  type GameMode,
  type GameOverSummary,
  type GamePhase,
  type KillerGridDTO,
  type PoliceResultDTO,
  type PublicHistoryEntry,
  type PublicPlayerDTO,
  type Role,
  type TieBreakRule,
  type Winner,
} from '@mafia/shared';
import type { ConnectionState } from '../../packages/client/src/store/useGameStore.js';

export type DemoScreenId =
  | 'LANDING'
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'SLEEPING'
  | 'WAKE_GATE'
  | 'KILLER_PICK'
  | 'KILLER_CONFIRM'
  | 'DOCTOR_NIGHT'
  | 'POLICE_NIGHT'
  | 'DAY_ANNOUNCEMENT'
  | 'DISCUSSION'
  | 'VOTING'
  | 'VOTE_TIE_DEFENSE'
  | 'VOTE_RESULT'
  | 'SPECTATOR'
  | 'GAME_OVER';

export type DemoScreenGroup = 'Setup' | 'Night' | 'Day & Vote' | 'Spectator & End';

export interface DemoScreenMeta {
  readonly id: DemoScreenId;
  readonly label: string;
  readonly group: DemoScreenGroup;
}

export const DEMO_SCREENS: readonly DemoScreenMeta[] = [
  { id: 'LANDING', label: 'Landing', group: 'Setup' },
  { id: 'LOBBY', label: 'Lobby', group: 'Setup' },
  { id: 'ROLE_REVEAL', label: 'Role Reveal', group: 'Setup' },
  { id: 'SLEEPING', label: 'Sleeping', group: 'Night' },
  { id: 'WAKE_GATE', label: 'Wake Gate', group: 'Night' },
  { id: 'KILLER_PICK', label: 'Killer Pick', group: 'Night' },
  { id: 'KILLER_CONFIRM', label: 'Killer Confirm', group: 'Night' },
  { id: 'DOCTOR_NIGHT', label: 'Doctor Save', group: 'Night' },
  { id: 'POLICE_NIGHT', label: 'Police Check', group: 'Night' },
  { id: 'DAY_ANNOUNCEMENT', label: 'Dawn Reveal', group: 'Day & Vote' },
  { id: 'DISCUSSION', label: 'Discussion', group: 'Day & Vote' },
  { id: 'VOTING', label: 'Voting', group: 'Day & Vote' },
  { id: 'VOTE_TIE_DEFENSE', label: 'Tie Defense', group: 'Day & Vote' },
  { id: 'VOTE_RESULT', label: 'Vote Result', group: 'Day & Vote' },
  { id: 'SPECTATOR', label: 'Spectator', group: 'Spectator & End' },
  { id: 'GAME_OVER', label: 'Game Over', group: 'Spectator & End' },
] as const;

export interface DemoControls {
  screen: DemoScreenId;
  isHost: boolean;
  viewerRole: Role;
  soloKiller: boolean;
  gameMode: GameMode;
  tieBreakRule: TieBreakRule;
  lobbyVariant: 'ready' | 'waiting' | 'too_few' | 'invalid_roles';
  roleConfirmed: boolean;
  offlineKiller: boolean;
  killerConfirmed: boolean;
  doctorConfirmed: boolean;
  policeVariant: 'picking' | 'result_killer' | 'result_clear';
  dawnOutcome: 'killed' | 'nobody';
  discussionSpectator: boolean;
  votingVariant: 'initial' | 'runoff' | 'full_revote' | 'locked' | 'spectator';
  voteResultVariant: 'caught' | 'hidden' | 'masked' | 'skip' | 'double_tie' | 'no_votes';
  spectatorCause: 'candle' | 'ballot' | 'caught' | 'masked';
  spectatorPhaseKind: 'NIGHT' | 'DAY';
  winner: Winner;
  pauseMode: 'none' | 'manual' | 'host_disconnect';
  audioBlocked: boolean;
  actionError: boolean;
  connectionState: ConnectionState;
  terminalOverlay: 'none' | 'superseded' | 'session_expired';
  simulateNetworkError: boolean;
}

export const DEFAULT_DEMO_CONTROLS: DemoControls = {
  screen: 'LANDING',
  isHost: true,
  viewerRole: 'KILLER',
  soloKiller: false,
  gameMode: 'CLASSIC',
  tieBreakRule: 'RUNOFF',
  lobbyVariant: 'ready',
  roleConfirmed: false,
  offlineKiller: false,
  killerConfirmed: false,
  doctorConfirmed: false,
  policeVariant: 'picking',
  dawnOutcome: 'killed',
  discussionSpectator: false,
  votingVariant: 'initial',
  voteResultVariant: 'caught',
  spectatorCause: 'candle',
  spectatorPhaseKind: 'DAY',
  winner: 'CITY',
  pauseMode: 'none',
  audioBlocked: false,
  actionError: false,
  connectionState: 'connected',
  terminalOverlay: 'none',
  simulateNetworkError: false,
};

export interface DemoStorePayload {
  snapshot: ClientGameSnapshot | null;
  killerGrid: KillerGridDTO | null;
  policeResult: PoliceResultDTO | null;
  connectionState: ConnectionState;
  superseded: boolean;
  sessionExpired: boolean;
  audioBlocked: boolean;
  audioUnlocked: boolean;
  actionError: string | null;
}

const ROSTER: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'p1', name: 'Priya' },
  { id: 'p2', name: 'Rahul' },
  { id: 'p3', name: 'Neha' },
  { id: 'p4', name: 'Kabir' },
  { id: 'p5', name: 'Ananya' },
  { id: 'p6', name: 'Sam' },
  { id: 'p7', name: 'Riya' },
  { id: 'p8', name: 'Amit' },
];

export const DEMO_ROOM_CODE = 'MK7P4';

function makeBasePlayers(isHost: boolean): PublicPlayerDTO[] {
  return ROSTER.map((p, idx) => ({
    id: p.id,
    displayName: p.name,
    isHost: isHost ? idx === 0 : idx === 1,
    isAlive: true,
    isConnected: true,
    lobbyReady: true,
    roleAcked: true,
  }));
}

function makeConfig(controls: DemoControls): GameConfig {
  return {
    ...DEFAULT_GAME_CONFIG,
    killerCount: controls.soloKiller ? 1 : 2,
    doctorCount: 1,
    policeCount: 1,
    gameMode: controls.gameMode,
    tieBreakRule: controls.tieBreakRule,
    wakeBufferSec: 5,
    nightActionSec: 30,
    discussionSec: 120,
    votingSec: 45,
  };
}

function makeBaseSnapshot(
  phase: GamePhase,
  controls: DemoControls,
  nowMs: number,
  overrides: Partial<ClientGameSnapshot> = {},
): ClientGameSnapshot {
  const players = makeBasePlayers(controls.isHost);
  const config = makeConfig(controls);
  const isPaused = controls.pauseMode !== 'none';
  return {
    roomCode: DEMO_ROOM_CODE,
    serverTimeMs: nowMs,
    phase,
    phaseVersion: 1,
    roundNumber: 1,
    isPaused,
    pausedByHostDisconnect: controls.pauseMode === 'host_disconnect',
    phaseStartedAt: nowMs - 4_000,
    wakeBufferEndsAt: null,
    phaseEndsAt: nowMs + 30_000,
    config,
    players,
    me: {
      id: 'p1',
      displayName: 'Priya',
      isHost: controls.isHost,
      isAlive: true,
      role: controls.viewerRole,
      team: controls.viewerRole === 'KILLER' ? 'MAFIA' : controls.viewerRole === 'JESTER' ? 'JESTER' : 'CITY',
      ...(controls.viewerRole === 'KILLER'
        ? { fellowKillerIds: controls.soloKiller ? [] : ['p2'] }
        : {}),
      hasSubmittedCurrentAction: false,
    },
    voteContext: null,
    publicHistory: [],
    gameOver: null,
    ...overrides,
  };
}

function makeGameOverSummary(winner: Winner): GameOverSummary {
  const isJesterWin = winner === 'JESTER';
  const voteHistory: PublicHistoryEntry[] = [
    {
      kind: 'DAY_VOTE',
      number: 1,
      voteRound: 1,
      eliminatedPlayerId: isJesterWin ? 'p8' : 'p4',
      eliminatedPlayerName: isJesterWin ? 'Amit' : 'Kabir',
      voteTally: isJesterWin ? { p8: 4, p2: 2, SKIP: 1 } : { p4: 4, p2: 2, SKIP: 1 },
    },
    {
      kind: 'DAY_VOTE',
      number: 2,
      voteRound: 1,
      eliminatedPlayerId: isJesterWin ? 'p4' : winner === 'CITY' ? 'p2' : 'p5',
      eliminatedPlayerName: isJesterWin ? 'Kabir' : winner === 'CITY' ? 'Rahul' : 'Ananya',
      voteTally: isJesterWin
        ? { p4: 4, p2: 2 }
        : winner === 'CITY'
          ? { p2: 4, p7: 1 }
          : { p5: 3, p2: 2 },
    },
  ];
  return {
    winner,
    durationSec: 492,
    totalNights: 2,
    players: [
      { id: 'p1', displayName: 'Priya', role: 'KILLER', team: 'MAFIA', isAlive: winner !== 'CITY', eliminatedAtNight: null, eliminatedAtPhase: null },
      { id: 'p2', displayName: 'Rahul', role: 'KILLER', team: 'MAFIA', isAlive: winner !== 'CITY', eliminatedAtNight: null, eliminatedAtPhase: winner === 'CITY' ? 'DAY' : null },
      { id: 'p3', displayName: 'Neha', role: 'DOCTOR', team: 'CITY', isAlive: false, eliminatedAtNight: 1, eliminatedAtPhase: 'NIGHT' },
      isJesterWin
        ? { id: 'p4', displayName: 'Kabir', role: 'JESTER', team: 'JESTER', isAlive: false, eliminatedAtNight: 2, eliminatedAtPhase: 'DAY' }
        : { id: 'p4', displayName: 'Kabir', role: 'VILLAGER', team: 'CITY', isAlive: false, eliminatedAtNight: null, eliminatedAtPhase: 'DAY' },
      { id: 'p5', displayName: 'Ananya', role: 'POLICE', team: 'CITY', isAlive: winner === 'CITY' || isJesterWin, eliminatedAtNight: null, eliminatedAtPhase: winner === 'MAFIA' ? 'DAY' : null },
      { id: 'p6', displayName: 'Sam', role: 'VILLAGER', team: 'CITY', isAlive: true, eliminatedAtNight: null, eliminatedAtPhase: null },
      { id: 'p7', displayName: 'Riya', role: 'VILLAGER', team: 'CITY', isAlive: true, eliminatedAtNight: null, eliminatedAtPhase: null },
      { id: 'p8', displayName: 'Amit', role: 'VILLAGER', team: 'CITY', isAlive: !isJesterWin, eliminatedAtNight: isJesterWin ? 1 : null, eliminatedAtPhase: isJesterWin ? 'DAY' : null },
    ],
    nightRecords: [
      {
        nightNumber: 1,
        killerTargetName: 'Neha',
        savedTargetNames: ['Priya'],
        wasSaved: false,
        policeInvestigations: [{ policeName: 'Ananya', targetName: 'Rahul', isKiller: true }],
      },
      {
        nightNumber: 2,
        killerTargetName: 'Ananya',
        savedTargetNames: ['Ananya'],
        wasSaved: true,
        policeInvestigations: [{ policeName: 'Ananya', targetName: 'Sam', isKiller: false }],
      },
    ],
    voteHistory,
  };
}

export function buildDemoStorePayload(
  controls: DemoControls,
  nowMs: number = Date.now(),
): DemoStorePayload {
  const baseShell = {
    connectionState: controls.connectionState,
    superseded: controls.terminalOverlay === 'superseded',
    sessionExpired: controls.terminalOverlay === 'session_expired',
    audioBlocked: controls.audioBlocked,
    audioUnlocked: !controls.audioBlocked,
    actionError: controls.actionError ? 'Could not reach the server. Please try again.' : null,
  };

  if (controls.screen === 'LANDING') {
    return { snapshot: null, killerGrid: null, policeResult: null, ...baseShell };
  }

  switch (controls.screen) {
    case 'LOBBY': {
      const config = makeConfig(controls);
      let players = makeBasePlayers(controls.isHost);
      if (controls.lobbyVariant === 'waiting') {
        players = players.map((p, i) => ({
          ...p,
          lobbyReady: i === 0 || i === 1 || i === 2,
          isConnected: i !== 6,
        }));
      } else if (controls.lobbyVariant === 'too_few') {
        players = players.slice(0, 3).map((p, i) => ({ ...p, lobbyReady: i !== 2 }));
      } else if (controls.lobbyVariant === 'invalid_roles') {
        config.killerCount = 5;
        config.doctorCount = 3;
        config.policeCount = 2;
      }
      const snapshot = makeBaseSnapshot('LOBBY', controls, nowMs, {
        config,
        players,
        phaseEndsAt: null,
        phaseStartedAt: null,
        isPaused: false,
        pausedByHostDisconnect: false,
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'ROLE_REVEAL': {
      const players = makeBasePlayers(controls.isHost).map((p, idx) => ({
        ...p,
        roleAcked: controls.roleConfirmed ? idx < 6 : idx > 0 && idx < 5,
      }));
      const snapshot = makeBaseSnapshot('ROLE_REVEAL', controls, nowMs, {
        players,
        phaseEndsAt: null,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role: controls.viewerRole,
          team: controls.viewerRole === 'KILLER' ? 'MAFIA' : controls.viewerRole === 'JESTER' ? 'JESTER' : 'CITY',
          ...(controls.viewerRole === 'KILLER'
            ? { fellowKillerIds: controls.soloKiller ? [] : ['p2'] }
            : {}),
          hasSubmittedCurrentAction: controls.roleConfirmed,
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'SLEEPING': {
      const snapshot = makeBaseSnapshot('NIGHT_SLEEP', controls, nowMs, {
        phaseEndsAt: nowMs + 8_000,
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'WAKE_GATE': {
      const role: Role =
        controls.viewerRole === 'VILLAGER' || controls.viewerRole === 'JESTER'
          ? 'KILLER'
          : controls.viewerRole;
      const phase: GamePhase =
        role === 'DOCTOR' ? 'DOCTOR_PHASE' : role === 'POLICE' ? 'POLICE_PHASE' : 'KILLER_PHASE';
      const snapshot = makeBaseSnapshot(phase, controls, nowMs, {
        wakeBufferEndsAt: nowMs + 5_000,
        phaseEndsAt: nowMs + 35_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role,
          team: role === 'KILLER' ? 'MAFIA' : 'CITY',
          ...(role === 'KILLER'
            ? { fellowKillerIds: controls.soloKiller ? [] : ['p2'] }
            : {}),
          hasSubmittedCurrentAction: false,
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'KILLER_PICK': {
      const players = makeBasePlayers(controls.isHost).map((p) =>
        p.id === 'p2' && controls.offlineKiller ? { ...p, isConnected: false } : p,
      );
      const snapshot = makeBaseSnapshot('KILLER_PHASE', controls, nowMs, {
        players,
        phaseEndsAt: nowMs + 28_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role: 'KILLER',
          team: 'MAFIA',
          fellowKillerIds: controls.soloKiller ? [] : ['p2'],
          hasSubmittedCurrentAction: false,
        },
      });
      const killerGrid: KillerGridDTO = {
        nightNumber: 1,
        selections: controls.soloKiller
          ? {}
          : { p2: { targetId: 'p3', signal: 'POLICE_Q', submitted: false } },
        isLocked: false,
        lockedTargetId: null,
        confirmedIds: [],
        allConfirmed: false,
      };
      return { snapshot, killerGrid, policeResult: null, ...baseShell };
    }

    case 'KILLER_CONFIRM': {
      const snapshot = makeBaseSnapshot('KILLER_PHASE', controls, nowMs, {
        phaseEndsAt: controls.killerConfirmed ? nowMs + KILLER_POST_CONFIRM_MS : nowMs + 18_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role: 'KILLER',
          team: 'MAFIA',
          fellowKillerIds: controls.soloKiller ? [] : ['p2'],
          hasSubmittedCurrentAction: true,
        },
      });
      const killerGrid: KillerGridDTO = {
        nightNumber: 1,
        selections: {
          p1: { targetId: 'p3', signal: 'DANGEROUS', submitted: true },
          ...(controls.soloKiller ? {} : { p2: { targetId: 'p3', signal: 'TRUST_ME', submitted: true } }),
        },
        isLocked: true,
        lockedTargetId: 'p3',
        confirmedIds: controls.killerConfirmed
          ? controls.soloKiller
            ? ['p1']
            : ['p1', 'p2']
          : controls.soloKiller
            ? []
            : ['p2'],
        allConfirmed: controls.killerConfirmed,
      };
      return { snapshot, killerGrid, policeResult: null, ...baseShell };
    }

    case 'DOCTOR_NIGHT': {
      const snapshot = makeBaseSnapshot('DOCTOR_PHASE', controls, nowMs, {
        phaseEndsAt: controls.doctorConfirmed ? nowMs + DOCTOR_POST_CONFIRM_MS : nowMs + 26_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role: 'DOCTOR',
          team: 'CITY',
          hasSubmittedCurrentAction: controls.doctorConfirmed,
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'POLICE_NIGHT': {
      const hasResult = controls.policeVariant !== 'picking';
      const snapshot = makeBaseSnapshot('POLICE_PHASE', controls, nowMs, {
        phaseEndsAt: hasResult ? nowMs + POLICE_POST_CONFIRM_MS : nowMs + 26_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: true,
          role: 'POLICE',
          team: 'CITY',
          hasSubmittedCurrentAction: hasResult,
        },
      });
      const policeResult: PoliceResultDTO | null = hasResult
        ? {
            nightNumber: 1,
            targetId: controls.policeVariant === 'result_killer' ? 'p2' : 'p6',
            targetName: controls.policeVariant === 'result_killer' ? 'Rahul' : 'Sam',
            isKiller: controls.policeVariant === 'result_killer',
          }
        : null;
      return { snapshot, killerGrid: null, policeResult, ...baseShell };
    }

    case 'DAY_ANNOUNCEMENT': {
      const players = makeBasePlayers(controls.isHost).map((p) =>
        p.id === 'p3' && controls.dawnOutcome === 'killed' ? { ...p, isAlive: false } : p,
      );
      const outcome: PublicHistoryEntry =
        controls.dawnOutcome === 'killed'
          ? {
              kind: 'NIGHT_OUTCOME',
              number: 1,
              eliminatedPlayerId: 'p3',
              eliminatedPlayerName: 'Neha',
            }
          : {
              kind: 'NIGHT_OUTCOME',
              number: 1,
              eliminatedPlayerId: null,
              eliminatedPlayerName: null,
            };
      const snapshot = makeBaseSnapshot('DAY_ANNOUNCEMENT', controls, nowMs, {
        players,
        phaseEndsAt: nowMs + DAY_ANNOUNCEMENT_MS,
        publicHistory: [outcome],
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'DISCUSSION': {
      const players = makeBasePlayers(controls.isHost).map((p) => {
        if (p.id === 'p3') return { ...p, isAlive: false };
        if (controls.discussionSpectator && p.id === 'p1') return { ...p, isAlive: false };
        return p;
      });
      const publicHistory: PublicHistoryEntry[] = [
        { kind: 'NIGHT_OUTCOME', number: 1, eliminatedPlayerId: 'p3', eliminatedPlayerName: 'Neha' },
        ...(controls.discussionSpectator
          ? [{ kind: 'DAY_VOTE' as const, number: 1, eliminatedPlayerId: 'p1', eliminatedPlayerName: 'Priya' }]
          : []),
      ];
      const snapshot = makeBaseSnapshot('DISCUSSION', controls, nowMs, {
        players,
        phaseEndsAt: nowMs + 95_000,
        publicHistory,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: !controls.discussionSpectator,
          role: controls.viewerRole,
          team: controls.viewerRole === 'KILLER' ? 'MAFIA' : controls.viewerRole === 'JESTER' ? 'JESTER' : 'CITY',
          ...(controls.viewerRole === 'KILLER'
            ? { fellowKillerIds: controls.soloKiller ? [] : ['p2'] }
            : {}),
          ...(controls.viewerRole === 'POLICE'
            ? {
                myInvestigations: [
                  { nightNumber: 1, targetId: 'p2', targetName: 'Rahul', isKiller: true },
                  { nightNumber: 2, targetId: 'p6', targetName: 'Sam', isKiller: false },
                ],
              }
            : {}),
          hasSubmittedCurrentAction: false,
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'VOTING': {
      const isTie = controls.votingVariant === 'runoff' || controls.votingVariant === 'full_revote';
      const isLocked = controls.votingVariant === 'locked';
      const isSpec = controls.votingVariant === 'spectator';
      const players = makeBasePlayers(controls.isHost).map((p) =>
        p.id === 'p3' || (isSpec && p.id === 'p1') ? { ...p, isAlive: false } : p,
      );
      const snapshot = makeBaseSnapshot(isTie ? 'VOTE_TIE_ROUND' : 'VOTING', controls, nowMs, {
        players,
        phaseEndsAt: nowMs + 42_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: controls.isHost,
          isAlive: !isSpec,
          role: controls.viewerRole,
          team: controls.viewerRole === 'KILLER' ? 'MAFIA' : controls.viewerRole === 'JESTER' ? 'JESTER' : 'CITY',
          hasSubmittedCurrentAction: isLocked,
        },
        voteContext: {
          round: isTie ? 2 : 1,
          mode:
            controls.votingVariant === 'runoff'
              ? 'RUNOFF'
              : controls.votingVariant === 'full_revote'
                ? 'FULL_REVOTE'
                : 'INITIAL',
          eligibleCandidateIds:
            controls.votingVariant === 'runoff'
              ? ['p2', 'p4']
              : players.filter((p) => p.isAlive).map((p) => p.id),
          allowSkip: true,
          submittedCount: isLocked ? 5 : 3,
          totalLivingCount: players.filter((p) => p.isAlive).length,
          revealedTally: isTie ? { p2: 3, p4: 3, SKIP: 1 } : null,
          ...(controls.votingVariant === 'runoff' ? { tiedPlayerIds: ['p2', 'p4'] } : {}),
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'VOTE_TIE_DEFENSE': {
      const snapshot = makeBaseSnapshot('VOTE_TIE_DEFENSE', controls, nowMs, {
        phaseEndsAt: nowMs + VOTE_TIE_DEFENSE_MS,
        voteContext: {
          round: 1,
          mode: controls.tieBreakRule,
          eligibleCandidateIds: ['p2', 'p4'],
          allowSkip: true,
          submittedCount: 7,
          totalLivingCount: 7,
          revealedTally: { p2: 3, p4: 3, SKIP: 1 },
          revealedBreakdown: {
            p2: ['p1', 'p3', 'p5'],
            p4: ['p2', 'p6', 'p7'],
            SKIP: ['p8'],
          },
          tiedPlayerIds: ['p2', 'p4'],
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'VOTE_RESULT': {
      const variant = controls.voteResultVariant;
      const mode: GameMode = variant === 'masked' ? 'MASKED' : controls.gameMode;
      const entry: PublicHistoryEntry =
        variant === 'caught'
          ? {
              kind: 'DAY_VOTE',
              number: 1,
              voteRound: 1,
              eliminatedPlayerId: 'p2',
              eliminatedPlayerName: 'Rahul',
              revealedRole: 'KILLER',
              voteTally: { p2: 5, p4: 1, SKIP: 1 },
              voteBreakdown: {
                p2: ['p1', 'p3', 'p4', 'p5', 'p6'],
                p4: ['p2'],
                SKIP: ['p7'],
              },
            }
          : variant === 'hidden' || variant === 'masked'
            ? {
                kind: 'DAY_VOTE',
                number: 1,
                voteRound: 1,
                eliminatedPlayerId: 'p4',
                eliminatedPlayerName: 'Kabir',
                voteTally: { p4: 4, p2: 2, SKIP: 1 },
                voteBreakdown: {
                  p4: ['p1', 'p2', 'p5', 'p6'],
                  p2: ['p3', 'p4'],
                  SKIP: ['p7'],
                },
              }
            : variant === 'skip'
              ? {
                  kind: 'DAY_VOTE',
                  number: 1,
                  voteRound: 1,
                  eliminatedPlayerId: null,
                  eliminatedPlayerName: null,
                  noEliminationReason: 'SKIP',
                  voteTally: { SKIP: 4, p2: 2, p4: 1 },
                  voteBreakdown: {
                    SKIP: ['p1', 'p5', 'p6', 'p7'],
                    p2: ['p3', 'p4'],
                    p4: ['p2'],
                  },
                }
              : variant === 'double_tie'
                ? {
                    kind: 'DAY_VOTE',
                    number: 1,
                    voteRound: 2,
                    eliminatedPlayerId: null,
                    eliminatedPlayerName: null,
                    noEliminationReason: 'DOUBLE_TIE',
                    voteTally: { p2: 3, p4: 3 },
                    voteBreakdown: {
                      p2: ['p1', 'p3', 'p5'],
                      p4: ['p2', 'p6', 'p7'],
                    },
                  }
                : {
                    kind: 'DAY_VOTE',
                    number: 1,
                    voteRound: 1,
                    eliminatedPlayerId: null,
                    eliminatedPlayerName: null,
                    noEliminationReason: 'NO_VOTES',
                    voteTally: {},
                  };

      const snapshot = makeBaseSnapshot('VOTE_RESOLUTION', controls, nowMs, {
        config: { ...makeConfig(controls), gameMode: mode },
        phaseEndsAt: nowMs + VOTE_RESOLUTION_MS,
        publicHistory: [entry],
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'SPECTATOR': {
      const players = makeBasePlayers(controls.isHost).map((p) =>
        p.id === 'p1' || p.id === 'p4' ? { ...p, isAlive: false } : p,
      );
      const cause = controls.spectatorCause;
      const mode: GameMode = cause === 'masked' ? 'MASKED' : 'CLASSIC';
      const entry: PublicHistoryEntry =
        cause === 'candle'
          ? {
              kind: 'NIGHT_OUTCOME',
              number: 1,
              eliminatedPlayerId: 'p1',
              eliminatedPlayerName: 'Priya',
            }
          : cause === 'caught'
            ? {
                kind: 'DAY_VOTE',
                number: 1,
                eliminatedPlayerId: 'p1',
                eliminatedPlayerName: 'Priya',
                revealedRole: 'KILLER',
              }
            : {
                kind: 'DAY_VOTE',
                number: 1,
                eliminatedPlayerId: 'p1',
                eliminatedPlayerName: 'Priya',
              };
      const phase: GamePhase =
        controls.spectatorPhaseKind === 'NIGHT' ? 'KILLER_PHASE' : 'DISCUSSION';
      const snapshot = makeBaseSnapshot(phase, controls, nowMs, {
        roundNumber: 2,
        config: { ...makeConfig(controls), gameMode: mode },
        players,
        publicHistory: [entry],
        phaseEndsAt: nowMs + 75_000,
        me: {
          id: 'p1',
          displayName: 'Priya',
          isHost: false,
          isAlive: false,
          role: cause === 'caught' ? 'KILLER' : 'VILLAGER',
          team: cause === 'caught' ? 'MAFIA' : 'CITY',
          hasSubmittedCurrentAction: false,
        },
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }

    case 'GAME_OVER': {
      const snapshot = makeBaseSnapshot('GAME_OVER', controls, nowMs, {
        roundNumber: 2,
        phaseEndsAt: null,
        isPaused: false,
        pausedByHostDisconnect: false,
        gameOver: makeGameOverSummary(controls.winner),
      });
      return { snapshot, killerGrid: null, policeResult: null, ...baseShell };
    }
  }
}
