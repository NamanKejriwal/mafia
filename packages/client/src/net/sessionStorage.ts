import type { AudioMode, RoomSessionData } from '@mafia/shared';

export const SESSION_STORAGE_KEY = 'mafia.session.v1';
export const AUDIO_PREFS_STORAGE_KEY = 'mafia.audioPrefs.v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AudioPrefs {
  readonly volume: number;
  readonly chimeEnabled: boolean;
  readonly mode: AudioMode;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  volume: 0.85,
  chimeEnabled: true,
  mode: 'CLASSIC',
};

function normalizeAudioMode(value: unknown): AudioMode {
  return value === 'FUNNY' ? 'FUNNY' : 'CLASSIC';
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_AUDIO_PREFS.volume;
  }
  return Math.max(0, Math.min(1, value));
}

export function loadSession(storage: StorageLike | null = getDefaultStorage()): RoomSessionData | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    const roomCode = candidate.roomCode;
    const playerId = candidate.playerId;
    const sessionToken = candidate.sessionToken;
    if (
      typeof roomCode !== 'string' ||
      roomCode.trim().length === 0 ||
      typeof playerId !== 'string' ||
      playerId.trim().length === 0 ||
      typeof sessionToken !== 'string' ||
      sessionToken.trim().length === 0
    ) {
      return null;
    }
    return {
      roomCode: roomCode.trim().toUpperCase(),
      playerId: playerId.trim(),
      sessionToken: sessionToken.trim(),
    };
  } catch {
    return null;
  }
}

/**
 * Persists strictly { roomCode, playerId, sessionToken } — NEVER role, team, or game history (SRS-CON-009).
 */
export function saveSession(
  session: RoomSessionData,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    const strictPayload: RoomSessionData = {
      roomCode: session.roomCode.trim().toUpperCase(),
      playerId: session.playerId.trim(),
      sessionToken: session.sessionToken.trim(),
    };
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(strictPayload));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

export function clearSession(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadAudioPrefs(storage: StorageLike | null = getDefaultStorage()): AudioPrefs {
  if (!storage) return { ...DEFAULT_AUDIO_PREFS };
  try {
    const raw = storage.getItem(AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_PREFS };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_AUDIO_PREFS };
    }
    const candidate = parsed as Record<string, unknown>;
    const volume =
      typeof candidate.volume === 'number'
        ? clampVolume(candidate.volume)
        : DEFAULT_AUDIO_PREFS.volume;
    const chimeEnabled =
      typeof candidate.chimeEnabled === 'boolean'
        ? candidate.chimeEnabled
        : DEFAULT_AUDIO_PREFS.chimeEnabled;
    const mode = normalizeAudioMode(candidate.mode);
    return { volume, chimeEnabled, mode };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

export function saveAudioPrefs(
  prefs: AudioPrefs,
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    const normalized: AudioPrefs = {
      volume: clampVolume(prefs.volume),
      chimeEnabled: Boolean(prefs.chimeEnabled),
      mode: normalizeAudioMode(prefs.mode),
    };
    storage.setItem(AUDIO_PREFS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
}
