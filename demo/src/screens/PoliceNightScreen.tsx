import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DemoPlayer, playStampThud } from '../demoData';
import { PlayerCard } from '../components/PlayerCard';
import { TactileButton } from '../components/TactileButton';
import { TimeBar } from '../components/TimeBar';
import { WakeBufferGate } from '../components/WakeBufferGate';

interface PoliceNightScreenProps {
  players: DemoPlayer[];
  skipGate: boolean;
  volume: number;
  onPhaseDone?: () => void;
}

export function PoliceNightScreen({
  players,
  skipGate,
  volume,
  onPhaseDone,
}: PoliceNightScreenProps) {
  const [gateOpen, setGateOpen] = useState(skipGate);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [selected, setSelected] = useState<string | null>(null);
  const [investigatedId, setInvestigatedId] = useState<string | null>(null);

  const eligible = players.filter((p) => p.isAlive && p.id !== 'p4');
  const chosenPlayer = eligible.find((p) => p.id === (investigatedId ?? selected));
  const isKiller = chosenPlayer?.role === 'KILLER';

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

  const handleInvestigate = () => {
    if (!selected) return;
    setInvestigatedId(selected);
    playStampThud(volume);
  };

  if (!gateOpen) {
    return (
      <WakeBufferGate
        roleLabel="Police,"
        onReady={() => setGateOpen(true)}
      />
    );
  }

  if (investigatedId && chosenPlayer) {
    return (
      <div className="flex h-full flex-col bg-[#111110]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={30} accent="ochre" />

        <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3.5">
          <span className="text-[13px] font-medium text-[#a19b91]">
            Stays visible until turn ends
          </span>
          <span className="font-mono tabular-nums text-[18px] font-medium text-[#f2ede4]">
            0:{String(secondsLeft).padStart(2, '0')}
          </span>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          {/* Stark broadsheet verdict — crisp scale settle, no cartoonish tilt */}
          <div className="w-full max-w-[300px] border-y border-[#33302b] py-10">
            <h2 className="font-display text-[52px] leading-none tracking-[-0.02em] text-[#f2ede4]">
              {chosenPlayer.name}
            </h2>

            <motion.div
              initial={{ scale: 1.2, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
              className={`mx-auto mt-6 inline-block rounded-[8px] border-2 px-5 py-2 text-[15px] font-bold tracking-[0.12em] uppercase ${
                isKiller
                  ? 'border-[#d43b2c] bg-[#d43b2c]/12 text-[#ef8d82]'
                  : 'border-[#3b8c5e] bg-[#3b8c5e]/12 text-[#7dd3a2]'
              }`}
            >
              {isKiller ? 'Killer' : 'Not a killer'}
            </motion.div>

            <p className="mt-5 text-[14px] text-[#a19b91]">
              {isKiller
                ? `${chosenPlayer.name} belongs to the Mafia team.`
                : `${chosenPlayer.name} is not a Killer.`}
            </p>
          </div>

          <p className="mt-6 text-[13px] text-[#6e6a62]">
            Close your eyes when ready.
          </p>
          {onPhaseDone && (
            <button
              type="button"
              onClick={onPhaseDone}
              className="mt-6 cursor-pointer text-[12px] font-medium text-[#a19b91] underline underline-offset-4 hover:text-[#f2ede4]"
            >
              Go to dawn
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={30} accent="ochre" />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Who do you suspect?
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            Private result appears right away.
          </p>
        </div>
        <span className="font-mono tabular-nums text-[20px] font-medium text-[#f2ede4]">
          0:{String(secondsLeft).padStart(2, '0')}
        </span>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {eligible.map((p, idx) => (
          <PlayerCard
            key={p.id}
            index={idx}
            selectionGroupId="police-rail"
            name={p.name}
            selected={selected === p.id}
            tone="ochre"
            onClick={() => setSelected(p.id)}
          />
        ))}
        <p className="px-5 py-4 text-[12px] text-[#6e6a62]">
          You cannot investigate yourself.
        </p>
      </div>

      <div className="border-t border-[#282622] bg-[#111110] px-5 pt-3 pb-6">
        <TactileButton
          variant="ochre"
          disabled={!selected}
          onClick={handleInvestigate}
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
              {selected ? `Investigate ${chosenPlayer?.name}` : 'Select a player'}
            </motion.span>
          </AnimatePresence>
        </TactileButton>
      </div>
    </div>
  );
}
