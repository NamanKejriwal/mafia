import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, Check, WifiOff } from 'lucide-react';
import {
  CLIENT_EVENTS,
  type ClientGameSnapshot,
  type KillerSelectPayload,
} from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

export interface KillerNightScreenProps {
  snapshot: ClientGameSnapshot;
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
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
  const [arrivalFlash, setArrivalFlash] = useState<{ targetId: string; consensus: boolean } | null>(null);
  const pendingSeqRef = useRef(0);
  const badgeElsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const prevBadgesRef = useRef<Map<string, { targetId: string; rect: DOMRect }>>(new Map());
  const flashTimerRef = useRef<number | null>(null);

  // Key resets off round/phase so Host Pause/Resume (which bumps phaseVersion) never resets UI
  useEffect(() => {
    setUnlockedEarly(false);
    setOptimisticPick(null);
    setInlineHint(null);
    setArrivalFlash(null);
    pendingSeqRef.current = 0;
    prevBadgesRef.current.clear();
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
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
  const livingFellowKillers = fellowKillers.filter((p) => p.isAlive);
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

  const isConsensus =
    Boolean(mySelection) &&
    livingFellowKillers.length > 0 &&
    Boolean(killerGrid) &&
    livingFellowKillers.every((k) => killerGrid?.selections[k.id]?.targetId === mySelection?.targetId);

  // Build stable signature of teammate selections for FLIP glide detection
  const teammateSelectionSig = killerGrid
    ? fellowKillerIds
        .map((id) => `${id}:${killerGrid.selections[id]?.targetId ?? ''}:${killerGrid.selections[id]?.submitted ? 1 : 0}`)
        .join('|')
    : '';

  useLayoutEffect(() => {
    const activeGhosts: HTMLElement[] = [];
    const nextPositions = new Map<string, { targetId: string; rect: DOMRect }>();
    const reduce = prefersReducedMotion();
    let switchedTarget: { targetId: string; consensus: boolean } | null = null;

    if (killerGrid && !isLocked && !showGate) {
      for (const [kId, sel] of Object.entries(killerGrid.selections)) {
        if (kId === me.id) continue;
        const badgeEl = badgeElsRef.current.get(kId);
        if (!badgeEl) continue;
        const toRect = badgeEl.getBoundingClientRect();
        const prev = prevBadgesRef.current.get(kId);
        nextPositions.set(kId, { targetId: sel.targetId, rect: toRect });

        if (!reduce && prev && prev.targetId !== sel.targetId) {
          switchedTarget = {
            targetId: sel.targetId,
            consensus: Boolean(mySelection && mySelection.targetId === sel.targetId),
          };
          const ghost = badgeEl.cloneNode(true) as HTMLElement;
          ghost.style.position = 'fixed';
          ghost.style.left = `${prev.rect.left}px`;
          ghost.style.top = `${prev.rect.top}px`;
          ghost.style.width = `${prev.rect.width}px`;
          ghost.style.height = `${prev.rect.height}px`;
          ghost.style.margin = '0';
          ghost.style.zIndex = '999';
          ghost.style.pointerEvents = 'none';
          ghost.style.boxShadow = '0 12px 30px rgba(0, 0, 0, 0.8), 0 0 22px rgba(199, 168, 117, 0.38)';
          document.body.appendChild(ghost);
          activeGhosts.push(ghost);

          badgeEl.style.opacity = '0';
          const dx = toRect.left - prev.rect.left;
          const dy = toRect.top - prev.rect.top;
          const anim = ghost.animate(
            [
              { transform: 'translate(0px, 0px) scale(1)' },
              { transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(1.14)`, offset: 0.45 },
              { transform: `translate(${dx}px, ${dy}px) scale(1)` },
            ],
            { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
          );
          anim.onfinish = () => {
            ghost.remove();
            badgeEl.style.opacity = '1';
          };
        }
      }
    }

    prevBadgesRef.current = nextPositions;

    if (switchedTarget) {
      setArrivalFlash(switchedTarget);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => {
        setArrivalFlash(null);
        flashTimerRef.current = null;
      }, 900);
    }

    return () => {
      for (const g of activeGhosts) g.remove();
    };
  }, [teammateSelectionSig, isLocked, showGate, me.id, killerGrid, mySelection?.targetId]);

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
            Choose a target
          </h2>
        </header>

        {/* Offline Teammate Notice */}
        {offlineKillers.length > 0 && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#3d2d1b] bg-[#120d08] px-3 py-2 text-[12px] text-[#b89764]">
            <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at 0:00
            </span>
          </div>
        )}

        <div
          role="radiogroup"
          aria-label="Choose a target to eliminate"
          className="divide-y divide-[#151310] overflow-hidden rounded-2xl border border-[#1d1a16] bg-[#070706]"
        >
          {eligible.map((p) => {
            const isMine = mySelection?.targetId === p.id;
            const rowConsensus = isMine && isConsensus;
            const isFlashing = arrivalFlash?.targetId === p.id;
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
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={isMine}
                onClick={() => {
                  void sendSelection(p.id, false);
                }}
                className={`tactile-press relative flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                  rowConsensus
                    ? 'bg-gradient-to-r from-[#160d0c] to-[#0f1913]'
                    : isMine
                      ? 'bg-[#160d0c]'
                      : 'hover:bg-[#0d0c0a]'
                } ${
                  isFlashing
                    ? arrivalFlash.consensus
                      ? 'killer-consensus-flash'
                      : 'killer-arrival-flash'
                    : ''
                }`}
              >
                <div className="relative z-[2] flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] font-semibold transition-colors ${
                      rowConsensus
                        ? 'border-[#2e5a43] bg-[#0e1d15] text-[#89ba9c]'
                        : isMine
                          ? 'border-[#7a342e] bg-[#241311] text-[#d69188]'
                          : 'border-[#26231e] bg-[#0e0d0b] text-[#8b8274]'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <span
                    className={`truncate text-[15px] font-medium transition-colors ${
                      rowConsensus
                        ? 'text-[#c7e0d2]'
                        : isMine
                          ? 'text-[#e0bab4]'
                          : 'text-[#a39988]'
                    }`}
                  >
                    {p.displayName}
                  </span>
                </div>

                <div className="relative z-[2] flex shrink-0 items-center gap-2">
                  {teammatePicks.map((tp) => (
                    <span
                      key={tp.id}
                      ref={(el) => {
                        if (el) badgeElsRef.current.set(tp.id, el);
                        else badgeElsRef.current.delete(tp.id);
                      }}
                      className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                        tp.submitted
                          ? 'border-[#2e5a43] bg-[#0e1d15] text-[#89ba9c]'
                          : 'border-[#5a4427] bg-[#17110a] text-[#c7a875]'
                      }`}
                    >
                      {tp.submitted ? (
                        <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
                      ) : (
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#c7a875]" />
                      )}
                      <span>{tp.name}</span>
                    </span>
                  ))}

                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      rowConsensus
                        ? 'border-[#4f9d76] bg-[#4f9d76] text-[#050b07]'
                        : isMine
                          ? 'border-[#b84b40] bg-[#b84b40] text-[#0b0605]'
                          : 'border-[#332e27] bg-transparent'
                    }`}
                  >
                    {isMine && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <footer className="safe-bottom border-t border-[#1d1a16] bg-[#050504] px-4 pt-3 sm:px-5">
        {inlineHint && (
          <p
            role="status"
            className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#b89764]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{inlineHint}</span>
          </p>
        )}

        {/* Slim single-line sync / consensus pill right above Lock kill */}
        {isConsensus && selectedName && !mySelection?.submitted && (
          <div className="mb-2.5 flex min-h-[38px] items-center justify-between gap-2 rounded-xl border border-[#2e5a43] bg-[#0e1d15] px-3 py-1.5 text-[12px] font-medium text-[#89ba9c]">
            <span className="truncate">
              Both on <strong className="font-semibold text-[#c7e0d2]">{selectedName}</strong> — ready to lock
            </span>
          </div>
        )}

        {!isConsensus && isSplitWithBothPicked && splitPartner && !mySelection?.submitted && (
          <div className="mb-2.5 flex min-h-[38px] items-center justify-between gap-2 rounded-xl border border-[#5a4427] bg-[#17110a] py-1.5 pr-1.5 pl-3 text-[12px] font-medium text-[#c7a875]">
            <span className="min-w-0 truncate">
              {secondsLeft <= 8
                ? `${secondsLeft}s left — agree now`
                : `${splitPartner.killerName} picked ${splitPartner.targetName}`}
            </span>
            <button
              type="button"
              onClick={() => {
                void sendSelection(splitPartner.targetId, true);
              }}
              className="tactile-press min-h-[30px] min-w-[60px] shrink-0 cursor-pointer rounded-lg border border-[#735630] bg-[#241b0f] px-2.5 text-[11.5px] font-semibold text-[#e2c591] hover:bg-[#2f2314]"
            >
              Agree
            </button>
          </div>
        )}

        {mySelection?.submitted ? (
          <button
            type="button"
            disabled
            className="flex min-h-[52px] w-full items-center justify-center rounded-xl border border-[#336049] bg-[#122018] px-3 py-2 text-center text-[14px] leading-snug font-semibold text-[#7ea88e]"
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
            className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-center text-[15px] leading-snug font-semibold ${
              isConsensus
                ? 'border-[#2e5a43] bg-[#12241a] text-[#96c9aa] hover:bg-[#183022]'
                : mySelection
                  ? 'border-[#7a342e] bg-[#241311] text-[#c98b83] hover:bg-[#2d1815]'
                  : 'cursor-not-allowed border-[#1e1b17] bg-[#0b0a09] text-[#4d4841]'
            }`}
          >
            {selectedName ? `Lock kill — ${selectedName}` : 'Select a player'}
          </button>
        )}

        {mySelection?.submitted && (
          <p className="mt-2 text-center text-[11px] text-[#6b645a]">
            Tap another player to switch.
          </p>
        )}
      </footer>
    </div>
  );
}
