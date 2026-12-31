export const MIN_PLAYERS_TO_START = 4;

export interface VillagersDisplayState {
  rawCount: number;
  isPendingMinimumPlayers: boolean;
  hasTooManySpecialRoles: boolean;
  displayText: string;
}

/**
 * Computes the Villagers row display state for the Lobby summary and Game rules sheet.
 * Before 4 players join, default special roles exceed playerCount; avoid showing a
 * misleading negative count or error alert until the minimum room size is reached.
 */
export function getVillagersDisplayState(
  playerCount: number,
  killerCount: number,
  doctorCount: number,
  policeCount: number,
  jesterEnabled = false,
): VillagersDisplayState {
  const jesterCount = jesterEnabled ? 1 : 0;
  const rawCount = playerCount - (killerCount + doctorCount + policeCount + jesterCount);
  const isPendingMinimumPlayers = playerCount < MIN_PLAYERS_TO_START && rawCount < 0;
  const hasTooManySpecialRoles = playerCount >= MIN_PLAYERS_TO_START && rawCount < 0;
  return {
    rawCount,
    isPendingMinimumPlayers,
    hasTooManySpecialRoles,
    displayText: isPendingMinimumPlayers ? '—' : String(rawCount),
  };
}
