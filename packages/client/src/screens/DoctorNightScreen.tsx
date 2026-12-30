import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DoctorNightScreenProps {
  snapshot: ClientGameSnapshot;
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

export function DoctorNightScreen({ snapshot }: DoctorNightScreenProps) {
  const { me, players, config, roundNumber, phase, wakeBufferEndsAt, phaseEndsAt, isPaused } = snapshot;

  const [unlockedEarly, setUnlockedEarly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmedLocally, setConfirmedLocally] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockedEarly(false);
    setSelectedId(null);
    setConfirmedLocally(false);
    setError(null);
  }, [roundNumber, phase]);

  const handleGateReady = useCallback(() => {
    setUnlockedEarly(true);
  }, []);

  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const wakeRemainingMs = clockSync.computeRemainingMs(wakeBufferEndsAt);
  const showGate = !unlockedEarly && wakeBufferEndsAt !== null && wakeRemainingMs > 0;

  const living = players.filter((p) => p.isAlive);
  const chosenPlayer = living.find((p) => p.id === selectedId);
  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  const handleConfirmSave = async () => {
    if (!selectedId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: selectedId });
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
        return;
      }
      setConfirmedLocally(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (showGate && !me.hasSubmittedCurrentAction) {
    return (
      <WakeBufferGate
        roleLabel="Doctor"
        wakeBufferEndsAt={wakeBufferEndsAt}
        wakeBufferSec={config.wakeBufferSec}
        isPaused={isPaused}
        onReady={handleGateReady}
      />
    );
  }

  if (me.hasSubmittedCurrentAction || confirmedLocally) {
    return <SleepingScreen />;
  }

  return (
    <div className="night-stealth flex h-full flex-col bg-sleep">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="sage" />

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <header className="flex flex-col items-center pt-3 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            phaseLabel={`Night ${roundNumber}`}
            isPaused={isPaused}
            urgentThresholdSec={8}
            stealth
          />
          <h2 className="mt-2 font-display text-[clamp(24px,7vw,30px)] leading-none tracking-[-0.02em] text-[#b5ac9c]">
            Who will you save?
          </h2>
        </header>

        <div
          role="radiogroup"
          aria-label="Choose a player to save"
          className="divide-y divide-[#151310] overflow-hidden rounded-2xl border border-[#1d1a16] bg-[#070706]"
        >
          {living.map((p) => {
            const isSelected = selectedId === p.id;
            const isSelf = p.id === me.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setSelectedId(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-[#0c1711]' : 'hover:bg-[#0d0c0a]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] font-semibold ${
                      isSelected
                        ? 'border-[#336049] bg-[#12261b] text-[#8ec4a3]'
                        : 'border-[#26231e] bg-[#0e0d0b] text-[#8b8274]'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`truncate text-[15px] font-medium ${
                        isSelected ? 'text-[#c4dfd0]' : 'text-[#a39988]'
                      }`}
                    >
                      {p.displayName}
                    </span>
                    {isSelf && (
                      <span className="shrink-0 rounded-md border border-[#26231e] bg-[#11100d] px-1.5 py-0.5 text-[10px] font-medium text-[#7f776a]">
                        You
                      </span>
                    )}
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-[#4f9d76] bg-[#4f9d76] text-[#040906]'
                      : 'border-[#332e27] bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <footer className="safe-bottom border-t border-[#1d1a16] bg-[#050504] px-4 pt-3 sm:px-5">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#c98b83]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <button
          type="button"
          disabled={!selectedId || submitting}
          onClick={() => {
            void handleConfirmSave();
          }}
          className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-center text-[15px] leading-snug font-semibold ${
            selectedId
              ? 'border-[#336049] bg-[#122018] text-[#8ab89b] hover:bg-[#182b20]'
              : 'cursor-not-allowed border-[#1e1b17] bg-[#0b0a09] text-[#4d4841]'
          } disabled:opacity-60`}
        >
          {submitting
            ? 'Saving…'
            : chosenPlayer
              ? chosenPlayer.id === me.id
                ? 'Save yourself'
                : `Save ${chosenPlayer.displayName}`
              : 'Select a player'}
        </button>
      </footer>
    </div>
  );
}
