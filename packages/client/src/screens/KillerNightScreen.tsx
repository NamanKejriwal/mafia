import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, WifiOff } from 'lucide-react';
import {
  CLIENT_EVENTS,
  KILLER_POST_CONFIRM_MS,
  KILLER_SIGNALS,
  KILLER_SIGNAL_LABELS,
  type ClientGameSnapshot,
  type KillerSelectPayload,
  type KillerSignal,
} from '@mafia/shared';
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
        roleLabel="Killers,"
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
    const totalLivingKillers = 1 + livingFellowKillers.length;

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

    if (!allConfirmed) {
      return (
        <div className="flex h-full flex-col bg-[#111110]">
          <TimeBar
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
          />
          <div className="safe-bottom flex flex-1 flex-col justify-between px-6 pt-12">
            <div>
              <CountdownTimer
                secondsLeft={secondsLeft}
                size="sm"
                urgentThresholdSec={8}
                isPaused={isPaused}
              />
              <h2 className="font-display mt-3 text-[44px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
                Confirm {lockedName}?
              </h2>
              <p className="mt-3 max-w-[280px] text-[14px] leading-relaxed text-[#a19b91]">
                All Killers must tap Yes to finalize the target.
              </p>

              <div className="mt-6 flex flex-wrap gap-2">
                <span
                  className={`rounded-[8px] border px-3 py-1.5 text-[12px] font-semibold ${
                    iHaveConfirmed
                      ? 'border-[#3b8c5e] bg-[#1e3126] text-[#f2ede4]'
                      : 'border-[#3a362f] bg-[#1a1917] text-[#a19b91]'
                  }`}
                >
                  You · {iHaveConfirmed ? 'Confirmed' : 'Waiting…'}
                </span>
                {livingFellowKillers.map((k) => {
                  const done = confirmedIds.includes(k.id);
                  return (
                    <span
                      key={k.id}
                      className={`rounded-[8px] border px-3 py-1.5 text-[12px] font-semibold ${
                        done
                          ? 'border-[#3b8c5e] bg-[#1e3126] text-[#f2ede4]'
                          : 'border-[#3a362f] bg-[#1a1917] text-[#a19b91]'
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
                  className="mt-4 flex items-center gap-1.5 text-[12px] font-medium text-[#c89b3c]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{inlineHint}</span>
                </p>
              )}
            </div>

            <div className="pt-6">
              {iHaveConfirmed ? (
                <Button type="button" variant="sage" disabled>
                  Confirmed — waiting for teammate ({confirmedIds.length}/{totalLivingKillers})
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="vermilion"
                  loading={confirming}
                  onClick={() => {
                    void handleFinalConfirm();
                  }}
                >
                  Yes, confirm kill
                </Button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex h-full flex-col bg-[#090909]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={wakeBufferEndsAt === null ? KILLER_POST_CONFIRM_MS / 1000 : totalActionSec} accent="vermilion" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <h2 className="font-display mt-3 text-[44px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Locked on {lockedName}.
          </h2>
          <p className="mt-3 max-w-[260px] text-[14px] leading-relaxed text-[#a19b91]">
            Kill confirmed — put your phone down and close your eyes.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={totalActionSec}
        accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
      />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Pick a target
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            {fellowKillers.length > 0
              ? 'Tap a player to vote, then click Submit. Locks once all Killers submit the same target.'
              : 'Tap a player, then click Submit to lock your target.'}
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
                      className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4] ${
                        mySelection?.submitted ? 'bg-[#3b8c5e]' : 'bg-[#d43b2c]'
                      }`}
                    >
                      You{activeChipLabel ? ` · ${activeChipLabel}` : ''}
                      {mySelection?.submitted ? ' · Submitted' : ''}
                    </span>
                  )}
                  {teammatePicks.map((tp) => (
                    <span
                      key={tp.id}
                      className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4] ${
                        tp.submitted
                          ? 'border-[#3b8c5e] bg-[#1e3126]'
                          : 'border-[#3a362f] bg-[#22201d]'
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
      <div className="safe-bottom border-t border-[#282622] bg-[#161513] px-5 pt-3.5">
        <p className="mb-2 text-[12px] text-[#a19b91]">Quick signal (silent)</p>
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
                className={`tactile-press min-h-[48px] cursor-pointer rounded-[10px] border text-[13px] font-medium ${
                  active
                    ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                    : 'border-[#33302b] bg-transparent text-[#d8d2c8] hover:bg-[#22201d]'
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
            className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#c89b3c]"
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

        <div className="mt-2.5 text-[12px] text-[#6e6a62]">
          {offlineKillers.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[#c89b3c]">
              <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at
              0:00
            </span>
          ) : mySelection?.submitted ? (
            <span>Tap another player to change your vote.</span>
          ) : fellowKillers.length > 0 ? (
            <span>
              With: {fellowKillers.map((k) => k.displayName).join(', ')}. Both must submit to lock.
            </span>
          ) : (
            <span>Zero taps at 0:00 means nobody is eliminated.</span>
          )}
        </div>
      </div>
    </div>
  );
}
