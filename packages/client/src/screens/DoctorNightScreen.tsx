import { useCallback, useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { PlayerCard } from '../components/PlayerCard.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DoctorNightScreenProps {
  snapshot: ClientGameSnapshot;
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
      <div className="flex items-end justify-between gap-2 px-4 pt-3.5 pb-3 sm:px-5">
        <div className="min-w-0 flex-1 pr-2">
          <h2 className="font-display text-[clamp(22px,7vw,30px)] leading-none tracking-[-0.02em] text-[#a39988]">
            Who will you save?
          </h2>
          <p className="mt-1 text-[12px] text-[#6b645a]">
            You can save yourself or the same player again.
          </p>
        </div>
      </div>

      <div className="ledger-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        <section className="flex shrink-0 justify-center border-b border-[#221f1b] px-4 pb-4 pt-2">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            phaseLabel={`Night ${roundNumber}`}
            isPaused={isPaused}
            urgentThresholdSec={8}
            stealth
          />
        </section>
        <div className="divide-y divide-[#1a1714] border-b border-[#1a1714] opacity-90">
          {living.map((p) => (
            <PlayerCard
              key={p.id}
              name={p.displayName}
              subtitle={p.id === me.id ? 'You' : undefined}
              selected={selectedId === p.id}
              tone="sage"
              onClick={() => {
                setSelectedId(p.id);
                setError(null);
              }}
            />
          ))}
        </div>
      </div>

      <div className="safe-bottom border-t border-[#221f1b] bg-[#080807] px-4 pt-3 sm:px-5">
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
          className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-panel border px-3 py-2 text-center text-[15px] leading-snug font-semibold ${
            selectedId
              ? 'border-[#336049] bg-[#122018] text-[#8ab89b] hover:bg-[#182b20]'
              : 'cursor-not-allowed border-[#24201c] bg-[#0c0b0a] text-[#4d4841]'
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
      </div>
    </div>
  );
}
