import { describe, expect, it } from 'vitest';
import { makePlayerId, makeVotingRoom } from '../fixtures/roomFixtures.js';
import {
  createInitialVote,
  createNextTieVote,
  resolveVotes,
} from '../../packages/server/src/engine/voteResolver.js';

describe('resolveVotes', () => {
  const p1 = makePlayerId(1);
  const p2 = makePlayerId(2);
  const p3 = makePlayerId(3);
  const p4 = makePlayerId(4);
  const p5 = makePlayerId(5);
  const p6 = makePlayerId(6);

  it('returns ELIMINATE when a single player holds the strict maximum', () => {
    const room = makeVotingRoom(1, 'INITIAL');
    room.vote!.votes = { [p1]: p2, [p3]: p2, [p4]: p3, [p5]: 'SKIP' };
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'ELIMINATE',
      playerId: p2,
      tally: { [p2]: 2, [p3]: 1, SKIP: 1 },
      breakdown: { [p2]: [p1, p3], [p3]: [p4], SKIP: [p5] },
    });
  });

  it('returns NO_ELIMINATION with reason NO_VOTES when zero votes are cast', () => {
    const room = makeVotingRoom(1, 'INITIAL');
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'NO_ELIMINATION',
      reason: 'NO_VOTES',
      tally: {},
      breakdown: {},
    });
  });

  it('returns NO_ELIMINATION with reason SKIP when SKIP wins outright or ties for top', () => {
    const room = makeVotingRoom(1, 'INITIAL');
    room.vote!.votes = { [p1]: 'SKIP', [p2]: 'SKIP', [p3]: p4 };
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'NO_ELIMINATION',
      reason: 'SKIP',
      tally: { SKIP: 2, [p4]: 1 },
      breakdown: { SKIP: [p1, p2], [p4]: [p3] },
    });

    // Skip tied with single player
    room.vote!.votes = { [p1]: p2, [p3]: p2, [p4]: 'SKIP', [p5]: 'SKIP' };
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'NO_ELIMINATION',
      reason: 'SKIP',
      tally: { [p2]: 2, SKIP: 2 },
      breakdown: { [p2]: [p1, p3], SKIP: [p4, p5] },
    });

    // Skip tied with two players
    room.vote!.votes = {
      [p1]: p2,
      [p2]: p3,
      [p3]: 'SKIP',
    };
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'NO_ELIMINATION',
      reason: 'SKIP',
      tally: { [p2]: 1, [p3]: 1, SKIP: 1 },
      breakdown: { [p2]: [p1], [p3]: [p2], SKIP: [p3] },
    });
  });

  it('returns TIE_ROUND in round 1 for 2-way and 3-way player ties', () => {
    const room = makeVotingRoom(1, 'INITIAL');
    room.vote!.votes = { [p1]: p2, [p3]: p2, [p4]: p5, [p6]: p5 };
    const twoWay = resolveVotes(room.vote!);
    expect(twoWay.outcome).toBe('TIE_ROUND');
    if (twoWay.outcome === 'TIE_ROUND') {
      expect(twoWay.tiedPlayerIds.sort()).toEqual([p2, p5].sort());
      expect(twoWay.tally).toEqual({ [p2]: 2, [p5]: 2 });
    }

    room.vote!.votes = { [p1]: p2, [p2]: p3, [p3]: p4 };
    const threeWay = resolveVotes(room.vote!);
    expect(threeWay.outcome).toBe('TIE_ROUND');
    if (threeWay.outcome === 'TIE_ROUND') {
      expect(threeWay.tiedPlayerIds.sort()).toEqual([p2, p3, p4].sort());
    }
  });

  it('returns NO_ELIMINATION with reason DOUBLE_TIE on round 2 tie', () => {
    const room = makeVotingRoom(2, 'RUNOFF', { tiedIndices: [1, 2] });
    room.vote!.votes = { [p1]: p2, [p4]: p2, [p5]: p3, [p6]: p3 };
    expect(resolveVotes(room.vote!, room.playerOrder)).toEqual({
      outcome: 'NO_ELIMINATION',
      reason: 'DOUBLE_TIE',
      tally: { [p2]: 2, [p3]: 2 },
      breakdown: { [p2]: [p1, p4], [p3]: [p5, p6] },
    });
  });
});

describe('createInitialVote & createNextTieVote', () => {
  it('createInitialVote includes only living players and keeps allowSkip true', () => {
    const room = makeVotingRoom(1, 'INITIAL', { playerCount: 6, deadIndices: [5] });
    const vote = createInitialVote(room);
    expect(vote.round).toBe(1);
    expect(vote.mode).toBe('INITIAL');
    expect(vote.allowSkip).toBe(true);
    expect(vote.eligibleCandidateIds).toEqual(room.playerOrder.slice(0, 5));
    expect(vote.votes).toEqual({});
    expect(vote.lastTally).toBeNull();
    expect(vote.tiedPlayerIds).toEqual([]);
  });

  it('createNextTieVote enforces RUNOFF and FULL_REVOTE rules with allowSkip always true (U-04)', () => {
    const runoffRoom = makeVotingRoom(1, 'INITIAL', {
      playerCount: 6,
      deadIndices: [5],
      configOverrides: { tieBreakRule: 'RUNOFF' },
    });
    const tied = [makePlayerId(2), makePlayerId(3)];
    const prevTally = { [makePlayerId(2)]: 2, [makePlayerId(3)]: 2 };

    const runoff = createNextTieVote(runoffRoom, tied, prevTally);
    expect(runoff.round).toBe(2);
    expect(runoff.mode).toBe('RUNOFF');
    expect(runoff.allowSkip).toBe(true);
    expect(runoff.eligibleCandidateIds).toEqual(tied);
    expect(runoff.tiedPlayerIds).toEqual(tied);
    expect(runoff.lastTally).toEqual(prevTally);

    const revoteRoom = makeVotingRoom(1, 'INITIAL', {
      playerCount: 6,
      deadIndices: [5],
      configOverrides: { tieBreakRule: 'FULL_REVOTE' },
    });
    const revote = createNextTieVote(revoteRoom, tied);
    expect(revote.round).toBe(2);
    expect(revote.mode).toBe('FULL_REVOTE');
    expect(revote.allowSkip).toBe(true);
    expect(revote.eligibleCandidateIds).toEqual(revoteRoom.playerOrder.slice(0, 5));
    expect(revote.tiedPlayerIds).toEqual(tied);
    expect(revote.lastTally).toBeNull();
  });

  it('orders tiedPlayerIds by room.playerOrder and excludes dead players to prevent arrival-order leaks', () => {
    const runoffRoom = makeVotingRoom(1, 'INITIAL', {
      playerCount: 6,
      deadIndices: [5],
      configOverrides: { tieBreakRule: 'RUNOFF' },
    });
    const p2 = makePlayerId(2);
    const p4 = makePlayerId(4);
    const deadP6 = makePlayerId(6);

    // Intentionally pass reversed order plus a dead player ID
    const runoff = createNextTieVote(runoffRoom, [p4, deadP6, p2]);
    expect(runoff.tiedPlayerIds).toEqual([p2, p4]);
    expect(runoff.eligibleCandidateIds).toEqual([p2, p4]);
  });
});
