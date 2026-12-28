import { useEffect, useState } from 'react';
import { AlertCircle, Ban, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { PlayerCard } from '../components/PlayerCard.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface VotingScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

export function VotingScreen({ snapshot, onOpenHostMenu }: VotingScreenProps) {
  const { me, players, config, voteContext, roundNumber, phase, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const voteRound = voteContext?.round ?? 1;

  const [selected, setSelected] = useState<string | 'SKIP' | null>(null);
  const [lockedLabel, setLockedLabel] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    setLockedLabel(null);
    setError(null);
  }, [roundNumber, phase, voteRound]);

  const round = voteContext?.round ?? 1;
  const mode = voteContext?.mode ?? 'INITIAL';
  const eligibleIds = voteContext?.eligibleCandidateIds ?? [];
  const submittedCount = voteContext?.submittedCount ?? 0;
  const totalLivingCount =
    voteContext?.totalLivingCount ?? players.filter((p) => p.isAlive).length;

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

  if (!me.isAlive || me.hasSubmittedCurrentAction || lockedLabel !== null) {
    const progress = totalLivingCount > 0 ? Math.min(1, submittedCount / totalLivingCount) : 0;

    return (
      <div className="flex h-full flex-col bg-[#111110]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={config.votingSec} accent="bone" />
        <div className="flex items-center justify-between border-b border-[#282622] px-5 py-1.5">
          <span className="text-[13px] font-medium text-[#a19b91]">{headerTitle}</span>
          <div className="flex items-center gap-2">
            <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
            {me.isHost && (
              <button
                type="button"
                aria-label="Host controls"
                onClick={onOpenHostMenu}
                className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4]"
              >
                <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-1 flex-col justify-center px-6">
          <h2 className="font-display text-[46px] leading-[0.96] tracking-[-0.02em] text-[#f2ede4]">
            {!me.isAlive ? 'Watching vote.' : 'Vote locked.'}
          </h2>
          <p className="mt-3 max-w-[270px] text-[15px] leading-relaxed text-[#a19b91]">
            {!me.isAlive
              ? 'You are eliminated. Spectators cannot vote.'
              : lockedLabel
                ? `Your secret choice (${lockedLabel}) is recorded until voting closes.`
                : 'Your secret ballot is recorded until voting closes.'}
          </p>
          <div className="mt-6 max-w-[270px]">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] text-[#a19b91]">Ballots received</span>
              <span className="font-mono tabular-nums text-[15px] font-medium text-[#c89b3c]">
                {submittedCount} of {totalLivingCount}
              </span>
            </div>
            <div className="mt-2 h-[2px] w-full overflow-hidden bg-[#282622]">
              <div
                className="h-full w-full origin-left bg-[#c89b3c]"
                style={{
                  transform: `scaleX(${progress})`,
                  transition: 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={config.votingSec}
        accent={mode === 'INITIAL' ? 'bone' : 'ochre'}
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-2.5">
        <div>
          <h2 className="font-display text-[32px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who gets voted out?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            {headerTitle} · Secret until close
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CountdownTimer
            secondsLeft={secondsLeft}
            size="md"
            urgentThresholdSec={10}
            isPaused={isPaused}
          />
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4]"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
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
            <div className="border-b border-[#282622] bg-[#1a1711] px-5 py-3 text-[13px] text-[#e6c373]">
              <p>
                {mode === 'RUNOFF'
                  ? 'Tie vote. Choose from tied players or skip.'
                  : 'Tie vote. Full revote among all living players.'}
              </p>
              {tallyParts.length > 0 && (
                <p className="font-mono tabular-nums mt-1 text-[12px] text-[#c89b3c]">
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
        <div className="px-5 py-4">
          <button
            type="button"
            aria-pressed={selected === 'SKIP'}
            onClick={() => {
              setSelected('SKIP');
              setError(null);
            }}
            className={`tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-dashed px-4 text-left ${
              selected === 'SKIP'
                ? 'border-[#c89b3c] bg-[#1f1c14] text-[#f2ede4]'
                : 'border-[#3a362f] text-[#d8d2c8] hover:bg-[#1a1917]'
            }`}
          >
            <div className="flex items-center gap-3">
              <Ban className="h-4 w-4 shrink-0 text-[#c89b3c]" strokeWidth={1.75} aria-hidden="true" />
              <div>
                <p className="text-[14px] font-semibold">Skip — vote nobody</p>
                <p className="text-[12px] text-[#a19b91]">
                  Nobody leaves if Skip ties or wins
                </p>
              </div>
            </div>
            {selected === 'SKIP' && (
              <span className="shrink-0 text-[12px] font-semibold text-[#c89b3c]">Selected</span>
            )}
          </button>
        </div>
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
          variant={selected === 'SKIP' ? 'ochre' : 'vermilion'}
          disabled={!selected}
          loading={submitting}
          onClick={() => {
            void handleLockVote();
          }}
        >
          {selected ? `Lock vote: ${selectedLabel}` : 'Select a choice'}
        </Button>
      </div>
    </div>
  );
}
