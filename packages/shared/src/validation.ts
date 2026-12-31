import { CONFIG_BOUNDS, JESTER_MIN_PLAYERS, MAX_PLAYERS, MIN_PLAYERS, ROLE_PRESETS } from './constants.js';
import type { GameConfig, RolePreset } from './types.js';

export type ConfigValidationResult =
  | { valid: true }
  | { valid: false; reason: string };

function isIntInRange(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validateGameConfig(
  totalPlayers: number,
  config: GameConfig,
): ConfigValidationResult {
  if (!isIntInRange(config.maxPlayers, MIN_PLAYERS, MAX_PLAYERS)) {
    return {
      valid: false,
      reason: `Max players must be between ${MIN_PLAYERS} and ${MAX_PLAYERS}`,
    };
  }

  const effectiveMaxPlayers = Math.min(MAX_PLAYERS, config.maxPlayers);
  if (!isIntInRange(totalPlayers, MIN_PLAYERS, effectiveMaxPlayers)) {
    return {
      valid: false,
      reason: `Player count must be between ${MIN_PLAYERS} and ${effectiveMaxPlayers}`,
    };
  }

  if (!isIntInRange(config.killerCount, CONFIG_BOUNDS.killerCount.min, CONFIG_BOUNDS.killerCount.max)) {
    return {
      valid: false,
      reason: `Killer count must be between ${CONFIG_BOUNDS.killerCount.min} and ${CONFIG_BOUNDS.killerCount.max}`,
    };
  }

  if (!isIntInRange(config.doctorCount, CONFIG_BOUNDS.doctorCount.min, CONFIG_BOUNDS.doctorCount.max)) {
    return {
      valid: false,
      reason: `Doctor count must be between ${CONFIG_BOUNDS.doctorCount.min} and ${CONFIG_BOUNDS.doctorCount.max}`,
    };
  }

  if (!isIntInRange(config.policeCount, CONFIG_BOUNDS.policeCount.min, CONFIG_BOUNDS.policeCount.max)) {
    return {
      valid: false,
      reason: `Police count must be between ${CONFIG_BOUNDS.policeCount.min} and ${CONFIG_BOUNDS.policeCount.max}`,
    };
  }

  if (config.jesterEnabled && totalPlayers < JESTER_MIN_PLAYERS) {
    return {
      valid: false,
      reason: `Jester requires at least ${JESTER_MIN_PLAYERS} players`,
    };
  }

  const jesterCount = config.jesterEnabled ? 1 : 0;
  const cityCount = totalPlayers - config.killerCount - jesterCount;
  if (config.killerCount >= cityCount) {
    return {
      valid: false,
      reason: config.jesterEnabled
        ? 'Killers must be fewer than City players (excluding Jester) to avoid an instant Mafia win'
        : 'Killers must be fewer than non-Killers to avoid an instant Mafia win',
    };
  }

  if (config.killerCount + config.doctorCount + config.policeCount + jesterCount > totalPlayers) {
    return { valid: false, reason: 'Total special roles cannot exceed player count' };
  }

  if (!isIntInRange(config.wakeBufferSec, CONFIG_BOUNDS.wakeBufferSec.min, CONFIG_BOUNDS.wakeBufferSec.max)) {
    return {
      valid: false,
      reason: `Wake buffer must be between ${CONFIG_BOUNDS.wakeBufferSec.min} and ${CONFIG_BOUNDS.wakeBufferSec.max} seconds`,
    };
  }

  if (!isIntInRange(config.nightActionSec, CONFIG_BOUNDS.nightActionSec.min, CONFIG_BOUNDS.nightActionSec.max)) {
    return {
      valid: false,
      reason: `Night action timer must be between ${CONFIG_BOUNDS.nightActionSec.min} and ${CONFIG_BOUNDS.nightActionSec.max} seconds`,
    };
  }

  if (!isIntInRange(config.discussionSec, CONFIG_BOUNDS.discussionSec.min, CONFIG_BOUNDS.discussionSec.max)) {
    return {
      valid: false,
      reason: `Discussion timer must be between ${CONFIG_BOUNDS.discussionSec.min} and ${CONFIG_BOUNDS.discussionSec.max} seconds`,
    };
  }

  if (!isIntInRange(config.votingSec, CONFIG_BOUNDS.votingSec.min, CONFIG_BOUNDS.votingSec.max)) {
    return {
      valid: false,
      reason: `Voting timer must be between ${CONFIG_BOUNDS.votingSec.min} and ${CONFIG_BOUNDS.votingSec.max} seconds`,
    };
  }

  return { valid: true };
}

export function getSuggestedPreset(playerCount: number): RolePreset {
  if (!Number.isFinite(playerCount)) {
    return ROLE_PRESETS[MIN_PLAYERS]!;
  }
  const n = Math.floor(playerCount);
  if (n <= MIN_PLAYERS) {
    return ROLE_PRESETS[MIN_PLAYERS]!;
  }
  const exact = ROLE_PRESETS[n];
  if (exact) {
    return exact;
  }
  const capped = Math.min(n, MAX_PLAYERS);
  const killerCount = Math.min(CONFIG_BOUNDS.killerCount.max, Math.floor(capped / 4));
  return { killerCount, doctorCount: 1, policeCount: 1 };
}
