import { z } from 'zod';
import {
  CONFIG_BOUNDS,
  DISPLAY_NAME_MAX_LENGTH,
  DISPLAY_NAME_MIN_LENGTH,
  KILLER_SIGNALS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SESSION_TOKEN_LENGTH,
} from './constants.js';

const CONTROL_AND_FORMAT_RE = /[\p{Cc}\p{Cf}]/gu;
const MULTI_SPACE_RE = /\s+/g;
const RAW_DISPLAY_NAME_MAX_LENGTH = 128;
const ROOM_CODE_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
const SESSION_TOKEN_RE = new RegExp(`^[A-Za-z0-9_-]{${SESSION_TOKEN_LENGTH}}$`);

export function sanitizeDisplayName(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(CONTROL_AND_FORMAT_RE, '')
    .replace(MULTI_SPACE_RE, ' ')
    .trim();
}

export const displayNameSchema = z
  .string()
  .max(RAW_DISPLAY_NAME_MAX_LENGTH, `Display name input must be at most ${RAW_DISPLAY_NAME_MAX_LENGTH} characters`)
  .transform(sanitizeDisplayName)
  .pipe(
    z
      .string()
      .min(DISPLAY_NAME_MIN_LENGTH, `Display name must be at least ${DISPLAY_NAME_MIN_LENGTH} characters`)
      .max(DISPLAY_NAME_MAX_LENGTH, `Display name must be at most ${DISPLAY_NAME_MAX_LENGTH} characters`),
  );

export const roomCodeSchema = z
  .string()
  .transform((val) => val.trim().toUpperCase())
  .pipe(z.string().regex(ROOM_CODE_RE, 'Invalid room code'));

export const sessionTokenSchema = z
  .string()
  .regex(SESSION_TOKEN_RE, 'Invalid session token');

export const uuidSchema = z.string().uuid('Invalid player or target ID');

export const gameModeSchema = z.enum(['CLASSIC', 'MASKED']);
export const voteVisibilitySchema = z.enum(['REVEALED', 'ANONYMOUS']);
export const tieBreakRuleSchema = z.enum(['RUNOFF', 'FULL_REVOTE']);
export const killerSignalSchema = z.enum(KILLER_SIGNALS);

export const gameConfigPatchSchema = z
  .object({
    killerCount: z.number().int().min(CONFIG_BOUNDS.killerCount.min).max(CONFIG_BOUNDS.killerCount.max),
    doctorCount: z.number().int().min(CONFIG_BOUNDS.doctorCount.min).max(CONFIG_BOUNDS.doctorCount.max),
    policeCount: z.number().int().min(CONFIG_BOUNDS.policeCount.min).max(CONFIG_BOUNDS.policeCount.max),
    jesterEnabled: z.boolean(),
    gameMode: gameModeSchema,
    voteVisibility: voteVisibilitySchema,
    tieBreakRule: tieBreakRuleSchema,
    wakeBufferSec: z.number().int().min(CONFIG_BOUNDS.wakeBufferSec.min).max(CONFIG_BOUNDS.wakeBufferSec.max),
    nightActionSec: z.number().int().min(CONFIG_BOUNDS.nightActionSec.min).max(CONFIG_BOUNDS.nightActionSec.max),
    discussionSec: z.number().int().min(CONFIG_BOUNDS.discussionSec.min).max(CONFIG_BOUNDS.discussionSec.max),
    votingSec: z.number().int().min(CONFIG_BOUNDS.votingSec.min).max(CONFIG_BOUNDS.votingSec.max),
  })
  .partial()
  .strict();

export const roomCreateSchema = z
  .object({
    displayName: displayNameSchema,
  })
  .strict();

export const demoRolePreferenceSchema = z.enum(['RANDOM', 'KILLER', 'DOCTOR', 'POLICE', 'VILLAGER', 'JESTER']);

export const roomCreateDemoSchema = z
  .object({
    demoId: z.string().trim().min(1, 'Demo ID is required').max(64),
    passcode: z.string().trim().min(1, 'Passcode is required').max(64),
    displayName: displayNameSchema,
    totalPlayers: z.number().int().min(4).max(12).default(8),
    preferredRole: demoRolePreferenceSchema.default('RANDOM'),
  })
  .strict();

export const roomJoinSchema = z
  .object({
    roomCode: roomCodeSchema,
    displayName: displayNameSchema,
  })
  .strict();

export const roomReconnectSchema = z
  .object({
    roomCode: roomCodeSchema,
    playerId: uuidSchema,
    sessionToken: sessionTokenSchema,
  })
  .strict();

export const roomReadySchema = z.object({ ready: z.boolean() }).strict();
export type RoomReadyPayload = z.infer<typeof roomReadySchema>;

export const roomConfigUpdateSchema = gameConfigPatchSchema;

export const roomKickSchema = z
  .object({
    targetPlayerId: uuidSchema,
  })
  .strict();

export const emptyPayloadSchema = z.object({}).strict();

export const clientPresenceSchema = z.object({ away: z.boolean() }).strict();
export type ClientPresencePayload = z.infer<typeof clientPresenceSchema>;

export const killerSelectSchema = z
  .object({
    targetId: uuidSchema,
    signal: killerSignalSchema.optional(),
    submit: z.boolean().optional(),
  })
  .strict();

export const targetIdSchema = z
  .object({
    targetId: uuidSchema,
  })
  .strict();

export const voteConfirmSchema = z
  .object({
    targetId: z.union([z.literal('SKIP'), uuidSchema]),
  })
  .strict();

export type RoomCreatePayload = z.infer<typeof roomCreateSchema>;
export type DemoRolePreference = z.infer<typeof demoRolePreferenceSchema>;
export type RoomCreateDemoPayload = z.infer<typeof roomCreateDemoSchema>;
export type RoomJoinPayload = z.infer<typeof roomJoinSchema>;
export type RoomReconnectPayload = z.infer<typeof roomReconnectSchema>;
export type RoomConfigUpdatePayload = {
  [K in keyof z.infer<typeof gameConfigPatchSchema>]?: z.infer<typeof gameConfigPatchSchema>[K] | undefined;
};
export type RoomKickPayload = z.infer<typeof roomKickSchema>;
export type EmptyPayload = z.infer<typeof emptyPayloadSchema>;
export type KillerSelectPayload = {
  targetId: string;
  signal?: z.infer<typeof killerSignalSchema> | undefined;
  submit?: boolean | undefined;
};
export type TargetIdPayload = z.infer<typeof targetIdSchema>;
export type VoteConfirmPayload = z.infer<typeof voteConfirmSchema>;
