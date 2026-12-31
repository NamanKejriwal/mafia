import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { getNextRovingIndex } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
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
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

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
      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <header className="flex flex-col items-center pt-4 pb-6 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            phaseLabel={`Night ${roundNumber}`}
            urgentLabel="Final seconds"
            isPaused={isPaused}
            urgentThresholdSec={8}
            stealth
          />
          <h1 className="mt-4 font-display text-balance text-[clamp(24px,7vw,30px)] leading-tight font-semibold text-night-ink">
            Who will you save?
          </h1>
        </header>

        <div
          role="radiogroup"
          aria-label="Choose a player to save"
          className="divide-y divide-night-border overflow-hidden rounded-[16px] border border-night-border bg-night-surface"
        >
          {living.map((p, idx) => {
            const isSelected = selectedId === p.id;
            const hasSelection = living.some((el) => el.id === selectedId);
            const isSelf = p.id === me.id;
            return (
              <button
                key={p.id}
                ref={(el) => {
                  radioRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected || (!hasSelection && idx === 0) ? 0 : -1}
                onKeyDown={(e) => {
                  const nextIdx = getNextRovingIndex(idx, living.length, e.key, 'vertical');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTarget = living[nextIdx];
                  if (nextTarget) {
                    radioRefs.current[nextIdx]?.focus();
                    setSelectedId(nextTarget.id);
                    setError(null);
                  }
                }}
                onClick={() => {
                  setSelectedId(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                  isSelected ? 'bg-success-surface' : 'hover:bg-night-hover'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                    {isSelected && (
                      <span
                        key={p.id}
                        aria-hidden="true"
                        className="doc-ring-once pointer-events-none absolute inset-0 rounded-full border border-success-ink"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={`relative flex h-9 w-9 items-center justify-center rounded-full border text-[13px] font-semibold ${
                        isSelected
                          ? 'border-success-border bg-sleep text-success-ink'
                          : 'border-night-border bg-sleep text-night-muted'
                      }`}
                    >
                      {getInitial(p.displayName)}
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <span
                      className={`break-words text-[15px] leading-snug font-medium ${
                        isSelected ? 'text-success-ink' : 'text-night-ink'
                      }`}
                    >
                      {p.displayName}
                    </span>
                    {isSelf && (
                      <span className="ml-2 text-[12px] text-night-muted">(you)</span>
                    )}
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-sage bg-sage text-sleep'
                      : 'border-night-disabled bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="check-spring h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <footer className="safe-bottom shrink-0 border-t border-night-border bg-night-surface px-4 pt-3">
        {error && (
          <p
            role="alert"
            className="animate-shake-x mb-2 flex items-start gap-1.5 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        {chosenPlayer && (
          <p className="mb-2 break-words text-center text-[13px] text-night-ink">
            Protecting:{' '}
            <span className="font-semibold text-success-ink">
              {chosenPlayer.id === me.id ? 'yourself' : chosenPlayer.displayName}
            </span>{' '}
            <span className="text-night-muted">— final once confirmed</span>
          </p>
        )}
        <Button
          variant={chosenPlayer ? 'stealth-sage' : 'stealth'}
          disabled={!selectedId}
          loading={submitting}
          onClick={() => {
            void handleConfirmSave();
          }}
        >
          {chosenPlayer
            ? chosenPlayer.id === me.id
              ? 'Save yourself'
              : 'Save player'
            : 'Select a player'}
        </Button>
      </footer>
    </div>
  );
}
