import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, Eye, EyeOff, FlaskConical, Volume2, X } from 'lucide-react';
import { CLIENT_EVENTS, type DemoRolePreference, type ErrorCode } from '@mafia/shared';
import { getNextRovingIndex } from '../components/a11y.js';
import { BottomSheet } from '../components/BottomSheet.js';
import { Button } from '../components/Button.js';
import { prefersReducedMotion } from '../components/motion.js';
import { RoomCodeInput, filterRoomCode } from '../components/RoomCodeInput.js';
import { emitAck, formatErrorCode, saveSession } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

gsap.registerPlugin(useGSAP);

const TITLE_LETTERS = ['M', 'A', 'F', 'I', 'A'] as const;

const KEYHOLE_PATH =
  'M91 26 L100 26 L107 28 L111 30 L114 32 L117 34 L119 36 L120 38 L122 40 L123 42 L124 44 L125 46 L126 48 L126 50 L127 52 L127 54 L127 56 L127 58 L127 60 L127 62 L126 64 L126 66 L125 68 L125 70 L124 72 L123 74 L121 76 L120 78 L118 80 L116 82 L113 84 L110 86 L108 88 L109 90 L109 92 L110 94 L110 96 L111 98 L111 100 L112 102 L112 104 L113 106 L113 108 L114 110 L114 112 L115 114 L116 116 L116 118 L117 120 L117 122 L118 124 L118 126 L119 128 L119 130 L120 132 L120 134 L121 136 L121 138 L122 140 L122 142 L123 144 L123 146 L124 148 L125 150 L125 152 L126 154 L126 156 L127 158 L127 160 L128 162 L128 164 L129 166 L129 168 L130 170 L61 170 L62 168 L62 166 L63 164 L63 162 L64 160 L64 158 L65 156 L65 154 L66 152 L66 150 L67 148 L68 146 L68 144 L69 142 L69 140 L70 138 L70 136 L71 134 L71 132 L72 130 L72 128 L73 126 L73 124 L74 122 L74 120 L75 118 L75 116 L76 114 L77 112 L77 110 L78 108 L78 106 L79 104 L79 102 L80 100 L80 98 L81 96 L81 94 L82 92 L82 90 L83 88 L81 86 L78 84 L75 82 L73 80 L71 78 L70 76 L68 74 L67 72 L66 70 L66 68 L65 66 L65 64 L64 62 L64 60 L64 58 L64 56 L64 54 L64 52 L65 50 L65 48 L66 46 L67 44 L68 42 L69 40 L71 38 L72 36 L74 34 L77 32 L80 30 L84 28 L91 26 Z';

const LEFT_SILHOUETTE_PATH =
  'M0 22 L10 24 L20 26 L29 28 L57 30 L56 32 L56 34 L55 36 L53 38 L52 40 L51 42 L49 44 L49 46 L50 48 L51 50 L52 52 L53 54 L54 56 L55 58 L56 60 L57 62 L58 64 L59 66 L60 68 L60 70 L61 72 L59 74 L58 76 L56 78 L54 80 L55 82 L56 84 L57 86 L59 88 L60 90 L61 92 L63 94 L64 96 L65 98 L67 100 L68 102 L69 104 L70 106 L70 108 L66 110 L61 112 L59 114 L59 116 L59 118 L61 120 L61 122 L59 124 L58 126 L62 128 L62 130 L61 132 L60 134 L59 136 L58 138 L58 140 L59 142 L59 144 L59 146 L58 148 L57 150 L56 152 L54 154 L25 156 L22 158 L20 160 L19 162 L18 164 L16 166 L15 168 L13 170 L12 172 L11 174 L8 176 L7 178 L0 182 Z';

const RIGHT_SILHOUETTE_PATH =
  'M192 28 L168 24 L155 26 L150 28 L147 30 L144 32 L141 34 L139 36 L137 38 L136 40 L135 42 L133 44 L133 46 L132 48 L131 50 L131 52 L131 54 L131 56 L131 58 L131 60 L132 62 L133 64 L135 66 L140 68 L139 70 L139 72 L138 74 L137 76 L137 78 L132 80 L134 82 L137 84 L136 86 L134 88 L132 90 L130 92 L128 94 L127 96 L125 98 L123 100 L121 102 L119 104 L119 106 L120 108 L123 110 L127 112 L130 114 L131 116 L130 118 L129 120 L129 122 L131 124 L131 126 L129 128 L129 130 L129 132 L130 134 L132 136 L132 138 L132 140 L132 142 L132 144 L132 146 L132 148 L133 150 L134 152 L136 154 L166 156 L168 158 L170 160 L171 162 L173 164 L174 166 L176 168 L177 170 L178 172 L180 174 L180 176 L180 178 L192 182 Z';

let landingPlayedOnce = false;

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
  const hasInviteCode = initialCode.length > 0;
  const shouldPlayIntroRef = useRef(
    !hasInviteCode && !landingPlayedOnce && !prefersReducedMotion(),
  );
  if (!landingPlayedOnce) {
    landingPlayedOnce = true;
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const introTlRef = useRef<gsap.core.Timeline | null>(null);
  const introActiveRef = useRef(shouldPlayIntroRef.current);
  const demoTriggerRef = useRef<HTMLButtonElement>(null);
  const [demoOrigin, setDemoOrigin] = useState<string>('50% 88%');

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
  const entryTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useGSAP(
    () => {
      if (!shouldPlayIntroRef.current) {
        introActiveRef.current = false;
        return;
      }

      const tl = gsap.timeline({
        onComplete: () => {
          introActiveRef.current = false;
        },
      });
      introTlRef.current = tl;

      tl.fromTo(
        '.hero-slit',
        { xPercent: -48, opacity: 0 },
        { xPercent: 0, opacity: 0.06, duration: 0.9, ease: 'power2.out' },
        0,
      )
        .fromTo(
          '.hero-corner',
          { opacity: 0, scale: 0.85 },
          { opacity: 1, scale: 1, duration: 0.45, stagger: 0.04, ease: 'power2.out' },
          0.04,
        )
        .fromTo(
          '.hero-crest',
          { scale: 0.86, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.42, ease: 'power3.out' },
          0,
        )
        .fromTo(
          '.hero-keyhole',
          { clipPath: 'inset(100% 0 0 0)' },
          { clipPath: 'inset(0% 0 0 0)', duration: 0.36, ease: 'power3.out' },
          0.08,
        )
        .fromTo(
          '.hero-sil-left',
          { x: -22, rotation: -4, transformOrigin: 'left bottom' },
          { x: 0, rotation: 0, duration: 0.44, ease: 'power3.out' },
          0.06,
        )
        .fromTo(
          '.hero-sil-right',
          { x: 22, rotation: 4, transformOrigin: 'right bottom' },
          { x: 0, rotation: 0, duration: 0.44, ease: 'power3.out' },
          0.06,
        )
        .fromTo(
          '.hero-letter',
          { yPercent: 105 },
          { yPercent: 0, duration: 0.38, stagger: 0.055, ease: 'power3.out' },
          0.32,
        )
        .fromTo(
          '.hero-rule',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.36, ease: 'power3.out' },
          0.44,
        )
        .fromTo(
          '.hero-tagline',
          { y: 10, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, ease: 'power2.out' },
          0.7,
        )
        .fromTo(
          '.hero-cta',
          { y: 14, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.34, stagger: 0.06, ease: 'power3.out' },
          0.84,
        );
    },
    { scope: rootRef },
  );

  const skipIntro = () => {
    if (!introActiveRef.current) return;
    introActiveRef.current = false;
    introTlRef.current?.progress(1);
  };

  useLayoutEffect(() => {
    if (!demoOpen) return;
    const dialog = demoDialogRef.current;
    if (!dialog) return;
    const previousFocus = demoTriggerRef.current;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus?.isConnected) {
        previousFocus.focus();
      }
    };
  }, [demoOpen]);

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

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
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

  const handleDemoSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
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
      ref={rootRef}
      onPointerDownCapture={skipIntro}
      onKeyDownCapture={skipIntro}
      className="relative flex h-full flex-col overflow-hidden bg-sleep"
    >
      {/* Subtle architectural noir backdrop (GPU-only, zero gradients behind text) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="hero-slit absolute -top-24 -bottom-24 left-1/2 w-[112px] -translate-x-1/2 -rotate-[22deg] bg-bone opacity-[0.06]"
        />
        <span className="hero-corner absolute top-4 left-4 h-5 w-5 border-t border-l border-hairline/70" />
        <span className="hero-corner absolute top-4 right-4 h-5 w-5 border-t border-r border-hairline/70" />
        <span className="hero-corner absolute bottom-4 left-4 h-5 w-5 border-b border-l border-hairline/70" />
        <span className="hero-corner absolute right-4 bottom-4 h-5 w-5 border-r border-b border-hairline/70" />
      </div>

      {/* Cinematic noir hero stage (~1.25s, immediately skippable on any tap/key) */}
      <div className="ledger-scroll relative z-10 flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-6 pb-4 text-center">
        <div className="my-auto flex flex-col items-center">
          <div
            className="hero-crest relative mb-7 flex h-[116px] w-[116px] shrink-0 items-center justify-center rounded-[28px]"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(212, 59, 44, 0.22) 0%, rgba(18, 17, 15, 0) 70%)',
            }}
          >
            <svg
              viewBox="0 0 192 192"
              role="img"
              aria-label="Mafia"
              className="block h-full w-full"
            >
              <defs>
                <clipPath id="mafia-landing-clip">
                  <rect x="0" y="0" width="192" height="192" rx="44" ry="44" />
                </clipPath>
              </defs>
              <g clipPath="url(#mafia-landing-clip)">
                <rect x="0" y="0" width="192" height="192" fill="#d43b2c" />
                <path className="hero-keyhole" d={KEYHOLE_PATH} fill="#f4efe4" />
                <path className="hero-sil-left" d={LEFT_SILHOUETTE_PATH} fill="#12110f" />
                <path className="hero-sil-right" d={RIGHT_SILHOUETTE_PATH} fill="#12110f" />
              </g>
            </svg>
          </div>

          <h1
            aria-label="MAFIA"
            className="font-display flex items-center justify-center text-[clamp(40px,12.5vw,52px)] leading-none font-bold tracking-[0.16em] text-bone pl-[0.16em]"
          >
            {TITLE_LETTERS.map((letter, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                className="inline-block overflow-hidden py-0.5"
              >
                <span
                  className={`hero-letter inline-block ${
                    idx === 2 ? 'text-bone' : ''
                  }`}
                >
                  {letter}
                </span>
              </span>
            ))}
          </h1>

          <div
            aria-hidden="true"
            className="hero-rule mt-4 h-[1px] w-20 origin-center bg-vermilion"
          />

          <p className="hero-tagline mt-4 max-w-[280px] text-[15px] leading-relaxed text-stone">
            Gather in one room, hide your role, and find the Killers.
          </p>
        </div>
      </div>

      {/* Thumb-Zone CTAs */}
      <footer className="safe-bottom relative z-10 shrink-0 px-6 pt-2">
        <div className="space-y-2">
          <div className="hero-cta">
            <Button type="button" variant="bone" onClick={() => openEntrySheet('join')}>
              Join a room
            </Button>
          </div>
          <div className="hero-cta">
            <Button type="button" variant="outline" onClick={() => openEntrySheet('create')}>
              Host a game
            </Button>
          </div>
        </div>

        <div className="hero-cta mt-2 flex justify-center">
          <button
            ref={demoTriggerRef}
            type="button"
            onClick={() => {
              const rect = demoTriggerRef.current?.getBoundingClientRect();
              if (rect && typeof window !== 'undefined') {
                const px = Math.round(((rect.left + rect.width / 2) / Math.max(1, window.innerWidth)) * 100);
                const py = Math.round(((rect.top + rect.height / 2) / Math.max(1, window.innerHeight)) * 100);
                setDemoOrigin(`${Math.max(15, Math.min(85, px))}% ${Math.max(20, Math.min(92, py))}%`);
              }
              setDemoName(trimmedName.length >= 2 ? trimmedName : 'Host');
              setDemoError(null);
              setDemoOpen(true);
            }}
            className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-panel px-4 text-[13px] font-medium whitespace-nowrap text-dim hover:text-ochre"
          >
            <FlaskConical className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Solo demo
          </button>
        </div>
      </footer>

      {/* Join / Host Bottom Sheet (shared swipe-to-dismiss, pinned submit CTA above keyboard) */}
      <BottomSheet
        open={sheetOpen}
        onClose={closeEntrySheet}
        ariaLabel={tab === 'join' ? 'Join a room' : 'Host a game'}
        closeDisabled={loading}
        maxHeightClass="max-h-[calc(var(--visible-height,100svh)-16px)]"
        headerSlot={
          <div
            role="tablist"
            aria-label="Entry mode"
            className="grid w-full grid-cols-2 gap-1 rounded-panel border border-hairline bg-canvas p-1"
          >
            {(
              [
                ['join', 'Join'],
                ['create', 'Host'],
              ] as const
            ).map(([id, label], idx) => (
              <button
                key={id}
                ref={(el) => {
                  entryTabRefs.current[idx] = el;
                }}
                id={`entry-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls="mafia-entry-form"
                tabIndex={tab === id ? 0 : -1}
                disabled={loading}
                onKeyDown={(e) => {
                  const nextIdx = getNextRovingIndex(idx, 2, e.key, 'horizontal');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextId = nextIdx === 0 ? 'join' : 'create';
                  openEntrySheet(nextId);
                  entryTabRefs.current[nextIdx]?.focus();
                }}
                onClick={() => openEntrySheet(id)}
                className={`tactile-press min-h-[44px] cursor-pointer rounded-[8px] px-3 text-[15px] whitespace-nowrap transition-colors disabled:opacity-45 ${
                  tab === id
                    ? 'bg-bone font-semibold text-canvas'
                    : 'font-medium text-stone hover:text-bone'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
        footer={
          <Button
            type="submit"
            form="mafia-entry-form"
            variant="bone"
            disabled={!canSubmit}
            loading={loading}
          >
            {tab === 'join' ? 'Enter room' : 'Create room'}
          </Button>
        }
      >
        <form
          id="mafia-entry-form"
          role="tabpanel"
          aria-labelledby={`entry-tab-${tab}`}
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
          className="space-y-4"
        >
          <p className="text-[13px] leading-snug text-stone">
            {tab === 'join'
              ? 'Enter the 5-character room code shared by the host.'
              : 'Start a room and share the code with your group.'}
          </p>

          {tab === 'join' && (
            <div>
              <label className="mb-2 block text-[12px] font-semibold tracking-[0.06em] text-dim uppercase">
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
                errorId={displayedError ? 'mafia-entry-error' : undefined}
              />
            </div>
          )}

          <div className={errorTarget === 'name' ? 'animate-shake-x' : ''}>
            <label
              htmlFor="mafia-player-name"
              className="mb-2 block text-[12px] font-semibold tracking-[0.06em] text-dim uppercase"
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
              placeholder="Your display name"
              aria-invalid={errorTarget === 'name' || undefined}
              aria-describedby={displayedError ? 'mafia-entry-error' : undefined}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setLocalError(null);
                setErrorTarget(null);
                setActionError(null);
              }}
              className={`min-h-[50px] w-full rounded-panel border bg-canvas px-4 text-[16px] font-medium text-bone placeholder-dim transition-colors focus:border-ochre disabled:opacity-45 ${
                errorTarget === 'name' ? 'border-danger-ink' : 'border-control'
              }`}
            />
          </div>

          {tab === 'create' && (
            <p className="flex items-center gap-2 text-[12px] leading-snug text-stone">
              <Volume2 className="h-4 w-4 shrink-0 text-ochre" strokeWidth={1.75} aria-hidden="true" />
              <span>Spoken night and day cues play from this phone.</span>
            </p>
          )}

          {displayedError && (
            <p
              id="mafia-entry-error"
              role="alert"
              className="flex items-center gap-2 text-[13px] font-medium text-danger-ink"
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words">{displayedError}</span>
            </p>
          )}
        </form>
      </BottomSheet>

      {/* Solo Demo Dialog (pinned submit CTA above keyboard, svh-safe, origin entrance) */}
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
          style={{ transformOrigin: demoOrigin }}
          className="animate-modal-in fixed inset-x-0 top-[var(--visible-offset-top,0px)] bottom-[var(--visible-bottom,0px)] m-auto flex max-h-[calc(var(--visible-height,100svh)-24px)] w-[calc(100%-32px)] max-w-[380px] flex-col overflow-hidden rounded-[16px] border border-edge bg-surface p-0 text-bone shadow-surface backdrop:bg-sleep/85"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-hairline px-4 py-3">
            <h2 id="demo-title" className="font-display text-[20px] leading-tight font-semibold text-bone">
              Solo demo
            </h2>
            <button
              type="button"
              aria-label="Close demo mode"
              autoFocus
              disabled={demoLoading}
              onClick={() => setDemoOpen(false)}
              className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-stone hover:border-edge hover:text-bone disabled:opacity-45"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <form
            id="mafia-demo-form"
            onSubmit={(e) => {
              void handleDemoSubmit(e);
            }}
            className={`ledger-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [scroll-padding-block:12px] ${
              demoError ? 'animate-shake-x' : ''
            }`}
          >
            <div>
              <label htmlFor="demo-id" className="mb-2 block text-[12px] font-semibold text-dim uppercase tracking-[0.06em]">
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
                placeholder="Demo ID"
                aria-invalid={Boolean(demoError) || undefined}
                aria-describedby={demoError ? 'mafia-demo-error' : undefined}
                value={demoId}
                onChange={(e) => {
                  setDemoId(e.target.value);
                  setDemoError(null);
                }}
                className="min-h-[48px] w-full rounded-panel border border-control bg-canvas px-4 text-[16px] text-bone placeholder-dim focus:border-ochre disabled:opacity-45"
              />
            </div>

            <div>
              <label htmlFor="demo-passcode" className="mb-2 block text-[12px] font-semibold text-dim uppercase tracking-[0.06em]">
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
                  aria-invalid={Boolean(demoError) || undefined}
                  aria-describedby={demoError ? 'mafia-demo-error' : undefined}
                  value={demoPasscode}
                  onChange={(e) => {
                    setDemoPasscode(e.target.value);
                    setDemoError(null);
                  }}
                  className="min-h-[48px] w-full rounded-panel border border-control bg-canvas py-2 pr-14 pl-4 text-[16px] text-bone placeholder-dim focus:border-ochre disabled:opacity-45"
                />
                <button
                  type="button"
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  disabled={demoLoading}
                  onClick={() => setShowPasscode((prev) => !prev)}
                  className="tactile-press absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[8px] text-stone hover:text-bone disabled:opacity-45"
                >
                  {showPasscode ? (
                    <EyeOff key="eye-off" className="icon-morph h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Eye key="eye-on" className="icon-morph h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="demo-name" className="mb-2 block text-[12px] font-semibold text-dim uppercase tracking-[0.06em]">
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
                aria-invalid={Boolean(demoError) || undefined}
                aria-describedby={demoError ? 'mafia-demo-error' : undefined}
                value={demoName}
                onChange={(e) => {
                  setDemoName(e.target.value);
                  setDemoError(null);
                }}
                className="min-h-[48px] w-full rounded-panel border border-control bg-canvas px-4 text-[16px] text-bone placeholder-dim focus:border-ochre disabled:opacity-45"
              />
            </div>

            <div>
              <span className="mb-2 block text-[12px] font-semibold text-dim uppercase tracking-[0.06em]">
                Room size
              </span>
              <div className="grid grid-cols-2 gap-2">
                {([8, 10] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={demoLoading}
                    onClick={() => setDemoPlayers(count)}
                    className={`tactile-press min-h-[48px] cursor-pointer rounded-panel border px-3 text-center text-[14px] font-semibold whitespace-nowrap ${
                      demoPlayers === count
                        ? 'border-bone bg-bone text-canvas'
                        : 'border-edge bg-canvas text-stone hover:text-bone'
                    }`}
                  >
                    {count} players
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[12px] text-dim">
                Bots fill the remaining {demoPlayers - 1} seats.
              </p>
            </div>

            <div>
              <span className="mb-2 block text-[12px] font-semibold text-dim uppercase tracking-[0.06em]">
                Your role
              </span>
              <div className="flex flex-wrap gap-2">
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
                    className={`tactile-press min-h-[44px] cursor-pointer rounded-full border px-4 text-[13px] font-medium whitespace-nowrap ${
                      demoRole === option.id
                        ? 'border-vermilion bg-vermilion text-bone'
                        : 'border-edge bg-canvas text-stone hover:text-bone'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {demoError && (
              <p
                id="mafia-demo-error"
                role="alert"
                className="flex items-center gap-2 text-[13px] font-medium text-danger-ink"
              >
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">{demoError}</span>
              </p>
            )}
          </form>

          <div className="safe-bottom shrink-0 border-t border-hairline bg-surface px-4 pt-3">
            <Button
              type="submit"
              form="mafia-demo-form"
              variant="bone"
              loading={demoLoading}
            >
              Start demo room
            </Button>
          </div>
        </dialog>
      )}
    </div>
  );
}
