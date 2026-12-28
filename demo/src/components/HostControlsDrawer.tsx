import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Volume2, X } from 'lucide-react';
import { DemoPlayer, playTestChime, ScreenId } from '../demoData';

interface HostControlsDrawerProps {
  open: boolean;
  onClose: () => void;
  phase: ScreenId;
  isPaused: boolean;
  onTogglePause: () => void;
  onEndDiscussion: () => void;
  onForceAdvance: () => void;
  players: DemoPlayer[];
  onKickPlayer: (id: string) => void;
  onRestartLobby: () => void;
  onEndGame: () => void;
  volume: number;
  onVolumeChange: (v: number) => void;
}

export function HostControlsDrawer({
  open,
  onClose,
  phase,
  isPaused,
  onTogglePause,
  onEndDiscussion,
  onForceAdvance,
  players,
  onKickPlayer,
  onRestartLobby,
  onEndGame,
  volume,
  onVolumeChange,
}: HostControlsDrawerProps) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmKey) return;
    const t = window.setTimeout(() => setConfirmKey(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmKey]);

  const handleConfirmable = (key: string, action: () => void) => {
    if (confirmKey === key) {
      setConfirmKey(null);
      action();
    } else {
      setConfirmKey(key);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="absolute inset-0 z-50 flex flex-col justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/70"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            className="ledger-scroll relative z-10 max-h-[84%] overflow-y-auto rounded-t-[18px] border-t border-[#33302b] bg-[#1a1917] px-5 pt-3 pb-7"
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#3f3b35]" />

            <div className="mb-4 flex items-center justify-between border-b border-[#282622] pb-3.5">
              <h2 className="font-display text-[30px] leading-none tracking-[-0.02em] text-[#f2ede4]">
                Host controls
              </h2>
              <button
                type="button"
                aria-label="Close Host controls"
                onClick={onClose}
                className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-[#a19b91] hover:bg-[#22201d] hover:text-[#f2ede4]"
              >
                <X className="h-5 w-5" strokeWidth={1.75} />
              </button>
            </div>

            {/* Speaker audio */}
            <div className="border-b border-[#282622] pb-4">
              <div className="mb-2 flex items-center justify-between text-[13px]">
                <span className="flex items-center gap-2 font-medium text-[#f2ede4]">
                  <Volume2 className="h-4 w-4 text-[#a19b91]" strokeWidth={1.75} />
                  Speaker volume
                </span>
                <span className="font-mono tabular-nums text-[12px] text-[#a19b91]">
                  {Math.round(volume * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  aria-label="Speaker volume"
                  className="h-1 flex-1 cursor-pointer accent-[#f2ede4]"
                />
                <button
                  type="button"
                  onClick={() => playTestChime(volume)}
                  className="tactile-press min-h-[38px] cursor-pointer rounded-[10px] border border-[#38342e] px-3 text-[12px] font-semibold text-[#f2ede4]"
                >
                  Test sound
                </button>
              </div>
            </div>

            {/* Game flow actions */}
            <div className="space-y-2 border-b border-[#282622] py-4">
              <button
                type="button"
                onClick={onTogglePause}
                className={`tactile-press flex min-h-[48px] w-full cursor-pointer items-center justify-center rounded-[12px] text-[14px] font-semibold ${
                  isPaused
                    ? 'bg-[#3b8c5e] text-[#f2ede4]'
                    : 'bg-[#f2ede4] text-[#111110]'
                }`}
              >
                {isPaused ? 'Resume game' : 'Pause game'}
              </button>

              {phase === 'S10' && (
                <button
                  type="button"
                  onClick={() => {
                    onEndDiscussion();
                    onClose();
                  }}
                  className="tactile-press flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-[12px] border border-[#38342e] text-[14px] font-semibold text-[#f2ede4]"
                >
                  End discussion and vote
                </button>
              )}

              {(phase === 'S03' || phase === 'S09' || isPaused) && (
                <button
                  type="button"
                  onClick={() => {
                    onForceAdvance();
                    onClose();
                  }}
                  className="tactile-press flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-[12px] border border-[#38342e] text-[14px] font-semibold text-[#f2ede4]"
                >
                  Force advance phase
                </button>
              )}
            </div>

            {/* Player list */}
            <div className="border-b border-[#282622] py-4">
              <p className="mb-2 text-[12px] font-medium text-[#a19b91]">
                Remove a player (tap twice)
              </p>
              <div className="divide-y divide-[#282622]">
                {players
                  .filter((p) => !p.isHost)
                  .map((p) => {
                    const key = `kick-${p.id}`;
                    const confirming = confirmKey === key;
                    return (
                      <div
                        key={p.id}
                        className="flex min-h-[44px] items-center justify-between py-1"
                      >
                        <span className="text-[14px] text-[#f2ede4]">
                          {p.name}
                          {!p.isConnected && (
                            <span className="ml-2 text-[12px] text-[#c89b3c]">offline</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleConfirmable(key, () => onKickPlayer(p.id))}
                          className={`tactile-press min-h-[32px] cursor-pointer rounded-[8px] px-2.5 text-[12px] font-semibold ${
                            confirming
                              ? 'bg-[#d43b2c] text-[#f2ede4]'
                              : 'border border-[#38342e] text-[#a19b91] hover:text-[#f2ede4]'
                          }`}
                        >
                          {confirming ? 'Confirm kick' : 'Kick'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Destructive actions */}
            <div className="grid grid-cols-2 gap-2.5 pt-4">
              <button
                type="button"
                onClick={() =>
                  handleConfirmable('restart', () => {
                    onRestartLobby();
                    onClose();
                  })
                }
                className={`tactile-press min-h-[46px] cursor-pointer rounded-[12px] border text-[13px] font-semibold ${
                  confirmKey === 'restart'
                    ? 'border-[#c89b3c] bg-[#c89b3c] text-[#111110]'
                    : 'border-[#38342e] text-[#f2ede4]'
                }`}
              >
                {confirmKey === 'restart' ? 'Tap again' : 'Restart lobby'}
              </button>
              <button
                type="button"
                onClick={() =>
                  handleConfirmable('end', () => {
                    onEndGame();
                    onClose();
                  })
                }
                className={`tactile-press min-h-[46px] cursor-pointer rounded-[12px] border text-[13px] font-semibold ${
                  confirmKey === 'end'
                    ? 'border-[#d43b2c] bg-[#d43b2c] text-[#f2ede4]'
                    : 'border-[#61241e] text-[#ef8d82]'
                }`}
              >
                {confirmKey === 'end' ? 'Tap to end' : 'End game'}
              </button>
            </div>

            <p className="mt-4 text-center text-[12px] text-[#6e6a62]">
              No secret roles, actions, or votes are shown here.
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
