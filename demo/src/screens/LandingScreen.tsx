import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle } from 'lucide-react';
import { PillTabs } from '../components/PillTabs';
import { RoomCodeInput } from '../components/RoomCodeInput';
import { TactileButton } from '../components/TactileButton';

interface LandingScreenProps {
  initialRoomCode?: string;
  onJoinRoom: (code: string, name: string) => void;
  onCreateRoom: (name: string) => void;
}

export function LandingScreen({
  initialRoomCode = '',
  onJoinRoom,
  onCreateRoom,
}: LandingScreenProps) {
  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [name, setName] = useState('Priya');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const canSubmit =
    name.trim().length >= 2 &&
    name.trim().length <= 20 &&
    (tab === 'create' || roomCode.length === 5);

  const handleSubmit = () => {
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Enter a name between 2 and 20 characters.');
      return;
    }
    if (tab === 'join' && roomCode.length !== 5) {
      setError('Enter all 5 characters of the room code.');
      return;
    }
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      if (tab === 'join') {
        if (roomCode === 'ERRRR') {
          setError('Room code not found or expired.');
          return;
        }
        onJoinRoom(roomCode, trimmed);
      } else {
        onCreateRoom(trimmed);
      }
    }, 300);
  };

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110] px-6 pt-12 pb-6">
      <div>
        {/* Masthead — zero eyebrow, pure editorial authority */}
        <motion.div
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.35, ease: [0.23, 1, 0.32, 1] }}
          className="border-b border-[#282622] pb-6"
        >
          <h1 className="font-display text-[68px] leading-[0.88] tracking-[-0.02em] text-[#f2ede4]">
            Mafia
          </h1>
          <p className="mt-3 max-w-[240px] text-[15px] leading-snug text-[#a19b91]">
            Automated Godfather for face-to-face party play.
          </p>
        </motion.div>

        <div className="mt-6 mb-6">
          <PillTabs
            tabs={[
              { id: 'join', label: 'Join room' },
              { id: 'create', label: 'Create room' },
            ]}
            activeTab={tab}
            onChange={(next) => {
              setTab(next);
              setError(null);
            }}
          />
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="space-y-5"
          >
            {tab === 'join' && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-[13px] font-medium text-[#a19b91]">
                    Room code
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomCode('MK7P4');
                      setError(null);
                    }}
                    className="cursor-pointer text-[12px] font-medium text-[#c89b3c] underline underline-offset-4 hover:text-[#f2ede4]"
                  >
                    Fill demo code
                  </button>
                </div>
                <RoomCodeInput
                  value={roomCode}
                  onChange={(val) => {
                    setRoomCode(val);
                    setError(null);
                  }}
                  hasError={Boolean(error && tab === 'join' && roomCode.length < 5)}
                />
              </div>
            )}

            <div>
              <label
                htmlFor="mafia-player-name"
                className="mb-2 block text-[13px] font-medium text-[#a19b91]"
              >
                Your name
              </label>
              <input
                id="mafia-player-name"
                type="text"
                maxLength={20}
                placeholder="e.g. Priya"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                className="min-h-[52px] w-full rounded-[10px] border border-[#2f2c27] bg-[#1a1917] px-4 text-[16px] font-medium text-[#f2ede4] placeholder-[#6e6a62] transition-colors duration-150 outline-none focus:border-[#f2ede4]"
              />
            </div>

            {tab === 'create' && (
              <p className="text-[13px] leading-relaxed text-[#a19b91]">
                You’ll play with a secret role too. Connect this phone to your speaker for public
                voice cues.
              </p>
            )}

            <AnimatePresence>
              {error && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="flex items-center gap-2 text-[13px] font-medium text-[#ef8d82]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span>{error}</span>
                </motion.p>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="pt-6">
        <TactileButton
          variant="bone"
          disabled={!canSubmit}
          loading={loading}
          onClick={handleSubmit}
        >
          {tab === 'join' ? 'Join room' : 'Create room'}
        </TactileButton>
        <p className="mt-3 text-center text-[12px] text-[#6e6a62]">
          No account required. Works on mobile data and Wi-Fi.
        </p>
      </div>
    </div>
  );
}
