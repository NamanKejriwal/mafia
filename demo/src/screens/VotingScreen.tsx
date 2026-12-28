import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Settings2 } from 'lucide-react';
import { DemoPlayer } from '../demoData';
import { PlayerCard } from '../components/PlayerCard';
import { TactileButton } from '../components/TactileButton';
import { TimeBar } from '../components/TimeBar';

interface VotingScreenProps {
  players: DemoPlayer[];
  isHost: boolean;
  isDeadSpectator: boolean;
  tieRound: 'INITIAL' | 'RUNOFF' | 'FULL_REVOTE';
  onOpenHostMenu: () => void;
  onVotingDone?: () => void;
}

export function VotingScreen({
  players,
  isHost,
  isDeadSpectator,
  tieRound,
  onOpenHostMenu,
  onVotingDone,
}: VotingScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(48);
  const [selected, setSelected] = useState<string | 'SKIP' | null>(null);
  const [locked, setLocked] = useState(false);
  const [votesCast, setVotesCast] = useState(4);
  const totalLiving = players.filter((p) => p.isAlive).length;

  const livingNonSelf = players.filter((p) => p.isAlive && !p.isHost);
  const candidates =
    tieRound === 'RUNOFF' ? livingNonSelf.slice(0, 2) : livingNonSelf;

  useEffect(() => {
    setSelected(null);
    setLocked(false);
    setSecondsLeft(tieRound === 'INITIAL' ? 48 : 60);
  }, [tieRound]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const selectedLabel =
    selected === 'SKIP'
      ? 'Skip'
      : candidates.find((c) => c.id === selected)?.name ?? '';

  const headerTitle =
    tieRound === 'INITIAL'
      ? 'Vote · Round 1'
      : tieRound === 'RUNOFF'
        ? 'Runoff · Round 2'
        : 'Revote · Round 2';

  if (isDeadSpectator || locked) {
    return (
      <div className="flex h-full flex-col bg-[#111110]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={60} accent="bone" />
        <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3">
          <span className="text-[13px] font-medium text-[#a19b91]">{headerTitle}</span>
          <span className="font-mono tabular-nums text-[15px] font-medium text-[#f2ede4]">
            0:{String(secondsLeft).padStart(2, '0')}
          </span>
        </div>

        <div className="flex flex-1 flex-col justify-center px-6">
          <h2 className="font-display text-[46px] leading-[0.96] tracking-[-0.02em] text-[#f2ede4]">
            {isDeadSpectator ? 'Watching vote.' : 'Vote locked.'}
          </h2>
          <p className="mt-3 max-w-[260px] text-[15px] leading-relaxed text-[#a19b91]">
            {isDeadSpectator
              ? 'You are eliminated. Spectators cannot vote.'
              : `Your secret choice (${selectedLabel}) is recorded until voting closes.`}
          </p>
          <div className="mt-6 max-w-[260px]">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] text-[#a19b91]">Ballots received</span>
              <span className="font-mono tabular-nums text-[15px] font-medium text-[#c89b3c] flex items-baseline gap-1">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={votesCast}
                    initial={{ y: 6, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -6, opacity: 0 }}
                    transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
                    className="inline-block"
                  >
                    {votesCast}
                  </motion.span>
                </AnimatePresence>
                <span>of {totalLiving}</span>
              </span>
            </div>
            <div className="mt-2 h-[2px] w-full overflow-hidden bg-[#282622]">
              <div
                className="h-full w-full origin-left bg-[#c89b3c]"
                style={{
                  transform: `scaleX(${totalLiving > 0 ? Math.min(1, votesCast / totalLiving) : 0})`,
                  transition: 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)',
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => setVotesCast((c) => (c >= totalLiving ? 4 : c + 1))}
              className="mt-3 cursor-pointer text-[12px] text-[#6e6a62] underline underline-offset-4 hover:text-[#f2ede4]"
            >
              Simulate live vote (demo)
            </button>
          </div>
          {onVotingDone && (
            <div className="mt-8">
              <button
                type="button"
                onClick={onVotingDone}
                className="cursor-pointer text-[13px] font-medium text-[#a19b91] underline underline-offset-4 hover:text-[#f2ede4]"
              >
                Finish match (demo)
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={60}
        accent={tieRound === 'INITIAL' ? 'bone' : 'ochre'}
      />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who gets voted out?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            {headerTitle} · Secret until close
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="font-mono tabular-nums text-[18px] font-medium text-[#f2ede4]">
            0:{String(secondsLeft).padStart(2, '0')}
          </span>
          {isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#33302b] text-[#f2ede4]"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {tieRound !== 'INITIAL' && (
          <div className="border-b border-[#282622] bg-[#1a1711] px-5 py-3 text-[13px] text-[#e6c373]">
            {tieRound === 'RUNOFF'
              ? 'Tie vote. Choose from tied players or skip.'
              : 'Tie vote. Full revote among all living players.'}
          </div>
        )}

        {candidates.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
            selectionGroupId="vote-rail"
            name={p.name}
            selected={selected === p.id}
            tone="vermilion"
            onClick={() => setSelected(p.id)}
          />
        ))}

        {/* Prominent Skip row — ALWAYS enabled including RUNOFF (U-04) */}
        <div className="px-5 py-4">
          <button
            type="button"
            onClick={() => setSelected('SKIP')}
            className={`tactile-press flex min-h-[54px] w-full cursor-pointer items-center justify-between rounded-[10px] border border-dashed px-4 text-left ${
              selected === 'SKIP'
                ? 'border-[#c89b3c] bg-[#1f1c14] text-[#f2ede4]'
                : 'border-[#3a362f] text-[#d8d2c8] hover:bg-[#1a1917]'
            }`}
          >
            <div>
              <p className="text-[14px] font-semibold">Skip — vote nobody</p>
              <p className="text-[12px] text-[#a19b91]">
                Nobody leaves if Skip ties or wins
              </p>
            </div>
            {selected === 'SKIP' && (
              <span className="text-[12px] font-semibold text-[#c89b3c]">Selected</span>
            )}
          </button>
        </div>
      </div>

      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        <TactileButton
          variant={selected === 'SKIP' ? 'ochre' : 'vermilion'}
          disabled={!selected}
          onClick={() => {
            setVotesCast((c) => Math.min(totalLiving, c + 1));
            setLocked(true);
          }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={selected ?? 'empty'}
              initial={{ y: 5, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -5, opacity: 0 }}
              transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
              className="inline-block"
            >
              {selected ? `Lock vote: ${selectedLabel}` : 'Select a choice'}
            </motion.span>
          </AnimatePresence>
        </TactileButton>
      </div>
    </div>
  );
}
