import { create } from 'zustand';
import type { ClientGameSnapshot, KillerGridDTO, PoliceResultDTO } from '@mafia/shared';
import {
  loadAudioPrefs,
  saveAudioPrefs,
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
  setSnapshot(snapshot: ClientGameSnapshot | null): void;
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

  setSnapshot: (snapshot) => {
    const prev = get();
    const nextKillerGrid = canHoldKillerGrid(snapshot, prev.killerGrid)
      ? prev.killerGrid
      : null;
    const nextPoliceResult = canHoldPoliceResult(snapshot, prev.policeResult)
      ? prev.policeResult
      : null;
    set({
      snapshot,
      killerGrid: nextKillerGrid,
      policeResult: nextPoliceResult,
      sessionExpired: false,
    });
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

  resetSession: () =>
    set({
      snapshot: null,
      killerGrid: null,
      policeResult: null,
      superseded: false,
      sessionExpired: false,
      actionError: null,
      audioBlocked: false,
    }),
}));
