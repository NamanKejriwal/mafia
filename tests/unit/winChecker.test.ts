import { describe, expect, it } from 'vitest';
import type { PlayerState, Role } from '@mafia/shared';
import { makeNightRoom } from '../fixtures/roomFixtures.js';
import { evaluateWinCondition } from '../../packages/server/src/engine/winChecker.js';

function makePlayers(livingRoles: Role[], deadRoles: Role[] = []): Record<string, PlayerState> {
  const allRoles = [...livingRoles, ...deadRoles];
  const deadIndices = deadRoles.map((_, i) => livingRoles.length + i);
  return makeNightRoom(allRoles, 'KILLER_PHASE', { deadIndices }).players;
}

describe('evaluateWinCondition', () => {
  it.each<{ livingKillers: number; livingNonKillers: number; expected: 'CITY' | 'MAFIA' | null }>([
    { livingKillers: 0, livingNonKillers: 5, expected: 'CITY' },
    { livingKillers: 1, livingNonKillers: 2, expected: null },
    { livingKillers: 1, livingNonKillers: 1, expected: 'MAFIA' },
    { livingKillers: 2, livingNonKillers: 3, expected: null },
    { livingKillers: 2, livingNonKillers: 2, expected: 'MAFIA' },
    { livingKillers: 2, livingNonKillers: 5, expected: null },
    { livingKillers: 3, livingNonKillers: 2, expected: 'MAFIA' },
    { livingKillers: 0, livingNonKillers: 0, expected: 'CITY' },
  ])(
    'returns $expected for $livingKillers living Killers vs $livingNonKillers living non-Killers',
    ({ livingKillers, livingNonKillers, expected }) => {
      const living: Role[] = [
        ...Array<Role>(livingKillers).fill('KILLER'),
        ...Array<Role>(livingNonKillers).fill('VILLAGER'),
      ];
      expect(evaluateWinCondition(makePlayers(living))).toBe(expected);
    },
  );

  it('ignores eliminated players when counting parity', () => {
    const cityWon = makePlayers(['DOCTOR', 'POLICE', 'VILLAGER'], ['KILLER', 'KILLER']);
    expect(evaluateWinCondition(cityWon)).toBe('CITY');

    const mafiaWon = makePlayers(['KILLER', 'VILLAGER'], ['DOCTOR', 'POLICE', 'VILLAGER']);
    expect(evaluateWinCondition(mafiaWon)).toBe('MAFIA');
  });
});
