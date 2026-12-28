import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  ROLE_PRESETS,
  displayNameSchema,
  emptyPayloadSchema,
  gameConfigPatchSchema,
  getSuggestedPreset,
  killerSelectSchema,
  roomCodeSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomKickSchema,
  roomReconnectSchema,
  sessionTokenSchema,
  targetIdSchema,
  validateGameConfig,
  voteConfirmSchema,
} from '@mafia/shared';

const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';
const VALID_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123_-';

describe('validateGameConfig', () => {
  it('accepts valid boundary player counts (4, 8, 12, 20)', () => {
    expect(validateGameConfig(4, { ...DEFAULT_GAME_CONFIG, killerCount: 1, doctorCount: 1, policeCount: 0 })).toEqual({ valid: true });
    expect(validateGameConfig(8, { ...DEFAULT_GAME_CONFIG, killerCount: 2, doctorCount: 1, policeCount: 1 })).toEqual({ valid: true });
    expect(validateGameConfig(12, { ...DEFAULT_GAME_CONFIG, killerCount: 3, doctorCount: 1, policeCount: 1 })).toEqual({ valid: true });
    expect(validateGameConfig(20, { ...DEFAULT_GAME_CONFIG, killerCount: 5, doctorCount: 2, policeCount: 2 })).toEqual({ valid: true });
  });

  it('rejects invalid total player counts and honors config.maxPlayers', () => {
    expect(validateGameConfig(3, DEFAULT_GAME_CONFIG).valid).toBe(false);
    expect(validateGameConfig(21, DEFAULT_GAME_CONFIG).valid).toBe(false);
    expect(validateGameConfig(5.5, DEFAULT_GAME_CONFIG).valid).toBe(false);
    expect(validateGameConfig(10, { ...DEFAULT_GAME_CONFIG, maxPlayers: 8 }).valid).toBe(false);
    expect(validateGameConfig(8, { ...DEFAULT_GAME_CONFIG, maxPlayers: 8 })).toEqual({ valid: true });
    expect(validateGameConfig(4, { ...DEFAULT_GAME_CONFIG, maxPlayers: 3 }).valid).toBe(false);
    expect(validateGameConfig(4, { ...DEFAULT_GAME_CONFIG, maxPlayers: 8.5 }).valid).toBe(false);
  });

  it('rejects invalid killer, doctor, and police counts', () => {
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, killerCount: 0 }).valid).toBe(false);
    expect(validateGameConfig(20, { ...DEFAULT_GAME_CONFIG, killerCount: 10 }).valid).toBe(false);
    // killerCount >= totalPlayers - killerCount (instant Mafia win)
    expect(validateGameConfig(4, { ...DEFAULT_GAME_CONFIG, killerCount: 2 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, killerCount: 3 }).valid).toBe(false);
    expect(validateGameConfig(7, { ...DEFAULT_GAME_CONFIG, killerCount: 4 }).valid).toBe(false);

    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, doctorCount: -1 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, policeCount: -1 }).valid).toBe(false);
    // Sum exceeds total players
    expect(
      validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, killerCount: 2, doctorCount: 2, policeCount: 3 }).valid,
    ).toBe(false);
    // Exact sum equal to total players (0 villagers) is allowed when K < N-K
    expect(
      validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, killerCount: 2, doctorCount: 2, policeCount: 2 }),
    ).toEqual({ valid: true });
  });

  it('validates timer bounds accurately', () => {
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, wakeBufferSec: 2 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, wakeBufferSec: 3 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, wakeBufferSec: 15 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, wakeBufferSec: 16 }).valid).toBe(false);

    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, nightActionSec: 14 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, nightActionSec: 15 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, nightActionSec: 90 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, nightActionSec: 91 }).valid).toBe(false);

    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, discussionSec: 29 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, discussionSec: 30 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, discussionSec: 600 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, discussionSec: 601 }).valid).toBe(false);

    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, votingSec: 14 }).valid).toBe(false);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, votingSec: 15 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, votingSec: 180 }).valid).toBe(true);
    expect(validateGameConfig(6, { ...DEFAULT_GAME_CONFIG, votingSec: 181 }).valid).toBe(false);
  });
});

describe('getSuggestedPreset', () => {
  it('matches ROLE_PRESETS table verbatim for 4..12 players', () => {
    for (let n = 4; n <= 12; n++) {
      expect(getSuggestedPreset(n)).toEqual(ROLE_PRESETS[n]);
    }
  });

  it('scales cleanly and validly for 13..20 players', () => {
    for (let n = 13; n <= 20; n++) {
      const preset = getSuggestedPreset(n);
      expect(preset.killerCount).toBeLessThan(n - preset.killerCount);
      expect(validateGameConfig(n, { ...DEFAULT_GAME_CONFIG, ...preset })).toEqual({ valid: true });
    }
  });

  it('clamps below 4 and non-finite inputs to the 4-player preset', () => {
    expect(getSuggestedPreset(0)).toEqual(ROLE_PRESETS[4]);
    expect(getSuggestedPreset(3)).toEqual(ROLE_PRESETS[4]);
    expect(getSuggestedPreset(Number.NaN)).toEqual(ROLE_PRESETS[4]);
    expect(getSuggestedPreset(Number.POSITIVE_INFINITY)).toEqual(ROLE_PRESETS[4]);
  });
});

describe('Zod payload schemas', () => {
  it('sanitizes and validates displayNameSchema with NFKC, control/bidi strip, and raw length cap', () => {
    expect(displayNameSchema.parse('  \u0000Aarav\u200B\uFEFF\u2060  ')).toBe('Aarav');
    expect(displayNameSchema.parse('Ａａｒａｖ')).toBe('Aarav');
    expect(displayNameSchema.parse('Aarav\u202E\u0085   Shah')).toBe('Aarav Shah');
    expect(displayNameSchema.parse('Al')).toBe('Al');
    expect(displayNameSchema.parse('A'.repeat(20))).toBe('A'.repeat(20));

    expect(displayNameSchema.safeParse(' \u0007A\u200B ').success).toBe(false);
    expect(displayNameSchema.safeParse('A'.repeat(21)).success).toBe(false);
    expect(displayNameSchema.safeParse(`${'\u200B'.repeat(129)}Al`).success).toBe(false);
    expect(displayNameSchema.safeParse('').success).toBe(false);
  });

  it('uppercases valid room codes and rejects ambiguous or wrong-length codes', () => {
    expect(roomCodeSchema.parse('mk7pz')).toBe('MK7PZ');
    expect(roomCodeSchema.parse('23456')).toBe('23456');

    expect(roomCodeSchema.safeParse('MK7P').success).toBe(false);
    expect(roomCodeSchema.safeParse('MK7PZA').success).toBe(false);
    expect(roomCodeSchema.safeParse('MK0PZ').success).toBe(false);
    expect(roomCodeSchema.safeParse('MKOPZ').success).toBe(false);
    expect(roomCodeSchema.safeParse('MK1PZ').success).toBe(false);
    expect(roomCodeSchema.safeParse('MKIPZ').success).toBe(false);
  });

  it('validates 32-char base64url session tokens', () => {
    expect(sessionTokenSchema.parse(VALID_TOKEN)).toBe(VALID_TOKEN);
    expect(sessionTokenSchema.safeParse(VALID_TOKEN.slice(0, 31)).success).toBe(false);
    expect(sessionTokenSchema.safeParse(`${VALID_TOKEN}x`).success).toBe(false);
    expect(sessionTokenSchema.safeParse(`${VALID_TOKEN.slice(0, 31)}+`).success).toBe(false);
    expect(sessionTokenSchema.safeParse(`${VALID_TOKEN.slice(0, 31)}=`).success).toBe(false);
  });

  it('validates killerSelectSchema strictly with uppercase signals only', () => {
    expect(killerSelectSchema.parse({ targetId: VALID_UUID })).toEqual({ targetId: VALID_UUID });
    expect(killerSelectSchema.parse({ targetId: VALID_UUID, signal: 'POLICE_Q' })).toEqual({
      targetId: VALID_UUID,
      signal: 'POLICE_Q',
    });
    expect(killerSelectSchema.safeParse({ targetId: VALID_UUID, signal: 'police?' }).success).toBe(false);
    expect(killerSelectSchema.safeParse({ targetId: VALID_UUID, extra: true }).success).toBe(false);
    expect(killerSelectSchema.safeParse({ targetId: 'not-a-uuid' }).success).toBe(false);
  });

  it('validates voteConfirmSchema allowing SKIP or UUID', () => {
    expect(voteConfirmSchema.parse({ targetId: 'SKIP' })).toEqual({ targetId: 'SKIP' });
    expect(voteConfirmSchema.parse({ targetId: VALID_UUID })).toEqual({ targetId: VALID_UUID });
    expect(voteConfirmSchema.safeParse({ targetId: 'nobody' }).success).toBe(false);
    expect(voteConfirmSchema.safeParse({ targetId: 'SKIP', extra: 1 }).success).toBe(false);
  });

  it('validates gameConfigPatchSchema strictly and disallows maxPlayers mutation', () => {
    expect(gameConfigPatchSchema.parse({ killerCount: 2, gameMode: 'ROLE_REVEAL' })).toEqual({
      killerCount: 2,
      gameMode: 'ROLE_REVEAL',
    });
    expect(gameConfigPatchSchema.safeParse({ maxPlayers: 50 }).success).toBe(false);
    expect(gameConfigPatchSchema.safeParse({ wakeBufferSec: 2 }).success).toBe(false);
    expect(gameConfigPatchSchema.safeParse({ unknownField: 1 }).success).toBe(false);
  });

  it('validates remaining room and target schemas strictly', () => {
    expect(roomCreateSchema.parse({ displayName: ' Host ' })).toEqual({ displayName: 'Host' });
    expect(roomJoinSchema.parse({ roomCode: 'mk7pz', displayName: 'Priya' })).toEqual({
      roomCode: 'MK7PZ',
      displayName: 'Priya',
    });
    expect(
      roomReconnectSchema.parse({ roomCode: 'mk7pz', playerId: VALID_UUID, sessionToken: VALID_TOKEN }),
    ).toEqual({
      roomCode: 'MK7PZ',
      playerId: VALID_UUID,
      sessionToken: VALID_TOKEN,
    });
    expect(roomKickSchema.parse({ targetPlayerId: VALID_UUID })).toEqual({ targetPlayerId: VALID_UUID });
    expect(targetIdSchema.parse({ targetId: VALID_UUID })).toEqual({ targetId: VALID_UUID });
    expect(emptyPayloadSchema.parse({})).toEqual({});
    expect(emptyPayloadSchema.safeParse({ foo: 'bar' }).success).toBe(false);
  });
});
