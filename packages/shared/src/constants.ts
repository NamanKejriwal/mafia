import type { AudioCueId, AudioMode, GameConfig, KillerSignal, RolePreset } from './types.js';

export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 5;
export const SESSION_TOKEN_BYTES = 24;
export const SESSION_TOKEN_LENGTH = 32;

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;
export const JESTER_MIN_PLAYERS = 7;
export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 20;

export const CONFIG_BOUNDS = {
  killerCount: { min: 1, max: 9 },
  doctorCount: { min: 0, max: 10 },
  policeCount: { min: 0, max: 10 },
  wakeBufferSec: { min: 2, max: 15 },
  nightActionSec: { min: 12, max: 90 },
  discussionSec: { min: 30, max: 600 },
  votingSec: { min: 15, max: 180 },
} as const;

export const DEFAULT_GAME_CONFIG: Readonly<GameConfig> = {
  killerCount: 1,
  doctorCount: 1,
  policeCount: 0,
  jesterEnabled: false,
  gameMode: 'CLASSIC',
  voteVisibility: 'REVEALED',
  tieBreakRule: 'RUNOFF',
  wakeBufferSec: 3,
  nightActionSec: 20,
  discussionSec: 180,
  votingSec: 60,
  maxPlayers: MAX_PLAYERS,
};

export const ROLE_PRESETS: Readonly<Record<number, RolePreset>> = {
  4: { killerCount: 1, doctorCount: 1, policeCount: 0 },
  5: { killerCount: 1, doctorCount: 1, policeCount: 1 },
  6: { killerCount: 1, doctorCount: 1, policeCount: 1 },
  7: { killerCount: 1, doctorCount: 1, policeCount: 1 },
  8: { killerCount: 2, doctorCount: 1, policeCount: 1 },
  9: { killerCount: 2, doctorCount: 1, policeCount: 1 },
  10: { killerCount: 2, doctorCount: 1, policeCount: 1 },
  11: { killerCount: 3, doctorCount: 1, policeCount: 1 },
  12: { killerCount: 3, doctorCount: 1, policeCount: 1 },
} as const;

export const KILLER_SIGNALS = ['POLICE_Q', 'DOCTOR_Q', 'DANGEROUS', 'TRUST_ME'] as const;

export const KILLER_SIGNAL_LABELS: Readonly<Record<KillerSignal, string>> = {
  POLICE_Q: 'Police?',
  DOCTOR_Q: 'Doctor?',
  DANGEROUS: 'Dangerous',
  TRUST_ME: 'Trust me',
} as const;

export const AUDIO_CLIP_MAP: Readonly<Record<AudioCueId, string>> = {
  NIGHT_FALL: '/audio/night_fall.mp3',
  KILLERS_WAKE: '/audio/killers_wake.mp3',
  KILLERS_SLEEP: '/audio/killers_sleep.mp3',
  DOCTOR_WAKE: '/audio/doctor_wake.mp3',
  DOCTOR_SLEEP: '/audio/doctor_sleep.mp3',
  POLICE_WAKE: '/audio/police_wake.mp3',
  POLICE_SLEEP: '/audio/police_sleep.mp3',
  DAWN_WAKE: '/audio/dawn_wake.mp3',
  PLAYER_ELIMINATED_NIGHT: '/audio/player_eliminated.mp3',
  NOBODY_DIED: '/audio/nobody_died.mp3',
  CITY_WINS: '/audio/city_wins.mp3',
  MAFIA_WINS: '/audio/mafia_wins.mp3',
  JESTER_WINS: '/audio/jester_wins.mp3',
  CHIME_SOFT: '/audio/chime_soft.mp3',
} as const;

export const FUNNY_SPEAKER_TEST_CLIP = '/audio/funny/speaker_test.mp3';

export const FUNNY_NIGHT_ELIMINATED_OUTRO_CLIP = '/audio/funny/night_eliminated_outro.mp3';

export const FUNNY_VOTE_ELIMINATED_CLIP = '/audio/funny/vote_eliminated.mp3';

export const FUNNY_MAFIA_WINS_OUTRO_CLIP = '/audio/funny/mafia_wins_outro.mp3';

export const FUNNY_CITY_WINS_OUTRO_CLIP = '/audio/funny/city_wins_outro.mp3';

export const FUNNY_AUDIO_CLIP_OVERRIDES: Readonly<Partial<Record<AudioCueId, string>>> = {};

export function resolveAudioClipUrl(cueId: AudioCueId, mode: AudioMode = 'CLASSIC'): string {
  if (mode === 'FUNNY') {
    return FUNNY_AUDIO_CLIP_OVERRIDES[cueId] ?? AUDIO_CLIP_MAP[cueId];
  }
  return AUDIO_CLIP_MAP[cueId];
}

export const DEFAULT_HOST_DISCONNECT_PAUSE_MS = 10_000;
export const DEFAULT_HOST_AWAY_PAUSE_MS = 5_000;
export const HOST_CLAIM_UNLOCK_MS = 60_000;
export const DEFAULT_ROOM_TTL_MS = 7_200_000;
export const DEFAULT_EMPTY_ROOM_TTL_MS = 900_000;
export const DEFAULT_JANITOR_INTERVAL_MS = 300_000;
export const DEFAULT_MAX_ROOMS = 500;
export const DEFAULT_MAX_CONNECTIONS = 4_000;
export const WS_MAX_BUFFER_BYTES = 16_384;
export const DAY_ANNOUNCEMENT_MS = 13_500;
export const VOTE_RESOLUTION_MS = 10_000;
export const VOTE_TIE_DEFENSE_MS = 90_000;
export const NIGHT_1_START_MS = 12_000;
export const NIGHT_START_MS = 6_500;
export const NIGHT_SLEEP_MS = 6_000;
export const KILLER_POST_CONFIRM_MS = 2_000;
export const DOCTOR_POST_CONFIRM_MS = 2_000;
export const POLICE_POST_CONFIRM_MS = 4_000;
export const PROGRESS_COALESCE_MS = 120;
export const SNAPSHOT_COALESCE_MS = 50;
export const SOCKET_PING_INTERVAL_MS = 5_000;
export const SOCKET_PING_TIMEOUT_MS = 8_000;

export const RATE_LIMIT_KILLER_SELECT = {
  capacity: 10,
  refillPerWindow: 10,
  windowMs: 2_000,
} as const;

export const RATE_LIMIT_DEFAULT = {
  capacity: 5,
  refillPerWindow: 5,
  windowMs: 2_000,
} as const;
