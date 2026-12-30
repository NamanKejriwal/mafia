import { EliminationResult } from './EliminationResult.js';
import { useState } from 'react';
import { AlertCircle, EyeOff, Settings2, Sunrise } from 'lucide-react';
import { CLIENT_EVENTS, DAY_ANNOUNCEMENT_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DayAnnouncementScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

export function DayAnnouncementScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: DayAnnouncementScreenProps) {
  const { publicHistory, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);

  const [advancing, setAdvancing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartDiscussion = async () => {
    if (advancing) return;
    setError(null);
    setAdvancing(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setAdvancing(false);
    }
  };

  const outcome =
    [...publicHistory]
      .reverse()
      .find((entry) => entry.kind === 'NIGHT_OUTCOME' && entry.number === roundNumber) ??
    [...publicHistory].reverse().find((entry) => entry.kind === 'NIGHT_OUTCOME') ??
    null;

  const victimName = outcome?.eliminatedPlayerName ?? null;
  return (
    <div className="flex h-full flex-col justify-between bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={DAY_ANNOUNCEMENT_MS / 1000}
        accent="bone"
      />

      <div className="flex items-center justify-between gap-2 border-b border-hairline px-5 py-1.5">
        <span className="truncate text-[13px] font-medium text-stone">
          Morning · Night {roundNumber} results
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-2.5 text-[12px] font-semibold text-stone hover:text-bone"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost ? (
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          ) : !onOpenRolePeek ? (
            <div className="h-12" />
          ) : null}
        </div>
      </div>

      <div className="ledger-scroll animate-fade-up min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 flex flex-col">
        <div className="my-auto border-y border-edge py-6 text-center">
          {victimName && outcome ? (
            <EliminationResult outcome={outcome} mode={snapshot.config.gameMode} />
          ) : (
            <div className="relative overflow-hidden py-4">
              <div
                aria-hidden="true"
                className="animate-sun-spin pointer-events-none mx-auto -mb-24 h-36 w-36 opacity-25"
                style={{
                  background:
                    'repeating-conic-gradient(from 0deg, #ead2a7 0deg 8deg, transparent 8deg 30deg)',
                  maskImage: 'radial-gradient(circle, black 22%, transparent 72%)',
                  WebkitMaskImage: 'radial-gradient(circle, black 22%, transparent 72%)',
                }}
              />
              <Sunrise className="relative mx-auto mb-4 size-12 text-ochre" strokeWidth={1.35} aria-hidden="true" />
              <h1 className="relative font-display text-[clamp(32px,10.5vw,50px)] leading-[0.96] tracking-[-0.02em] text-bone">
                No one was killed
              </h1>
            </div>
          )}
        </div>
      </div>

      <div className="safe-bottom border-t border-hairline px-4 pt-4 sm:px-5">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {me.isHost ? (
          <div className="space-y-2.5">
            <Button
              variant="bone"
              loading={advancing}
              onClick={() => {
                void handleStartDiscussion();
              }}
            >
              Start discussion
            </Button>
            <p className="font-mono tabular-nums text-center text-[12px] text-stone">
              Discussion in {secondsLeft}s
            </p>
          </div>
        ) : (
          <span className="font-mono tabular-nums text-[12px] text-stone">
            Discussion in {secondsLeft}s
          </span>
        )}
      </div>
    </div>
  );
}
