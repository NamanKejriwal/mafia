import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Check } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { PlayerCard } from '../components/PlayerCard.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

export interface PoliceNightScreenProps {
  snapshot: ClientGameSnapshot;
}

export function PoliceNightScreen({ snapshot }: PoliceNightScreenProps) {
  const { me, players, config, roundNumber, phase, wakeBufferEndsAt, phaseEndsAt, isPaused } = snapshot;
  const policeResult = useGameStore((s) => s.policeResult);

  const [unlockedEarly, setUnlockedEarly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockedEarly(false);
    setSelectedId(null);
    setError(null);
  }, [roundNumber, phase]);

  const handleGateReady = useCallback(() => {
    setUnlockedEarly(true);
  }, []);

  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const wakeRemainingMs = clockSync.computeRemainingMs(wakeBufferEndsAt);
  const showGate = !unlockedEarly && wakeBufferEndsAt !== null && wakeRemainingMs > 0;

  const eligible = players.filter((p) => p.isAlive && p.id !== me.id);
  const chosenPlayer = eligible.find((p) => p.id === selectedId);
  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  const handleInvestigate = async () => {
    if (!selectedId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      // Strictly silent — zero sound or vibration on player phones (SRS-CON-008)
      const res = await emitAck(CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: selectedId });
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (showGate && !me.hasSubmittedCurrentAction && !policeResult) {
    return (
      <WakeBufferGate
        roleLabel="Police,"
        wakeBufferEndsAt={wakeBufferEndsAt}
        wakeBufferSec={config.wakeBufferSec}
        isPaused={isPaused}
        onReady={handleGateReady}
      />
    );
  }

  if (policeResult) {
    return (
      <div className="flex h-full flex-col bg-[#111110]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />

        <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3.5">
          <span className="text-[13px] font-medium text-[#a19b91]">
            Stays visible until turn ends
          </span>
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
        </div>

        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="w-full max-w-[300px] border-y border-[#33302b] py-10">
            <h2 className="font-display text-[52px] leading-none tracking-[-0.02em] text-[#f2ede4]">
              {policeResult.targetName}
            </h2>

            <div
              className={`animate-stamp-settle mx-auto mt-6 inline-flex items-center gap-2 rounded-[8px] border-2 px-5 py-2 text-[15px] font-bold tracking-[0.12em] uppercase ${
                policeResult.isKiller
                  ? 'border-[#d43b2c] bg-[#d43b2c]/12 text-[#ef8d82]'
                  : 'border-[#3b8c5e] bg-[#3b8c5e]/12 text-[#7dd3a2]'
              }`}
            >
              {policeResult.isKiller ? (
                <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              )}
              <span>{policeResult.isKiller ? 'Killer' : 'Not a killer'}</span>
            </div>

            <p className="mt-5 text-[14px] text-[#a19b91]">
              {policeResult.isKiller
                ? `${policeResult.targetName} belongs to the Mafia team.`
                : `${policeResult.targetName} is not a Killer.`}
            </p>
          </div>

          <p className="mt-6 text-[13px] text-[#6e6a62]">
            Close your eyes when ready. Result stays visible here.
          </p>
        </div>
      </div>
    );
  }

  if (me.hasSubmittedCurrentAction) {
    return (
      <div className="flex h-full flex-col bg-[#111110]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <h2 className="font-display mt-3 text-[40px] leading-none text-[#f2ede4]">
            Checking result...
          </h2>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who do you suspect?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">Private result appears right away.</p>
        </div>
        <CountdownTimer
          secondsLeft={secondsLeft}
          size="md"
          urgentThresholdSec={8}
          isPaused={isPaused}
        />
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {eligible.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
            name={p.displayName}
            selected={selectedId === p.id}
            tone="ochre"
            onClick={() => {
              setSelectedId(p.id);
              setError(null);
            }}
          />
        ))}
        <p className="px-5 py-4 text-[12px] text-[#6e6a62]">You cannot investigate yourself.</p>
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
          variant="ochre"
          disabled={!selectedId}
          loading={submitting}
          onClick={() => {
            void handleInvestigate();
          }}
        >
          {chosenPlayer ? `Investigate ${chosenPlayer.displayName}` : 'Select a player'}
        </Button>
      </div>
    </div>
  );
}
