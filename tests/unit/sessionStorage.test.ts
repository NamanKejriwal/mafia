import { describe, expect, it } from 'vitest';
import {
  AUDIO_PREFS_STORAGE_KEY,
  DISMISSED_JESTER_NOTICE_KEY,
  SESSION_STORAGE_KEY,
  clearDismissedJesterNotice,
  clearSession,
  loadAudioPrefs,
  loadDismissedJesterNotice,
  loadSession,
  saveAudioPrefs,
  saveDismissedJesterNotice,
  saveSession,
  type StorageLike,
} from '../../packages/client/src/net/sessionStorage.js';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('sessionStorage helper', () => {
  it('stores strictly roomCode (uppercased), playerId, and sessionToken — never role/team/history', () => {
    const storage = createMemoryStorage();
    const polluted = {
      roomCode: 'mk7p4',
      playerId: '11111111-1111-4111-8111-111111111111',
      sessionToken: 'abcDEF12345678901234567890123456',
      role: 'KILLER',
      team: 'MAFIA',
      fellowKillerIds: ['secret'],
      gameHistory: [{ victim: 'Neha' }],
    };

    saveSession(polluted, storage);

    const raw = storage.data.get(SESSION_STORAGE_KEY);
    expect(raw).toBeDefined();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(['playerId', 'roomCode', 'sessionToken']);
    expect(parsed).toEqual({
      roomCode: 'MK7P4',
      playerId: '11111111-1111-4111-8111-111111111111',
      sessionToken: 'abcDEF12345678901234567890123456',
    });
    expect(raw).not.toContain('KILLER');
    expect(raw).not.toContain('MAFIA');
    expect(raw).not.toContain('fellowKillerIds');
  });

  it('loads valid stored session and clears cleanly', () => {
    const storage = createMemoryStorage();
    saveSession(
      {
        roomCode: 'AB23C',
        playerId: 'p-1',
        sessionToken: 'tok-1',
      },
      storage,
    );

    expect(loadSession(storage)).toEqual({
      roomCode: 'AB23C',
      playerId: 'p-1',
      sessionToken: 'tok-1',
    });

    clearSession(storage);
    expect(loadSession(storage)).toBeNull();
  });

  it('returns null for missing, corrupt, or incomplete session data', () => {
    const storage = createMemoryStorage();
    expect(loadSession(storage)).toBeNull();

    storage.data.set(SESSION_STORAGE_KEY, '{not-json');
    expect(loadSession(storage)).toBeNull();

    storage.data.set(
      SESSION_STORAGE_KEY,
      JSON.stringify({ roomCode: 'MK7P4', playerId: '', sessionToken: 'tok' }),
    );
    expect(loadSession(storage)).toBeNull();

    storage.data.set(SESSION_STORAGE_KEY, JSON.stringify('string-not-object'));
    expect(loadSession(storage)).toBeNull();
  });

  it('handles throwing storage gracefully', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };

    expect(loadSession(broken)).toBeNull();
    expect(() => saveSession({ roomCode: 'MK7P4', playerId: 'p', sessionToken: 't' }, broken)).not.toThrow();
    expect(() => clearSession(broken)).not.toThrow();
    expect(loadAudioPrefs(broken)).toEqual({ volume: 0.85, chimeEnabled: true, mode: 'CLASSIC' });
    expect(() => saveAudioPrefs({ volume: 0.5, chimeEnabled: false, mode: 'FUNNY' }, broken)).not.toThrow();
  });

  it('loads default audio prefs and clamps persisted volume to [0, 1]', () => {
    const storage = createMemoryStorage();
    expect(loadAudioPrefs(storage)).toEqual({ volume: 0.85, chimeEnabled: true, mode: 'CLASSIC' });

    saveAudioPrefs({ volume: 1.8, chimeEnabled: false, mode: 'FUNNY' }, storage);
    expect(JSON.parse(storage.data.get(AUDIO_PREFS_STORAGE_KEY)!)).toEqual({
      volume: 1,
      chimeEnabled: false,
      mode: 'FUNNY',
    });
    expect(loadAudioPrefs(storage)).toEqual({ volume: 1, chimeEnabled: false, mode: 'FUNNY' });

    saveAudioPrefs({ volume: -0.4, chimeEnabled: true, mode: 'CLASSIC' }, storage);
    expect(loadAudioPrefs(storage)).toEqual({ volume: 0, chimeEnabled: true, mode: 'CLASSIC' });

    // Legacy prefs saved before mode existed safely default to CLASSIC
    storage.data.set(
      AUDIO_PREFS_STORAGE_KEY,
      JSON.stringify({ volume: 0.6, chimeEnabled: false }),
    );
    expect(loadAudioPrefs(storage)).toEqual({ volume: 0.6, chimeEnabled: false, mode: 'CLASSIC' });
  });

  it('persists dismissed Jester notice scoped to roomCode and clears cleanly', () => {
    const storage = createMemoryStorage();
    expect(loadDismissedJesterNotice('MK7P4', storage)).toBeNull();

    saveDismissedJesterNotice('mk7p4', 1_700_000_123_456, storage);
    expect(JSON.parse(storage.data.get(DISMISSED_JESTER_NOTICE_KEY)!)).toEqual({
      roomCode: 'MK7P4',
      at: 1_700_000_123_456,
    });
    expect(loadDismissedJesterNotice('MK7P4', storage)).toBe(1_700_000_123_456);
    expect(loadDismissedJesterNotice('mk7p4', storage)).toBe(1_700_000_123_456);
    // Must not suppress notifications for another room
    expect(loadDismissedJesterNotice('OTHER', storage)).toBeNull();

    clearDismissedJesterNotice(storage);
    expect(loadDismissedJesterNotice('MK7P4', storage)).toBeNull();

    // Corrupt or non-finite values ignored
    storage.data.set(DISMISSED_JESTER_NOTICE_KEY, '{bad-json');
    expect(loadDismissedJesterNotice('MK7P4', storage)).toBeNull();
    storage.data.set(DISMISSED_JESTER_NOTICE_KEY, JSON.stringify({ roomCode: 'MK7P4', at: 'nope' }));
    expect(loadDismissedJesterNotice('MK7P4', storage)).toBeNull();
  });
});
