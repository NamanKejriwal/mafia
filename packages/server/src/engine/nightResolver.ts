import type {
  ActiveNightState,
  KillerSelection,
  PrivateNightRecord,
  PublicHistoryEntry,
  RoomState,
} from '@mafia/shared';

export interface NightResolutionResult {
  eliminatedPlayerId: string | null;
  wasSaved: boolean;
  savedTargetIds: string[];
  privateRecord: PrivateNightRecord;
  publicEntry: PublicHistoryEntry;
}

export function checkKillerUnanimity(
  livingKillerIds: readonly string[],
  selections: Readonly<Record<string, KillerSelection>>,
): string | null {
  if (livingKillerIds.length === 0) {
    return null;
  }

  let agreedTargetId: string | null = null;
  for (const killerId of livingKillerIds) {
    const selection = Object.prototype.hasOwnProperty.call(selections, killerId)
      ? selections[killerId]
      : undefined;
    if (!selection || selection.submitted !== true) {
      return null;
    }
    if (agreedTargetId === null) {
      agreedTargetId = selection.targetId;
    } else if (selection.targetId !== agreedTargetId) {
      return null;
    }
  }

  return agreedTargetId;
}

export function resolveKillerTarget(night: Readonly<ActiveNightState>): string | null {
  if (night.killerLockedTargetId !== null) {
    return night.killerLockedTargetId;
  }

  const allSelections = Object.values(night.killerSelections);
  const submittedSelections = allSelections.filter((sel) => sel.submitted === true);
  const effectiveSelections = submittedSelections.length > 0 ? submittedSelections : allSelections;

  const counts = new Map<string, number>();
  let maxCount = 0;
  let leader: string | null = null;
  let isTie = false;

  for (const selection of effectiveSelections) {
    const next = (counts.get(selection.targetId) ?? 0) + 1;
    counts.set(selection.targetId, next);
    if (next > maxCount) {
      maxCount = next;
      leader = selection.targetId;
      isTie = false;
    } else if (next === maxCount) {
      isTie = true;
    }
  }

  if (maxCount === 0 || isTie) {
    return null;
  }
  return leader;
}

export function resolveNight(room: Readonly<RoomState>): NightResolutionResult {
  const { night } = room;
  if (night === null) {
    throw new Error('Cannot resolve night: room.night is null');
  }

  const savedSet = new Set(Object.values(night.doctorSaves));
  const savedTargetIds = Array.from(savedSet);

  const rawTargetId = night.resolvedKillerTargetId;
  const targetPlayer =
    rawTargetId !== null && Object.prototype.hasOwnProperty.call(room.players, rawTargetId)
      ? room.players[rawTargetId]
      : undefined;
  const validTargetId = targetPlayer?.isAlive ? targetPlayer.id : null;

  const wasSaved = validTargetId !== null && savedSet.has(validTargetId);
  const eliminatedPlayerId = validTargetId !== null && !wasSaved ? validTargetId : null;

  const policeInvestigations: PrivateNightRecord['policeInvestigations'] = [];
  for (const playerId of room.playerOrder) {
    if (!Object.prototype.hasOwnProperty.call(night.policeResults, playerId)) {
      continue;
    }
    const result = night.policeResults[playerId];
    if (result) {
      policeInvestigations.push({
        policeId: playerId,
        targetId: result.targetId,
        isKiller: result.isKiller,
      });
    }
  }

  // Strictly omit killerSelections and KillerSignal chips from history
  const privateRecord: PrivateNightRecord = {
    nightNumber: night.nightNumber,
    killerTargetId: validTargetId,
    savedTargetIds,
    wasSaved,
    policeInvestigations,
  };

  const eliminatedPlayer = eliminatedPlayerId !== null ? room.players[eliminatedPlayerId] : undefined;
  const publicEntry: PublicHistoryEntry = {
    kind: 'NIGHT_OUTCOME',
    number: night.nightNumber,
    eliminatedPlayerId: eliminatedPlayer?.id ?? null,
    eliminatedPlayerName: eliminatedPlayer?.displayName ?? null,
  };

  if (eliminatedPlayer && eliminatedPlayer.role !== null) {
    if (room.config.gameMode === 'ROLE_REVEAL') {
      publicEntry.revealedRole = eliminatedPlayer.role;
    } else if (room.config.gameMode === 'KILLER_REVEAL') {
      publicEntry.revealedIsKiller = eliminatedPlayer.role === 'KILLER';
    }
  }

  return {
    eliminatedPlayerId,
    wasSaved,
    savedTargetIds,
    privateRecord,
    publicEntry,
  };
}
