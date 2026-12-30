import { useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, EyeOff, Settings2, Skull, Sunrise } from 'lucide-react';
import { CLIENT_EVENTS, DAY_ANNOUNCEMENT_MS, type ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { TimeBar } from '../components/CountdownTimer.js';
import { useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

gsap.registerPlugin(useGSAP);

export interface DayAnnouncementScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
  onOpenRolePeek?: (() => void) | undefined;
}

const CRIMSON_EMBERS = [
  { x: 16, y: 74, size: 3 },
  { x: 28, y: 82, size: 2 },
  { x: 40, y: 78, size: 3 },
  { x: 54, y: 85, size: 2 },
  { x: 66, y: 76, size: 3 },
  { x: 78, y: 84, size: 2 },
  { x: 24, y: 66, size: 2 },
  { x: 74, y: 68, size: 2 },
] as const;

const DAWN_MOTES = [
  { x: 18, y: 76, size: 3 },
  { x: 30, y: 84, size: 2 },
  { x: 44, y: 72, size: 2 },
  { x: 58, y: 80, size: 3 },
  { x: 70, y: 70, size: 2 },
  { x: 82, y: 82, size: 2 },
  { x: 36, y: 62, size: 2 },
  { x: 64, y: 64, size: 3 },
] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

export function DayAnnouncementScreen({
  snapshot,
  onOpenHostMenu,
  onOpenRolePeek,
}: DayAnnouncementScreenProps) {
  const { publicHistory, players, roundNumber, me, phaseEndsAt, isPaused } = snapshot;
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

      if (hasVictim) {
        const tl = gsap.timeline();
        tl.fromTo(
          '.da-bg',
          { scale: 0.72, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.8, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.da-slash',
            { scaleX: 0, opacity: 0.9 },
            { scaleX: 1.15, opacity: 0, duration: 0.42, ease: 'power3.out' },
            0.05,
          )
          .fromTo(
            '.da-stamp',
            { scale: 2.05, rotation: -8, opacity: 0 },
            { scale: 1, rotation: -2, opacity: 1, duration: 0.36, ease: 'back.out(1.6)' },
            0.18,
          )
          .to(
            '.da-stage',
            { x: 3, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' },
            0.22,
          )
          .to('.da-stage', { x: 0, duration: 0.05 }, 0.4)
          .fromTo(
            '.da-ring',
            { scale: 0.4, opacity: 0.65 },
            { scale: 2.4, opacity: 0, duration: 0.78, ease: 'power2.out' },
            0.22,
          )
          .fromTo(
            '.da-title',
            { y: 18, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out' },
            0.34,
          )
          .fromTo(
            '.da-rule',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.45, ease: 'power2.out' },
            0.42,
          )
          .fromTo(
            '.da-copy',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.35, ease: 'power2.out' },
            0.52,
          )
          .fromTo(
            '.da-ember',
            { y: 0, opacity: 0 },
            {
              keyframes: [
                { opacity: 0.55, y: -22, duration: 0.75, ease: 'power1.out' },
                { opacity: 0, y: -54, duration: 1.05, ease: 'power1.in' },
              ],
              stagger: { amount: 0.55, from: 'random' },
            },
            0.26,
          );
      } else {
        const tl = gsap.timeline();
        tl.fromTo(
          '.da-bg',
          { yPercent: 28, opacity: 0 },
          { yPercent: 0, opacity: 1, duration: 0.95, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.da-stamp',
            { y: 12, scale: 0.9, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: 0.42, ease: 'power3.out' },
            0.18,
          )
          .fromTo(
            '.da-title',
            { y: 16, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.5, ease: 'power3.out' },
            0.32,
          )
          .fromTo(
            '.da-rule',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.5, ease: 'power2.out' },
            0.42,
          )
          .fromTo(
            '.da-copy',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.4, ease: 'power2.out' },
            0.52,
          )
          .fromTo(
            '.da-mote',
            { y: 0, opacity: 0 },
            {
              keyframes: [
                { opacity: 0.45, y: -18, duration: 0.9, ease: 'power1.out' },
                { opacity: 0, y: -46, duration: 1.2, ease: 'power1.in' },
              ],
              stagger: { amount: 0.65, from: 'random' },
            },
            0.22,
          );
      }
    },
    { scope: scopeRef, dependencies: [hasVictim, victimName, roundNumber] },
  );

  return (
    <div
      ref={scopeRef}
      className="relative flex h-full flex-col justify-between overflow-hidden bg-[#090808]"
    >
      {/* Full-bleed theatrical lighting */}
      <div
        aria-hidden="true"
        className="da-bg pointer-events-none absolute inset-0 origin-center"
        style={{
          background: hasVictim
            ? 'radial-gradient(ellipse 90% 62% at 50% 45%, rgba(190, 52, 42, 0.28) 0%, rgba(28, 10, 9, 0.55) 45%, #070606 82%)'
            : 'radial-gradient(ellipse 105% 65% at 50% 82%, rgba(234, 200, 138, 0.22) 0%, rgba(36, 28, 17, 0.45) 46%, #090807 82%)',
        }}
      />

      {/* Diagonal crimson light slash on elimination */}
      {hasVictim && (
        <div
          aria-hidden="true"
          className="da-slash pointer-events-none absolute top-1/2 left-[-15%] h-[2px] w-[130%] -translate-y-12 -rotate-12 bg-gradient-to-r from-transparent via-[#e05a4d] to-transparent opacity-0 shadow-[0_0_24px_rgba(224,90,77,0.8)]"
        />
      )}

      {/* Ambient embers / dawn motes */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {hasVictim
          ? CRIMSON_EMBERS.map((pt, idx) => (
              <span
                key={idx}
                className="da-ember absolute rounded-full bg-[#e06a5c]"
                style={{
                  left: `${pt.x}%`,
                  top: `${pt.y}%`,
                  width: `${pt.size}px`,
                  height: `${pt.size}px`,
                  opacity: 0,
                  boxShadow: '0 0 8px rgba(224,106,92,0.75)',
                }}
              />
            ))
          : DAWN_MOTES.map((pt, idx) => (
              <span
                key={idx}
                className="da-mote absolute rounded-full bg-ochre"
                style={{
                  left: `${pt.x}%`,
                  top: `${pt.y}%`,
                  width: `${pt.size}px`,
                  height: `${pt.size}px`,
                  opacity: 0,
                  boxShadow: '0 0 8px rgba(234,210,167,0.6)',
                }}
              />
            ))}
      </div>

      {/* Subtle cinema film grain */}
      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.045]"
      />

      <TimeBar
        secondsLeft={secondsLeft}
        totalSeconds={DAY_ANNOUNCEMENT_MS / 1000}
        accent={hasVictim ? 'vermilion' : 'ochre'}
      />

      {/* Minimal Top Bar with Live Stakes */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
            Day {roundNumber}
          </span>
          <span className="rounded-full border border-hairline/90 bg-black/40 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-stone">
            {aliveCount} alive
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onOpenRolePeek && (
            <button
              type="button"
              onClick={onOpenRolePeek}
              className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-hairline/90 bg-black/40 px-3 text-[12px] font-medium text-stone backdrop-blur-sm hover:border-edge hover:text-bone"
            >
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              My role
            </button>
          )}
          {me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-black/40 text-stone backdrop-blur-sm hover:border-edge hover:text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Theatrical Full-Bleed Reveal */}
      <main className="da-stage relative z-10 flex min-h-0 flex-1 items-center justify-center px-6 py-4 text-center">
        {hasVictim && victimName ? (
          <section role="status" className="relative w-full max-w-[340px]">
            <div className="relative inline-flex items-center justify-center">
              <span
                aria-hidden="true"
                className="da-ring pointer-events-none absolute h-12 w-36 rounded-full border border-[#b84b40]"
                style={{ opacity: 0 }}
              />
              <div className="da-stamp relative inline-flex -rotate-2 items-center gap-1.5 rounded-md border border-[#9e3f35] bg-[#2a110e] px-3.5 py-1 text-[11px] font-bold tracking-[0.2em] text-[#f09a8f] uppercase shadow-[0_0_28px_-4px_rgba(212,59,44,0.6)]">
                <Skull className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
                <span>Found dead</span>
              </div>
            </div>

            <h1 className="da-title mt-6 font-cinzel text-[clamp(36px,12vw,54px)] leading-[1.02] font-semibold tracking-[0.06em] text-bone [overflow-wrap:anywhere] drop-shadow-[0_10px_30px_rgba(0,0,0,0.85)]">
              {victimName}
            </h1>

            <div
              aria-hidden="true"
              className="da-rule mx-auto my-5 h-[1px] w-20 origin-center bg-gradient-to-r from-transparent via-[#b84b40] to-transparent"
            />

            <p className="da-copy text-[13.5px] leading-relaxed text-stone">
              Killed in the dark. Exact role stays hidden.
            </p>
          </section>
        ) : (
          <section role="status" className="w-full max-w-[340px]">
            <div className="da-stamp inline-flex items-center gap-1.5 rounded-md border border-ochre/45 bg-[#211a0f] px-3.5 py-1 text-[11px] font-bold tracking-[0.2em] text-ochre uppercase shadow-[0_0_28px_-4px_rgba(234,210,167,0.35)]">
              <Sunrise className="h-3.5 w-3.5" strokeWidth={2.1} aria-hidden="true" />
              <span>Dawn breaks</span>
            </div>

            <h1 className="da-title mt-6 font-cinzel text-[clamp(32px,10.5vw,44px)] leading-[1.08] font-semibold tracking-[0.05em] text-bone drop-shadow-[0_10px_30px_rgba(0,0,0,0.85)]">
              No one died
            </h1>

            <div
              aria-hidden="true"
              className="da-rule mx-auto my-5 h-[1px] w-20 origin-center bg-gradient-to-r from-transparent via-ochre/70 to-transparent"
            />

            <p className="da-copy text-[13.5px] leading-relaxed text-stone">
              A lucky save — or a silent night.
            </p>
          </section>
        )}
      </main>

      {/* Calm Footer */}
      <footer className="safe-bottom relative z-10 shrink-0 px-5 pt-2">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center justify-center gap-1.5 text-[13px] font-medium text-[#ef8d82]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        {me.isHost ? (
          <div className="space-y-2.5">
            <Button
              variant="bone"
              loading={advancing}
              onClick={() => {
                void handleStartDiscussion();
              }}
            >
              Start discussion
            </Button>
            <p className="text-center font-mono text-[12px] tabular-nums text-dim">
              Auto-starts in {secondsLeft}s
            </p>
          </div>
        ) : (
          <div className="flex justify-center pb-1">
            <span className="inline-flex rounded-full border border-hairline/90 bg-black/45 px-4 py-2 font-mono text-[12px] tabular-nums text-stone backdrop-blur-sm">
              Discussion in {secondsLeft}s
            </span>
          </div>
        )}
      </footer>
    </div>
  );
}
