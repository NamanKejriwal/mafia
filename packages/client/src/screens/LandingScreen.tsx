import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, FlaskConical, Volume2, X } from 'lucide-react';
import { CLIENT_EVENTS, type DemoRolePreference, type ErrorCode } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { RoomCodeInput, filterRoomCode } from '../components/RoomCodeInput.js';
import { emitAck, formatErrorCode, saveSession } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

const KEYHOLE_PATH =
  'M91 26 L100 26 L107 28 L111 30 L114 32 L117 34 L119 36 L120 38 L122 40 L123 42 L124 44 L125 46 L126 48 L126 50 L127 52 L127 54 L127 56 L127 58 L127 60 L127 62 L126 64 L126 66 L125 68 L125 70 L124 72 L123 74 L121 76 L120 78 L118 80 L116 82 L113 84 L110 86 L108 88 L109 90 L109 92 L110 94 L110 96 L111 98 L111 100 L112 102 L112 104 L113 106 L113 108 L114 110 L114 112 L115 114 L116 116 L116 118 L117 120 L117 122 L118 124 L118 126 L119 128 L119 130 L120 132 L120 134 L121 136 L121 138 L122 140 L122 142 L123 144 L123 146 L124 148 L125 150 L125 152 L126 154 L126 156 L127 158 L127 160 L128 162 L128 164 L129 166 L129 168 L130 170 L61 170 L62 168 L62 166 L63 164 L63 162 L64 160 L64 158 L65 156 L65 154 L66 152 L66 150 L67 148 L68 146 L68 144 L69 142 L69 140 L70 138 L70 136 L71 134 L71 132 L72 130 L72 128 L73 126 L73 124 L74 122 L74 120 L75 118 L75 116 L76 114 L77 112 L77 110 L78 108 L78 106 L79 104 L79 102 L80 100 L80 98 L81 96 L81 94 L82 92 L82 90 L83 88 L81 86 L78 84 L75 82 L73 80 L71 78 L70 76 L68 74 L67 72 L66 70 L66 68 L65 66 L65 64 L64 62 L64 60 L64 58 L64 56 L64 54 L64 52 L65 50 L65 48 L66 46 L67 44 L68 42 L69 40 L71 38 L72 36 L74 34 L77 32 L80 30 L84 28 L91 26 Z';

const LEFT_SILHOUETTE_PATH =
  'M0 22 L10 24 L20 26 L29 28 L57 30 L56 32 L56 34 L55 36 L53 38 L52 40 L51 42 L49 44 L49 46 L50 48 L51 50 L52 52 L53 54 L54 56 L55 58 L56 60 L57 62 L58 64 L59 66 L60 68 L60 70 L61 72 L59 74 L58 76 L56 78 L54 80 L55 82 L56 84 L57 86 L59 88 L60 90 L61 92 L63 94 L64 96 L65 98 L67 100 L68 102 L69 104 L70 106 L70 108 L66 110 L61 112 L59 114 L59 116 L59 118 L61 120 L61 122 L59 124 L58 126 L62 128 L62 130 L61 132 L60 134 L59 136 L58 138 L58 140 L59 142 L59 144 L59 146 L58 148 L57 150 L56 152 L54 154 L25 156 L22 158 L20 160 L19 162 L18 164 L16 166 L15 168 L13 170 L12 172 L11 174 L8 176 L7 178 L0 182 Z';

const RIGHT_SILHOUETTE_PATH =
  'M192 28 L168 24 L155 26 L150 28 L147 30 L144 32 L141 34 L139 36 L137 38 L136 40 L135 42 L133 44 L133 46 L132 48 L131 50 L131 52 L131 54 L131 56 L131 58 L131 60 L132 62 L133 64 L135 66 L140 68 L139 70 L139 72 L138 74 L137 76 L137 78 L132 80 L134 82 L137 84 L136 86 L134 88 L132 90 L130 92 L128 94 L127 96 L125 98 L123 100 L121 102 L119 104 L119 106 L120 108 L123 110 L127 112 L130 114 L131 116 L130 118 L129 120 L129 122 L131 124 L131 126 L129 128 L129 130 L129 132 L130 134 L132 136 L132 138 L132 140 L132 142 L132 144 L132 146 L132 148 L133 150 L134 152 L136 154 L166 156 L168 158 L170 160 L171 162 L173 164 L174 166 L176 168 L177 170 L178 172 L180 174 L180 176 L180 178 L192 182 Z';

const TITLE_LETTERS = ['M', 'A', 'F', 'I', 'A'] as const;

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

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function LandingScreen() {
  const initialCode = readInitialRoomCode();
  const hasInviteCode = initialCode.length > 0;
  const skipIntro = hasInviteCode || prefersReducedMotion();

  const actionError = useGameStore((s) => s.actionError);
  const setActionError = useGameStore((s) => s.setActionError);
  const setAudioUnlocked = useGameStore((s) => s.setAudioUnlocked);

  const [sheetOpen, setSheetOpen] = useState(hasInviteCode);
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
  const stageRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const interactiveRef = useRef(skipIntro);

  useLayoutEffect(() => {
    if (!demoOpen) return;
    const dialog = demoDialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [demoOpen]);

  useEffect(() => {
    const beam = beamRef.current;
    if (!beam) return undefined;

    if (skipIntro) {
      interactiveRef.current = true;
      beam.style.opacity = '0.26';
      beam.style.setProperty('--sx', '50%');
      beam.style.setProperty('--sy', '34%');
      beam.style.setProperty('--sr', '215px');
      return undefined;
    }

    interactiveRef.current = false;
    const start = performance.now();
    const duration = 2150;
    let rafId = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      let x = 50;
      let y = 34;
      let r = 215;
      let op = 0.26;

      if (elapsed < 600) {
        const t = easeInOutCubic(elapsed / 600);
        x = 12 + t * 44;
        y = 48 - t * 4;
        r = 112;
        op = 1;
      } else if (elapsed < 1180) {
        const t = easeInOutCubic((elapsed - 600) / 580);
        x = 56 + t * 30;
        y = 44 + t * 3;
        r = 115;
        op = 1;
      } else if (elapsed < 1420) {
        const t = easeInOutCubic((elapsed - 1180) / 240);
        x = 86 - t * 36;
        y = 47 - t * 3;
        r = 115 + t * 35;
        op = 1;
      } else if (elapsed < duration) {
        const t = easeInOutCubic((elapsed - 1420) / (duration - 1420));
        x = 50;
        y = 44 - t * 10;
        r = 150 + t * 185;
        op = 1 - t * 0.74;
      } else {
        interactiveRef.current = true;
        beam.style.opacity = '0.26';
        beam.style.setProperty('--sx', '50%');
        beam.style.setProperty('--sy', '34%');
        beam.style.setProperty('--sr', '215px');
        return;
      }

      beam.style.opacity = String(op);
      beam.style.setProperty('--sx', `${x}%`);
      beam.style.setProperty('--sy', `${y}%`);
      beam.style.setProperty('--sr', `${r}px`);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [skipIntro]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactiveRef.current || sheetOpen || demoOpen) return;
    const stage = stageRef.current;
    const beam = beamRef.current;
    if (!stage || !beam) return;
    const rect = stage.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    beam.style.opacity = '0.52';
    beam.style.setProperty('--sx', `${x}%`);
    beam.style.setProperty('--sy', `${y}%`);
    beam.style.setProperty('--sr', '170px');
  };

  const handlePointerLeave = () => {
    if (!interactiveRef.current) return;
    const beam = beamRef.current;
    if (!beam) return;
    beam.style.opacity = '0.26';
    beam.style.setProperty('--sx', '50%');
    beam.style.setProperty('--sy', '34%');
    beam.style.setProperty('--sr', '215px');
  };

  const openEntrySheet = (nextTab: 'join' | 'create') => {
    setTab(nextTab);
    setLocalError(null);
    setErrorTarget(null);
    setActionError(null);
    setSheetOpen(true);
  };

  const closeEntrySheet = () => {
    if (loading) return;
    setSheetOpen(false);
    setLocalError(null);
    setErrorTarget(null);
    setActionError(null);
  };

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
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative flex h-full flex-col overflow-hidden bg-black ${
        skipIntro ? 'landing-settled' : 'landing-play'
      }`}
    >
      {/* Background radial glow revealed after spotlight sweep */}
      <div
        aria-hidden="true"
        className="mafia-bg-reveal pointer-events-none absolute inset-0 z-[1]"
      />

      {/* Interactive tungsten spotlight beam */}
      <div
        ref={beamRef}
        aria-hidden="true"
        className="mafia-spotlight-beam pointer-events-none absolute inset-0 z-[6] transition-opacity duration-300"
      />

      {/* Center shutter flash */}
      <div
        aria-hidden="true"
        className="mafia-shutter-flash pointer-events-none absolute inset-0 z-[7]"
      />

      {/* Subtle cinema film grain */}
      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 z-[8] opacity-[0.045]"
      />

      {/* Hero Stage */}
      <main className="relative z-[10] flex min-h-0 flex-1 flex-col items-center justify-center px-6 pt-10 pb-4 text-center">
        <div className="mafia-hero-logo mb-6 h-[108px] w-[108px] shrink-0 will-change-transform sm:h-[124px] sm:w-[124px]">
          <svg
            viewBox="0 0 192 192"
            role="img"
            aria-label="Mafia"
            className="block h-full w-full overflow-visible"
          >
            <defs>
              <clipPath id="mafia-landing-clip">
                <rect x="0" y="0" width="192" height="192" rx="40" ry="40" />
              </clipPath>
            </defs>
            <g clipPath="url(#mafia-landing-clip)">
              <rect x="0" y="0" width="192" height="192" fill="#d43b2c" />
              <path d={KEYHOLE_PATH} fill="#f1ede4" />
              <path d={LEFT_SILHOUETTE_PATH} fill="#11110f" />
              <path d={RIGHT_SILHOUETTE_PATH} fill="#11110f" />
            </g>
          </svg>
        </div>

        <h1
          aria-label="MAFIA"
          className="flex items-baseline justify-center gap-[0.22em] overflow-hidden pl-[0.22em] whitespace-nowrap"
        >
          {TITLE_LETTERS.map((letter, index) => (
            <span
              key={`${letter}-${index}`}
              aria-hidden="true"
              style={{ animationDelay: skipIntro ? undefined : `${1660 + index * 55}ms` }}
              className={`mafia-letter font-cinzel inline-block text-[clamp(34px,10.5vw,44px)] leading-[1.1] font-semibold ${
                letter === 'I' ? 'mafia-cinzel-i' : 'text-bone'
              }`}
            >
              {letter}
            </span>
          ))}
        </h1>

        <p className="mafia-tagline mt-3 text-[13.5px] leading-[1.48] tracking-[0.03em] text-stone">
          Everyone sleeps.
          <br />
          Someone lies.
        </p>
      </main>

      {/* Thumb-Zone CTAs */}
      <footer className="mafia-cta-dock safe-bottom relative z-[12] shrink-0 px-5 pt-2">
        <div className="space-y-2.5">
          <Button
            type="button"
            variant="bone"
            onClick={() => openEntrySheet('join')}
          >
            Join a room
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-edge bg-surface/75 text-bone backdrop-blur-sm hover:border-ochre/60 hover:bg-surface"
            onClick={() => openEntrySheet('create')}
          >
            Host a game
          </Button>
        </div>

        <div className="mt-1.5 flex justify-center">
          <button
            type="button"
            onClick={() => {
              setDemoName(trimmedName.length >= 2 ? trimmedName : 'Host');
              setDemoError(null);
              setDemoOpen(true);
            }}
            className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-dim transition-colors hover:text-ochre"
          >
            <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Try solo demo</span>
          </button>
        </div>
      </footer>

      {/* Slide-Up Join / Host Bottom Sheet */}
      {sheetOpen && (
        <div
          className="absolute inset-0 z-40 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={tab === 'join' ? 'Join a room' : 'Host a game'}
        >
          <div
            onClick={closeEntrySheet}
            aria-hidden="true"
            className="absolute inset-0 bg-black/75 backdrop-blur-[3px]"
          />

          <form
            onSubmit={(e) => {
              void handleSubmit(e);
            }}
            className="animate-sheet-up ledger-scroll safe-bottom relative z-10 max-h-[calc(var(--visible-height,100dvh)-16px)] overflow-y-auto overscroll-contain rounded-t-[24px] border-t border-edge bg-surface px-5 pt-3 [scroll-padding-block:12px]"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#3f3b35]" aria-hidden="true" />

            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-[26px] leading-none tracking-[-0.02em] text-bone">
                  {tab === 'join' ? 'Join a room' : 'Host a game'}
                </h2>
                <p className="mt-1.5 text-[12.5px] text-dim">
                  {tab === 'join'
                    ? 'Enter the 5-letter code from the host'
                    : 'Start a table and invite your group'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={loading}
                onClick={closeEntrySheet}
                className="tactile-press flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-hairline/80 bg-canvas/70 text-stone hover:bg-hover hover:text-bone disabled:opacity-45"
              >
                <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            <div
              role="tablist"
              aria-label="Entry mode"
              className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-canvas/80 p-1"
            >
              {(
                [
                  ['join', 'Join a room'],
                  ['create', 'Host a game'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  disabled={loading}
                  onClick={() => openEntrySheet(id)}
                  className={`tactile-press min-h-[40px] cursor-pointer rounded-lg px-2 text-[13px] transition-colors disabled:opacity-45 ${
                    tab === id
                      ? 'bg-bone font-semibold text-canvas shadow-sm'
                      : 'font-medium text-stone hover:text-bone'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="space-y-4">
              {tab === 'join' && (
                <div>
                  <label className="mb-2 block text-[11px] font-semibold tracking-[0.12em] text-dim uppercase">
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
                  className="mb-2 block text-[11px] font-semibold tracking-[0.12em] text-dim uppercase"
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
                  className={`min-h-[50px] w-full rounded-xl border bg-canvas px-4 text-[16px] font-medium text-bone placeholder-dim transition-colors outline-none focus:border-ochre disabled:opacity-45 ${
                    errorTarget === 'name' ? 'border-vermilion' : 'border-edge'
                  }`}
                />
              </div>

              {tab === 'create' && (
                <div className="flex items-center gap-2.5 rounded-xl border border-hairline/70 bg-canvas/55 px-3.5 py-2.5 text-[12px] leading-snug text-stone">
                  <Volume2 className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
                  <span>Spoken night &amp; day cues play from this phone.</span>
                </div>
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

            <div className="mt-5">
              <Button
                type="submit"
                variant="bone"
                disabled={!canSubmit}
                loading={loading}
                className="disabled:border-hairline disabled:bg-canvas/80 disabled:text-dim disabled:opacity-100"
              >
                {tab === 'join' ? 'Enter room' : 'Create room'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Solo Demo Dialog */}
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
