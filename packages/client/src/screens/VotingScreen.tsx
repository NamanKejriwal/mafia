import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, Ban, Check, EyeOff, Mail, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { TimeBar } from '../components/CountdownTimer.js';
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

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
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

  useEffect(() => {
    if (!me.hasSubmittedCurrentAction && lockedLabel !== null) {
      setLockedLabel(null);
      setSelected(null);
      setError('Your previous target was removed — please vote again.');
    }
  }, [me.hasSubmittedCurrentAction, lockedLabel]);

  const mode = voteContext?.mode ?? 'INITIAL';
  const eligibleIds = voteContext?.eligibleCandidateIds ?? [];
  const submittedCount = voteContext?.submittedCount ?? 0;
  const totalLivingCount =
    voteContext?.totalLivingCount ?? players.filter((p) => p.isAlive).length;
  const showLockedView = !me.isAlive || me.hasSubmittedCurrentAction;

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
          { scale: 2.1, opacity: 0, duration: 0.62, ease: 'power2.out' },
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
      <div ref={scopeRef} className="relative flex h-full flex-col overflow-hidden bg-[#0c0b0a]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 85% 58% at 50% 42%, rgba(234, 210, 167, 0.14) 0%, transparent 66%)',
          }}
        />
        <div
          aria-hidden="true"
          className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
        />

        <TimeBar secondsLeft={secondsLeft} totalSeconds={config.votingSec} accent="ochre" />

        <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
              Day {roundNumber}
            </span>
            <span className="rounded-full border border-hairline/90 bg-black/40 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-ochre">
              {secondsLeft}s
            </span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenRolePeek && (
              <button
                type="button"
                aria-label="My role"
                onClick={onOpenRolePeek}
                className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-black/40 px-3 text-[12px] font-medium text-stone hover:border-edge hover:text-bone"
              >
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                My role
              </button>
            )}
            {me.isHost && (
              <button
                type="button"
                aria-label="Host controls"
                onClick={onOpenHostMenu}
                className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-black/40 text-stone hover:border-edge hover:text-bone"
              >
                <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-6 text-center">
          {/* Animated ballot envelope & wax seal */}
          <div className="relative mb-7 flex h-24 w-28 flex-col items-center justify-end">
            <span
              aria-hidden="true"
              className="ballot-ring pointer-events-none absolute top-4 h-14 w-14 rounded-full border border-ochre/70"
              style={{ opacity: 0 }}
            />
            <div className="ballot-envelope absolute top-0 flex h-11 w-14 items-center justify-center rounded-md border border-ochre/70 bg-[#241f15] text-ochre shadow-[0_8px_20px_-6px_rgba(0,0,0,0.85)]">
              <Mail className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div className="relative z-10 flex h-11 w-24 items-center justify-center rounded-b-xl border border-edge bg-surface shadow-[0_14px_30px_rgba(0,0,0,0.65)]">
              <div className="absolute -top-0.5 h-1.5 w-16 rounded-full bg-black/80" />
              <span className="ballot-seal flex h-7 w-7 items-center justify-center rounded-full border border-ochre bg-ochre text-canvas shadow-[0_0_18px_rgba(234,210,167,0.55)]">
                <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
              </span>
            </div>
          </div>

          <h2 className="font-cinzel text-[clamp(28px,9vw,38px)] leading-none font-semibold tracking-[0.05em] text-bone">
            {!me.isAlive ? 'Voting' : 'Ballot sealed'}
          </h2>

          {me.isAlive && lockedLabel && (
            <p className="mt-3 inline-flex rounded-full border border-ochre/35 bg-[#1e1a12] px-3.5 py-1 text-[12px] font-semibold text-ochre">
              Voted: {lockedLabel}
            </p>
          )}

          {/* Live Animated Ballot Pips */}
          <div className="mt-8 w-full max-w-[290px] rounded-2xl border border-hairline/70 bg-black/35 px-4 py-4 backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {Array.from({ length: totalLivingCount }, (_, i) => {
                const filled = i < submittedCount;
                return (
                  <span
                    key={i}
                    data-pip={i}
                    className={`h-3.5 w-3.5 rounded-[4px] border transition-colors duration-200 ${
                      filled
                        ? 'border-ochre bg-ochre shadow-[0_0_10px_rgba(234,210,167,0.5)]'
                        : 'border-[#3a352c] bg-[#171512]'
                    }`}
                  />
                );
              })}
            </div>
            <p className="mt-3 font-mono text-[12.5px] font-medium tabular-nums text-stone">
              <span className="text-ochre">{submittedCount}</span> of {totalLivingCount} ballots cast
            </p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="relative flex h-full flex-col overflow-hidden bg-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[300px]"
        style={{
          background:
            mode === 'INITIAL'
              ? 'radial-gradient(ellipse 80% 70% at 50% 30%, rgba(184, 75, 64, 0.14) 0%, transparent 72%)'
              : 'radial-gradient(ellipse 80% 70% at 50% 30%, rgba(234, 210, 167, 0.14) 0%, transparent 72%)',
        }}
      />

      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.votingSec}
        accent={mode === 'INITIAL' ? 'vermilion' : 'ochre'}
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
            Day {roundNumber}
          </span>
          <span className="rounded-full border border-hairline/90 bg-surface/65 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-stone">
            {submittedCount}/{totalLivingCount} cast
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-surface/70 px-3 text-[12px] font-medium text-stone hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-surface/70 text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="ledger-scroll relative z-10 min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
        <section className="flex flex-col items-center pt-1 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={config.votingSec}
            phaseLabel={`Day ${roundNumber}`}
            isPaused={isPaused}
            urgentThresholdSec={10}
          />
          <h2 className="mt-2 font-display text-[clamp(26px,7.5vw,32px)] leading-none tracking-[-0.02em] text-bone">
            {modeHeading}
          </h2>
        </section>

        {mode !== 'INITIAL' && (() => {
          const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
          const tallyParts = voteContext?.revealedTally
            ? Object.entries(voteContext.revealedTally)
                .sort((a, b) => b[1] - a[1])
                .map(([id, count]) => {
                  const label = id === 'SKIP' ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                  return { id, label, count };
                })
            : [];
          return (
            <div className="mb-3 rounded-2xl border border-ochre/30 bg-[#1a1610] px-3.5 py-2.5 text-[12.5px] text-ochre">
              <p className="font-medium">
                {mode === 'RUNOFF'
                  ? 'Tie-breaker — pick a tied player or Skip.'
                  : 'Full revote — everyone alive is on the ballot.'}
              </p>
              {tallyParts.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {tallyParts.map((item) => (
                    <span
                      key={item.id}
                      className="rounded-md bg-black/35 px-2 py-0.5 font-mono text-[11px] tabular-nums text-stone"
                    >
                      {item.label} {item.count}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* Grouped Candidate Card */}
        <div
          role="radiogroup"
          aria-label="Choose a player to vote out"
          className="divide-y divide-hairline/60 overflow-hidden rounded-2xl border border-hairline/80 bg-surface/50"
        >
          {candidates.map((p) => {
            const isSelected = selected === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setSelected(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-[#261412]' : 'hover:bg-hover/60'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#9e3f35] bg-[#361815] text-[#f2a49a]'
                        : 'border-edge bg-canvas text-stone'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <span
                    className={`truncate text-[15px] font-medium ${
                      isSelected ? 'text-[#f8dbd7]' : 'text-bone'
                    }`}
                  >
                    {p.displayName}
                  </span>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-[#d4564a] bg-[#d4564a] text-canvas'
                      : 'border-edge bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Prominent Skip option — ALWAYS enabled including RUNOFF (U-04) */}
        <button
          type="button"
          aria-pressed={selected === 'SKIP'}
          onClick={() => {
            setSelected('SKIP');
            setError(null);
          }}
          className={`tactile-press mt-3 flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-2.5 text-left transition-colors ${
            selected === 'SKIP'
              ? 'border-ochre bg-[#1f1b13] text-bone'
              : 'border-hairline bg-surface/25 text-stone hover:border-edge hover:bg-surface/45'
          }`}
        >
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                selected === 'SKIP'
                  ? 'border-ochre/60 bg-ochre/12 text-ochre'
                  : 'border-hairline bg-canvas text-dim'
              }`}
            >
              <Ban className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div>
              <p className="text-[14px] font-semibold text-bone">Skip vote</p>
              <p className="text-[11.5px] text-dim">
                No one out if Skip ties or wins.
              </p>
            </div>
          </div>
          {selected === 'SKIP' && (
            <span className="shrink-0 text-[12px] font-semibold text-ochre">Selected</span>
          )}
        </button>
      </div>

      <footer className="safe-bottom relative z-10 shrink-0 border-t border-hairline/80 bg-canvas px-4 pt-3 sm:px-5">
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
          className="disabled:border-hairline disabled:bg-surface disabled:text-dim disabled:opacity-100"
          onClick={() => {
            void handleLockVote();
          }}
        >
          {selected ? `Seal vote: ${selectedLabel}` : 'Select a choice'}
        </Button>
      </footer>
    </div>
  );
}
