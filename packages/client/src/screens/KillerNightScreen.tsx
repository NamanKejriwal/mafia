import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, WifiOff } from 'lucide-react';
import {
  CLIENT_EVENTS,
  KILLER_SIGNALS,
  KILLER_SIGNAL_LABELS,
  type ClientGameSnapshot,
  type KillerSelectPayload,
  type KillerSignal,
} from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { PlayerCard } from '../components/PlayerCard.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

export interface KillerNightScreenProps {
  snapshot: ClientGameSnapshot;
}

export function KillerNightScreen({ snapshot }: KillerNightScreenProps) {
  const { me, players, config, roundNumber, phase, wakeBufferEndsAt, phaseEndsAt, isPaused } = snapshot;
  const killerGrid = useGameStore((s) => s.killerGrid);

  const [unlockedEarly, setUnlockedEarly] = useState(false);
  const [optimisticPick, setOptimisticPick] = useState<{
    targetId: string;
    signal: KillerSignal | null;
    submitted: boolean;
  } | null>(null);
  const [inlineHint, setInlineHint] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmedLocally, setConfirmedLocally] = useState(false);
  const pendingSeqRef = useRef(0);

  // Key resets off round/phase so Host Pause/Resume (which bumps phaseVersion) never resets UI
  useEffect(() => {
    setUnlockedEarly(false);
    setOptimisticPick(null);
    setInlineHint(null);
    setConfirming(false);
    setConfirmedLocally(false);
    pendingSeqRef.current = 0;
  }, [roundNumber, phase]);

  // Clear optimistic override only when server confirms lock or echoes the exact matching pick
  useEffect(() => {
    if (!optimisticPick) return;
    if (killerGrid?.isLocked) {
      setOptimisticPick(null);
      return;
    }
    const echoed = killerGrid?.selections[me.id];
    if (
      echoed &&
      echoed.targetId === optimisticPick.targetId &&
      echoed.signal === optimisticPick.signal &&
      (echoed.submitted === true) === optimisticPick.submitted
    ) {
      setOptimisticPick(null);
    }
  }, [killerGrid, me.id, optimisticPick]);

  const handleGateReady = useCallback(() => {
    setUnlockedEarly(true);
  }, []);

  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const wakeRemainingMs = clockSync.computeRemainingMs(wakeBufferEndsAt);
  const showGate = !unlockedEarly && wakeBufferEndsAt !== null && wakeRemainingMs > 0;

  const fellowKillerIds = me.fellowKillerIds ?? [];
  const killerIdSet = new Set<string>([me.id, ...fellowKillerIds]);
  const eligible = players.filter((p) => p.isAlive && !killerIdSet.has(p.id));
  const fellowKillers = players.filter((p) => fellowKillerIds.includes(p.id));
  const offlineKillers = fellowKillers.filter((p) => !p.isConnected);

  const serverMyPick = killerGrid?.selections[me.id] ?? null;
  const mySelection = optimisticPick ?? (serverMyPick
    ? {
        targetId: serverMyPick.targetId,
        signal: serverMyPick.signal,
        submitted: serverMyPick.submitted === true,
      }
    : null);
  const selectedName = mySelection
    ? (players.find((p) => p.id === mySelection.targetId)?.displayName ?? 'target')
    : null;
  const isLocked = Boolean(killerGrid?.isLocked) || me.hasSubmittedCurrentAction;

  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  const sendSelection = async (
    targetId: string,
    signal: KillerSignal | null,
    submit: boolean,
  ) => {
    if (isLocked) return;
    setInlineHint(null);
    const reqSeq = ++pendingSeqRef.current;
    setOptimisticPick({ targetId, signal, submitted: submit });

    // Omit optional signal key when null to satisfy exactOptionalPropertyTypes + Zod
    const payload: KillerSelectPayload =
      signal !== null ? { targetId, signal, submit } : { targetId, submit };

    const res = await emitAck(CLIENT_EVENTS.NIGHT_KILLER_SELECT, payload);
    if (reqSeq !== pendingSeqRef.current) {
      return;
    }
    if (!res.ok) {
      setOptimisticPick(null);
      setInlineHint(formatErrorCode(res.code, res.message));
    }
  };

  if (showGate && !isLocked) {
    return (
      <WakeBufferGate
        roleLabel="Killers"
        wakeBufferEndsAt={wakeBufferEndsAt}
        wakeBufferSec={config.wakeBufferSec}
        isPaused={isPaused}
        onReady={handleGateReady}
      />
    );
  }

  if (isLocked) {
    const lockedId = killerGrid?.lockedTargetId ?? mySelection?.targetId ?? null;
    const lockedName = lockedId
      ? (players.find((p) => p.id === lockedId)?.displayName ?? 'target')
      : 'target';
    const confirmedIds = killerGrid?.confirmedIds ?? [];
    const iHaveConfirmed = confirmedLocally || confirmedIds.includes(me.id);
    const allConfirmed = Boolean(killerGrid?.allConfirmed);
    const livingFellowKillers = fellowKillers.filter((k) => k.isAlive);

    const handleFinalConfirm = async () => {
      if (confirming || iHaveConfirmed) return;
      setInlineHint(null);
      setConfirming(true);
      try {
        const res = await emitAck(CLIENT_EVENTS.NIGHT_KILLER_CONFIRM, {});
        if (!res.ok) {
          setInlineHint(formatErrorCode(res.code, res.message));
          return;
        }
        setConfirmedLocally(true);
      } finally {
        setConfirming(false);
      }
    };

    if (iHaveConfirmed || allConfirmed) return <SleepingScreen />;

    return (
      <div className="flex h-full flex-col bg-sleep">
        <TimeBar
          secondsLeft={secondsLeft}
          totalSeconds={totalActionSec}
          accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
        />
        <div className="ledger-scroll safe-bottom flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-6 pt-12">
          <div>
            <CountdownTimer
              secondsLeft={secondsLeft}
              size="sm"
              urgentThresholdSec={8}
              isPaused={isPaused}
            />
            <h2 className="font-display mt-3 text-[44px] leading-[0.98] tracking-[-0.02em] text-bone">
              Confirm {lockedName}?
            </h2>
            <p className="mt-3 max-w-[280px] text-[14px] leading-relaxed text-stone">
              All Killers must confirm this target.
            </p>

            <div className="mt-6 flex flex-wrap gap-2">
              <span className="rounded-panel border border-[#3a362f] bg-surface px-3 py-1.5 text-[12px] font-semibold text-stone">
                You · Waiting…
              </span>
              {livingFellowKillers.map((k) => {
                const done = confirmedIds.includes(k.id);
                return (
                  <span
                    key={k.id}
                    className={`rounded-panel border px-3 py-1.5 text-[12px] font-semibold ${
                      done
                        ? 'border-sage bg-[#1e3126] text-bone'
                        : 'border-[#3a362f] bg-surface text-stone'
                    }`}
                  >
                    {k.displayName} · {done ? 'Confirmed' : 'Waiting…'}
                  </span>
                );
              })}
            </div>

            {inlineHint && (
              <p
                role="status"
                className="mt-4 flex items-center gap-1.5 text-[12px] font-medium text-ochre"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{inlineHint}</span>
              </p>
            )}
          </div>

          <div className="pt-6">
            <Button
              type="button"
              variant="vermilion"
              loading={confirming}
              onClick={() => void handleFinalConfirm()}
            >
              Confirm target
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-sleep">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={totalActionSec}
        accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
      />

      <div className="flex items-end justify-between border-b border-hairline px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-bone">
            Choose a target
          </h2>
          <p className="mt-1 text-[12px] text-stone">
            {fellowKillers.length > 0
              ? 'All Killers must submit the same target before confirming.'
              : 'Tap a player, then tap Submit to lock your target.'}
          </p>
        </div>
        <CountdownTimer
          secondsLeft={secondsLeft}
          size="md"
          urgentThresholdSec={8}
          isPaused={isPaused}
        />
      </div>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto">
        {eligible.map((p, idx) => {
          const isMine = mySelection?.targetId === p.id;
          const activeChipLabel =
            isMine && mySelection?.signal ? KILLER_SIGNAL_LABELS[mySelection.signal] : null;

          const teammatePicks: Array<{
            id: string;
            name: string;
            chip: string | null;
            submitted: boolean;
          }> = [];
          if (killerGrid) {
            for (const [kId, sel] of Object.entries(killerGrid.selections)) {
              if (kId === me.id || sel.targetId !== p.id) continue;
              const kPlayer = players.find((pl) => pl.id === kId);
              if (!kPlayer) continue;
              teammatePicks.push({
                id: kId,
                name: kPlayer.displayName,
                chip: sel.signal ? KILLER_SIGNAL_LABELS[sel.signal] : null,
                submitted: sel.submitted === true,
              });
            }
          }

          return (
            <PlayerCard
              key={p.id}
              index={idx}
              name={p.displayName}
              selected={isMine}
              tone="vermilion"
              onClick={() => {
                void sendSelection(p.id, isMine ? (mySelection?.signal ?? null) : null, false);
              }}
            >
              {(isMine || teammatePicks.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pl-16">
                  {isMine && (
                    <span
                      className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold text-bone ${
                        mySelection?.submitted ? 'bg-sage' : 'bg-vermilion'
                      }`}
                    >
                      You{activeChipLabel ? ` · ${activeChipLabel}` : ''}
                      {mySelection?.submitted ? ' · Submitted' : ''}
                    </span>
                  )}
                  {teammatePicks.map((tp) => (
                    <span
                      key={tp.id}
                      className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold text-bone ${
                        tp.submitted
                          ? 'border-sage bg-[#1e3126]'
                          : 'border-[#3a362f] bg-hover'
                      }`}
                    >
                      {tp.name}
                      {tp.chip ? ` · ${tp.chip}` : ''}
                      {tp.submitted ? ' · Submitted' : ''}
                    </span>
                  ))}
                </div>
              )}
            </PlayerCard>
          );
        })}
      </div>

      {/* Silent 1-Tap Signal Chips */}
      <div className="safe-bottom border-t border-hairline bg-[#161513] px-5 pt-3.5">
        <p className="mb-2 text-[12px] text-stone">Silent signals</p>
        <div className="grid grid-cols-2 gap-2">
          {KILLER_SIGNALS.map((sig) => {
            const active = mySelection?.signal === sig && Boolean(mySelection);
            return (
              <button
                key={sig}
                type="button"
                disabled={!mySelection}
                aria-pressed={active}
                onClick={() => {
                  if (!mySelection) return;
                  void sendSelection(
                    mySelection.targetId,
                    active ? null : sig,
                    mySelection.submitted === true,
                  );
                }}
                className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border text-[13px] font-medium ${
                  active
                    ? 'border-bone bg-bone text-canvas'
                    : 'border-edge bg-transparent text-[#d8d2c8] hover:bg-hover'
                } ${!mySelection ? 'cursor-not-allowed opacity-40' : ''}`}
              >
                {KILLER_SIGNAL_LABELS[sig]}
              </button>
            );
          })}
        </div>

        {inlineHint && (
          <p
            role="status"
            className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-ochre"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{inlineHint}</span>
          </p>
        )}

        <div className="mt-3">
          {mySelection?.submitted ? (
            <Button type="button" variant="sage" disabled>
              Submitted for {selectedName} — waiting for teammate
            </Button>
          ) : (
            <Button
              type="button"
              variant="vermilion"
              disabled={!mySelection}
              onClick={() => {
                if (!mySelection) return;
                void sendSelection(mySelection.targetId, mySelection.signal, true);
              }}
            >
              {selectedName ? `Submit kill — ${selectedName}` : 'Select a player first'}
            </Button>
          )}
        </div>

        <div className="mt-2.5 text-[12px] text-dim">
          {offlineKillers.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-ochre">
              <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at
              0:00
            </span>
          ) : mySelection?.submitted ? (
            <span>You can change your target until the group agrees.</span>
          ) : fellowKillers.length > 0 ? (
            <span>
              Teammates: {fellowKillers.map((k) => k.displayName).join(', ')}.
            </span>
          ) : (
            <span>Zero taps at 0:00 means nobody is eliminated.</span>
          )}
        </div>
      </div>
    </div>
  );
}
