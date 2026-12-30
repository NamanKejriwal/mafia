import type {
  ClientPresencePayload,
  EmptyPayload,
  KillerSelectPayload,
  RoomReadyPayload,
  RoomConfigUpdatePayload,
  RoomCreateDemoPayload,
  RoomCreatePayload,
  RoomJoinPayload,
  RoomKickPayload,
  RoomReconnectPayload,
  TargetIdPayload,
  VoteConfirmPayload,
} from './schemas.js';
import type {
  AckResponse,
  AudioCueDTO,
  ClientGameSnapshot,
  ErrorCode,
  KillerGridDTO,
  PoliceResultDTO,
  StateProgressDTO,
} from './types.js';

export const CLIENT_EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_CREATE_DEMO: 'room:create_demo',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_RECONNECT: 'room:reconnect',
  ROOM_READY: 'room:ready',
  ROOM_CONFIG_UPDATE: 'room:config_update',
  ROOM_KICK: 'room:kick',
  ROOM_START: 'room:start',
  ROOM_PLAY_AGAIN: 'room:play_again',
  ROLE_ACK: 'role:ack',
  NIGHT_KILLER_SELECT: 'night:killer_select',
  NIGHT_KILLER_CONFIRM: 'night:killer_confirm',
  NIGHT_DOCTOR_CONFIRM: 'night:doctor_confirm',
  NIGHT_POLICE_CONFIRM: 'night:police_confirm',
  DAY_VOTE_CONFIRM: 'day:vote_confirm',
  HOST_PAUSE: 'host:pause',
  HOST_RESUME: 'host:resume',
  HOST_END_DISCUSSION: 'host:end_discussion',
  HOST_FORCE_ADVANCE: 'host:force_advance',
  HOST_RESTART_LOBBY: 'host:restart_lobby',
  HOST_END_GAME: 'host:end_game',
  CLIENT_PRESENCE: 'client:presence',
  HOST_CLAIM: 'host:claim',
} as const;

export const SERVER_EVENTS = {
  STATE_SNAPSHOT: 'state:snapshot',
  STATE_PROGRESS: 'state:progress',
  KILLER_GRID_UPDATE: 'killer:grid_update',
  POLICE_RESULT: 'police:result',
  AUDIO_CUE: 'audio:cue',
  SESSION_SUPERSEDED: 'session:superseded',
  ERROR_ACTION: 'error:action',
} as const;

export interface RoomSessionData {
  roomCode: string;
  playerId: string;
  sessionToken: string;
}

type AckCallback<T = undefined> = (response: AckResponse<T>) => void;

export interface ClientToServerEvents {
  [CLIENT_EVENTS.ROOM_CREATE]: (payload: RoomCreatePayload, ack: AckCallback<RoomSessionData>) => void;
  [CLIENT_EVENTS.ROOM_CREATE_DEMO]: (payload: RoomCreateDemoPayload, ack: AckCallback<RoomSessionData>) => void;
  [CLIENT_EVENTS.ROOM_JOIN]: (payload: RoomJoinPayload, ack: AckCallback<RoomSessionData>) => void;
  [CLIENT_EVENTS.ROOM_LEAVE]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_RECONNECT]: (payload: RoomReconnectPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_READY]: (payload: RoomReadyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_CONFIG_UPDATE]: (payload: RoomConfigUpdatePayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_KICK]: (payload: RoomKickPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_START]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROOM_PLAY_AGAIN]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.ROLE_ACK]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.NIGHT_KILLER_SELECT]: (payload: KillerSelectPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.NIGHT_KILLER_CONFIRM]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM]: (payload: TargetIdPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.NIGHT_POLICE_CONFIRM]: (payload: TargetIdPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.DAY_VOTE_CONFIRM]: (payload: VoteConfirmPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_PAUSE]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_RESUME]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_END_DISCUSSION]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_FORCE_ADVANCE]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_RESTART_LOBBY]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_END_GAME]: (payload: EmptyPayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.CLIENT_PRESENCE]: (payload: ClientPresencePayload, ack: AckCallback) => void;
  [CLIENT_EVENTS.HOST_CLAIM]: (payload: EmptyPayload, ack: AckCallback) => void;
}

export interface ServerToClientEvents {
  [SERVER_EVENTS.STATE_SNAPSHOT]: (snapshot: ClientGameSnapshot) => void;
  [SERVER_EVENTS.STATE_PROGRESS]: (progress: StateProgressDTO) => void;
  [SERVER_EVENTS.KILLER_GRID_UPDATE]: (grid: KillerGridDTO) => void;
  [SERVER_EVENTS.POLICE_RESULT]: (result: PoliceResultDTO) => void;
  [SERVER_EVENTS.AUDIO_CUE]: (cue: AudioCueDTO) => void;
  [SERVER_EVENTS.SESSION_SUPERSEDED]: (payload: { reason: 'NEW_TAB_CONNECTED' }) => void;
  [SERVER_EVENTS.ERROR_ACTION]: (payload: { code: ErrorCode; message: string }) => void;
}
