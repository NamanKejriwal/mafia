import type { PlayerState, Team } from '@mafia/shared';

export function evaluateWinCondition(
  players: Readonly<Record<string, PlayerState>>,
): Team | null {
  let livingKillers = 0;
  let livingNonKillers = 0;

  for (const player of Object.values(players)) {
    if (!player.isAlive) {
      continue;
    }
    if (player.role === 'KILLER') {
      livingKillers++;
    } else {
      livingNonKillers++;
    }
  }

  if (livingKillers === 0) {
    return 'CITY';
  }
  if (livingKillers >= livingNonKillers) {
    return 'MAFIA';
  }
  return null;
}
