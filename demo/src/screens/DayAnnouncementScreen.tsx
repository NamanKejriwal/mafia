import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Settings2, Volume2 } from 'lucide-react';
import { GameMode, speakAnnouncement } from '../demoData';
import { TimeBar } from '../components/TimeBar';

interface DayAnnouncementScreenProps {
  nightNumber: number;
  victimName: string | null;
  victimRole: string;
  victimIsKiller: boolean;
  gameMode: GameMode;
  isHost: boolean;
  volume: number;
  onOpenHostMenu: () => void;
  onContinue: () => void;
}

export function DayAnnouncementScreen({
  nightNumber,
  victimName,
  victimRole,
  victimIsKiller,
  gameMode,
  isHost,
  volume,
  onOpenHostMenu,
  onContinue,
}: DayAnnouncementScreenProps) {
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    setCountdown(5);
    const id = window.setInterval(() => {
      setCountdown((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [victimName, gameMode]);

  const revealText =
    gameMode === 'CLASSIC'
      ? 'Role hidden (Classic mode)'
      : gameMode === 'ROLE_REVEAL'
        ? `Role: ${victimRole}`
        : victimIsKiller
          ? 'Team check: Killer'
          : 'Team check: Not a killer';

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110]">
      <TimeBar secondsLeft={countdown} totalSeconds={5} accent="bone" />

      <div className="flex items-center justify-between border-b border-[#282622] px-5 py-3">
        <span className="text-[13px] font-medium text-[#a19b91]">
          Morning · After night {nightNumber}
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

      {/* Broadsheet Headline */}
      <motion.div
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
        className="px-6"
      >
        <div className="border-y border-[#33302b] py-10 text-left">
          {victimName ? (
            <>
              <h1 className="font-display text-[56px] leading-[0.94] tracking-[-0.02em] text-[#f2ede4]">
                {victimName} was eliminated.
              </h1>
              <p className="mt-4 text-[15px] font-medium text-[#c89b3c]">{revealText}</p>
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

        {isHost && (
          <button
            type="button"
            onClick={() =>
              speakAnnouncement(
                victimName
                  ? `Last night, ${victimName} was eliminated.`
                  : 'Nobody was eliminated last night.',
                volume
              )
            }
            className="tactile-press mt-5 inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-[#a19b91] underline underline-offset-4 hover:text-[#f2ede4]"
          >
            <Volume2 className="h-4 w-4" strokeWidth={1.75} />
            Speak headline (TTS preview)
          </button>
        )}
      </motion.div>

      <div className="flex items-center justify-between border-t border-[#282622] px-5 py-5">
        <span className="font-mono tabular-nums text-[12px] text-[#a19b91]">
          Discussion in {countdown}s
        </span>
        <button
          type="button"
          onClick={onContinue}
          className="cursor-pointer text-[13px] font-semibold text-[#f2ede4] underline underline-offset-4"
        >
          Skip to discussion
        </button>
      </div>
    </div>
  );
}
