import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DemoPlayer } from '../demoData';
import { PlayerCard } from '../components/PlayerCard';
import { TactileButton } from '../components/TactileButton';
import { TimeBar } from '../components/TimeBar';
import { WakeBufferGate } from '../components/WakeBufferGate';

interface DoctorNightScreenProps {
  players: DemoPlayer[];
  skipGate: boolean;
  onPhaseDone?: () => void;
}

export function DoctorNightScreen({
  players,
  skipGate,
  onPhaseDone,
}: DoctorNightScreenProps) {
  const [gateOpen, setGateOpen] = useState(skipGate);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [selected, setSelected] = useState<string | null>(null);
  const [lockedId, setLockedId] = useState<string | null>(null);

  const living = players.filter((p) => p.isAlive);
  const chosenPlayer = living.find((p) => p.id === (lockedId ?? selected));

  useEffect(() => {
    setGateOpen(skipGate);
  }, [skipGate]);

  useEffect(() => {
    if (!gateOpen) return;
    setSecondsLeft(30);
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [gateOpen]);

  if (!gateOpen) {
    return (
      <WakeBufferGate
        roleLabel="Doctor,"
        onReady={() => setGateOpen(true)}
      />
    );
  }

  if (lockedId) {
    return (
      <div className="flex h-full flex-col bg-[#090909]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={30} accent="sage" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="font-mono tabular-nums text-[12px] text-[#6e6a62]">
            0:{String(secondsLeft).padStart(2, '0')}
          </p>
          <h2 className="font-display mt-3 text-[44px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Protecting {chosenPlayer?.name}.
          </h2>
          <p className="mt-3 max-w-[240px] text-[14px] leading-relaxed text-[#a19b91]">
            Close your eyes and wait for the voice to end your turn.
          </p>
          {onPhaseDone && (
            <button
              type="button"
              onClick={onPhaseDone}
              className="mt-8 cursor-pointer text-[12px] text-[#a19b91] underline underline-offset-4 hover:text-[#f2ede4]"
            >
              Next phase
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={30} accent="sage" />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who will you save?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            You can save yourself or repeat a player.
          </p>
        </div>
        <span className="font-mono tabular-nums text-[20px] font-medium text-[#f2ede4]">
          0:{String(secondsLeft).padStart(2, '0')}
        </span>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {living.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
            selectionGroupId="doctor-rail"
            name={p.name}
            subtitle={p.id === 'p2' ? 'You' : undefined}
            selected={selected === p.id}
            tone="sage"
            onClick={() => setSelected(p.id)}
          />
        ))}
      </div>

      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        <TactileButton
          variant="sage"
          disabled={!selected}
          onClick={() => setLockedId(selected)}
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
              {selected ? `Protect ${chosenPlayer?.name}` : 'Select a player'}
            </motion.span>
          </AnimatePresence>
        </TactileButton>
      </div>
    </div>
  );
}
