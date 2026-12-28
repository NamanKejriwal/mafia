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
  } | null>(null);
  const [inlineHint, setInlineHint] = useState<string | null>(null);
  const pendingSeqRef = useRef(0);

  // Key resets off round/phase so Host Pause/Resume (which bumps phaseVersion) never resets UI
  useEffect(() => {
    setUnlockedEarly(false);
    setOptimisticPick(null);
    setInlineHint(null);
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
      echoed.signal === optimisticPick.signal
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
  const mySelection = optimisticPick ?? serverMyPick;
  const isLocked = Boolean(killerGrid?.isLocked) || me.hasSubmittedCurrentAction;

  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  const sendSelection = async (targetId: string, signal: KillerSignal | null) => {
    if (isLocked) return;
    setInlineHint(null);
    const reqSeq = ++pendingSeqRef.current;
    setOptimisticPick({ targetId, signal });

    // Omit optional signal key when null to satisfy exactOptionalPropertyTypes + Zod
    const payload: KillerSelectPayload =
      signal !== null ? { targetId, signal } : { targetId };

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

    return (
      <div className="flex h-full flex-col bg-[#090909]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="vermilion" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <h2 className="font-display mt-3 text-[44px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Locked on {lockedName}.
          </h2>
          <p className="mt-3 max-w-[260px] text-[14px] leading-relaxed text-[#a19b91]">
            Target locked — close your eyes and wait for audio.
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
              ? 'Match picks to lock early. Ties kill nobody.'
              : 'Tap a player to lock immediately.'}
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

          const teammatePicks: Array<{ id: string; name: string; chip: string | null }> = [];
          if (killerGrid) {
            for (const [kId, sel] of Object.entries(killerGrid.selections)) {
              if (kId === me.id || sel.targetId !== p.id) continue;
              const kPlayer = players.find((pl) => pl.id === kId);
              if (!kPlayer) continue;
              teammatePicks.push({
                id: kId,
                name: kPlayer.displayName,
                chip: sel.signal ? KILLER_SIGNAL_LABELS[sel.signal] : null,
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
                void sendSelection(p.id, isMine ? (mySelection?.signal ?? null) : null);
              }}
            >
              {(isMine || teammatePicks.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pl-16">
                  {isMine && (
                    <span className="rounded-[6px] bg-[#d43b2c] px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4]">
                      You{activeChipLabel ? ` · ${activeChipLabel}` : ''}
                    </span>
                  )}
                  {teammatePicks.map((tp) => (
                    <span
                      key={tp.id}
                      className="rounded-[6px] border border-[#3a362f] bg-[#22201d] px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4]"
                    >
                      {tp.name}
                      {tp.chip ? ` · ${tp.chip}` : ''}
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
                  void sendSelection(mySelection.targetId, active ? null : sig);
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

        <div className="mt-3 text-[12px] text-[#6e6a62]">
          {offlineKillers.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[#c89b3c]">
              <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at
              0:00
            </span>
          ) : fellowKillers.length > 0 ? (
            <span>
              With: {fellowKillers.map((k) => k.displayName).join(', ')}. Match picks to lock early.
            </span>
          ) : (
            <span>Zero taps at 0:00 means nobody is eliminated.</span>
          )}
        </div>
      </div>
    </div>
  );
}
