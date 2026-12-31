import type { GamePhase } from '@mafia/shared';

export const FOCUSABLE_SELECTOR =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Generates a concise, spoiler-safe screen-reader announcement for meaningful phase changes.
 * Never reveals private night roles or active night role phases to sleeping players.
 */
export function formatPhaseAnnouncement(
  phase: GamePhase | null,
  roundNumber: number,
  isEliminated: boolean,
  isActiveNightActor = false,
): string {
  if (!phase) return 'Welcome to Mafia.';
  switch (phase) {
    case 'LOBBY':
      return 'Lobby. Waiting for players.';
    case 'ROLE_REVEAL':
      return 'Role reveal. Hold or press Space on the card to view your secret role.';
    case 'NIGHT_START':
      return `Night ${roundNumber} has begun. City is sleeping.`;
    case 'NIGHT_SLEEP':
    case 'NIGHT_RESOLUTION':
      return `Night ${roundNumber}. City is sleeping.`;
    case 'KILLER_PHASE':
      return isActiveNightActor
        ? `Night ${roundNumber}. Killers wake up. Choose a target.`
        : `Night ${roundNumber}. City is sleeping.`;
    case 'DOCTOR_PHASE':
      return isActiveNightActor
        ? `Night ${roundNumber}. Doctor wake up. Choose a player to save.`
        : `Night ${roundNumber}. City is sleeping.`;
    case 'POLICE_PHASE':
      return isActiveNightActor
        ? `Night ${roundNumber}. Police wake up. Choose a player to investigate.`
        : `Night ${roundNumber}. City is sleeping.`;
    case 'DAY_ANNOUNCEMENT':
      return isEliminated
        ? `Day ${roundNumber}. You have been eliminated.`
        : `Day ${roundNumber}. Dawn announcement.`;
    case 'DISCUSSION':
      return `Day ${roundNumber}. Discussion started.`;
    case 'VOTE_TIE_DEFENSE':
      return `Day ${roundNumber}. Tie vote. Defense before revote.`;
    case 'VOTING':
      return `Day ${roundNumber}. Voting is open.`;
    case 'VOTE_TIE_ROUND':
      return `Day ${roundNumber}. Revote is open.`;
    case 'VOTE_RESOLUTION':
      return `Day ${roundNumber}. Vote result.`;
    case 'GAME_OVER':
      return 'Game over. Final results are ready.';
  }
}

/**
 * Pure roving-tabindex navigator for WAI-ARIA radiogroups (vertical) and tablists (horizontal).
 */
export function getNextRovingIndex(
  currentIndex: number,
  total: number,
  key: string,
  orientation: 'vertical' | 'horizontal' = 'vertical',
): number | null {
  if (total <= 0) return null;
  const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
  const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  if (key === nextKey) return (currentIndex + 1) % total;
  if (key === prevKey) return (currentIndex - 1 + total) % total;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}

/**
 * Pure keyboard state handler for Role Reveal card (WCAG 2.5.1):
 * - Pointer/touch keeps press-and-hold privacy.
 * - Keyboard Space/Enter toggles reveal on/off without sustained key pressure.
 * - Key repeat is ignored to prevent accidental flickering.
 * - Escape always hides immediately.
 */
export function nextRoleRevealKeyboardState(
  currentlyHolding: boolean,
  key: string,
  isRepeat: boolean,
): { nextHolding: boolean; handled: boolean } {
  if (key === 'Escape') {
    return { nextHolding: false, handled: currentlyHolding };
  }
  if (key === ' ' || key === 'Enter') {
    if (isRepeat) return { nextHolding: currentlyHolding, handled: true };
    return { nextHolding: !currentlyHolding, handled: true };
  }
  return { nextHolding: currentlyHolding, handled: false };
}

/**
 * Generates a screen-reader announcement for the Role Card only when revealed.
 * Returns an empty string while hidden so private role data is never exposed prematurely.
 */
export function formatRoleRevealAnnouncement(
  roleTitle: string,
  teamLabel: string,
  holding: boolean,
  detail?: string,
): string {
  if (!holding) return '';
  const trimmed = detail?.trim();
  return `${roleTitle}, ${teamLabel}.${trimmed ? ` ${trimmed}` : ''}`;
}
