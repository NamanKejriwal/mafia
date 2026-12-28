import { AnimatePresence, motion } from 'motion/react';
import { TactileButton } from './TactileButton';

export type RecoveryMode = 'NONE' | 'HOST_OFFLINE_PAUSE' | 'AUDIO_BLOCKED' | 'SUPERSEDED' | 'EXPIRED';

interface RecoveryOverlaysProps {
  mode: RecoveryMode;
  hostName: string;
  onResumeAudio: () => void;
  onResumeFromPause: () => void;
  onBackHome: () => void;
  isHost: boolean;
}

export function RecoveryOverlays({
  mode,
  hostName,
  onResumeAudio,
  onResumeFromPause,
  onBackHome,
  isHost,
}: RecoveryOverlaysProps) {
  return (
    <AnimatePresence>
      {mode === 'AUDIO_BLOCKED' && isHost && (
        <motion.div
          key="audio-blocked"
          initial={{ y: -12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -12, opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
          className="absolute inset-x-4 top-4 z-40 rounded-[12px] border border-[#c89b3c] bg-[#1a1917] p-4"
        >
          <p className="text-[14px] font-semibold text-[#f2ede4]">
            Speaker audio paused by your phone.
          </p>
          <p className="mt-1 text-[12px] text-[#a19b91]">
            Tap below so voice cues play again.
          </p>
          <button
            type="button"
            onClick={onResumeAudio}
            className="tactile-press mt-3 min-h-[44px] w-full cursor-pointer rounded-[10px] bg-[#c89b3c] text-[13px] font-semibold text-[#111110]"
          >
            Resume speaker audio
          </button>
        </motion.div>
      )}

      {mode === 'HOST_OFFLINE_PAUSE' && (
        <motion.div
          key="host-offline"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 z-40 flex flex-col justify-between bg-[#111110]/96 px-6 pt-20 pb-8"
        >
          <div>
            <div className="mb-6 h-[1px] w-12 bg-[#c89b3c]" />
            <h2 className="font-display text-[48px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
              Game paused.
            </h2>
            <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-[#a19b91]">
              Waiting for <span className="font-medium text-[#f2ede4]">{hostName}</span> to
              reconnect. The clock is stopped so no cues are missed.
            </p>
          </div>
          {isHost && (
            <TactileButton variant="sage" onClick={onResumeFromPause}>
              Resume game
            </TactileButton>
          )}
        </motion.div>
      )}

      {mode === 'SUPERSEDED' && (
        <motion.div
          key="superseded"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 z-40 flex flex-col justify-between bg-[#111110] px-6 pt-20 pb-8"
        >
          <div>
            <div className="mb-6 h-[1px] w-12 bg-[#f2ede4]/40" />
            <h2 className="font-display text-[44px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
              Opened in another tab.
            </h2>
            <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-[#a19b91]">
              Keep playing in your newest browser tab. This older tab is disconnected to prevent
              duplicate votes.
            </p>
          </div>
          <TactileButton variant="outline" onClick={onBackHome}>
            Back to home
          </TactileButton>
        </motion.div>
      )}

      {mode === 'EXPIRED' && (
        <motion.div
          key="expired"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 z-40 flex flex-col justify-between bg-[#111110] px-6 pt-20 pb-8"
        >
          <div>
            <div className="mb-6 h-[1px] w-12 bg-[#d43b2c]" />
            <h2 className="font-display text-[44px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
              Session expired.
            </h2>
            <p className="mt-4 max-w-[270px] text-[15px] leading-relaxed text-[#a19b91]">
              This room closed, was idle for over 2 hours, or the server restarted. Ask the host
              for a new room code.
            </p>
          </div>
          <TactileButton variant="bone" onClick={onBackHome}>
            Back to home
          </TactileButton>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
