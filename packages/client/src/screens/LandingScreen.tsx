import { useState, type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { CLIENT_EVENTS, type ErrorCode } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { PillTabs } from '../components/PillTabs.js';
import { RoomCodeInput, filterRoomCode } from '../components/RoomCodeInput.js';
import { emitAck, formatErrorCode, saveSession } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

function readInitialRoomCode(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  return raw ? filterRoomCode(raw) : '';
}

function clearRoomQueryParam(): void {
  if (typeof window === 'undefined' || !window.location.search) return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('room')) return;
  url.searchParams.delete('room');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
}

export function LandingScreen() {
  const initialCode = readInitialRoomCode();
  const actionError = useGameStore((s) => s.actionError);
  const setActionError = useGameStore((s) => s.setActionError);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);

  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [roomCode, setRoomCode] = useState(initialCode);
  const [name, setName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [errorTarget, setErrorTarget] = useState<'code' | 'name' | 'general' | null>(null);
  const [loading, setLoading] = useState(false);

  const displayedError = localError ?? actionError;
  const trimmedName = name.trim();
  const isCodeComplete = roomCode.length === 5 && !roomCode.includes(' ');
  const canSubmit =
    trimmedName.length >= 2 &&
    trimmedName.length <= 20 &&
    (tab === 'create' || isCodeComplete);

  const classifyErrorTarget = (code: ErrorCode): 'code' | 'name' | 'general' => {
    if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_FULL' || code === 'GAME_ALREADY_STARTED') {
      return 'code';
    }
    if (code === 'NAME_TAKEN') {
      return 'name';
    }
    return 'general';
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLocalError(null);
    setErrorTarget(null);
    setActionError(null);

    if (trimmedName.length < 2 || trimmedName.length > 20) {
      setLocalError('Enter a name between 2 and 20 characters.');
      setErrorTarget('name');
      return;
    }
    if (tab === 'join' && !isCodeComplete) {
      setLocalError('Enter all 5 characters of the room code.');
      setErrorTarget('code');
      return;
    }

    setLoading(true);
    try {
      if (tab === 'create') {
        const res = await emitAck(CLIENT_EVENTS.ROOM_CREATE, { displayName: trimmedName });
        if (!res.ok) {
          setLocalError(formatErrorCode(res.code, res.message));
          setErrorTarget(classifyErrorTarget(res.code));
          return;
        }
        if (res.data) {
          saveSession(res.data);
          setAudioUnlocked(false);
          clearRoomQueryParam();
        }
      } else {
        const res = await emitAck(CLIENT_EVENTS.ROOM_JOIN, {
          roomCode,
          displayName: trimmedName,
        });
        if (!res.ok) {
          setLocalError(formatErrorCode(res.code, res.message));
          setErrorTarget(classifyErrorTarget(res.code));
          return;
        }
        if (res.data) {
          saveSession(res.data);
          clearRoomQueryParam();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(e);
      }}
      className="flex h-full flex-col justify-between bg-[#111110] px-6 pt-12"
    >
      <div>
        <div className="animate-fade-up border-b border-[#282622] pb-6">
          <h1 className="font-display text-[68px] leading-[0.88] tracking-[-0.02em] text-[#f2ede4]">
            Mafia
          </h1>
          <p className="mt-3 max-w-[240px] text-[15px] leading-snug text-[#a19b91]">
            Automated Godfather for face-to-face party play.
          </p>
        </div>

        <div className="mt-6 mb-6">
          <PillTabs
            tabs={[
              { id: 'join', label: 'Join room' },
              { id: 'create', label: 'Create room' },
            ]}
            activeTab={tab}
            onChange={(next) => {
              setTab(next);
              setLocalError(null);
              setErrorTarget(null);
              setActionError(null);
            }}
          />
        </div>

        <div className="space-y-5">
          {tab === 'join' && (
            <div>
              <label className="mb-2 block text-[13px] font-medium text-[#a19b91]">
                Room code
              </label>
              <RoomCodeInput
                value={roomCode}
                disabled={loading}
                onChange={(val) => {
                  setRoomCode(val);
                  setLocalError(null);
                  setErrorTarget(null);
                  setActionError(null);
                }}
                hasError={errorTarget === 'code' && tab === 'join'}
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
              disabled={loading}
              autoComplete="nickname"
              placeholder="e.g. Priya"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setLocalError(null);
                setErrorTarget(null);
                setActionError(null);
              }}
              className={`min-h-[52px] w-full rounded-[10px] border bg-[#1a1917] px-4 text-[16px] font-medium text-[#f2ede4] placeholder-[#6e6a62] transition-colors duration-150 outline-none focus:border-[#f2ede4] disabled:opacity-45 ${
                errorTarget === 'name' ? 'border-[#d43b2c]' : 'border-[#2f2c27]'
              }`}
            />
          </div>

          {tab === 'create' && (
            <p className="text-[13px] leading-relaxed text-[#a19b91]">
              You play with a secret role too. Connect this phone to your speaker for public
              voice cues.
            </p>
          )}

          {displayedError && (
            <p
              role="alert"
              className="flex items-center gap-2 text-[13px] font-medium text-[#ef8d82]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{displayedError}</span>
            </p>
          )}
        </div>
      </div>

      <div className="safe-bottom pt-6">
        <Button type="submit" variant="bone" disabled={!canSubmit} loading={loading}>
          {tab === 'join' ? 'Join room' : 'Create room'}
        </Button>
        <p className="mt-3 text-center text-[12px] text-[#6e6a62]">
          No account required. Works on mobile data and Wi-Fi.
        </p>
      </div>
    </form>
  );
}
