import type { ActiveVoteState, RoomState } from '@mafia/shared';

export type VoteResolution =
  | { outcome: 'ELIMINATE'; playerId: string; tally: Record<string, number>; breakdown: Record<string, string[]> }
  | { outcome: 'TIE_ROUND'; tiedPlayerIds: string[]; tally: Record<string, number>; breakdown: Record<string, string[]> }
  | { outcome: 'NO_ELIMINATION'; reason: 'NO_VOTES' | 'SKIP' | 'DOUBLE_TIE'; tally: Record<string, number>; breakdown: Record<string, string[]> };

export function resolveVotes(
  vote: Readonly<ActiveVoteState>,
  playerOrder?: readonly string[],
): VoteResolution {
  const counts = new Map<string, number>();
  const breakdownMap = new Map<string, string[]>();
  let maxCount = 0;

  const orderedVoters: string[] = [];
  if (playerOrder) {
    for (const id of playerOrder) {
      if (Object.prototype.hasOwnProperty.call(vote.votes, id)) {
        orderedVoters.push(id);
      }
    }
    for (const id of Object.keys(vote.votes)) {
      if (!orderedVoters.includes(id)) {
        orderedVoters.push(id);
      }
    }
  } else {
    orderedVoters.push(...Object.keys(vote.votes).sort());
  }

  for (const voterId of orderedVoters) {
    const choice = vote.votes[voterId];
    if (choice === undefined) continue;
    const next = (counts.get(choice) ?? 0) + 1;
    counts.set(choice, next);
    if (next > maxCount) {
      maxCount = next;
    }
    const voters = breakdownMap.get(choice) ?? [];
    voters.push(voterId);
    breakdownMap.set(choice, voters);
  }

  const tally: Record<string, number> = {};
  const breakdown: Record<string, string[]> = {};
  if (maxCount === 0) {
    return { outcome: 'NO_ELIMINATION', reason: 'NO_VOTES', tally, breakdown };
  }

  const leaders: string[] = [];
  for (const [choice, count] of counts.entries()) {
    tally[choice] = count;
    breakdown[choice] = breakdownMap.get(choice) ?? [];
    if (count === maxCount) {
      leaders.push(choice);
    }
  }

  if (leaders.includes('SKIP')) {
    return { outcome: 'NO_ELIMINATION', reason: 'SKIP', tally, breakdown };
  }

  if (leaders.length === 1) {
    return { outcome: 'ELIMINATE', playerId: leaders[0]!, tally, breakdown };
  }

  if (vote.round === 1) {
    return { outcome: 'TIE_ROUND', tiedPlayerIds: leaders, tally, breakdown };
  }

  return { outcome: 'NO_ELIMINATION', reason: 'DOUBLE_TIE', tally, breakdown };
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
    lastBreakdown: null,
    tiedPlayerIds: [],
  };
}

export function createNextTieVote(
  room: Readonly<RoomState>,
  tiedPlayerIds: readonly string[],
  previousTally?: Record<string, number>,
  previousBreakdown?: Record<string, string[]>,
): ActiveVoteState {
  const mode = room.config.tieBreakRule;
  const tiedSet = new Set(tiedPlayerIds);
  const orderedTied = room.playerOrder.filter(
    (id) => tiedSet.has(id) && room.players[id]?.isAlive === true,
  );
  const eligibleCandidateIds = mode === 'RUNOFF' ? [...orderedTied] : getLivingPlayerIds(room);

  const copiedBreakdown: Record<string, string[]> | null = previousBreakdown
    ? Object.fromEntries(Object.entries(previousBreakdown).map(([k, v]) => [k, [...v]]))
    : null;

  return {
    round: 2,
    mode,
    eligibleCandidateIds,
    allowSkip: true,
    votes: {},
    lastTally: previousTally ? { ...previousTally } : null,
    lastBreakdown: copiedBreakdown,
    tiedPlayerIds: [...orderedTied],
  };
}
