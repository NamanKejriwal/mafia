import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG, getSuggestedPreset, type Role } from '@mafia/shared';
import { makePlayerId } from '../fixtures/roomFixtures.js';
import { assignRoles, getTeamForRole } from '../../packages/server/src/engine/roleAssigner.js';

function countRoles(assignments: Record<string, { role: Role; team: string }>): Record<Role, number> {
  const counts: Record<Role, number> = { KILLER: 0, DOCTOR: 0, POLICE: 0, VILLAGER: 0, JESTER: 0 };
  for (const entry of Object.values(assignments)) {
    counts[entry.role]++;
  }
  return counts;
}

describe('getTeamForRole', () => {
  it('maps KILLER to MAFIA, JESTER to JESTER, and all other roles to CITY', () => {
    expect(getTeamForRole('KILLER')).toBe('MAFIA');
    expect(getTeamForRole('JESTER')).toBe('JESTER');
    expect(getTeamForRole('DOCTOR')).toBe('CITY');
    expect(getTeamForRole('POLICE')).toBe('CITY');
    expect(getTeamForRole('VILLAGER')).toBe('CITY');
  });
});

describe('assignRoles', () => {
  it.each([4, 8, 12, 20])('assigns exact role multiset and teams for %i players', (n) => {
    const preset = getSuggestedPreset(n);
    const config = { ...DEFAULT_GAME_CONFIG, ...preset };
    const playerIds = Array.from({ length: n }, (_, i) => makePlayerId(i + 1));
    const inputSnapshot = [...playerIds];

    const assignments = assignRoles(playerIds, config);

    expect(playerIds).toEqual(inputSnapshot);
    expect(Object.keys(assignments).sort()).toEqual([...playerIds].sort());

    const counts = countRoles(assignments);
    expect(counts.KILLER).toBe(config.killerCount);
    expect(counts.DOCTOR).toBe(config.doctorCount);
    expect(counts.POLICE).toBe(config.policeCount);
    expect(counts.VILLAGER).toBe(n - config.killerCount - config.doctorCount - config.policeCount);

    for (const entry of Object.values(assignments)) {
      expect(entry.team).toBe(entry.role === 'KILLER' ? 'MAFIA' : 'CITY');
    }
  });

  it('supports valid 0-villager configuration', () => {
    const playerIds = Array.from({ length: 6 }, (_, i) => makePlayerId(i + 1));
    const config = { ...DEFAULT_GAME_CONFIG, killerCount: 2, doctorCount: 2, policeCount: 2 };
    const counts = countRoles(assignRoles(playerIds, config));
    expect(counts).toEqual({ KILLER: 2, DOCTOR: 2, POLICE: 2, VILLAGER: 0, JESTER: 0 });
  });

  it('throws on invalid config or duplicate player IDs', () => {
    const tooFew = [makePlayerId(1), makePlayerId(2), makePlayerId(3)];
    expect(() => assignRoles(tooFew, DEFAULT_GAME_CONFIG)).toThrow();

    const four = Array.from({ length: 4 }, (_, i) => makePlayerId(i + 1));
    expect(() => assignRoles(four, { ...DEFAULT_GAME_CONFIG, killerCount: 2 })).toThrow();
    expect(() => assignRoles(four, { ...DEFAULT_GAME_CONFIG, killerCount: 0 })).toThrow();

    const dupes = [makePlayerId(1), makePlayerId(2), makePlayerId(3), makePlayerId(1)];
    expect(() => assignRoles(dupes, DEFAULT_GAME_CONFIG)).toThrow(/duplicate/i);
  });

  it('produces varied assignments across repeated runs', () => {
    const playerIds = Array.from({ length: 8 }, (_, i) => makePlayerId(i + 1));
    const config = { ...DEFAULT_GAME_CONFIG, ...getSuggestedPreset(8) };
    const patterns = new Set<string>();

    for (let i = 0; i < 20; i++) {
      const assignments = assignRoles(playerIds, config);
      patterns.add(playerIds.map((id) => assignments[id]!.role[0]).join(''));
    }

    expect(patterns.size).toBeGreaterThan(1);
  });
});
