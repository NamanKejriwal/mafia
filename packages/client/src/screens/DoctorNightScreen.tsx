import { useCallback, useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { CLIENT_EVENTS, DOCTOR_POST_CONFIRM_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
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
  const [confirmedName, setConfirmedName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockedEarly(false);
    setSelectedId(null);
    setConfirmedName(null);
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
      const targetName = chosenPlayer?.displayName ?? 'player';
      const res = await emitAck(CLIENT_EVENTS.NIGHT_DOCTOR_CONFIRM, { targetId: selectedId });
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
        return;
      }
      setConfirmedName(targetName);
    } finally {
      setSubmitting(false);
    }
  };

  if (showGate && !me.hasSubmittedCurrentAction) {
    return (
      <WakeBufferGate
        roleLabel="Doctor,"
        wakeBufferEndsAt={wakeBufferEndsAt}
        wakeBufferSec={config.wakeBufferSec}
        isPaused={isPaused}
        onReady={handleGateReady}
      />
    );
  }

  if (me.hasSubmittedCurrentAction || confirmedName !== null) {
    const postConfirmSec = DOCTOR_POST_CONFIRM_MS / 1000;
    return (
      <div className="flex h-full flex-col bg-[#090909]">
        <TimeBar
          secondsLeft={secondsLeft}
          totalSeconds={secondsLeft <= postConfirmSec ? postConfirmSec : totalActionSec}
          accent="sage"
        />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <h2 className="font-display mt-3 text-[44px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            {confirmedName ? `Protecting ${confirmedName}.` : 'Save locked.'}
          </h2>
          <p className="mt-3 max-w-[260px] text-[14px] leading-relaxed text-[#a19b91]">
            Save confirmed — put your phone down and close your eyes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="sage" />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who will you save?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            You can save yourself or repeat a player.
          </p>
        </div>
        <CountdownTimer
          secondsLeft={secondsLeft}
          size="md"
          urgentThresholdSec={8}
          isPaused={isPaused}
        />
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {living.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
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

      <div className="safe-bottom border-t border-[#282622] bg-[#111110] px-5 pt-3">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <Button
          variant="sage"
          disabled={!selectedId}
          loading={submitting}
          onClick={() => {
            void handleConfirmSave();
          }}
        >
          {chosenPlayer ? `Protect ${chosenPlayer.displayName}` : 'Select a player'}
        </Button>
      </div>
    </div>
  );
}
