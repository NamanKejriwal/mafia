import { Settings2 } from 'lucide-react';
import { DemoPlayer, TIMELINE_RECORDS, Winner } from '../demoData';
import { TactileButton } from '../components/TactileButton';

interface GameOverScreenProps {
  winner: Winner;
  players: DemoPlayer[];
  isHost: boolean;
  onPlayAgain: () => void;
  onOpenHostMenu: () => void;
}

export function GameOverScreen({
  winner,
  players,
  isHost,
  onPlayAgain,
  onOpenHostMenu,
}: GameOverScreenProps) {
  const heading =
    winner === 'CITY'
      ? 'City wins.'
      : winner === 'MAFIA'
        ? 'Mafia wins.'
        : 'Game ended.';

  const accentText =
    winner === 'CITY'
      ? 'text-[#3b8c5e]'
      : winner === 'MAFIA'
        ? 'text-[#d43b2c]'
        : 'text-[#c89b3c]';

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3">
        <span className="text-[13px] font-medium text-[#a19b91]">Game over</span>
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
        {/* Clean Editorial Result Masthead (No rainbow confetti!) */}
        <div className="border-b border-[#282622] px-5 py-7">
          <h1
            className={`font-display text-[58px] leading-[0.92] tracking-[-0.02em] ${accentText}`}
          >
            {heading}
          </h1>
          <p className="mt-2.5 text-[14px] text-[#a19b91]">
            14 minutes · 2 nights played
          </p>
        </div>

        {/* Hairline Role Ledger */}
        <section className="border-b border-[#282622]">
          <p className="border-b border-[#282622] px-5 py-2.5 text-[12px] font-medium text-[#a19b91]">
            All roles
          </p>
          <div className="divide-y divide-[#282622]">
            {players.map((p) => (
              <div
                key={p.id}
                className="grid min-h-[46px] grid-cols-[1fr_auto_auto] items-center gap-4 px-5 text-[14px]"
              >
                <span className="font-medium text-[#f2ede4]">{p.name}</span>
                <span className="text-[12px] font-medium text-[#a19b91] capitalize">
                  {p.role.toLowerCase()}
                </span>
                <span
                  className={`w-[68px] text-right text-[12px] ${
                    p.isAlive ? 'text-[#3b8c5e]' : 'text-[#6e6a62]'
                  }`}
                >
                  {p.isAlive ? 'Alive' : (p.eliminatedAt ?? 'Out').replace('✕ ', '')}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Clean Timeline (Strictly ZERO Killer taps or signal chips!) */}
        <section className="px-5 py-5">
          <p className="mb-3 text-[12px] font-medium text-[#a19b91]">
            Match timeline
          </p>
          <div className="divide-y divide-[#282622]">
            {TIMELINE_RECORDS.map((entry) => (
              <div key={entry.id} className="py-3 first:pt-0">
                <p className="font-mono text-[11px] font-medium text-[#c89b3c]">
                  {entry.tag}
                </p>
                <p className="mt-0.5 text-[14px] font-medium text-[#f2ede4]">
                  {entry.headline}
                </p>
                <p className="mt-0.5 text-[12px] text-[#a19b91]">{entry.detail}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[12px] text-[#6e6a62]">
            Private Killer taps and signal chips are never saved or shown.
          </p>
        </section>
      </div>

      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        {isHost ? (
          <TactileButton variant="bone" onClick={onPlayAgain}>
            Play again with same group
          </TactileButton>
        ) : (
          <div className="flex min-h-[52px] items-center justify-center text-[14px] text-[#a19b91]">
            Waiting for host to start the next round.
          </div>
        )}
      </div>
    </div>
  );
}
