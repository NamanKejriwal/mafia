import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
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

  const demoDialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    if (!demoOpen) return;
    const dialog = demoDialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [demoOpen]);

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
      className="ledger-scroll flex h-full flex-col gap-6 overflow-y-auto overscroll-contain bg-canvas px-4 pt-5 [scroll-padding-block:12px] sm:px-6 [@media(min-height:670px)]:pt-11"
    >
      <div>
        <div className="animate-fade-up border-b border-hairline pb-5 sm:pb-6">
          <h1 className="font-display text-[clamp(44px,16vw,68px)] leading-[0.88] tracking-[-0.02em] text-bone">
            MAFIA
          </h1>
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
              <label className="mb-2 block text-[13px] font-medium text-stone">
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
              className="mb-2 block text-[13px] font-medium text-stone"
            >
              Your name
            </label>
            <input
              id="mafia-player-name"
              data-keep-input-visible
              enterKeyHint="go"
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
              className={`min-h-[52px] w-full rounded-panel border bg-surface px-4 text-[16px] font-medium text-bone placeholder-dim transition-colors duration-150 outline-none focus:border-bone disabled:opacity-45 ${
                errorTarget === 'name' ? 'border-vermilion' : 'border-edge'
              }`}
            />
          </div>

          {tab === 'create' && (
            <p className="text-[13px] leading-relaxed text-stone">
              Use the host’s phone for spoken cues. Test the speaker in the lobby.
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

      <div className="safe-bottom mt-auto shrink-0">
        <Button type="submit" variant="bone" disabled={!canSubmit} loading={loading}>
          {tab === 'join' ? 'Join room' : 'Create room'}
        </Button>
        <div className="mt-2 flex justify-center">
          <button
            type="button"
            onClick={() => {
              setDemoName(trimmedName.length >= 2 ? trimmedName : 'Host');
              setDemoError(null);
              setDemoOpen(true);
            }}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-stone transition-colors duration-150 hover:text-bone"
          >
            <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Solo demo</span>
          </button>
        </div>
      </div>
    </form>

    {demoOpen && (
      <dialog
        ref={demoDialogRef}
        aria-labelledby="demo-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!demoLoading) setDemoOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !demoLoading) setDemoOpen(false);
        }}
        className="ledger-scroll fixed inset-x-0 top-[var(--visible-offset-top,0px)] bottom-[var(--visible-bottom,0px)] m-auto max-h-[calc(var(--visible-height,100dvh)-24px)] w-[calc(100%-24px)] max-w-[380px] overflow-y-auto overscroll-contain rounded-panel border border-edge bg-[#171614] p-0 text-bone [scroll-padding-block:12px] backdrop:bg-black/85"
      >
        <form
          onSubmit={(e) => {
            void handleDemoSubmit(e);
          }}
          className="safe-bottom w-full px-4 pt-4 sm:px-5 sm:pt-5"
        >
          <div className="flex items-start justify-between border-b border-hairline pb-3">
            <div>
              <h2 id="demo-title" className="font-display text-[28px] leading-none text-bone">Solo demo</h2>
            </div>
            <button
              type="button"
              aria-label="Close demo mode"
              autoFocus
              disabled={demoLoading}
              onClick={() => setDemoOpen(false)}
              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full text-stone transition-colors hover:bg-hover hover:text-bone"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="demo-id" className="mb-1.5 block text-[12px] font-medium text-stone">
                Demo ID
              </label>
              <input
                id="demo-id"
                data-keep-input-visible
                enterKeyHint="next"
                autoCorrect="off"
                spellCheck={false}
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
                className="min-h-[48px] w-full rounded-panel border border-edge bg-canvas px-3.5 text-[16px] text-bone placeholder-dim outline-none focus:border-bone disabled:opacity-45"
              />
            </div>

            <div>
              <label htmlFor="demo-passcode" className="mb-1.5 block text-[12px] font-medium text-stone">
                Passcode
              </label>
              <div className="relative">
                <input
                  id="demo-passcode"
                  data-keep-input-visible
                  enterKeyHint="next"
                  autoCapitalize="none"
                  spellCheck={false}
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="off"
                  disabled={demoLoading}
                  placeholder="Enter passcode"
                  value={demoPasscode}
                  onChange={(e) => {
                    setDemoPasscode(e.target.value);
                    setDemoError(null);
                  }}
                  className="min-h-[48px] w-full rounded-panel border border-edge bg-canvas py-2 pl-3.5 pr-14 text-[16px] text-bone placeholder-dim outline-none focus:border-bone disabled:opacity-45"
                />
                <button
                  type="button"
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  disabled={demoLoading}
                  onClick={() => setShowPasscode((prev) => !prev)}
                  className="absolute right-1 top-1/2 flex h-[48px] w-[48px] -translate-y-1/2 items-center justify-center rounded-lg text-stone hover:text-bone disabled:opacity-45"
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
              <label htmlFor="demo-name" className="mb-1.5 block text-[12px] font-medium text-stone">
                Your name
              </label>
              <input
                id="demo-name"
                data-keep-input-visible
                enterKeyHint="go"
                autoComplete="nickname"
                type="text"
                maxLength={20}
                disabled={demoLoading}
                value={demoName}
                onChange={(e) => {
                  setDemoName(e.target.value);
                  setDemoError(null);
                }}
                className="min-h-[48px] w-full rounded-panel border border-edge bg-canvas px-3.5 text-[16px] text-bone placeholder-dim outline-none focus:border-bone disabled:opacity-45"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-stone">
                Room size
              </span>
              <div className="grid grid-cols-2 gap-2">
                {([8, 10] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={demoLoading}
                    onClick={() => setDemoPlayers(count)}
                    className={`min-h-[48px] rounded-panel border px-2 py-2 text-center text-[13px] leading-tight font-medium transition-colors ${
                      demoPlayers === count
                        ? 'border-bone bg-bone text-canvas'
                        : 'border-edge bg-canvas text-stone'
                    }`}
                  >
                    {count} players ({count - 1} bots)
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[12px] font-medium text-stone">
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
                        ? 'border-vermilion bg-vermilion text-bone'
                        : 'border-edge bg-canvas text-stone'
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
              Start demo room
            </Button>
          </div>
        </form>
      </dialog>
    )}
    </div>
  );
}
