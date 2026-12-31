import { create } from 'zustand';
import type {
  AudioMode,
  ClientGameSnapshot,
  KillerGridDTO,
  PoliceResultDTO,
  StateProgressDTO,
} from '@mafia/shared';
import {
  clearDismissedJesterNotice,
  loadAudioPrefs,
  loadDismissedJesterNotice,
  saveAudioPrefs,
  saveDismissedJesterNotice,
  type AudioPrefs,
} from '../net/sessionStorage.js';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

function canHoldKillerGrid(
  snapshot: ClientGameSnapshot | null,
  grid: KillerGridDTO | null,
): boolean {
  if (!snapshot || !grid) return false;
  return (
    snapshot.phase === 'KILLER_PHASE' &&
    snapshot.me.isAlive &&
    snapshot.me.role === 'KILLER' &&
    grid.nightNumber === snapshot.roundNumber
  );
}

function canHoldPoliceResult(
  snapshot: ClientGameSnapshot | null,
  result: PoliceResultDTO | null,
): boolean {
  if (!snapshot || !result) return false;
  return (
    snapshot.phase === 'POLICE_PHASE' &&
    snapshot.me.isAlive &&
    snapshot.me.role === 'POLICE' &&
    result.nightNumber === snapshot.roundNumber
  );
}

export type OwnProgressAck =
  | { kind: 'ROOM_READY'; ready: boolean; phaseVersion: number }
  | { kind: 'ROLE_ACK'; phaseVersion: number }
  | { kind: 'DAY_VOTE_CONFIRM'; phaseVersion: number; serverTimeAtSend?: number };

export function applyStateProgress(
  snapshot: ClientGameSnapshot,
  progress: StateProgressDTO,
): ClientGameSnapshot | null {
  if (
    snapshot.roomCode !== progress.roomCode ||
    snapshot.phase !== progress.phase ||
    snapshot.phaseVersion !== progress.phaseVersion
  ) {
    return null;
  }

  if (progress.phase === 'LOBBY' && progress.lobbyReadyById !== undefined) {
    const readyMap = progress.lobbyReadyById;
    const players = snapshot.players.map((p) => {
      if (p.isHost || !Object.prototype.hasOwnProperty.call(readyMap, p.id)) {
        return p;
      }
      const nextReady = readyMap[p.id] === true;
      return p.lobbyReady === nextReady ? p : { ...p, lobbyReady: nextReady };
    });
    return {
      ...snapshot,
      serverTimeMs: progress.serverTimeMs,
      players,
    };
  }

  if (progress.phase === 'ROLE_REVEAL' && progress.roleAckedById !== undefined) {
    const ackMap = progress.roleAckedById;
    const players = snapshot.players.map((p) => {
      if (!Object.prototype.hasOwnProperty.call(ackMap, p.id)) {
        return p;
      }
      const nextAcked = ackMap[p.id] === true;
      return p.roleAcked === nextAcked ? p : { ...p, roleAcked: nextAcked };
    });
    const myAcked = Object.prototype.hasOwnProperty.call(ackMap, snapshot.me.id)
      ? ackMap[snapshot.me.id] === true
      : snapshot.me.hasSubmittedCurrentAction;
    return {
      ...snapshot,
      serverTimeMs: progress.serverTimeMs,
      players,
      me:
        myAcked === snapshot.me.hasSubmittedCurrentAction
          ? snapshot.me
          : { ...snapshot.me, hasSubmittedCurrentAction: myAcked },
    };
  }

  if (
    (progress.phase === 'VOTING' || progress.phase === 'VOTE_TIE_ROUND') &&
    snapshot.voteContext !== null &&
    progress.voteSubmittedCount !== undefined &&
    progress.voteTotalLivingCount !== undefined
  ) {
    return {
      ...snapshot,
      serverTimeMs: progress.serverTimeMs,
      voteContext: {
        ...snapshot.voteContext,
        submittedCount: progress.voteSubmittedCount,
        totalLivingCount: progress.voteTotalLivingCount,
      },
    };
  }

  return null;
}

export interface GameStoreState {
  snapshot: ClientGameSnapshot | null;
  killerGrid: KillerGridDTO | null;
  policeResult: PoliceResultDTO | null;
  connectionState: ConnectionState;
  superseded: boolean;
  sessionExpired: boolean;
  actionError: string | null;
  audioUnlocked: boolean;
  audioBlocked: boolean;
  audioPrefs: AudioPrefs;
  dismissedJesterNoticeAt: number | null;
  setSnapshot(snapshot: ClientGameSnapshot | null): void;
  applyProgress(progress: StateProgressDTO): void;
  applyOwnProgressAck(ack: OwnProgressAck): void;
  setKillerGrid(grid: KillerGridDTO | null): void;
  setPoliceResult(result: PoliceResultDTO | null): void;
  setConnectionState(state: ConnectionState): void;
  setSuperseded(superseded: boolean): void;
  setSessionExpired(expired: boolean): void;
  setActionError(message: string | null): void;
  setAudioUnlocked(unlocked: boolean): void;
  setAudioBlocked(blocked: boolean): void;
  setAudioVolume(volume: number): void;
  setChimeEnabled(enabled: boolean): void;
  setAudioMode(mode: AudioMode): void;
  dismissJesterNotice(timestamp: number): void;
  resetSession(): void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  snapshot: null,
  killerGrid: null,
  policeResult: null,
  connectionState: 'offline',
  superseded: false,
  sessionExpired: false,
  actionError: null,
  audioUnlocked: false,
  audioBlocked: false,
  audioPrefs: loadAudioPrefs(),
  dismissedJesterNoticeAt: null,

  setSnapshot: (snapshot) => {
    const prev = get();
    if (
      snapshot !== null &&
      prev.snapshot !== null &&
      snapshot.roomCode === prev.snapshot.roomCode &&
      snapshot.phaseVersion < prev.snapshot.phaseVersion
    ) {
      return;
    }
    const nextKillerGrid = canHoldKillerGrid(snapshot, prev.killerGrid)
      ? prev.killerGrid
      : null;
    const nextPoliceResult = canHoldPoliceResult(snapshot, prev.policeResult)
      ? prev.policeResult
      : null;

    let nextDismissed: number | null;
    if (snapshot === null) {
      clearDismissedJesterNotice();
      nextDismissed = null;
    } else {
      const roomChanged = snapshot.roomCode !== prev.snapshot?.roomCode;
      if (roomChanged) {
        const persisted = loadDismissedJesterNotice(snapshot.roomCode);
        if (snapshot.jesterAutoDisabledAt != null && persisted === snapshot.jesterAutoDisabledAt) {
          nextDismissed = persisted;
        } else {
          clearDismissedJesterNotice();
          nextDismissed = null;
        }
      } else if (snapshot.jesterAutoDisabledAt == null) {
        if (prev.dismissedJesterNoticeAt !== null) {
          clearDismissedJesterNotice();
        }
        nextDismissed = null;
      } else if (
        prev.dismissedJesterNoticeAt !== null &&
        prev.dismissedJesterNoticeAt !== snapshot.jesterAutoDisabledAt
      ) {
        clearDismissedJesterNotice();
        nextDismissed = null;
      } else {
        nextDismissed = prev.dismissedJesterNoticeAt;
      }
    }

    set({
      snapshot,
      killerGrid: nextKillerGrid,
      policeResult: nextPoliceResult,
      sessionExpired: false,
      dismissedJesterNoticeAt: nextDismissed,
    });
  },

  applyProgress: (progress) => {
    const current = get().snapshot;
    if (!current) return;
    const next = applyStateProgress(current, progress);
    if (next !== null) {
      set({ snapshot: next });
    }
  },

  applyOwnProgressAck: (ack) => {
    const current = get().snapshot;
    if (!current || current.phaseVersion !== ack.phaseVersion) {
      return;
    }

    if (ack.kind === 'ROOM_READY') {
      if (current.phase !== 'LOBBY' || current.me.isHost) return;
      const players = current.players.map((p) =>
        p.id === current.me.id ? { ...p, lobbyReady: ack.ready } : p,
      );
      set({ snapshot: { ...current, players } });
      return;
    }

    if (ack.kind === 'ROLE_ACK') {
      if (current.phase !== 'ROLE_REVEAL') return;
      const players = current.players.map((p) =>
        p.id === current.me.id ? { ...p, roleAcked: true } : p,
      );
      set({
        snapshot: {
          ...current,
          players,
          me: { ...current.me, hasSubmittedCurrentAction: true },
        },
      });
      return;
    }

    if (ack.kind === 'DAY_VOTE_CONFIRM') {
      if (
        (current.phase !== 'VOTING' && current.phase !== 'VOTE_TIE_ROUND') ||
        current.voteContext === null ||
        current.me.hasSubmittedCurrentAction
      ) {
        return;
      }
      const shouldIncrement =
        ack.serverTimeAtSend === undefined || current.serverTimeMs === ack.serverTimeAtSend;
      set({
        snapshot: {
          ...current,
          me: { ...current.me, hasSubmittedCurrentAction: true },
          voteContext: shouldIncrement
            ? {
                ...current.voteContext,
                submittedCount: Math.min(
                  current.voteContext.totalLivingCount,
                  current.voteContext.submittedCount + 1,
                ),
              }
            : current.voteContext,
        },
      });
    }
  },

  setKillerGrid: (grid) => {
    const { snapshot } = get();
    if (!canHoldKillerGrid(snapshot, grid)) {
      if (get().killerGrid !== null) {
        set({ killerGrid: null });
      }
      return;
    }
    set({ killerGrid: grid });
  },

  setPoliceResult: (result) => {
    const { snapshot } = get();
    if (!canHoldPoliceResult(snapshot, result)) {
      if (get().policeResult !== null) {
        set({ policeResult: null });
      }
      return;
    }
    set({ policeResult: result });
  },

  setConnectionState: (connectionState) => set({ connectionState }),
  setSuperseded: (superseded) => set({ superseded }),
  setSessionExpired: (sessionExpired) => set({ sessionExpired }),
  setActionError: (actionError) => set({ actionError }),
  setAudioUnlocked: (audioUnlocked) => set({ audioUnlocked }),
  setAudioBlocked: (audioBlocked) => set({ audioBlocked }),

  setAudioVolume: (volume) => {
    const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.85;
    const nextPrefs: AudioPrefs = {
      ...get().audioPrefs,
      volume: clamped,
    };
    saveAudioPrefs(nextPrefs);
    set({ audioPrefs: nextPrefs });
  },

  setChimeEnabled: (chimeEnabled) => {
    const nextPrefs: AudioPrefs = {
      ...get().audioPrefs,
      chimeEnabled,
    };
    saveAudioPrefs(nextPrefs);
    set({ audioPrefs: nextPrefs });
  },

  setAudioMode: (mode) => {
    const nextMode: AudioMode = mode === 'FUNNY' ? 'FUNNY' : 'CLASSIC';
    const nextPrefs: AudioPrefs = {
      ...get().audioPrefs,
      mode: nextMode,
    };
    saveAudioPrefs(nextPrefs);
    set({ audioPrefs: nextPrefs });
  },

  dismissJesterNotice: (timestamp) => {
    const roomCode = get().snapshot?.roomCode;
    if (roomCode) {
      saveDismissedJesterNotice(roomCode, timestamp);
    }
    set({ dismissedJesterNoticeAt: timestamp });
  },

  resetSession: () => {
    clearDismissedJesterNotice();
    set({
      snapshot: null,
      killerGrid: null,
      policeResult: null,
      superseded: false,
      sessionExpired: false,
      actionError: null,
      audioBlocked: false,
      dismissedJesterNoticeAt: null,
    });
  },
}));
