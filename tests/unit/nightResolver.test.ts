import { describe, expect, it } from 'vitest';
import { makeNightRoom, makePlayerId } from '../fixtures/roomFixtures.js';
import {
  checkKillerUnanimity,
  resolveKillerTarget,
  resolveNight,
} from '../../packages/server/src/engine/nightResolver.js';

describe('checkKillerUnanimity', () => {
  const k1 = makePlayerId(1);
  const k2 = makePlayerId(2);
  const k3 = makePlayerId(3);
  const k4 = makePlayerId(4);
  const t1 = makePlayerId(5);
  const t2 = makePlayerId(6);

  it('returns targetId when 1, 2, 3, or 4 living Killers submit the same target', () => {
    expect(checkKillerUnanimity([k1], { [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 } })).toBe(t1);
    expect(
      checkKillerUnanimity([k1, k2], {
        [k1]: { targetId: t1, signal: 'POLICE_Q', submitted: true, updatedAt: 1 },
        [k2]: { targetId: t1, signal: null, submitted: true, updatedAt: 2 },
      }),
    ).toBe(t1);
    expect(
      checkKillerUnanimity([k1, k2, k3], {
        [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 },
        [k2]: { targetId: t1, signal: 'DANGEROUS', submitted: true, updatedAt: 2 },
        [k3]: { targetId: t1, signal: null, submitted: true, updatedAt: 3 },
      }),
    ).toBe(t1);
    expect(
      checkKillerUnanimity([k1, k2, k3, k4], {
        [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 },
        [k2]: { targetId: t1, signal: null, submitted: true, updatedAt: 2 },
        [k3]: { targetId: t1, signal: null, submitted: true, updatedAt: 3 },
        [k4]: { targetId: t1, signal: null, submitted: true, updatedAt: 4 },
      }),
    ).toBe(t1);
  });

  it('returns null on unsubmitted picks, split picks, missing pick (e.g. offline Killer per U-01), or zero living Killers', () => {
    expect(
      checkKillerUnanimity([k1, k2], {
        [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 },
        [k2]: { targetId: t1, signal: null, submitted: false, updatedAt: 2 },
      }),
    ).toBeNull();
    expect(
      checkKillerUnanimity([k1, k2], {
        [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 },
        [k2]: { targetId: t2, signal: null, submitted: true, updatedAt: 2 },
      }),
    ).toBeNull();

    // Disconnected living Killer stays in denominator (U-01)
    expect(
      checkKillerUnanimity([k1, k2], {
        [k1]: { targetId: t1, signal: null, submitted: true, updatedAt: 1 },
      }),
    ).toBeNull();

    expect(checkKillerUnanimity([], {})).toBeNull();
  });
});

describe('resolveKillerTarget', () => {
  const k1 = makePlayerId(1);
  const k2 = makePlayerId(2);
  const k3 = makePlayerId(3);
  const k4 = makePlayerId(4);
  const t1 = makePlayerId(5);
  const t2 = makePlayerId(6);

  it('prefers killerLockedTargetId when set', () => {
    const room = makeNightRoom(['KILLER', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'], 'KILLER_PHASE');
    room.night!.killerLockedTargetId = t1;
    room.night!.killerSelections = {
      [k1]: { targetId: t2, signal: null, updatedAt: 1 },
    };
    expect(resolveKillerTarget(room.night!)).toBe(t1);
  });

  it('selects strict max-tap target (2 vs 1)', () => {
    const room = makeNightRoom(['KILLER', 'KILLER', 'KILLER', 'DOCTOR', 'VILLAGER', 'VILLAGER'], 'KILLER_PHASE');
    room.night!.killerSelections = {
      [k1]: { targetId: t1, signal: 'DOCTOR_Q', updatedAt: 1 },
      [k2]: { targetId: t1, signal: null, updatedAt: 2 },
      [k3]: { targetId: t2, signal: null, updatedAt: 3 },
    };
    expect(resolveKillerTarget(room.night!)).toBe(t1);
  });

  it('prefers submitted selections over unsubmitted highlights', () => {
    const room = makeNightRoom(['KILLER', 'KILLER', 'KILLER', 'DOCTOR', 'VILLAGER', 'VILLAGER'], 'KILLER_PHASE');
    room.night!.killerSelections = {
      [k1]: { targetId: t1, signal: null, submitted: false, updatedAt: 1 },
      [k2]: { targetId: t1, signal: null, submitted: false, updatedAt: 2 },
      [k3]: { targetId: t2, signal: null, submitted: true, updatedAt: 3 },
    };
    expect(resolveKillerTarget(room.night!)).toBe(t2);
  });

  it('returns null on 1 vs 1 tie, 2 vs 2 tie, or 0 taps', () => {
    const room = makeNightRoom(['KILLER', 'KILLER', 'KILLER', 'KILLER', 'VILLAGER', 'VILLAGER'], 'KILLER_PHASE');
    expect(resolveKillerTarget(room.night!)).toBeNull();

    room.night!.killerSelections = {
      [k1]: { targetId: t1, signal: null, updatedAt: 1 },
      [k2]: { targetId: t2, signal: null, updatedAt: 2 },
    };
    expect(resolveKillerTarget(room.night!)).toBeNull();

    room.night!.killerSelections = {
      [k1]: { targetId: t1, signal: null, updatedAt: 1 },
      [k2]: { targetId: t1, signal: null, updatedAt: 2 },
      [k3]: { targetId: t2, signal: null, updatedAt: 3 },
      [k4]: { targetId: t2, signal: null, updatedAt: 4 },
    };
    expect(resolveKillerTarget(room.night!)).toBeNull();
  });
});

describe('resolveNight', () => {
  it('throws if room.night is null', () => {
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE');
    room.night = null;
    expect(() => resolveNight(room)).toThrow();
  });

  it('resolves unprotected kill and respects GameMode reveal rules', () => {
    const targetId = makePlayerId(4); // VILLAGER
    const classic = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE');
    classic.night!.resolvedKillerTargetId = targetId;
    const classicRes = resolveNight(classic);

    expect(classicRes.eliminatedPlayerId).toBe(targetId);
    expect(classicRes.wasSaved).toBe(false);
    expect(classicRes.publicEntry).toEqual({
      kind: 'NIGHT_OUTCOME',
      number: 1,
      eliminatedPlayerId: targetId,
      eliminatedPlayerName: 'Player4',
    });
    expect('revealedRole' in classicRes.publicEntry).toBe(false);
    expect('revealedIsKiller' in classicRes.publicEntry).toBe(false);

    const roleReveal = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE', {
      configOverrides: { gameMode: 'ROLE_REVEAL' },
    });
    roleReveal.night!.resolvedKillerTargetId = targetId;
    const roleRes = resolveNight(roleReveal);
    expect(roleRes.publicEntry.revealedRole).toBe('VILLAGER');
    expect('revealedIsKiller' in roleRes.publicEntry).toBe(false);

    const killerReveal = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE', {
      configOverrides: { gameMode: 'KILLER_REVEAL' },
    });
    killerReveal.night!.resolvedKillerTargetId = targetId;
    const killerRes = resolveNight(killerReveal);
    expect(killerRes.publicEntry.revealedIsKiller).toBe(false);
    expect('revealedRole' in killerRes.publicEntry).toBe(false);
  });

  it('handles Doctor self-save, consecutive save, and multi-Doctor distinct/overlapping saves', () => {
    const d1 = makePlayerId(2);
    const d2 = makePlayerId(3);
    const v1 = makePlayerId(5);
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'DOCTOR', 'POLICE', 'VILLAGER', 'VILLAGER'], 'POLICE_PHASE', {
      nightNumber: 2,
    });
    // Self-save & consecutive save: both doctors save distinct players
    room.night!.resolvedKillerTargetId = d1;
    room.night!.doctorSaves = { [d1]: d1, [d2]: v1 };

    const res = resolveNight(room);
    expect(res.wasSaved).toBe(true);
    expect(res.eliminatedPlayerId).toBeNull();
    expect(res.savedTargetIds).toEqual([d1, v1]);
    expect(res.publicEntry.eliminatedPlayerId).toBeNull();
    expect(res.publicEntry.eliminatedPlayerName).toBeNull();

    // Overlapping saves deduplicate savedTargetIds
    room.night!.doctorSaves = { [d1]: v1, [d2]: v1 };
    room.night!.resolvedKillerTargetId = v1;
    const overlapRes = resolveNight(room);
    expect(overlapRes.wasSaved).toBe(true);
    expect(overlapRes.savedTargetIds).toEqual([v1]);
  });

  it('keeps Police investigation valid even when Police is eliminated at dawn, and never records killerSelections or signals', () => {
    const k1 = makePlayerId(1);
    const p1 = makePlayerId(3);
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE');
    room.night!.killerSelections = {
      [k1]: { targetId: p1, signal: 'POLICE_Q', updatedAt: 10 },
    };
    room.night!.resolvedKillerTargetId = p1;
    room.night!.policeChecks = { [p1]: k1 };
    room.night!.policeResults = { [p1]: { targetId: k1, isKiller: true } };

    const res = resolveNight(room);
    expect(res.eliminatedPlayerId).toBe(p1);
    expect(res.privateRecord.policeInvestigations).toEqual([
      { policeId: p1, targetId: k1, isKiller: true },
    ]);
    expect(Object.keys(res.privateRecord).sort()).toEqual([
      'killerTargetId',
      'nightNumber',
      'policeInvestigations',
      'savedTargetIds',
      'wasSaved',
    ]);
    expect(JSON.stringify(res.privateRecord)).not.toContain('POLICE_Q');
    expect(JSON.stringify(res.privateRecord)).not.toContain('killerSelections');
  });

  it('treats null or dead killer target as no elimination', () => {
    const deadId = makePlayerId(4);
    const room = makeNightRoom(['KILLER', 'DOCTOR', 'POLICE', 'VILLAGER'], 'POLICE_PHASE', {
      deadIndices: [3],
    });
    room.night!.resolvedKillerTargetId = null;
    expect(resolveNight(room).eliminatedPlayerId).toBeNull();

    room.night!.resolvedKillerTargetId = deadId;
    const res = resolveNight(room);
    expect(res.eliminatedPlayerId).toBeNull();
    expect(res.privateRecord.killerTargetId).toBeNull();
    expect(res.wasSaved).toBe(false);
  });
});
