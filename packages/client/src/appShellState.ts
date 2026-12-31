import type { ClientGameSnapshot, KillerGridDTO } from '@mafia/shared';
import type { getElimination } from './screens/spectator.js';

export function isNightPhase(phase: ClientGameSnapshot['phase']): boolean {
  return (
    phase === 'NIGHT_START' ||
    phase === 'NIGHT_SLEEP' ||
    phase === 'KILLER_PHASE' ||
    phase === 'DOCTOR_PHASE' ||
    phase === 'POLICE_PHASE' ||
    phase === 'NIGHT_RESOLUTION'
  );
}

export function isActiveMatchPhase(phase: ClientGameSnapshot['phase']): boolean {
  return phase !== 'LOBBY' && phase !== 'GAME_OVER';
}

export interface AppShellStateInput {
  snapshot: ClientGameSnapshot | null;
  killerGrid: KillerGridDTO | null;
  elimination: ReturnType<typeof getElimination>;
  superseded: boolean;
  sessionExpired: boolean;
  hostMenuOpen: boolean;
  audioBlocked: boolean;
  actionError: string | null;
}

export interface AppShellState {
  isHost: boolean;
  isOnSleepingScreen: boolean;
  showPausedOverlay: boolean;
  privatePhase: boolean;
  hidePrivatePhase: boolean;
  showAudioRecoveryBanner: boolean;
  showActionErrorBanner: boolean;
  showPausedActionError: boolean;
  showConnectionBadge: boolean;
}

export function deriveAppShellState({
  snapshot,
  killerGrid,
  elimination,
  superseded,
  sessionExpired,
  hostMenuOpen,
  audioBlocked,
  actionError,
}: AppShellStateInput): AppShellState {
  const isHost = snapshot?.me.isHost === true;
  const isOnSleepingScreen =
    snapshot !== null &&
    !elimination &&
    (snapshot.phase === 'NIGHT_START' ||
      snapshot.phase === 'NIGHT_SLEEP' ||
      snapshot.phase === 'NIGHT_RESOLUTION' ||
      (snapshot.phase === 'KILLER_PHASE' &&
        (!(snapshot.me.isAlive && snapshot.me.role === 'KILLER') ||
          Boolean(killerGrid?.isLocked) ||
          snapshot.me.hasSubmittedCurrentAction ||
          Boolean(killerGrid?.allConfirmed))) ||
      (snapshot.phase === 'DOCTOR_PHASE' &&
        (!(snapshot.me.isAlive && snapshot.me.role === 'DOCTOR') ||
          snapshot.me.hasSubmittedCurrentAction)) ||
      (snapshot.phase === 'POLICE_PHASE' &&
        !(snapshot.me.isAlive && snapshot.me.role === 'POLICE')));

  const showPausedOverlay =
    snapshot !== null &&
    snapshot.isPaused &&
    isActiveMatchPhase(snapshot.phase) &&
    !superseded &&
    !sessionExpired;

  const privatePhase =
    snapshot !== null && (isNightPhase(snapshot.phase) || snapshot.phase === 'ROLE_REVEAL');
  const hidePrivatePhase = showPausedOverlay && privatePhase;

  const showAudioRecoveryBanner =
    isHost &&
    audioBlocked &&
    snapshot !== null &&
    isActiveMatchPhase(snapshot.phase) &&
    !showPausedOverlay &&
    !superseded &&
    !sessionExpired &&
    !hostMenuOpen;

  const showActionErrorBanner =
    actionError !== null &&
    snapshot !== null &&
    snapshot.phase !== 'LOBBY' &&
    !isOnSleepingScreen &&
    !showPausedOverlay &&
    !superseded &&
    !sessionExpired &&
    !hostMenuOpen;

  const showPausedActionError = showPausedOverlay && actionError !== null;

  const showConnectionBadge =
    !isOnSleepingScreen &&
    !(Boolean(elimination) && snapshot !== null && isNightPhase(snapshot.phase)) &&
    !superseded &&
    !sessionExpired;

  return {
    isHost,
    isOnSleepingScreen,
    showPausedOverlay,
    privatePhase,
    hidePrivatePhase,
    showAudioRecoveryBanner,
    showActionErrorBanner,
    showPausedActionError,
    showConnectionBadge,
  };
}

export interface NightMaskInput {
  isActiveNightActor: boolean;
  documentHidden: boolean;
  windowBlurred: boolean;
}

export function shouldMaskNightScreen({
  isActiveNightActor,
  documentHidden,
  windowBlurred,
}: NightMaskInput): boolean {
  return isActiveNightActor && (documentHidden || windowBlurred);
}
