import type {
  ClientGameSnapshot,
  GameConfig,
  GameOverSummary,
  GamePhase,
  KillerGridDTO,
  PlayerState,
  PoliceResultDTO,
  PublicHistoryEntry,
  PublicPlayerDTO,
  RoomState,
  StateProgressDTO,
} from '@mafia/shared';

const NIGHT_PHASES: ReadonlySet<GamePhase> = new Set([
  'NIGHT_START',
  'KILLER_PHASE',
  'DOCTOR_PHASE',
  'POLICE_PHASE',
  'NIGHT_SLEEP',
  'NIGHT_RESOLUTION',
]);

function projectConfig(config: Readonly<GameConfig>): GameConfig {
  return {
    killerCount: config.killerCount,
    doctorCount: config.doctorCount,
    policeCount: config.policeCount,
    jesterEnabled: config.jesterEnabled,
    gameMode: config.gameMode,
    voteVisibility: config.voteVisibility,
    tieBreakRule: config.tieBreakRule,
    wakeBufferSec: config.wakeBufferSec,
    nightActionSec: config.nightActionSec,
    discussionSec: config.discussionSec,
    votingSec: config.votingSec,
    maxPlayers: config.maxPlayers,
  };
}

function isRevealedKiller(room: Readonly<RoomState>, player: Readonly<PlayerState> | undefined): boolean {
  return room.config.gameMode === 'CLASSIC' && player?.role === 'KILLER'
    && !player.isAlive && player.eliminatedAtPhase === 'DAY';
}

function projectPublicHistoryEntry(room: Readonly<RoomState>, entry: Readonly<PublicHistoryEntry>): PublicHistoryEntry {
  const projected: PublicHistoryEntry = {
    kind: entry.kind,
    number: entry.number,
    eliminatedPlayerId: entry.eliminatedPlayerId,
    eliminatedPlayerName: entry.eliminatedPlayerName,
  };
  const id = entry.eliminatedPlayerId;
  if (entry.kind === 'DAY_VOTE' && id && room.config.gameMode === 'CLASSIC') {
    const revealed = Object.prototype.hasOwnProperty.call(room.players, id)
      ? isRevealedKiller(room, room.players[id])
      : room.phase === 'GAME_OVER' && entry.revealedRole === 'KILLER';
    if (revealed) projected.revealedRole = 'KILLER';
  }
  if (entry.voteRound !== undefined) {
    projected.voteRound = entry.voteRound;
  }
  if (entry.voteTally !== undefined) {
    const tallyCopy: Record<string, number> = {};
    for (const [k, v] of Object.entries(entry.voteTally)) {
      tallyCopy[k] = v;
    }
    projected.voteTally = tallyCopy;
  }
  if (
    entry.voteBreakdown !== undefined &&
    (room.config.voteVisibility === 'REVEALED' || room.phase === 'GAME_OVER')
  ) {
    const breakdownCopy: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(entry.voteBreakdown)) {
      breakdownCopy[k] = [...v];
    }
    projected.voteBreakdown = breakdownCopy;
  }
  if (entry.noEliminationReason !== undefined) {
    projected.noEliminationReason = entry.noEliminationReason;
  }
  return projected;
}

function hasSubmittedForPhase(room: Readonly<RoomState>, viewer: Readonly<PlayerState>): boolean {
  switch (room.phase) {
    case 'ROLE_REVEAL':
      return viewer.roleAcked;
    case 'KILLER_PHASE':
      return (
        viewer.isAlive &&
        viewer.role === 'KILLER' &&
        room.night !== null &&
        room.night.killerLockedTargetId !== null
      );
    case 'DOCTOR_PHASE':
      return (
        viewer.isAlive &&
        viewer.role === 'DOCTOR' &&
        room.night !== null &&
        Object.prototype.hasOwnProperty.call(room.night.doctorSaves, viewer.id)
      );
    case 'POLICE_PHASE':
      return (
        viewer.isAlive &&
        viewer.role === 'POLICE' &&
        room.night !== null &&
        Object.prototype.hasOwnProperty.call(room.night.policeChecks, viewer.id)
      );
    case 'VOTING':
    case 'VOTE_TIE_ROUND':
      return (
        viewer.isAlive &&
        room.vote !== null &&
        Object.prototype.hasOwnProperty.call(room.vote.votes, viewer.id)
      );
    case 'LOBBY':
    case 'NIGHT_START':
    case 'NIGHT_SLEEP':
    case 'NIGHT_RESOLUTION':
    case 'DAY_ANNOUNCEMENT':
    case 'DISCUSSION':
    case 'VOTE_TIE_DEFENSE':
    case 'VOTE_RESOLUTION':
    case 'GAME_OVER':
      return false;
  }
}

function isAuthorizedEarlyFinishViewer(
  room: Readonly<RoomState>,
  viewer: Readonly<PlayerState>,
): boolean {
  if (!viewer.isAlive || room.internalPhaseEndsAt == null) {
    return false;
  }
  return (
    (room.phase === 'KILLER_PHASE' && viewer.role === 'KILLER') ||
    (room.phase === 'DOCTOR_PHASE' && viewer.role === 'DOCTOR') ||
    (room.phase === 'POLICE_PHASE' && viewer.role === 'POLICE')
  );
}

export function projectStateProgress(
  room: Readonly<RoomState>,
  serverTimeMs: number,
): StateProgressDTO | null {
  switch (room.phase) {
    case 'LOBBY': {
      const lobbyReadyById: Record<string, boolean> = {};
      for (const id of room.playerOrder) {
        const p = room.players[id];
        if (!p || p.isHost) continue;
        lobbyReadyById[p.id] = p.isConnected && p.lobbyReady;
      }
      return {
        roomCode: room.roomCode,
        serverTimeMs,
        phase: 'LOBBY',
        phaseVersion: room.phaseVersion,
        lobbyReadyById,
      };
    }
    case 'ROLE_REVEAL': {
      const roleAckedById: Record<string, boolean> = {};
      for (const id of room.playerOrder) {
        const p = room.players[id];
        if (!p) continue;
        roleAckedById[p.id] = p.roleAcked;
      }
      return {
        roomCode: room.roomCode,
        serverTimeMs,
        phase: 'ROLE_REVEAL',
        phaseVersion: room.phaseVersion,
        roleAckedById,
      };
    }
    case 'VOTING':
    case 'VOTE_TIE_ROUND': {
      if (room.vote === null) return null;
      let totalLivingCount = 0;
      for (const id of room.playerOrder) {
        if (room.players[id]?.isAlive) totalLivingCount++;
      }
      return {
        roomCode: room.roomCode,
        serverTimeMs,
        phase: room.phase,
        phaseVersion: room.phaseVersion,
        voteSubmittedCount: Object.keys(room.vote.votes).length,
        voteTotalLivingCount: totalLivingCount,
      };
    }
    default:
      return null;
  }
}

export function projectRoomForPlayer(
  room: Readonly<RoomState>,
  viewerId: string,
  serverTimeMs: number,
): ClientGameSnapshot {
  const viewer = Object.prototype.hasOwnProperty.call(room.players, viewerId)
    ? room.players[viewerId]
    : undefined;
  if (!viewer) {
    throw new Error(`Cannot project room ${room.roomCode}: unknown viewer ${viewerId}`);
  }

  const isGameOver = room.phase === 'GAME_OVER';
  const isNight = NIGHT_PHASES.has(room.phase);
  const showRoleAcked = room.phase === 'ROLE_REVEAL';
  const players: PublicPlayerDTO[] = [];
  let totalLivingCount = 0;

  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (!p) continue;
    if (p.isAlive) totalLivingCount++;

    const dto: PublicPlayerDTO = {
      id: p.id,
      displayName: p.displayName,
      isHost: p.isHost,
      isAlive: p.isAlive,
      isConnected: p.isConnected,
    };

    if (isNight) {
      dto.isAway = false;
    } else if (p.isAway) {
      dto.isAway = true;
    }

    if (room.phase === 'LOBBY' && !p.isHost) {
      dto.lobbyReady = p.isConnected && p.lobbyReady;
    }
    if (showRoleAcked) {
      dto.roleAcked = p.roleAcked;
    }

    if (p.role !== null && (isGameOver || isRevealedKiller(room, p))) {
      dto.revealedRole = p.role;
    }

    players.push(dto);
  }

  const me: ClientGameSnapshot['me'] = {
    id: viewer.id,
    displayName: viewer.displayName,
    isHost: viewer.isHost,
    isAlive: viewer.isAlive,
    role: viewer.role,
    team: viewer.team,
    hasSubmittedCurrentAction: hasSubmittedForPhase(room, viewer),
  };

  // Fellow Killers are revealed strictly to living Killers (srs.md §5.2)
  if (viewer.isAlive && viewer.role === 'KILLER') {
    const fellowKillerIds: string[] = [];
    for (const id of room.playerOrder) {
      if (id === viewer.id) continue;
      const candidate = room.players[id];
      if (candidate?.isAlive && candidate.role === 'KILLER') {
        fellowKillerIds.push(id);
      }
    }
    me.fellowKillerIds = fellowKillerIds;
  }

  // Private Police investigation log — strictly own checks, strictly Police role
  if (viewer.role === 'POLICE') {
    const myInvestigations: PoliceResultDTO[] = [];
    const seenNights = new Set<number>();
    for (const record of room.privateNightHistory) {
      for (const inv of record.policeInvestigations) {
        if (inv.policeId !== viewer.id) continue;
        const target = Object.prototype.hasOwnProperty.call(room.players, inv.targetId)
          ? room.players[inv.targetId]
          : undefined;
        myInvestigations.push({
          nightNumber: record.nightNumber,
          targetId: inv.targetId,
          targetName: target?.displayName ?? 'Unknown',
          isKiller: inv.isKiller,
        });
        seenNights.add(record.nightNumber);
      }
    }
    if (
      room.night !== null &&
      !seenNights.has(room.night.nightNumber) &&
      Object.prototype.hasOwnProperty.call(room.night.policeResults, viewer.id)
    ) {
      const current = room.night.policeResults[viewer.id];
      if (current) {
        const target = Object.prototype.hasOwnProperty.call(room.players, current.targetId)
          ? room.players[current.targetId]
          : undefined;
        myInvestigations.push({
          nightNumber: room.night.nightNumber,
          targetId: current.targetId,
          targetName: target?.displayName ?? 'Unknown',
          isKiller: current.isKiller,
        });
      }
    }
    me.myInvestigations = myInvestigations;
  }

  let voteContext: ClientGameSnapshot['voteContext'] = null;
  if (
    room.vote !== null &&
    (room.phase === 'VOTING' ||
      room.phase === 'VOTE_TIE_DEFENSE' ||
      room.phase === 'VOTE_TIE_ROUND' ||
      room.phase === 'VOTE_RESOLUTION')
  ) {
    const revealedTally =
      room.vote.lastTally !== null
        ? (() => {
            const copy: Record<string, number> = {};
            for (const [k, v] of Object.entries(room.vote.lastTally)) {
              copy[k] = v;
            }
            return copy;
          })()
        : null;

    const revealedBreakdown =
      room.vote.lastBreakdown != null && room.config.voteVisibility === 'REVEALED'
        ? Object.fromEntries(
            Object.entries(room.vote.lastBreakdown).map(([k, v]) => [k, [...v]]),
          )
        : null;

    voteContext = {
      round: room.vote.round,
      mode: room.vote.mode,
      eligibleCandidateIds: [...room.vote.eligibleCandidateIds],
      allowSkip: true,
      submittedCount: Object.keys(room.vote.votes).length,
      totalLivingCount,
      revealedTally,
      revealedBreakdown,
    };
    if (room.vote.tiedPlayerIds.length > 0) {
      voteContext.tiedPlayerIds = [...room.vote.tiedPlayerIds];
    }
  }

  const showEarlyFinish = isAuthorizedEarlyFinishViewer(room, viewer);

  return {
    roomCode: room.roomCode,
    serverTimeMs,
    phase: room.phase,
    phaseVersion: room.phaseVersion,
    roundNumber: room.roundNumber,
    isPaused: room.isPaused,
    pausedByHostDisconnect: room.pausedByHostDisconnect,
    ...(room.hostDisconnectedAt != null
      ? { hostDisconnectedAt: room.hostDisconnectedAt }
      : {}),
    ...(room.phase === 'LOBBY' && viewer.isHost && room.jesterAutoDisabledAt != null
      ? { jesterAutoDisabledAt: room.jesterAutoDisabledAt }
      : {}),
    phaseStartedAt: room.phaseStartedAt,
    wakeBufferEndsAt: showEarlyFinish ? null : room.wakeBufferEndsAt,
    phaseEndsAt: showEarlyFinish ? room.internalPhaseEndsAt! : room.phaseEndsAt,
    config: projectConfig(room.config),
    players,
    me,
    voteContext,
    publicHistory: room.publicHistory.map((entry) => projectPublicHistoryEntry(room, entry)),
    gameOver: isGameOver ? (room.gameOverSummary ?? projectGameOverSummary(room)) : null,
  };
}

export function projectKillerGrid(room: Readonly<RoomState>): KillerGridDTO {
  const night = room.night;
  if (night === null) {
    return {
      nightNumber: room.roundNumber,
      selections: {},
      isLocked: false,
      lockedTargetId: null,
      confirmedIds: [],
      allConfirmed: false,
    };
  }

  const selections: KillerGridDTO['selections'] = {};
  for (const [killerId, sel] of Object.entries(night.killerSelections)) {
    selections[killerId] = {
      targetId: sel.targetId,
      signal: sel.signal,
      submitted: sel.submitted === true,
    };
  }

  const confirmedIds = night.killerConfirmedIds ? [...night.killerConfirmedIds] : [];
  const livingKillerIds = room.playerOrder.filter((id) => {
    const p = room.players[id];
    return p?.isAlive === true && p.role === 'KILLER';
  });
  const allConfirmed =
    night.killerLockedTargetId !== null &&
    livingKillerIds.length > 0 &&
    livingKillerIds.every((id) => confirmedIds.includes(id));

  return {
    nightNumber: night.nightNumber,
    selections,
    isLocked: night.killerLockedTargetId !== null,
    lockedTargetId: night.killerLockedTargetId,
    confirmedIds,
    allConfirmed,
  };
}

export function projectPoliceResult(
  room: Readonly<RoomState>,
  policeId: string,
): PoliceResultDTO | null {
  const player = Object.prototype.hasOwnProperty.call(room.players, policeId)
    ? room.players[policeId]
    : undefined;
  if (!player || !player.isAlive || player.role !== 'POLICE' || room.night === null) {
    return null;
  }

  const entry = Object.prototype.hasOwnProperty.call(room.night.policeResults, policeId)
    ? room.night.policeResults[policeId]
    : undefined;
  if (!entry) {
    return null;
  }

  const target = room.players[entry.targetId];
  if (!target) {
    return null;
  }

  return {
    nightNumber: room.night.nightNumber,
    targetId: target.id,
    targetName: target.displayName,
    isKiller: entry.isKiller,
  };
}

export function projectGameOverSummary(room: Readonly<RoomState>): GameOverSummary {
  const durationSec =
    room.matchStartedAt !== null
      ? Math.max(0, Math.round((room.updatedAt - room.matchStartedAt) / 1000))
      : 0;

  const players: GameOverSummary['players'] = [];
  for (const id of room.playerOrder) {
    const p = room.players[id];
    if (!p || p.role === null || p.team === null) continue;
    players.push({
      id: p.id,
      displayName: p.displayName,
      role: p.role,
      team: p.team,
      isAlive: p.isAlive,
      eliminatedAtNight: p.eliminatedAtNight,
      eliminatedAtPhase: p.eliminatedAtPhase,
    });
  }

  const nameOf = (id: string | null): string | null => {
    if (id === null) return null;
    return room.players[id]?.displayName ?? null;
  };

  // Strictly NO killerSelections or KillerSignal chips
  const nightRecords: GameOverSummary['nightRecords'] = room.privateNightHistory.map((record) => {
    const savedTargetNames: string[] = [];
    for (const savedId of record.savedTargetIds) {
      const name = nameOf(savedId);
      if (name !== null) savedTargetNames.push(name);
    }

    const policeInvestigations: GameOverSummary['nightRecords'][number]['policeInvestigations'] = [];
    for (const inv of record.policeInvestigations) {
      const policeName = nameOf(inv.policeId);
      const targetName = nameOf(inv.targetId);
      if (policeName !== null && targetName !== null) {
        policeInvestigations.push({
          policeName,
          targetName,
          isKiller: inv.isKiller,
        });
      }
    }

    return {
      nightNumber: record.nightNumber,
      killerTargetName: nameOf(record.killerTargetId),
      savedTargetNames,
      wasSaved: record.wasSaved,
      policeInvestigations,
    };
  });

  const voteHistory = room.publicHistory
    .filter((entry) => entry.kind === 'DAY_VOTE')
    .map((entry) => projectPublicHistoryEntry(room, entry));

  return {
    winner: room.winner ?? 'HOST_ENDED',
    durationSec,
    totalNights: room.privateNightHistory.length,
    players,
    nightRecords,
    voteHistory,
  };
}
