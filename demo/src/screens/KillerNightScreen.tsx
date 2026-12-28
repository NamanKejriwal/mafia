import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { DemoPlayer, KillerSignal, SIGNAL_OPTIONS } from '../demoData';
import { PlayerCard } from '../components/PlayerCard';
import { TimeBar } from '../components/TimeBar';
import { WakeBufferGate } from '../components/WakeBufferGate';

interface KillerNightScreenProps {
  players: DemoPlayer[];
  skipGate: boolean;
  offlineTeammate: boolean;
  onPhaseDone?: () => void;
}

export function KillerNightScreen({
  players,
  skipGate,
  offlineTeammate,
  onPhaseDone,
}: KillerNightScreenProps) {
  const [gateOpen, setGateOpen] = useState(skipGate);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [myPick, setMyPick] = useState<string | null>('p8');
  const [mySignal, setMySignal] = useState<KillerSignal | null>('POLICE_Q');
  const [teammatePick, setTeammatePick] = useState<string>('p4');

  const eligible = players.filter((p) => p.isAlive && p.role !== 'KILLER');
  const livingKillers = players.filter((p) => p.isAlive && p.role === 'KILLER');
  const rahul = livingKillers.find((k) => k.id === 'p3');
  const sam = livingKillers.find((k) => k.id === 'p6');

  // Early lock requires ALL living Killers (U-01)
  const isUnanimous = Boolean(myPick) && !offlineTeammate && myPick === teammatePick;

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

  const handleToggleSignal = (sig: KillerSignal) => {
    if (!myPick || isUnanimous) return;
    setMySignal((prev) => (prev === sig ? null : sig));
  };

  if (!gateOpen) {
    return (
      <WakeBufferGate
        roleLabel="Killers,"
        onReady={() => setGateOpen(true)}
      />
    );
  }

  if (isUnanimous) {
    const lockedPlayer = eligible.find((p) => p.id === myPick);
    return (
      <div className="flex h-full flex-col bg-[#090909]">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={30} accent="vermilion" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="font-mono tabular-nums text-[12px] text-[#6e6a62]">
            0:{String(secondsLeft).padStart(2, '0')}
          </p>
          <h2 className="font-display mt-3 text-[44px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Locked on {lockedPlayer?.name}.
          </h2>
          <p className="mt-3 max-w-[240px] text-[14px] leading-relaxed text-[#a19b91]">
            Close your eyes and wait for the voice to end the turn.
          </p>
          <button
            type="button"
            onClick={() => setTeammatePick(myPick === 'p4' ? 'p8' : 'p4')}
            className="mt-8 cursor-pointer text-[12px] text-[#6e6a62] underline underline-offset-4 hover:text-[#f2ede4]"
          >
            Reset lock (demo)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#111110]">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={30}
        accent={secondsLeft <= 8 ? 'ochre' : 'vermilion'}
      />

      <div className="flex items-end justify-between border-b border-[#282622] px-5 pt-4 pb-3">
        <div>
          <h2 className="font-display text-[34px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            Pick a target
          </h2>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            {myPick === teammatePick ? '1 more Killer needed to lock.' : 'Match picks to lock. Ties kill nobody.'}
          </p>
        </div>
        <span className="font-mono tabular-nums text-[20px] font-medium text-[#f2ede4]">
          0:{String(secondsLeft).padStart(2, '0')}
        </span>
      </div>

      <div className="ledger-scroll flex-1 overflow-y-auto">
        {eligible.map((p, idx) => {
          const isMine = myPick === p.id;
          const isTeammate = teammatePick === p.id;
          const activeChipLabel =
            isMine && mySignal
              ? SIGNAL_OPTIONS.find((s) => s.id === mySignal)?.label
              : null;
          return (
            <PlayerCard
              key={p.id}
              index={idx}
              selectionGroupId="killer-rail"
              name={p.name}
              selected={isMine}
              tone="vermilion"
              onClick={() => setMyPick(p.id)}
            >
              {(isMine || isTeammate) && (
                <div className="flex flex-wrap gap-1.5 pl-16">
                  {isMine && (
                    <motion.span
                      layoutId="killer-pick-you"
                      transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                      className="rounded-[6px] bg-[#d43b2c] px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4]"
                    >
                      You{activeChipLabel ? ` · ${activeChipLabel}` : ''}
                    </motion.span>
                  )}
                  {isTeammate && rahul && (
                    <motion.span
                      layoutId="killer-pick-rahul"
                      transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                      className="rounded-[6px] border border-[#3a362f] bg-[#22201d] px-2 py-0.5 text-[11px] font-semibold text-[#f2ede4]"
                    >
                      {rahul.name}
                    </motion.span>
                  )}
                </div>
              )}
            </PlayerCard>
          );
        })}

        <div className="px-5 py-3">
          <button
            type="button"
            onClick={() => setTeammatePick(teammatePick === 'p4' ? 'p8' : 'p4')}
            className="cursor-pointer text-[12px] text-[#6e6a62] underline underline-offset-4 hover:text-[#a19b91]"
          >
            Simulate Rahul switching pick (demo)
          </button>
        </div>
      </div>

      {/* Silent Signal Chips */}
      <div className="border-t border-[#282622] bg-[#161513] px-5 pt-3.5 pb-5">
        <p className="mb-2 text-[12px] text-[#a19b91]">Quick signal (silent)</p>
        <div className="grid grid-cols-2 gap-2">
          {SIGNAL_OPTIONS.map((sig) => {
            const active = mySignal === sig.id && Boolean(myPick);
            return (
              <button
                key={sig.id}
                type="button"
                disabled={!myPick}
                onClick={() => handleToggleSignal(sig.id)}
                className={`tactile-press min-h-[42px] cursor-pointer rounded-[10px] border text-[13px] font-medium ${
                  active
                    ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                    : 'border-[#33302b] bg-transparent text-[#d8d2c8] hover:bg-[#22201d]'
                } ${!myPick ? 'cursor-not-allowed opacity-40' : ''}`}
              >
                {sig.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between text-[12px] text-[#6e6a62]">
          {offlineTeammate && sam ? (
            <span className="inline-flex items-center gap-1.5 text-[#c89b3c]">
              <WifiOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              {sam.name} offline (max taps at 0:00)
            </span>
          ) : (
            <span>Match Rahul’s pick to lock early.</span>
          )}
          {onPhaseDone && (
            <button
              type="button"
              onClick={onPhaseDone}
              className="cursor-pointer font-medium text-[#f2ede4] underline underline-offset-4"
            >
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
