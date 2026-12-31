import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, Check, EyeOff, WifiOff } from 'lucide-react';
import {
  CLIENT_EVENTS,
  type ClientGameSnapshot,
  type KillerSelectPayload,
} from '@mafia/shared';
import { SleepingScreen } from './SleepingScreen.js';
import { getNextRovingIndex } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { prefersReducedMotion } from '../components/motion.js';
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
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const badgeElsRef = useRef<Map<string, HTMLSpanElement>>(new Map());
  const prevBadgesRef = useRef<Map<string, { targetId: string; rect: DOMRect }>>(new Map());

  // Key resets off round/phase so Host Pause/Resume never resets UI
  useEffect(() => {
    setUnlockedEarly(false);
    setOptimisticPick(null);
    setInlineHint(null);
    pendingSeqRef.current = 0;
    prevBadgesRef.current.clear();
  }, [roundNumber, phase]);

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
  const mySelection =
    optimisticPick ??
    (serverMyPick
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

  // Interruptible direct-element FLIP transform (no document.body clones, <=280ms)
  const teammateSelectionSig = killerGrid
    ? fellowKillerIds
        .map(
          (id) =>
            `${id}:${killerGrid.selections[id]?.targetId ?? ''}:${killerGrid.selections[id]?.submitted ? 1 : 0}`,
        )
        .join('|')
    : '';

  useLayoutEffect(() => {
    const nextPositions = new Map<string, { targetId: string; rect: DOMRect }>();
    const reduce = prefersReducedMotion();

    if (killerGrid && !isLocked && !showGate) {
      for (const [kId, sel] of Object.entries(killerGrid.selections)) {
        if (kId === me.id) continue;
        const badgeEl = badgeElsRef.current.get(kId);
        if (!badgeEl) continue;
        const toRect = badgeEl.getBoundingClientRect();
        const prev = prevBadgesRef.current.get(kId);
        nextPositions.set(kId, { targetId: sel.targetId, rect: toRect });

        if (!reduce && prev && prev.targetId !== sel.targetId && typeof badgeEl.animate === 'function') {
          const dx = prev.rect.left - toRect.left;
          const dy = prev.rect.top - toRect.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            badgeEl.getAnimations?.().forEach((a) => a.cancel());
            badgeEl.animate(
              [
                { transform: `translate(${dx}px, ${dy}px) scale(1.06)` },
                { transform: 'translate(0px, 0px) scale(1)' },
              ],
              { duration: 280, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
            );
          }
        }
      }
    }

    prevBadgesRef.current = nextPositions;
  }, [teammateSelectionSig, isLocked, showGate, me.id, killerGrid]);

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
      {/* Clear private-channel context bar distinguishing Mafia night coordination */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-night-border px-4 py-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.06em] text-danger-ink uppercase">
          <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Mafia private
        </span>
        {partnerNames && (
          <span className="min-w-0 truncate text-[12px] text-night-muted">
            With {partnerNames}
          </span>
        )}
      </header>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="flex flex-col items-center pt-4 pb-6 text-center">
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
            Choose a target
          </h1>
        </div>

        {/* Offline Teammate Notice */}
        {offlineKillers.length > 0 && (
          <div className="mb-4 flex items-start gap-2 rounded-panel border border-ochre-border bg-ochre-surface px-3 py-2 text-[12px] leading-snug text-ochre">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">
              {offlineKillers.map((k) => k.displayName).join(', ')} offline — max taps decide at 0:00.
            </span>
          </div>
        )}

        <div
          role="radiogroup"
          aria-label="Choose a target to eliminate"
          className="divide-y divide-night-border overflow-hidden rounded-[16px] border border-night-border bg-night-surface"
        >
          {eligible.map((p, idx) => {
            const isMine = mySelection?.targetId === p.id;
            const hasSelection = eligible.some((el) => el.id === mySelection?.targetId);
            const rowConsensus = isMine && isConsensus;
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
                ref={(el) => {
                  radioRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isMine}
                tabIndex={isMine || (!hasSelection && idx === 0) ? 0 : -1}
                onKeyDown={(e) => {
                  const nextIdx = getNextRovingIndex(idx, eligible.length, e.key, 'vertical');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTarget = eligible[nextIdx];
                  if (nextTarget) {
                    radioRefs.current[nextIdx]?.focus();
                    void sendSelection(nextTarget.id, false);
                  }
                }}
                onClick={() => {
                  void sendSelection(p.id, false);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                  rowConsensus
                    ? 'consensus-pulse bg-success-surface'
                    : isMine
                      ? 'bg-danger-surface'
                      : 'hover:bg-night-hover'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${
                      rowConsensus
                        ? 'border-success-border bg-sleep text-success-ink'
                        : isMine
                          ? 'border-danger-border bg-sleep text-danger-ink'
                          : 'border-night-border bg-sleep text-night-muted'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <div className="min-w-0 flex-1 pt-1">
                    <span
                      className={`block break-words text-[15px] leading-snug font-medium ${
                        rowConsensus
                          ? 'text-success-ink'
                          : isMine
                            ? 'text-danger-ink'
                            : 'text-night-ink'
                      }`}
                    >
                      {p.displayName}
                    </span>

                    {teammatePicks.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {teammatePicks.map((tp) => (
                          <span
                            key={tp.id}
                            ref={(el) => {
                              if (el) badgeElsRef.current.set(tp.id, el);
                              else badgeElsRef.current.delete(tp.id);
                            }}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap ${
                              tp.submitted
                                ? 'border-success-border bg-sleep text-success-ink'
                                : 'border-ochre-border bg-sleep text-ochre'
                            }`}
                          >
                            {tp.submitted && (
                              <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                            )}
                            <span>{tp.name}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className={`mt-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    rowConsensus
                      ? 'border-sage bg-sage text-sleep'
                      : isMine
                        ? 'border-vermilion bg-vermilion text-bone'
                        : 'border-night-disabled bg-transparent'
                  }`}
                >
                  {isMine && <Check className="check-spring h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <footer className="safe-bottom shrink-0 border-t border-night-border bg-night-surface px-4 pt-3">
        {inlineHint && (
          <p
            role="status"
            className="animate-shake-x mb-2 flex items-start gap-1.5 text-[13px] font-medium text-ochre"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{inlineHint}</span>
          </p>
        )}

        {isConsensus && selectedName && !mySelection?.submitted && (
          <p className="consensus-pulse mb-2 break-words text-left text-[13px] font-medium text-success-ink">
            All Killers on <strong className="font-semibold">{selectedName}</strong> — ready to lock.
          </p>
        )}

        {!isConsensus && isSplitWithBothPicked && splitPartner && !mySelection?.submitted && (
          <div className="animate-fade-up mb-2 flex items-center justify-between gap-2 rounded-panel border border-ochre-border bg-ochre-surface py-1.5 pr-1.5 pl-3">
            <span className="min-w-0 break-words text-[12px] font-medium text-ochre">
              {secondsLeft <= 8
                ? `Final seconds — ${splitPartner.killerName} picked ${splitPartner.targetName}`
                : `${splitPartner.killerName} picked ${splitPartner.targetName}`}
            </span>
            <button
              type="button"
              onClick={() => {
                void sendSelection(splitPartner.targetId, true);
              }}
              className="tactile-press min-h-[44px] min-w-[68px] shrink-0 cursor-pointer rounded-[8px] border border-ochre-border bg-canvas px-3 text-[13px] font-semibold whitespace-nowrap text-ochre hover:bg-ochre hover:text-canvas"
            >
              Agree
            </button>
          </div>
        )}

        {!mySelection?.submitted && selectedName && !isConsensus && !isSplitWithBothPicked && (
          <p className="mb-2 break-words text-center text-[13px] text-night-ink">
            Selected: <span className="font-semibold text-danger-ink">{selectedName}</span>
          </p>
        )}

        {mySelection?.submitted ? (
          <div className="space-y-1.5 text-center">
            <Button variant="stealth-sage" disabled>
              Locked — waiting
            </Button>
            <p className="break-words text-[12px] text-night-muted">
              Picked {selectedName}. Tap another player to switch.
            </p>
          </div>
        ) : (
          <Button
            className={isConsensus ? 'consensus-pulse' : ''}
            variant={isConsensus ? 'stealth-sage' : mySelection ? 'stealth-vermilion' : 'stealth'}
            disabled={!mySelection}
            onClick={() => {
              if (!mySelection) return;
              void sendSelection(mySelection.targetId, true);
            }}
          >
            {mySelection ? 'Lock kill' : 'Select a player'}
          </Button>
        )}
      </footer>
    </div>
  );
}
