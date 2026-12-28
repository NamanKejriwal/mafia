import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import { ROLE_META, Role } from '../demoData';
import { TactileButton } from '../components/TactileButton';

interface RoleRevealScreenProps {
  role: Role;
  fellowKillers: string[];
  onConfirmed: () => void;
}

export function RoleRevealScreen({
  role,
  fellowKillers,
  onConfirmed,
}: RoleRevealScreenProps) {
  const [holding, setHolding] = useState(false);
  const [hasPeeked, setHasPeeked] = useState(false);
  const [tapHint, setTapHint] = useState(false);
  const [acked, setAcked] = useState(false);

  const meta = ROLE_META[role];
  const cornerMark =
    role === 'KILLER' ? 'K' : role === 'DOCTOR' ? 'D' : role === 'POLICE' ? 'P' : 'V';

  const startHold = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      setHolding(false);
      return;
    }
    setTapHint(false);
    setHolding(true);
    setHasPeeked(true);
  };

  // Instant zero-ms snap-mask on release (zero leaking frames!)
  const endHold = () => {
    if (holding) {
      setHolding(false);
    } else {
      setTapHint(true);
      window.setTimeout(() => setTapHint(false), 1600);
    }
  };

  if (acked) {
    return (
      <div className="flex h-full flex-col justify-center bg-[#111110] px-6 text-center">
        <div className="mx-auto mb-5 flex h-10 w-10 items-center justify-center rounded-full bg-[#3b8c5e] text-[#f2ede4]">
          <Check className="h-5 w-5" strokeWidth={2.5} />
        </div>
        <h2 className="font-display text-[42px] leading-none tracking-[-0.02em] text-[#f2ede4]">
          You’re ready.
        </h2>
        <p className="mt-3 text-[14px] text-[#a19b91]">
          Waiting for other players (6 of 8 ready).
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110] px-6 pt-10 pb-6">
      <div className="text-center">
        <h1 className="font-display text-[42px] leading-none tracking-[-0.02em] text-[#f2ede4]">
          Your secret role
        </h1>
        <p className="mt-2 text-[13px] text-[#a19b91]">
          Keep your screen shielded from nearby eyes.
        </p>
      </div>

      {/* Physical Double-Framed Parlor Playing Card with clip-path Hold Curtain */}
      <div className="flex flex-col items-center gap-4">
        <motion.div
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={() => setHolding(false)}
          onPointerLeave={() => setHolding(false)}
          animate={tapHint ? { x: [0, -6, 6, -3, 3, 0] } : { x: 0 }}
          transition={{ duration: 0.25 }}
          className="relative h-[356px] w-full max-w-[272px] cursor-pointer touch-none select-none overflow-hidden rounded-[16px] border border-[#3a362f] bg-[#1a1917] p-2.5"
        >
          {/* Face-Down Sealed Print */}
          <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] border border-[#2f2c27] px-6 text-center">
            <span className="font-display text-[30px] tracking-[0.08em] text-[#f2ede4]">
              MAFIA
            </span>
            <span className="my-4 h-[1px] w-10 bg-[#3a362f]" />
            <p className="text-[14px] font-medium text-[#a19b91]">
              Press and hold to peek
            </p>
            <p className="mt-1 text-[12px] text-[#6e6a62]">
              Hides instantly when you let go
            </p>
          </div>

          {/* Face-Up Secret Role — Revealed via CSS clip-path curtain (320ms open, 0ms instant close) */}
          <div
            className={`absolute inset-2.5 flex flex-col justify-between rounded-[10px] border bg-[#f2ede4] p-5 text-[#111110] ${
              role === 'KILLER'
                ? 'border-[#d43b2c]'
                : role === 'DOCTOR'
                  ? 'border-[#3b8c5e]'
                  : role === 'POLICE'
                    ? 'border-[#c89b3c]'
                    : 'border-[#c8c1b4]'
            } ${holding ? 'reveal-curtain-open' : 'reveal-curtain-closed'}`}
          >
            <div className="flex items-start justify-between">
              <span className="font-display text-[26px] leading-none font-normal">
                {cornerMark}
              </span>
              <span
                className={`text-[11px] font-bold tracking-[0.08em] uppercase ${
                  role === 'KILLER'
                    ? 'text-[#b3261a]'
                    : role === 'DOCTOR'
                      ? 'text-[#286b45]'
                      : role === 'POLICE'
                        ? 'text-[#8c681c]'
                        : 'text-[#5c5850]'
                }`}
              >
                {meta.teamLabel}
              </span>
            </div>

            <div className="text-center">
              <h2 className="font-display text-[56px] leading-[0.9] tracking-[-0.02em] text-[#111110]">
                {meta.title}
              </h2>
              <p className="mx-auto mt-3 max-w-[190px] text-[13px] leading-snug text-[#3d3a35]">
                {meta.summary}
              </p>
            </div>

            <div className="flex items-end justify-between border-t border-[#d8d0c3] pt-2.5">
              <span className="text-[11px] font-medium text-[#5c5850]">
                {role === 'KILLER'
                  ? fellowKillers.length > 0
                    ? `With: ${fellowKillers.join(', ')}`
                    : 'Only you'
                  : 'Release to hide'}
              </span>
              <span className="font-display rotate-180 text-[26px] leading-none">
                {cornerMark}
              </span>
            </div>
          </div>
        </motion.div>

        <p
          className={`min-h-[18px] text-[12px] font-medium ${
            tapHint ? 'text-[#c89b3c]' : 'text-[#6e6a62]'
          }`}
        >
          {tapHint
            ? 'Keep your finger pressed down to peek.'
            : hasPeeked
              ? 'Hold again anytime before confirming.'
              : 'No sound or vibration will play.'}
        </p>
      </div>

      <div className="pt-4">
        <TactileButton
          variant="bone"
          disabled={!hasPeeked}
          onClick={() => {
            setAcked(true);
            window.setTimeout(onConfirmed, 500);
          }}
        >
          I’ve seen my role — ready
        </TactileButton>
      </div>
    </div>
  );
}
