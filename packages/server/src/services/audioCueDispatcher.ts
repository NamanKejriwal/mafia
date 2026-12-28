import { SERVER_EVENTS, type AudioCueDTO, type AudioCueId, type PlayerState, type RoomState } from '@mafia/shared';
import { getAudioCueFallbackText } from '../engine/gameEngine.js';

export interface HostSocketEmitter {
  to(socketId: string): {
    emit(event: typeof SERVER_EVENTS.AUDIO_CUE, cue: AudioCueDTO): unknown;
  };
}

function findConnectedHost(room: Readonly<RoomState>): PlayerState | undefined {
  for (const id of room.playerOrder) {
    const player = room.players[id];
    if (player?.isHost && player.isConnected && player.activeSocketId !== null) {
      return player;
    }
  }
  return undefined;
}

export class AudioCueDispatcher {
  constructor(private readonly nowFn: () => number = Date.now) {}

  createCue(room: RoomState, cueId: AudioCueId, playerName?: string): AudioCueDTO {
    room.lastAudioSeq += 1;
    const cue: AudioCueDTO = {
      seq: room.lastAudioSeq,
      cueId,
      fallbackText: getAudioCueFallbackText(cueId, playerName),
      phaseVersion: room.phaseVersion,
      timestamp: this.nowFn(),
    };
    if (playerName !== undefined) {
      cue.playerName = playerName;
    }
    room.lastAudioCue = cue;
    return cue;
  }

  emitCueToHost(io: HostSocketEmitter, room: Readonly<RoomState>, cue: AudioCueDTO): boolean {
    const host = findConnectedHost(room);
    if (!host || host.activeSocketId === null) {
      return false;
    }
    io.to(host.activeSocketId).emit(SERVER_EVENTS.AUDIO_CUE, cue);
    return true;
  }

  emitCuesToHost(io: HostSocketEmitter, room: Readonly<RoomState>, cues: readonly AudioCueDTO[]): void {
    for (const cue of cues) {
      this.emitCueToHost(io, room, cue);
    }
  }
}
