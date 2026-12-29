import { useState, type ReactNode } from 'react';
import { ArrowLeft, Eye, Settings2 } from 'lucide-react';
import type { ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { Emblem } from './EliminationResult.js';
import { defaultWatchGame, type getElimination, spectatorPhase } from './spectator.js';

const variants = {
  candle: { title: "You were killed", emblem: 'candle', color: '#a1b9da' },
  ballot: { title: 'You were voted out', emblem: 'ballot', color: '#dbad57' },
  caught: { title: 'The village caught you', emblem: 'caught', color: '#ef8d82' },
  masked: { title: 'You were voted out', emblem: 'ballot', color: '#dbad57' },
} as const;

interface Props {
  snapshot: ClientGameSnapshot;
  elimination: NonNullable<ReturnType<typeof getElimination>>;
  onOpenHostMenu: () => void;
  children: ReactNode;
}

export function SpectatorScreen({ snapshot, elimination, onOpenHostMenu, children }: Props) {
  const [watching, setWatching] = useState(defaultWatchGame(snapshot.me));
  const { title, emblem, color } = variants[elimination.kind];
  const phase = spectatorPhase(snapshot.phase);
  const night = phase === 'Night';
  const alive = snapshot.players.filter((player) => player.isAlive).length;
  const host = snapshot.me.isHost && (
    <button type="button" onClick={onOpenHostMenu} className="flex min-h-12 items-center gap-2 px-2">
      <Settings2 size={16} aria-hidden="true" /> Host
    </button>
  );

  if (watching) {
    return (
      <div className="flex h-full flex-col">
        <div className={`flex items-center justify-between border-b px-5 text-sm ${night ? 'border-[#171717] bg-sleep text-[#93908a]' : 'border-hairline text-stone'}`}>
          <button type="button" onClick={() => setWatching(false)} className="flex min-h-12 items-center gap-2">
            <ArrowLeft size={16} aria-hidden="true" /> Spectator
          </button>
          {phase === 'Night' && host}
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    );
  }

  return (
    <div className="ledger-scroll flex h-full flex-col overflow-y-auto bg-canvas">
      <header className={`flex min-h-14 shrink-0 items-center justify-between border-b px-5 text-sm ${night ? 'border-[#171717] bg-sleep text-[#93908a]' : 'border-hairline text-stone'}`}>
        <span className="flex items-center gap-2"><Eye size={16} aria-hidden="true" /> Spectator</span>
        {host}
      </header>
      <section className="animate-fade-up my-auto shrink-0 px-6 py-7 text-center">
        <div style={{ color }}>
          <Emblem kind={emblem} />
          <p className="mt-5 text-xs font-semibold uppercase tracking-[0.16em]">
            {elimination.kind === 'candle' ? 'Killed on night' : 'Voted out on day'} {elimination.round}
          </p>
        </div>
        <h1 className="font-display mx-auto mt-4 max-w-[340px] text-[clamp(40px,12vw,54px)] leading-none text-balance text-bone">
          {title}
        </h1>
        <p className="mx-auto mt-5 max-w-[260px] text-sm leading-relaxed text-stone">
          {elimination.kind === 'caught'
            ? 'Stay silent and keep your teammates’ roles secret.'
            : 'Stay silent and keep your role secret.'}
        </p>
        <p className="mx-auto mt-3 max-w-[260px] text-sm text-stone">The final results will open for everyone.</p>
      </section>
      <footer className="safe-bottom shrink-0 px-5">
        <div aria-live="polite" className="mb-5 flex justify-between border-y border-hairline py-4 text-sm">
          <span>Round {snapshot.roundNumber} · {phase}</span>
          <span className="text-stone">{alive} of {snapshot.players.length} alive</span>
        </div>
        <Button onClick={() => setWatching(true)}><Eye size={18} aria-hidden="true" /> Watch game</Button>
      </footer>
    </div>
  );
}
