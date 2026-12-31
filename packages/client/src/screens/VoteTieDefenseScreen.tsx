import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, VOTE_TIE_DEFENSE_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface VoteTieDefenseScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

export function VoteTieDefenseScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: VoteTieDefenseScreenProps) {
  const { roomCode, phaseVersion, players, voteContext, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const scopeRef = useRef<HTMLDivElement>(null);

  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerNameById = new Map(players.map((p) => [p.id, p.displayName]));
  const tallyEntries = voteContext?.revealedTally
    ? Object.entries(voteContext.revealedTally).sort((a, b) => b[1] - a[1])
    : [];
  const maxVotes = tallyEntries[0]?.[1] ?? 1;

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const key = `tie:${roomCode}:${roundNumber}:${phaseVersion}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.tie-rule-left',
        { scaleX: 0 },
        { scaleX: 1, duration: 0.32, ease: 'power3.out' },
        0,
      )
        .fromTo(
          '.tie-rule-right',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.32, ease: 'power3.out' },
          0,
        )
        .fromTo(
          '.tie-heading',
          { scale: 1.08, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.28, ease: 'power3.out' },
          0.04,
        )
        .fromTo(
          '.tie-bar-fill',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.42, stagger: 0.06, ease: 'power3.out' },
          0.14,
        );
    },
    { scope: scopeRef, dependencies: [roomCode, roundNumber, phaseVersion, tallyEntries.length] },
  );

  const tiedIds = (() => {
    if (voteContext?.tiedPlayerIds && voteContext.tiedPlayerIds.length > 0) {
      return voteContext.tiedPlayerIds;
    }
    if (tallyEntries.length === 0) return [];
    const maxCount = tallyEntries[0]![1];
    return tallyEntries
      .filter(([id, count]) => id !== 'SKIP' && count === maxCount)
      .map(([id]) => id);
  })();
  const tiedIdSet = new Set(tiedIds);
  const tiedNames = tiedIds.map((id) => playerNameById.get(id) ?? 'Unknown');

  const formatTiedNames = (names: string[]): string => {
    if (names.length === 0) return 'Tied players';
    if (names.length === 1) return names[0]!;
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
  };

  const handleOpenRevote = async () => {
    if (opening) return;
    setError(null);
    setOpening(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setOpening(false);
    }
  };

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <span className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
          Day {roundNumber}
        </span>

        <div className="flex shrink-0 items-center gap-2">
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

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <section className="flex flex-col items-center pt-2 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={VOTE_TIE_DEFENSE_MS / 1000}
            phaseLabel="Defense"
            urgentLabel="Revote soon"
            isPaused={isPaused}
          />

          <div className="mt-4 flex w-full max-w-[280px] items-center justify-center gap-3">
            <span aria-hidden="true" className="tie-rule-left h-[1px] flex-1 origin-left bg-ochre-border" />
            <h1 className="tie-heading shrink-0 font-display text-balance text-[clamp(28px,8.5vw,38px)] leading-tight font-semibold text-bone">
              Tie vote
            </h1>
            <span aria-hidden="true" className="tie-rule-right h-[1px] flex-1 origin-right bg-ochre-border" />
          </div>
          <p className="mt-2 max-w-[300px] break-words text-[15px] leading-snug text-stone">
            <span className="font-semibold text-ochre">{formatTiedNames(tiedNames)}</span> defend
            before the revote.
          </p>
        </section>

        {tallyEntries.length > 0 && (
          <section className="mt-6">
            <div className="mb-2 flex items-center justify-between px-1">
              <h2 className="text-[12px] font-semibold tracking-[0.08em] text-dim uppercase">
                Round 1 tally
              </h2>
              {!voteContext?.revealedBreakdown && (
                <span className="text-[12px] text-dim">Anonymous</span>
              )}
            </div>

            <div className="divide-y divide-hairline overflow-hidden rounded-[16px] border border-hairline bg-surface">
              {tallyEntries.map(([id, count]) => {
                const isSkip = id === 'SKIP';
                const label = isSkip ? 'Skip' : (playerNameById.get(id) ?? 'Unknown');
                const isTied = !isSkip && tiedIdSet.has(id);
                const voterIds = voteContext?.revealedBreakdown?.[id] ?? [];
                const voterNames = voterIds
                  .map((vId) => playerNameById.get(vId) ?? 'Unknown')
                  .join(', ');
                const share = maxVotes > 0 ? Math.max(8, Math.round((count / maxVotes) * 100)) : 0;

                return (
                  <div
                    key={id}
                    className={`px-4 py-3 ${isTied ? 'bg-ochre-surface' : 'bg-surface opacity-75'}`}
                  >
                    <div className="flex items-start justify-between gap-2 text-[15px]">
                      <span
                        className={`min-w-0 break-words ${
                          isTied ? 'font-semibold text-bone' : 'font-medium text-stone'
                        }`}
                      >
                        {label}
                      </span>
                      <span
                        className={`shrink-0 font-mono tabular-nums text-[13px] font-semibold ${
                          isTied ? 'text-ochre' : 'text-stone'
                        }`}
                      >
                        {count} vote{count !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div aria-hidden="true" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        className={`tie-bar-fill h-full origin-left rounded-full ${isTied ? 'bg-ochre' : 'bg-control'}`}
                        style={{ width: `${share}%` }}
                      />
                    </div>

                    {voterNames.length > 0 && (
                      <p className="mt-1.5 break-words text-[12px] leading-snug text-dim">
                        {voterNames}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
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
        {me.isHost ? (
          <Button
            variant="ochre"
            loading={opening}
            onClick={() => {
              void handleOpenRevote();
            }}
          >
            Start revote
          </Button>
        ) : (
          <p className="py-2 text-center text-[13px] text-stone">
            Revote opens automatically
          </p>
        )}
      </footer>
    </div>
  );
}
