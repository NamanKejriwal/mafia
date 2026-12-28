import { useEffect, useState } from 'react';
import { Settings2 } from 'lucide-react';
import { DemoPlayer, GameMode } from '../demoData';
import { TactileButton } from '../components/TactileButton';
import { TimeBar } from '../components/TimeBar';

interface DiscussionScreenProps {
  dayNumber: number;
  players: DemoPlayer[];
  isHost: boolean;
  gameMode: GameMode;
  onOpenHostMenu: () => void;
  onEndDiscussion: () => void;
}

export function DiscussionScreen({
  dayNumber,
  players,
  isHost,
  gameMode,
  onOpenHostMenu,
  onEndDiscussion,
}: DiscussionScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(161);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const alive = players.filter((p) => p.isAlive);
  const dead = players.filter((p) => !p.isAlive);
  const isFinalStretch = secondsLeft <= 15;
  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={180}
        accent={isFinalStretch ? 'vermilion' : 'bone'}
      />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Day {dayNumber} discussion
        </span>
        {isHost && (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-2.5 text-[12px] font-semibold text-[#f2ede4]"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Host
          </button>
        )}
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {/* Oversized Arm's-Length Timer */}
        <div className="border-b border-[#282622] px-5 py-7">
          <div
            className={`font-mono tabular-nums text-[68px] leading-none font-medium tracking-[-0.03em] transition-colors ${
              isFinalStretch ? 'text-[#d43b2c]' : 'text-[#f2ede4]'
            }`}
          >
            {mins}:{secs}
          </div>
          <p className="mt-3 text-[15px] text-[#a19b91]">
            Talk face-to-face. Put phones down.
          </p>
          <button
            type="button"
            onClick={() => setSecondsLeft((s) => (s <= 15 ? 161 : 12))}
            className="mt-2 cursor-pointer text-[12px] text-[#6e6a62] underline underline-offset-4 hover:text-[#a19b91]"
          >
            Preview final 15s (demo)
          </button>
        </div>

        {/* Alive Ledger */}
        <section className="border-b border-[#282622]">
          <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
            Alive ({alive.length})
          </p>
          <div className="grid grid-cols-2 divide-x divide-[#282622]">
            {alive.map((p, idx) => (
              <div
                key={p.id}
                className={`flex min-h-[46px] items-center justify-between px-5 text-[14px] font-medium text-[#f2ede4] ${
                  idx < alive.length - 2 ? 'border-b border-[#282622]' : ''
                }`}
              >
                <span className="truncate">{p.name}</span>
                {p.isHost && (
                  <span className="text-[11px] text-[#a19b91]">You</span>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Eliminated */}
        {dead.length > 0 && (
          <section>
            <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#6e6a62]">
              Eliminated ({dead.length})
            </p>
            <div className="divide-y divide-[#282622]">
              {dead.map((p) => (
                <div
                  key={p.id}
                  className="flex min-h-[44px] items-center justify-between px-5 text-[14px] text-[#6e6a62]"
                >
                  <span className="line-through">{p.name}</span>
                  <span className="text-[12px]">
                    {gameMode === 'CLASSIC'
                      ? 'Hidden'
                      : gameMode === 'ROLE_REVEAL'
                        ? p.role
                        : p.role === 'KILLER'
                          ? 'Killer'
                          : 'Not killer'}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        {isHost ? (
          <TactileButton variant="bone" onClick={onEndDiscussion}>
            End discussion and vote
          </TactileButton>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-[#a19b91]">
            Voting opens when the timer ends.
          </div>
        )}
      </div>
    </div>
  );
}
