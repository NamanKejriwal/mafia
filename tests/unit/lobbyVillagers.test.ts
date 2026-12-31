import { describe, expect, it } from 'vitest';
import { getVillagersDisplayState } from '../../packages/client/src/screens/lobbyVillagers.js';

describe('getVillagersDisplayState', () => {
  it('hides negative villager count before 4 players join (1-player default lobby)', () => {
    expect(getVillagersDisplayState(1, 1, 1, 0)).toEqual({
      rawCount: -1,
      isPendingMinimumPlayers: true,
      hasTooManySpecialRoles: false,
      displayText: '—',
    });
  });

  it('hides negative villager count for 2- and 3-player lobbies with excess special roles', () => {
    expect(getVillagersDisplayState(2, 1, 1, 1)).toEqual({
      rawCount: -1,
      isPendingMinimumPlayers: true,
      hasTooManySpecialRoles: false,
      displayText: '—',
    });
    expect(getVillagersDisplayState(3, 2, 1, 1)).toEqual({
      rawCount: -1,
      isPendingMinimumPlayers: true,
      hasTooManySpecialRoles: false,
      displayText: '—',
    });
  });

  it('shows exact non-negative count even before 4 players join', () => {
    expect(getVillagersDisplayState(3, 1, 0, 0)).toEqual({
      rawCount: 2,
      isPendingMinimumPlayers: false,
      hasTooManySpecialRoles: false,
      displayText: '2',
    });
  });

  it('preserves negative count and error flag when 4+ players have too many special roles', () => {
    expect(getVillagersDisplayState(4, 2, 2, 1)).toEqual({
      rawCount: -1,
      isPendingMinimumPlayers: false,
      hasTooManySpecialRoles: true,
      displayText: '-1',
    });
  });

  it('shows exact villager count for valid 4+ player configurations', () => {
    expect(getVillagersDisplayState(4, 1, 1, 0)).toEqual({
      rawCount: 2,
      isPendingMinimumPlayers: false,
      hasTooManySpecialRoles: false,
      displayText: '2',
    });
    expect(getVillagersDisplayState(4, 1, 1, 2)).toEqual({
      rawCount: 0,
      isPendingMinimumPlayers: false,
      hasTooManySpecialRoles: false,
      displayText: '0',
    });
  });
});
