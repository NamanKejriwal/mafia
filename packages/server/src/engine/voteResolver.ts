import type { ActiveVoteState, RoomState } from '@mafia/shared';

export type VoteResolution =
  | { outcome: 'ELIMINATE'; playerId: string; tally: Record<string, number> }
  | { outcome: 'TIE_ROUND'; tiedPlayerIds: string[]; tally: Record<string, number> }
  | { outcome: 'NO_ELIMINATION'; reason: 'NO_VOTES' | 'SKIP' | 'DOUBLE_TIE'; tally: Record<string, number> };

export function resolveVotes(vote: Readonly<ActiveVoteState>): VoteResolution {
  const counts = new Map<string, number>();
  let maxCount = 0;

  for (const choice of Object.values(vote.votes)) {
    const next = (counts.get(choice) ?? 0) + 1;
    counts.set(choice, next);
    if (next > maxCount) {
      maxCount = next;
    }
  }

  const tally: Record<string, number> = {};
  if (maxCount === 0) {
    return { outcome: 'NO_ELIMINATION', reason: 'NO_VOTES', tally };
  }

  const leaders: string[] = [];
  for (const [choice, count] of counts.entries()) {
    tally[choice] = count;
    if (count === maxCount) {
      leaders.push(choice);
    }
  }

  if (leaders.includes('SKIP')) {
    return { outcome: 'NO_ELIMINATION', reason: 'SKIP', tally };
  }

  if (leaders.length === 1) {
    return { outcome: 'ELIMINATE', playerId: leaders[0]!, tally };
  }

  if (vote.round === 1) {
    return { outcome: 'TIE_ROUND', tiedPlayerIds: leaders, tally };
  }

  return { outcome: 'NO_ELIMINATION', reason: 'DOUBLE_TIE', tally };
}

function getLivingPlayerIds(room: Readonly<RoomState>): string[] {
  const livingIds: string[] = [];
  for (const id of room.playerOrder) {
    const player = room.players[id];
    if (player?.isAlive) {
      livingIds.push(id);
    }
  }
  return livingIds;
}

export function createInitialVote(room: Readonly<RoomState>): ActiveVoteState {
  return {
    round: 1,
    mode: 'INITIAL',
    eligibleCandidateIds: getLivingPlayerIds(room),
    allowSkip: true,
    votes: {},
    lastTally: null,
    tiedPlayerIds: [],
  };
}

export function createNextTieVote(
  room: Readonly<RoomState>,
  tiedPlayerIds: readonly string[],
  previousTally?: Record<string, number>,
): ActiveVoteState {
  const mode = room.config.tieBreakRule;
  const tiedSet = new Set(tiedPlayerIds);
  const orderedTied = room.playerOrder.filter(
    (id) => tiedSet.has(id) && room.players[id]?.isAlive === true,
  );
  const eligibleCandidateIds = mode === 'RUNOFF' ? [...orderedTied] : getLivingPlayerIds(room);

  return {
    round: 2,
    mode,
    eligibleCandidateIds,
    allowSkip: true,
    votes: {},
    lastTally: previousTally ? { ...previousTally } : null,
    tiedPlayerIds: [...orderedTied],
  };
}
