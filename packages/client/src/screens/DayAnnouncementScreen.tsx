import { useState } from 'react';
import { AlertCircle, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, DAY_ANNOUNCEMENT_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface DayAnnouncementScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

export function DayAnnouncementScreen({
  snapshot,
  onOpenHostMenu,
}: DayAnnouncementScreenProps) {
  const { publicHistory, roundNumber, config, me, phaseEndsAt, isPaused } = snapshot;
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
  const revealText = (() => {
    if (!victimName) return null;
    if (config.gameMode === 'ROLE_REVEAL' && outcome?.revealedRole) {
      return `Role: ${outcome.revealedRole.charAt(0)}${outcome.revealedRole.slice(1).toLowerCase()}`;
    }
    if (config.gameMode === 'KILLER_REVEAL' && outcome?.revealedIsKiller !== undefined) {
      return outcome.revealedIsKiller ? 'Team check: Killer' : 'Team check: Not a killer';
    }
    return 'Role hidden (Classic mode)';
  })();

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={DAY_ANNOUNCEMENT_MS / 1000}
        accent="bone"
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-1.5">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Morning · After night {roundNumber}
        </span>
        {me.isHost ? (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-3 text-[12px] font-semibold text-[#f2ede4]"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Host
          </button>
        ) : (
          <div className="h-12" />
        )}
      </div>

      <div className="animate-fade-up px-6">
        <div className="border-y border-[#33302b] py-10 text-left">
          {victimName ? (
            <>
              <h1 className="font-display text-[56px] leading-[0.94] tracking-[-0.02em] text-[#f2ede4]">
                {victimName} was eliminated.
              </h1>
              {revealText && (
                <p className="mt-4 text-[15px] font-medium text-[#c89b3c]">{revealText}</p>
              )}
            </>
          ) : (
            <>
              <h1 className="font-display text-[52px] leading-[0.96] tracking-[-0.02em] text-[#f2ede4]">
                Nobody died last night.
              </h1>
              <p className="mt-4 text-[15px] font-medium text-[#3b8c5e]">
                Every player woke up safely.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="safe-bottom border-t border-[#282622] px-5 pt-4">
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
            <p className="font-mono tabular-nums text-center text-[12px] text-[#a19b91]">
              Discussion in {secondsLeft}s
            </p>
          </div>
        ) : (
          <span className="font-mono tabular-nums text-[12px] text-[#a19b91]">
            Discussion in {secondsLeft}s
          </span>
        )}
      </div>
    </div>
  );
}
