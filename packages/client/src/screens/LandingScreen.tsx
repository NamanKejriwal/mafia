import { useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, FlaskConical, X } from 'lucide-react';
import { CLIENT_EVENTS, type DemoRolePreference, type ErrorCode } from '@mafia/shared';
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

  const [demoOpen, setDemoOpen] = useState(false);
  const [demoId, setDemoId] = useState('');
  const [demoPasscode, setDemoPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [demoName, setDemoName] = useState('Host');
  const [demoPlayers, setDemoPlayers] = useState<8 | 10>(8);
  const [demoRole, setDemoRole] = useState<DemoRolePreference>('RANDOM');
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);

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

  const handleDemoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (demoLoading) return;
    setDemoError(null);
    const trimmedDemoId = demoId.trim();
    const trimmedPasscode = demoPasscode.trim();
    const trimmedDemoName = demoName.trim();

    if (!trimmedDemoId) {
      setDemoError('Enter the demo ID.');
      return;
    }
    if (!trimmedPasscode) {
      setDemoError('Enter the passcode.');
      return;
    }
    if (trimmedDemoName.length < 2 || trimmedDemoName.length > 20) {
      setDemoError('Enter a name between 2 and 20 characters.');
      return;
    }

    setDemoLoading(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROOM_CREATE_DEMO, {
        demoId: trimmedDemoId,
        passcode: trimmedPasscode,
        displayName: trimmedDemoName,
        totalPlayers: demoPlayers,
        preferredRole: demoRole,
      });
      if (!res.ok) {
        setDemoError(formatErrorCode(res.code, res.message));
        return;
      }
      if (res.data) {
        saveSession(res.data);
        setAudioUnlocked(false);
        clearRoomQueryParam();
        setDemoOpen(false);
      }
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="relative h-full">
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
        <div className="mt-2 flex justify-center">
          <button
            type="button"
            onClick={() => {
              setDemoName(trimmedName.length >= 2 ? trimmedName : 'Host');
              setDemoError(null);
              setDemoOpen(true);
            }}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[#a19b91] transition-colors duration-150 hover:text-[#f2ede4]"
          >
            <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Demo mode (solo test with bots)</span>
          </button>
        </div>
      </div>
    </form>

    {demoOpen && (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Demo mode"
        className="absolute inset-0 z-30 flex items-center justify-center bg-[#090909]/85 px-5 backdrop-blur-sm"
      >
        <form
          onSubmit={(e) => {
            void handleDemoSubmit(e);
          }}
          className="animate-fade-up w-full max-w-[380px] rounded-[16px] border border-[#2f2c27] bg-[#171614] p-5"
        >
          <div className="flex items-start justify-between border-b border-[#282622] pb-3">
            <div>
              <h2 className="font-display text-[28px] leading-none text-[#f2ede4]">Demo mode</h2>
              <p className="mt-1.5 text-[12px] text-[#a19b91]">
                Spawns bot players so you can test roles, audio, and voting solo.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close demo mode"
              onClick={() => setDemoOpen(false)}
              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full text-[#a19b91] transition-colors hover:bg-[#22201d] hover:text-[#f2ede4]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="demo-id" className="mb-1.5 block text-[12px] font-medium text-[#a19b91]">
                Demo ID
              </label>
              <input
                id="demo-id"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                disabled={demoLoading}
                placeholder="e.g. mafia"
                value={demoId}
                onChange={(e) => {
                  setDemoId(e.target.value);
                  setDemoError(null);
                }}
                className="min-h-[48px] w-full rounded-[10px] border border-[#2f2c27] bg-[#111110] px-3.5 text-[15px] text-[#f2ede4] placeholder-[#6e6a62] outline-none focus:border-[#f2ede4] disabled:opacity-45"
              />
            </div>

            <div>
              <label htmlFor="demo-passcode" className="mb-1.5 block text-[12px] font-medium text-[#a19b91]">
                Passcode
              </label>
              <div className="relative">
                <input
                  id="demo-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="off"
                  disabled={demoLoading}
                  placeholder="Enter passcode"
                  value={demoPasscode}
                  onChange={(e) => {
                    setDemoPasscode(e.target.value);
                    setDemoError(null);
                  }}
                  className="min-h-[48px] w-full rounded-[10px] border border-[#2f2c27] bg-[#111110] py-2 pl-3.5 pr-14 text-[15px] text-[#f2ede4] placeholder-[#6e6a62] outline-none focus:border-[#f2ede4] disabled:opacity-45"
                />
                <button
                  type="button"
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  onClick={() => setShowPasscode((prev) => !prev)}
                  className="absolute right-1 top-1/2 flex h-[48px] w-[48px] -translate-y-1/2 items-center justify-center rounded-lg text-[#a19b91] hover:text-[#f2ede4]"
                >
                  {showPasscode ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="demo-name" className="mb-1.5 block text-[12px] font-medium text-[#a19b91]">
                Your name
              </label>
              <input
                id="demo-name"
                type="text"
                maxLength={20}
                disabled={demoLoading}
                value={demoName}
                onChange={(e) => {
                  setDemoName(e.target.value);
                  setDemoError(null);
                }}
                className="min-h-[48px] w-full rounded-[10px] border border-[#2f2c27] bg-[#111110] px-3.5 text-[15px] text-[#f2ede4] placeholder-[#6e6a62] outline-none focus:border-[#f2ede4] disabled:opacity-45"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-[#a19b91]">
                Room size
              </span>
              <div className="grid grid-cols-2 gap-2">
                {([8, 10] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={demoLoading}
                    onClick={() => setDemoPlayers(count)}
                    className={`min-h-[48px] rounded-[10px] border text-[13px] font-medium transition-colors ${
                      demoPlayers === count
                        ? 'border-[#f2ede4] bg-[#f2ede4] text-[#111110]'
                        : 'border-[#2f2c27] bg-[#111110] text-[#a19b91]'
                    }`}
                  >
                    {count} players ({count - 1} bots)
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-[#a19b91]">
                Your role
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'RANDOM', label: 'Random' },
                    { id: 'KILLER', label: 'Killer' },
                    { id: 'DOCTOR', label: 'Doctor' },
                    { id: 'POLICE', label: 'Police' },
                    { id: 'VILLAGER', label: 'Villager' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={demoLoading}
                    onClick={() => setDemoRole(option.id)}
                    className={`min-h-[48px] rounded-full border px-3 text-[12px] font-medium transition-colors ${
                      demoRole === option.id
                        ? 'border-[#d43b2c] bg-[#d43b2c] text-[#f2ede4]'
                        : 'border-[#2f2c27] bg-[#111110] text-[#a19b91]'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {demoError && (
              <p
                role="alert"
                className="flex items-center gap-2 text-[13px] font-medium text-[#ef8d82]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{demoError}</span>
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-2">
            <Button type="submit" variant="bone" loading={demoLoading}>
              Start Demo Room
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={demoLoading}
              onClick={() => setDemoOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </div>
    )}
    </div>
  );
}
