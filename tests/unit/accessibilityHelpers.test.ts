import { describe, expect, it } from 'vitest';
import {
  formatPhaseAnnouncement,
  formatRoleRevealAnnouncement,
  getNextRovingIndex,
  nextRoleRevealKeyboardState,
} from '../../packages/client/src/components/a11y.js';

describe('accessibility helpers (A11Y-01, A11Y-03, A11Y-04, A11Y-06)', () => {
  describe('formatPhaseAnnouncement', () => {
    it('never leaks active night role phases to sleeping players', () => {
      for (const phase of ['KILLER_PHASE', 'DOCTOR_PHASE', 'POLICE_PHASE'] as const) {
        const msg = formatPhaseAnnouncement(phase, 2, false, false);
        expect(msg).toBe('Night 2. City is sleeping.');
        expect(msg).not.toMatch(/killer|doctor|police/i);
      }
    });

    it('announces active night turns only to the waking actor', () => {
      expect(formatPhaseAnnouncement('KILLER_PHASE', 1, false, true)).toMatch(/Killers wake up/i);
      expect(formatPhaseAnnouncement('DOCTOR_PHASE', 1, false, true)).toMatch(/Doctor wake up/i);
      expect(formatPhaseAnnouncement('POLICE_PHASE', 1, false, true)).toMatch(/Police wake up/i);
    });

    it('announces public day, tie, voting, elimination, and end states clearly', () => {
      expect(formatPhaseAnnouncement('LOBBY', 0, false)).toMatch(/Lobby/i);
      expect(formatPhaseAnnouncement('ROLE_REVEAL', 0, false)).toMatch(/Space/i);
      expect(formatPhaseAnnouncement('DAY_ANNOUNCEMENT', 1, false)).toMatch(/Dawn/i);
      expect(formatPhaseAnnouncement('DAY_ANNOUNCEMENT', 1, true)).toMatch(/eliminated/i);
      expect(formatPhaseAnnouncement('DISCUSSION', 1, false)).toMatch(/Discussion/i);
      expect(formatPhaseAnnouncement('VOTE_TIE_DEFENSE', 1, false)).toMatch(/Tie vote/i);
      expect(formatPhaseAnnouncement('VOTING', 1, false)).toMatch(/Voting/i);
      expect(formatPhaseAnnouncement('VOTE_TIE_ROUND', 1, false)).toMatch(/Revote/i);
      expect(formatPhaseAnnouncement('VOTE_RESOLUTION', 1, false)).toMatch(/Vote result/i);
      expect(formatPhaseAnnouncement('GAME_OVER', 2, false)).toMatch(/Game over/i);
    });
  });

  describe('getNextRovingIndex', () => {
    it('handles vertical radiogroup navigation with wrap, Home, and End', () => {
      expect(getNextRovingIndex(0, 4, 'ArrowDown', 'vertical')).toBe(1);
      expect(getNextRovingIndex(3, 4, 'ArrowDown', 'vertical')).toBe(0);
      expect(getNextRovingIndex(0, 4, 'ArrowUp', 'vertical')).toBe(3);
      expect(getNextRovingIndex(2, 4, 'Home', 'vertical')).toBe(0);
      expect(getNextRovingIndex(1, 4, 'End', 'vertical')).toBe(3);
      expect(getNextRovingIndex(1, 4, 'ArrowRight', 'vertical')).toBeNull();
    });

    it('handles horizontal tablist navigation with wrap', () => {
      expect(getNextRovingIndex(0, 2, 'ArrowRight', 'horizontal')).toBe(1);
      expect(getNextRovingIndex(1, 2, 'ArrowRight', 'horizontal')).toBe(0);
      expect(getNextRovingIndex(0, 2, 'ArrowLeft', 'horizontal')).toBe(1);
      expect(getNextRovingIndex(0, 2, 'ArrowDown', 'horizontal')).toBeNull();
      expect(getNextRovingIndex(0, 0, 'ArrowRight', 'horizontal')).toBeNull();
    });
  });

  describe('nextRoleRevealKeyboardState', () => {
    it('toggles cleanly on Space and Enter while ignoring key repeat', () => {
      expect(nextRoleRevealKeyboardState(false, ' ', false)).toEqual({
        nextHolding: true,
        handled: true,
      });
      expect(nextRoleRevealKeyboardState(true, ' ', false)).toEqual({
        nextHolding: false,
        handled: true,
      });
      expect(nextRoleRevealKeyboardState(false, 'Enter', false)).toEqual({
        nextHolding: true,
        handled: true,
      });
      expect(nextRoleRevealKeyboardState(true, ' ', true)).toEqual({
        nextHolding: true,
        handled: true,
      });
    });

    it('always closes on Escape and ignores unrelated keys', () => {
      expect(nextRoleRevealKeyboardState(true, 'Escape', false)).toEqual({
        nextHolding: false,
        handled: true,
      });
      expect(nextRoleRevealKeyboardState(false, 'Escape', false)).toEqual({
        nextHolding: false,
        handled: false,
      });
      expect(nextRoleRevealKeyboardState(true, 'Tab', false)).toEqual({
        nextHolding: true,
        handled: false,
      });
    });
  });

  describe('formatRoleRevealAnnouncement', () => {
    it('returns an empty string while the card is hidden', () => {
      expect(formatRoleRevealAnnouncement('KILLER', 'Mafia team', false, 'With Sam')).toBe('');
      expect(formatRoleRevealAnnouncement('VILLAGER', 'City team', false)).toBe('');
    });

    it('announces role title, team label, and optional detail when revealed', () => {
      expect(formatRoleRevealAnnouncement('DOCTOR', 'City team', true)).toBe(
        'DOCTOR, City team.',
      );
      expect(formatRoleRevealAnnouncement('KILLER', 'Mafia team', true, 'With Sam')).toBe(
        'KILLER, Mafia team. With Sam',
      );
      expect(formatRoleRevealAnnouncement('POLICE', 'City team', true, '  Check one player  ')).toBe(
        'POLICE, City team. Check one player',
      );
    });
  });
});
