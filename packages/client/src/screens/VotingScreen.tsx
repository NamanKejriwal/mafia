import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, Ban, Check, EyeOff, Mail, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { PlayerCard } from '../components/PlayerCard.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface VotingScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

export function VotingScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: VotingScreenProps) {
  const { me, players, config, voteContext, roundNumber, phase, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const voteRound = voteContext?.round ?? 1;
  const scopeRef = useRef<HTMLDivElement>(null);
  const prevSubmittedRef = useRef<number>(voteContext?.submittedCount ?? 0);

  const [selected, setSelected] = useState<string | 'SKIP' | null>(null);
  const [lockedLabel, setLockedLabel] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    setLockedLabel(null);
    setError(null);
    prevSubmittedRef.current = voteContext?.submittedCount ?? 0;
  }, [roundNumber, phase, voteRound]);

  const round = voteContext?.round ?? 1;
  const mode = voteContext?.mode ?? 'INITIAL';
  const eligibleIds = voteContext?.eligibleCandidateIds ?? [];
  const submittedCount = voteContext?.submittedCount ?? 0;
  const totalLivingCount =
    voteContext?.totalLivingCount ?? players.filter((p) => p.isAlive).length;
  const showLockedView = !me.isAlive || me.hasSubmittedCurrentAction || lockedLabel !== null;

  // Snappy ballot drop + wax seal stamp when entering locked view
  useGSAP(
    () => {
      if (!showLockedView || prefersReducedMotion()) return;
      const tl = gsap.timeline();
      tl.fromTo(
        '.ballot-envelope',
        { y: -28, rotation: -6, scale: 0.9, opacity: 0 },
        { y: 12, rotation: 0, scale: 1, opacity: 1, duration: 0.34, ease: 'power3.in' },
        0,
      )
        .fromTo(
          '.ballot-seal',
          { scale: 1.85, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(2)' },
          0.26,
        )
        .fromTo(
          '.ballot-ring',
          { scale: 0.5, opacity: 0.7 },
          { scale: 1.9, opacity: 0, duration: 0.55, ease: 'power2.out' },
          0.28,
        );
    },
    { scope: scopeRef, dependencies: [showLockedView, roundNumber, voteRound] },
  );

  // Live spring pop on newly cast ballot pips so every vote feels electric in real time
  useGSAP(
    () => {
      if (!showLockedView || prefersReducedMotion()) {
        prevSubmittedRef.current = submittedCount;
        return;
      }
      const prev = prevSubmittedRef.current;
      prevSubmittedRef.current = submittedCount;
      if (submittedCount <= prev) return;
      for (let i = prev; i < submittedCount; i += 1) {
        gsap.fromTo(
          `[data-pip="${i}"]`,
          { scale: 0.4, opacity: 0.3 },
          { scale: 1, opacity: 1, duration: 0.36, ease: 'back.out(2.6)', delay: (i - prev) * 0.04 },
        );
      }
    },
    { scope: scopeRef, dependencies: [submittedCount, showLockedView] },
  );

  const candidates = players.filter(
    (p) => p.isAlive && p.id !== me.id && eligibleIds.includes(p.id),
  );

  const headerTitle =
    mode === 'RUNOFF'
      ? `Runoff · Round ${round}`
      : mode === 'FULL_REVOTE'
        ? `Revote · Round ${round}`
        : `Vote · Round ${round}`;

  const selectedLabel =
    selected === 'SKIP'
      ? 'Skip'
      : (candidates.find((c) => c.id === selected)?.displayName ?? '');

  const handleLockVote = async () => {
    if (!selected || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const label = selectedLabel;
      const res = await emitAck(CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: selected });
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
        return;
      }
      setLockedLabel(label);
    } finally {
      setSubmitting(false);
    }
  };

  if (showLockedView) {
    return (
      <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={config.votingSec} accent="ochre" />
        <div className="flex items-center justify-between border-b border-hairline px-5 py-1.5">
          <span className="text-[13px] font-medium text-stone">{headerTitle}</span>
          <div className="flex items-center gap-2">
            <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
            {onOpenRolePeek && (
              <button
                type="button"
                aria-label="My role"
                onClick={onOpenRolePeek}
                className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-stone hover:text-bone"
              >
                <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            {me.isHost && (
              <button
                type="button"
                aria-label="Host controls"
                onClick={onOpenHostMenu}
                className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-bone"
              >
                <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-6 text-center sm:px-6">
          <div className="my-auto flex flex-col items-center">
          {/* Animated ballot envelope & wax seal */}
          <div className="relative mb-6 flex h-24 w-28 flex-col items-center justify-end">
            <span
              aria-hidden="true"
              className="ballot-ring pointer-events-none absolute top-4 h-14 w-14 rounded-full border border-ochre/70"
              style={{ opacity: 0 }}
            />
            <div className="ballot-envelope absolute top-0 flex h-11 w-14 items-center justify-center rounded-[6px] border border-ochre/70 bg-[#241f15] text-ochre shadow-[0_8px_20px_-6px_rgba(0,0,0,0.8)]">
              <Mail className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div className="relative z-10 flex h-11 w-24 items-center justify-center rounded-b-[8px] border border-edge bg-surface">
              <div className="absolute -top-0.5 h-1.5 w-16 rounded-full bg-black/80" />
              <span className="ballot-seal flex h-7 w-7 items-center justify-center rounded-full border border-ochre bg-ochre text-canvas shadow-[0_0_16px_rgba(234,210,167,0.5)]">
                <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
              </span>
            </div>
          </div>

          <h2 className="font-display text-[clamp(32px,10.5vw,44px)] leading-[0.96] tracking-[-0.02em] text-bone">
            {!me.isAlive ? 'Voting' : 'Ballot sealed'}
          </h2>
          {me.isAlive && lockedLabel && (
            <p className="mt-2 inline-flex rounded-full border border-edge bg-surface px-3 py-1 text-[12px] font-semibold text-ochre">
              {lockedLabel}
            </p>
          )}

          {/* Live Animated Ballot Pips */}
          <div className="mt-7 w-full max-w-[280px]">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {Array.from({ length: totalLivingCount }, (_, i) => {
                const filled = i < submittedCount;
                return (
                  <span
                    key={i}
                    data-pip={i}
                    className={`h-4 w-4 rounded-[4px] border transition-colors duration-200 ${
                      filled
                        ? 'border-ochre bg-ochre shadow-[0_0_10px_rgba(234,210,167,0.45)]'
                        : 'border-[#3a352c] bg-[#171512]'
                    }`}
                  />
                );
              })}
            </div>
            <p className="mt-3 font-mono tabular-nums text-[13px] font-medium text-stone">
              <span className="text-ochre">{submittedCount}</span> / {totalLivingCount} cast
            </p>
          </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.votingSec}
        accent={mode === 'INITIAL' ? 'bone' : 'ochre'}
      />
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
        <div className="min-w-0 flex-1 pr-2">
          <h2 className="font-display text-[clamp(24px,7.5vw,32px)] leading-none tracking-[-0.02em] text-bone">
            {phase === 'VOTE_TIE_ROUND' ? 'Revote' : 'Vote'}
          </h2>
          <p className="mt-1 truncate font-mono tabular-nums text-[12px] text-stone">
            {submittedCount}/{totalLivingCount} cast · {headerTitle}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              aria-label="My role"
              onClick={onOpenRolePeek}
              className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-stone hover:text-bone"
            >
              <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-panel border border-edge text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto">
        <section className="flex shrink-0 justify-center border-b border-hairline px-4 pb-4 pt-2">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={config.votingSec}
            phaseLabel={`Day ${roundNumber}`}
            isPaused={isPaused}
            urgentThresholdSec={10}
          />
        </section>
        {mode !== 'INITIAL' && (() => {
          const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
          const tallyParts = voteContext?.revealedTally
            ? Object.entries(voteContext.revealedTally)
                .sort((a, b) => b[1] - a[1])
                .map(([id, count]) => {
                  const label = id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                  return `${label} ${count}`;
                })
            : [];
          return (
            <div className="border-b border-hairline bg-[#1a1711] px-5 py-3 text-[13px] text-[#e6c373]">
              <p>
                {mode === 'RUNOFF'
                  ? 'Tie vote — tied players or Skip.'
                  : 'Tie vote — full revote.'}
              </p>
              {tallyParts.length > 0 && (
                <p className="font-mono tabular-nums mt-1 text-[12px] text-ochre">
                  Round 1: {tallyParts.join(' · ')}
                </p>
              )}
            </div>
          );
        })()}

        {candidates.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
            name={p.displayName}
            selected={selected === p.id}
            tone="vermilion"
            onClick={() => {
              setSelected(p.id);
              setError(null);
            }}
          />
        ))}

        {/* Prominent Skip option — ALWAYS enabled including RUNOFF (U-04) */}
        <div className="px-4 py-4 sm:px-5">
          <button
            type="button"
            aria-pressed={selected === 'SKIP'}
            onClick={() => {
              setSelected('SKIP');
              setError(null);
            }}
            className={`tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between gap-3 rounded-panel border border-dashed px-4 text-left ${
              selected === 'SKIP'
                ? 'border-ochre bg-[#1f1c14] text-bone'
                : 'border-[#3a362f] text-[#d8d2c8] hover:bg-surface'
            }`}
          >
            <div className="flex items-center gap-3">
              <Ban className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
              <div>
                <p className="text-[14px] font-semibold">Skip vote</p>
                <p className="text-[12px] text-stone">
                  No elimination if Skip ties or wins.
                </p>
              </div>
            </div>
            {selected === 'SKIP' && (
              <span className="shrink-0 text-[12px] font-semibold text-ochre">Selected</span>
            )}
          </button>
        </div>
      </div>

      <div className="safe-bottom border-t border-hairline bg-canvas px-4 pt-3 sm:px-5">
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
          variant={selected === 'SKIP' ? 'ochre' : 'vermilion'}
          disabled={!selected}
          loading={submitting}
          onClick={() => {
            void handleLockVote();
          }}
        >
          {selected ? `Seal vote: ${selectedLabel}` : 'Select a choice'}
        </Button>
      </div>
    </div>
  );
}
