import type { ClientGameSnapshot, GamePhase } from '@mafia/shared';

export function getElimination({ phase, me, publicHistory, config, roundNumber }: ClientGameSnapshot) {
  if (me.isAlive || phase === 'GAME_OVER' || phase === 'LOBBY' || phase === 'ROLE_REVEAL') return null;

  const event = publicHistory.find((entry) => entry.eliminatedPlayerId === me.id);
  if (!event || event.kind === 'GAME_END') return null;
  // Keep the public tally visible to the player eliminated by this vote.
  if (phase === 'VOTE_RESOLUTION' && event.kind === 'DAY_VOTE' && event.number === roundNumber) return null;
  if (event.kind === 'NIGHT_OUTCOME') return { kind: 'candle', round: event.number } as const;
  // Even on the player's own device, use only the public verdict for a vote.
  if (config.gameMode === 'MASKED') return { kind: 'masked', round: event.number } as const;
  if (event.revealedRole === 'KILLER') return { kind: 'caught', round: event.number } as const;
  return { kind: 'ballot', round: event.number } as const;
}

export function defaultWatchGame(me: ClientGameSnapshot['me']) {
  return me.isHost;
}

export function spectatorPhase(phase: GamePhase) {
  switch (phase) {
    case 'DAY_ANNOUNCEMENT': return 'Morning';
    case 'DISCUSSION': return 'Discussion';
    case 'VOTING': return 'Voting';
    case 'VOTE_TIE_DEFENSE': return 'Tie defense';
    case 'VOTE_TIE_ROUND': return 'Revote';
    case 'VOTE_RESOLUTION': return 'Vote result';
    default: return 'Night';
  }
}
