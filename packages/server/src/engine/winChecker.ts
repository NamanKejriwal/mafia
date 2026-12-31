import type { PlayerState } from '@mafia/shared';

export function evaluateWinCondition(
  players: Readonly<Record<string, PlayerState>>,
): 'CITY' | 'MAFIA' | null {
  let livingKillers = 0;
  let livingCity = 0;

  for (const player of Object.values(players)) {
    if (!player.isAlive) {
      continue;
    }
    if (player.role === 'KILLER') {
      livingKillers++;
    } else if (player.role !== 'JESTER') {
      livingCity++;
    }
  }

  if (livingKillers === 0) {
    return 'CITY';
  }
  if (livingKillers >= livingCity) {
    return 'MAFIA';
  }
  return null;
}
