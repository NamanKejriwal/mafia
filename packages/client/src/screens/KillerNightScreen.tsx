import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, WifiOff } from 'lucide-react';
import {
  CLIENT_EVENTS,
  type ClientGameSnapshot,
  type KillerSelectPayload,
} from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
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
    submitted: boolean;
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
        submitted: serverMyPick.submitted === true,
      }
    : null);
  const selectedName = mySelection
    ? (players.find((p) => p.id === mySelection.targetId)?.displayName ?? 'target')
    : null;
  const isLocked =
    Boolean(killerGrid?.isLocked) ||
    Boolean(killerGrid?.allConfirmed) ||
    me.hasSubmittedCurrentAction;

  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  // Detect split vote with a living teammate picking a different target
  const splitPartner = (() => {
    if (!killerGrid || fellowKillers.length === 0) return null;
    for (const k of fellowKillers) {
      const pick = killerGrid.selections[k.id];
      if (!pick) continue;
      if (!mySelection || pick.targetId !== mySelection.targetId) {
        const targetName = players.find((p) => p.id === pick.targetId)?.displayName ?? 'target';
        return {
          killerName: k.displayName,
          targetId: pick.targetId,
          targetName,
          submitted: pick.submitted === true,
        };
      }
    }
    return null;
  })();

  const sendSelection = async (targetId: string, submit: boolean) => {
    if (isLocked) return;
    setInlineHint(null);
    const reqSeq = ++pendingSeqRef.current;
    setOptimisticPick({ targetId, submitted: submit });

    const payload: KillerSelectPayload = { targetId, submit };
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

  // 2-step flow: once unanimous lock occurs, immediately go dark to SleepingScreen
  if (isLocked) {
    return <SleepingScreen />;
  }

  const isSplitWithBothPicked = Boolean(splitPartner && mySelection);
  const partnerNames = fellowKillers.map((k) => k.displayName).join(', ');

  return (
    <div className="night-stealth flex h-full flex-col bg-sleep">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={totalActionSec}
        accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
      />
      <div className="flex items-end justify-between gap-2 px-4 pt-3.5 pb-3 sm:px-5">
        <div className="min-w-0 flex-1 pr-2">
          <h2 className="font-display text-[clamp(22px,7vw,30px)] leading-none tracking-[-0.02em] text-[#a39988]">
            Choose a target
          </h2>
          <p className="mt-1 text-[12px] text-[#6b645a]">
            {fellowKillers.length > 0
              ? 'Lock the same target as your teammate.'
              : 'Tap a player, then lock.'}
          </p>
        </div>
      </div>

      {/* 1-tap Split-Vote Sync Banner */}
      {isSplitWithBothPicked && splitPartner && (
        <div className="flex flex-col gap-2 border-b border-[#4d3520] bg-[#140e09] px-5 py-2.5">
          <p className="text-[12px] font-medium text-[#b89764]">
            {secondsLeft <= 8
              ? `${secondsLeft}s left — agree now or nobody dies.`
              : `Split vote · ${splitPartner.killerName} picked ${splitPartner.targetName}`}
          </p>
          <button
            type="button"
            onClick={() => {
              void sendSelection(splitPartner.targetId, true);
            }}
            className="tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-panel border border-[#6e5430] bg-[#1d150c] px-3 py-2 text-center text-[13px] leading-snug font-semibold text-[#c7a875] hover:bg-[#261c10]"
          >
            Agree with {splitPartner.killerName} — {splitPartner.targetName}
          </button>
        </div>
      )}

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
          {eligible.map((p) => {
            const isMine = mySelection?.targetId === p.id;
            const teammatePicks: Array<{
              id: string;
              name: string;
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
                  submitted: sel.submitted === true,
                });
              }
            }

            return (
              <PlayerCard
                key={p.id}
                name={p.displayName}
                selected={isMine}
                tone="vermilion"
                onClick={() => {
                  void sendSelection(p.id, false);
                }}
              >
                {(isMine || teammatePicks.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 pl-8">
                    {isMine && (
                      <span
                        className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                          mySelection?.submitted
                            ? 'border-[#336049] bg-[#122018] text-[#7ea88e]'
                            : 'border-[#7a342e] bg-[#241311] text-[#c98b83]'
                        }`}
                      >
                        You{mySelection?.submitted ? ' · Locked' : ''}
                      </span>
                    )}
                    {teammatePicks.map((tp) => (
                      <span
                        key={tp.id}
                        className={`rounded-[6px] border px-2 py-0.5 text-[11px] font-semibold ${
                          tp.submitted
                            ? 'border-[#336049] bg-[#122018] text-[#7ea88e]'
                            : 'border-[#332e27] bg-[#14120f] text-[#9b9283]'
                        }`}
                      >
                        {tp.name}
                        {tp.submitted ? ' · Locked' : ''}
                      </span>
                    ))}
                  </div>
                )}
              </PlayerCard>
            );
          })}
        </div>
      </div>

      <div className="safe-bottom border-t border-[#221f1b] bg-[#080807] px-4 pt-3 sm:px-5">
        {inlineHint && (
          <p
            role="status"
            className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#b89764]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{inlineHint}</span>
          </p>
        )}

        {mySelection?.submitted ? (
          <button
            type="button"
            disabled
            className="flex min-h-[52px] w-full items-center justify-center rounded-panel border border-[#336049] bg-[#122018] px-3 py-2 text-center text-[14px] leading-snug font-semibold text-[#7ea88e]"
          >
            Locked {selectedName} — waiting for {partnerNames || 'teammate'}
          </button>
        ) : (
          <button
            type="button"
            disabled={!mySelection}
            onClick={() => {
              if (!mySelection) return;
              void sendSelection(mySelection.targetId, true);
            }}
            className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-panel border px-3 py-2 text-center text-[15px] leading-snug font-semibold ${
              mySelection
                ? 'border-[#7a342e] bg-[#241311] text-[#c98b83] hover:bg-[#2d1815]'
                : 'cursor-not-allowed border-[#24201c] bg-[#0c0b0a] text-[#4d4841]'
            }`}
          >
            {selectedName ? `Lock kill — ${selectedName}` : 'Select a player'}
          </button>
        )}

        <div className="mt-2 text-center text-[11px] text-[#6b645a]">
          {offlineKillers.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-[#b89764]">
              <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at 0:00
            </span>
          ) : mySelection?.submitted ? (
            <span>Tap another player to switch.</span>
          ) : fellowKillers.length > 0 ? (
            <span>Teammate: {partnerNames}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
