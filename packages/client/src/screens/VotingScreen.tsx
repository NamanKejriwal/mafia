import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, Ban, Check, EyeOff, Mail, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { getNextRovingIndex } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface VotingScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

export function VotingScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: VotingScreenProps) {
  const { roomCode, me, players, config, voteContext, roundNumber, phase, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const voteRound = voteContext?.round ?? 1;
  const scopeRef = useRef<HTMLDivElement>(null);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevSubmittedRef = useRef<number>(voteContext?.submittedCount ?? 0);

  const [selected, setSelected] = useState<string | 'SKIP' | null>(null);
  const [lockedLabel, setLockedLabel] = useState<string | null>(null);
  const [optimisticLocked, setOptimisticLocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    setLockedLabel(null);
    setOptimisticLocked(false);
    setError(null);
    prevSubmittedRef.current = voteContext?.submittedCount ?? 0;
  }, [roundNumber, phase, voteRound]);

  useEffect(() => {
    if (me.hasSubmittedCurrentAction) {
      setOptimisticLocked(false);
    } else if (!optimisticLocked && lockedLabel !== null) {
      setLockedLabel(null);
      setSelected(null);
      setError('Your previous target was removed — please vote again.');
    }
  }, [me.hasSubmittedCurrentAction, lockedLabel, optimisticLocked]);

  const mode = voteContext?.mode ?? 'INITIAL';
  const eligibleIds = voteContext?.eligibleCandidateIds ?? [];
  const submittedCount = voteContext?.submittedCount ?? 0;
  const totalLivingCount =
    voteContext?.totalLivingCount ?? players.filter((p) => p.isAlive).length;
  const showLockedView = !me.isAlive || me.hasSubmittedCurrentAction || optimisticLocked;

  // One-shot ballot seal sequence (<=540ms, deduplicated across reconnects)
  useGSAP(
    () => {
      if (!showLockedView || prefersReducedMotion()) return;
      const key = `vote-seal:${roomCode}:${roundNumber}:${voteRound}:${me.isAlive ? 'alive' : 'spec'}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.ballot-box',
        { x: -10, y: -26, rotation: -7, scale: 0.9, opacity: 0 },
        { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1, duration: 0.3, ease: 'power3.out' },
        0,
      )
        .fromTo(
          '.ballot-box',
          { scaleX: 1.07, scaleY: 0.93 },
          { scaleX: 1, scaleY: 1, duration: 0.22, ease: 'back.out(2)' },
          0.26,
        )
        .fromTo(
          '.ballot-seal',
          { scale: 1.65, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.26, ease: 'back.out(2.2)' },
          0.2,
        )
        .fromTo(
          '.ballot-ring',
          { scale: 0.55, opacity: 0.72 },
          { scale: 1.95, opacity: 0, duration: 0.48, ease: 'power2.out' },
          0.22,
        )
        .fromTo(
          '.ballot-heading',
          { y: 8, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
          0.24,
        );
    },
    { scope: scopeRef, dependencies: [showLockedView, roomCode, roundNumber, voteRound, me.isAlive] },
  );

  // Live incoming ballot pip pop when another player locks their vote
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
          { scale: 0.45, opacity: 0.4 },
          { scale: 1, opacity: 1, duration: 0.3, ease: 'back.out(2.6)', delay: (i - prev) * 0.04 },
        );
      }
    },
    { scope: scopeRef, dependencies: [submittedCount, showLockedView] },
  );

  const candidates = players.filter(
    (p) => p.isAlive && p.id !== me.id && eligibleIds.includes(p.id),
  );

  const dialPhaseLabel =
    mode === 'RUNOFF'
      ? 'Tie-breaker'
      : mode === 'FULL_REVOTE'
        ? 'Full revote'
        : phase === 'VOTE_TIE_ROUND'
          ? 'Revote'
          : 'Vote';

  const modeHeading =
    mode === 'RUNOFF'
      ? 'Tie-breaker'
      : mode === 'FULL_REVOTE'
        ? 'Full revote'
        : phase === 'VOTE_TIE_ROUND'
          ? 'Revote'
          : 'Cast your vote';

  const selectedLabel =
    selected === 'SKIP'
      ? 'Skip'
      : (candidates.find((c) => c.id === selected)?.displayName ?? '');

  const handleLockVote = async () => {
    if (!selected || submitting) return;
    setError(null);
    const label = selectedLabel;
    setLockedLabel(label);
    setOptimisticLocked(true);
    setSubmitting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.DAY_VOTE_CONFIRM, { targetId: selected });
      if (!res.ok) {
        setOptimisticLocked(false);
        setLockedLabel(null);
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (showLockedView) {
    return (
      <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={config.votingSec} accent="ochre" />

        <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-baseline gap-2">
            <span className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
              Day {roundNumber}
            </span>
            <span className="font-mono tabular-nums text-[12px] font-semibold text-ochre">
              {secondsLeft}s
            </span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenRolePeek && (
              <button
                type="button"
                aria-label="My role"
                onClick={onOpenRolePeek}
                className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-stone hover:border-edge hover:text-bone"
              >
                <EyeOff className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                My role
              </button>
            )}
            {me.isHost && (
              <button
                type="button"
                aria-label="Host controls"
                onClick={onOpenHostMenu}
                className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
              >
                <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-6 text-center">
          <div className="my-auto flex w-full flex-col items-center">
          <div className="relative mb-5 flex h-16 w-16 items-center justify-center">
            <span
              aria-hidden="true"
              className="ballot-ring pointer-events-none absolute inset-0 rounded-full border border-ochre opacity-0"
            />
            <div className="ballot-box relative flex h-14 w-14 items-center justify-center rounded-[16px] border border-ochre-border bg-ochre-surface text-ochre shadow-card-police">
              <Mail className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
              {me.isAlive && (
                <span className="ballot-seal absolute -right-1.5 -bottom-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-canvas bg-ochre text-canvas">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                </span>
              )}
            </div>
          </div>

          <h1 className="ballot-heading font-display text-balance text-[clamp(28px,8.5vw,38px)] leading-tight font-semibold text-bone">
            {!me.isAlive ? 'Voting in progress' : 'Ballot sealed'}
          </h1>

          {me.isAlive && lockedLabel && (
            <p className="ballot-heading mt-2 break-words text-[15px] text-stone">
              Voted for <span className="font-semibold text-ochre">{lockedLabel}</span>
            </p>
          )}

          <div className="mt-8 w-full max-w-[280px] rounded-[16px] border border-hairline bg-surface px-4 py-4">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {Array.from({ length: totalLivingCount }, (_, i) => {
                const filled = i < submittedCount;
                return (
                  <span
                    key={i}
                    data-pip={i}
                    className={`h-3 w-3 rounded-[4px] border transition-colors duration-200 ${
                      filled
                        ? 'border-ochre bg-ochre'
                        : 'border-edge bg-canvas'
                    }`}
                  />
                );
              })}
            </div>
            <div
              aria-hidden="true"
              className="mt-3 h-1 w-full overflow-hidden rounded-full bg-canvas"
            >
              <div
                className="h-full w-full origin-left rounded-full bg-ochre transition-transform duration-300"
                style={{
                  transform: `scaleX(${totalLivingCount > 0 ? Math.max(0, Math.min(1, submittedCount / totalLivingCount)) : 0})`,
                }}
              />
            </div>
            <p className="tabular-nums mt-3 text-[13px] font-medium text-stone">
              <span key={submittedCount} className="tactile-pop inline-block font-mono text-ochre">
                {submittedCount}
              </span>{' '}
              of <span className="font-mono">{totalLivingCount}</span> ballots cast
            </p>
          </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
            Day {roundNumber}
          </span>
          <span key={submittedCount} className="tactile-pop inline-block tabular-nums text-[12px] text-dim">
            {submittedCount}/{totalLivingCount} cast
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-stone hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div aria-hidden="true" className="h-[2px] w-full shrink-0 bg-hairline">
        <div
          className="h-full w-full origin-left bg-ochre transition-transform duration-300"
          style={{
            transform: `scaleX(${totalLivingCount > 0 ? Math.max(0, Math.min(1, submittedCount / totalLivingCount)) : 0})`,
          }}
        />
      </div>

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <section className="flex flex-col items-center pt-2 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={config.votingSec}
            phaseLabel={dialPhaseLabel}
            urgentLabel="Final seconds"
            isPaused={isPaused}
            urgentThresholdSec={10}
          />
          <h1 className="mt-4 font-display text-balance text-[clamp(24px,7.5vw,32px)] leading-tight font-semibold text-bone">
            {modeHeading}
          </h1>
        </section>

        {mode !== 'INITIAL' && (() => {
          const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
          const tallyParts = voteContext?.revealedTally
            ? Object.entries(voteContext.revealedTally)
                .sort((a, b) => b[1] - a[1])
                .map(([id, count]) => ({
                  id,
                  label: id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown'),
                  count,
                }))
            : [];
          return (
            <div className="mb-4 rounded-panel border border-ochre-border bg-ochre-surface px-4 py-3 text-[13px] text-ochre">
              <p className="font-medium">
                {mode === 'RUNOFF'
                  ? 'Pick a tied player or Skip.'
                  : 'Everyone alive is on the ballot.'}
              </p>
              {tallyParts.length > 0 && (
                <p className="mt-1.5 break-words text-[12px] text-stone tabular-nums">
                  {tallyParts.map((item) => `${item.label} ${item.count}`).join(', ')}
                </p>
              )}
            </div>
          );
        })()}

        <div
          role="radiogroup"
          aria-label="Choose a player to vote out"
          className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface"
        >
          {candidates.map((p, idx) => {
            const isSelected = selected === p.id;
            const hasSelection = candidates.some((el) => el.id === selected);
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
                  const nextIdx = getNextRovingIndex(idx, candidates.length, e.key, 'vertical');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTarget = candidates[nextIdx];
                  if (nextTarget) {
                    radioRefs.current[nextIdx]?.focus();
                    setSelected(nextTarget.id);
                    setError(null);
                  }
                }}
                onClick={() => {
                  setSelected(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                  isSelected ? 'bg-danger-surface' : 'hover:bg-hover'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${
                      isSelected
                        ? 'border-danger-border bg-canvas text-danger-ink'
                        : 'border-edge bg-canvas text-stone'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <span
                    className={`min-w-0 break-words text-[15px] leading-snug font-medium ${
                      isSelected ? 'text-danger-ink' : 'text-bone'
                    }`}
                  >
                    {p.displayName}
                  </span>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-vermilion bg-vermilion text-bone'
                      : 'border-control bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="check-spring h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={selected === 'SKIP'}
          onClick={() => {
            setSelected('SKIP');
            setError(null);
          }}
          className={`tactile-press mt-4 flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 rounded-[16px] border border-dashed px-4 py-3 text-left transition-colors ${
            selected === 'SKIP'
              ? 'border-ochre bg-ochre-surface text-bone'
              : 'border-edge bg-surface text-stone hover:border-ochre-border'
          }`}
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                selected === 'SKIP'
                  ? 'border-ochre-border bg-canvas text-ochre'
                  : 'border-hairline bg-canvas text-dim'
              }`}
            >
              <Ban className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-[15px] font-semibold text-bone">Skip vote</p>
              <p className="text-[12px] text-dim">
                No one is eliminated if Skip ties or wins.
              </p>
            </div>
          </div>
          {selected === 'SKIP' && (
            <Check className="check-spring h-5 w-5 shrink-0 text-ochre" strokeWidth={2.5} aria-hidden="true" />
          )}
        </button>
      </div>

      <footer className="safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
        {error && (
          <p
            role="alert"
            className="animate-shake-x mb-2 flex items-center gap-2 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        {selected && (
          <p className="mb-2 break-words text-center text-[13px] text-stone">
            Selected:{' '}
            <span className={`font-semibold ${selected === 'SKIP' ? 'text-ochre' : 'text-danger-ink'}`}>
              {selectedLabel}
            </span>{' '}
            <span className="text-dim">— final once sealed</span>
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
          {selected === 'SKIP' ? 'Skip vote' : selected ? 'Seal vote' : 'Select a choice'}
        </Button>
      </footer>
    </div>
  );
}
