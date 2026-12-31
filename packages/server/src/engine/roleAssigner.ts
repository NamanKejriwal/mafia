import { randomInt } from 'node:crypto';
import { validateGameConfig, type GameConfig, type Role, type Team } from '@mafia/shared';

export interface RoleAssignment {
  role: Role;
  team: Team;
}

export function getTeamForRole(role: Role): Team {
  if (role === 'KILLER') return 'MAFIA';
  if (role === 'JESTER') return 'JESTER';
  return 'CITY';
}

export function assignRoles(
  playerIds: readonly string[],
  config: GameConfig,
): Record<string, RoleAssignment> {
  if (new Set(playerIds).size !== playerIds.length) {
    throw new Error('Cannot assign roles: duplicate player IDs');
  }

  const validation = validateGameConfig(playerIds.length, config);
  if (!validation.valid) {
    throw new Error(`Cannot assign roles: ${validation.reason}`);
  }

  const jesterCount = config.jesterEnabled ? 1 : 0;
  const villagerCount =
    playerIds.length - (config.killerCount + config.doctorCount + config.policeCount + jesterCount);

  const deck: Role[] = [];
  for (let i = 0; i < config.killerCount; i++) deck.push('KILLER');
  for (let i = 0; i < config.doctorCount; i++) deck.push('DOCTOR');
  for (let i = 0; i < config.policeCount; i++) deck.push('POLICE');
  if (config.jesterEnabled) deck.push('JESTER');
  for (let i = 0; i < villagerCount; i++) deck.push('VILLAGER');

  // CSPRNG Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }

  const assignments: Record<string, RoleAssignment> = {};
  for (let i = 0; i < playerIds.length; i++) {
    const role = deck[i]!;
    assignments[playerIds[i]!] = { role, team: getTeamForRole(role) };
  }

  return assignments;
}
