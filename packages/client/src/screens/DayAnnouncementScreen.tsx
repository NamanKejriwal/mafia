import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2, Skull, Sunrise } from 'lucide-react';
import { CLIENT_EVENTS, DAY_ANNOUNCEMENT_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface DayAnnouncementScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

export function DayAnnouncementScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: DayAnnouncementScreenProps) {
  const { roomCode, publicHistory, players, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const scopeRef = useRef<HTMLDivElement>(null);

  const [advancing, setAdvancing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartDiscussion = async () => {
    if (advancing) return;
    setError(null);
    setAdvancing(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.HOST_FORCE_ADVANCE, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setAdvancing(false);
    }
  };

  const outcome =
    [...publicHistory]
      .reverse()
      .find((entry) => entry.kind === 'NIGHT_OUTCOME' && entry.number === roundNumber) ??
    [...publicHistory].reverse().find((entry) => entry.kind === 'NIGHT_OUTCOME') ??
    null;

  const victimName = outcome?.eliminatedPlayerName ?? null;
  const hasVictim = Boolean(victimName && outcome);
  const aliveCount = players.filter((p) => p.isAlive).length;

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      const key = `dawn:${roomCode}:${roundNumber}:${victimName ?? 'none'}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.da-chrome',
        { opacity: 0.5 },
        { opacity: 1, duration: 0.42, ease: 'power2.out' },
        0.18,
      );

      if (hasVictim) {
        tl.fromTo(
          '.da-rule',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.28, ease: 'power3.out' },
          0,
        )
          .fromTo(
            '.da-icon',
            { scale: 1.45, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.26, ease: 'back.out(1.9)' },
            0.1,
          )
          .fromTo(
            '.da-ring',
            { scale: 0.55, opacity: 0.78 },
            { scale: 2.15, opacity: 0, duration: 0.56, ease: 'power2.out' },
            0.12,
          )
          .fromTo(
            '.da-eyebrow',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.22, ease: 'power2.out' },
            0.14,
          )
          .fromTo(
            '.da-title',
            { clipPath: 'inset(0 0 100% 0)', y: 8 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.34, ease: 'power3.out' },
            0.18,
          )
          .to(
            '.da-stage',
            { x: 3.5, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' },
            0.22,
          )
          .to('.da-stage', { x: 0, duration: 0.05 }, 0.4)
          .fromTo(
            '.da-copy',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
            0.38,
          );
      } else {
        tl.fromTo(
          '.da-rule',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.36, ease: 'power3.out' },
          0.04,
        )
          .fromTo(
            '.da-icon',
            { y: 18, scale: 0.88, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: 0.42, ease: 'power3.out' },
            0.08,
          )
          .fromTo(
            '.da-eyebrow',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
            0.14,
          )
          .fromTo(
            '.da-title',
            { clipPath: 'inset(0 0 100% 0)', y: 8 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
            0.18,
          )
          .fromTo(
            '.da-copy',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
            0.36,
          );
      }
    },
    { scope: scopeRef, dependencies: [roomCode, roundNumber, hasVictim, victimName] },
  );

  return (
    <div ref={scopeRef} className="flex h-full flex-col justify-between bg-canvas">
      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={DAY_ANNOUNCEMENT_MS / 1000}
        accent={hasVictim ? 'vermilion' : 'ochre'}
      />

      <header className="da-chrome flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
            Day {roundNumber}
          </span>
          <span className="tabular-nums text-[12px] text-dim">
            {aliveCount} alive
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-stone hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-4 text-center">
        <section role="status" className="da-stage my-auto w-full max-w-[340px]">
          <div className="relative mx-auto mb-5 flex h-14 w-14 items-center justify-center">
            {hasVictim && (
              <span
                aria-hidden="true"
                className="da-ring pointer-events-none absolute inset-0 rounded-full border border-vermilion opacity-0"
              />
            )}
            <div
              className={`da-icon relative z-10 flex h-14 w-14 items-center justify-center rounded-[16px] border ${
                hasVictim
                  ? 'border-danger-border bg-danger-surface text-danger-ink shadow-card-killer'
                  : 'border-ochre-border bg-ochre-surface text-ochre shadow-card-police'
              }`}
            >
              {hasVictim ? (
                <Skull className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Sunrise className="h-7 w-7" strokeWidth={1.75} aria-hidden="true" />
              )}
            </div>
          </div>

          <p
            className={`da-eyebrow text-[12px] font-semibold tracking-[0.12em] uppercase ${
              hasVictim ? 'text-danger-ink' : 'text-ochre'
            }`}
          >
            {hasVictim ? 'Found dead last night' : 'Dawn breaks'}
          </p>

          <h1 className="da-title mt-3 font-display text-balance break-words text-[clamp(34px,11vw,48px)] leading-[1.06] font-semibold text-bone">
            {hasVictim && victimName ? victimName : 'No one died'}
          </h1>

          <div
            aria-hidden="true"
            className={`da-rule mx-auto my-6 h-[1px] w-16 origin-center ${
              hasVictim ? 'bg-vermilion' : 'bg-ochre-border'
            }`}
          />

          <p className="da-copy text-[15px] leading-relaxed text-stone">
            {hasVictim
              ? 'Killed during the night — exact role stays hidden.'
              : 'Nobody was eliminated overnight.'}
          </p>
        </section>
      </div>

      <footer className="da-chrome safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
        {error && (
          <p
            role="alert"
            className="animate-shake-x mb-2 flex items-center gap-2 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}

        {me.isHost ? (
          <div className="space-y-2">
            <Button
              variant="bone"
              loading={advancing}
              onClick={() => {
                void handleStartDiscussion();
              }}
            >
              Start discussion
            </Button>
            <p className="tabular-nums text-center text-[12px] text-dim">
              Starts automatically in {secondsLeft}s
            </p>
          </div>
        ) : (
          <p className="tabular-nums py-2 text-center text-[13px] text-stone">
            Discussion begins in {secondsLeft}s
          </p>
        )}
      </footer>
    </div>
  );
}
