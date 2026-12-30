import { useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ArrowLeft, Eye, Settings2 } from 'lucide-react';
import type { ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { Emblem } from './EliminationResult.js';
import { defaultWatchGame, type getElimination, spectatorPhase } from './spectator.js';

gsap.registerPlugin(useGSAP);

const variants = {
  candle: {
    title: 'You were killed',
    emblem: 'candle',
    color: '#a1b9da',
    glow: 'radial-gradient(ellipse 85% 65% at 50% 34%, rgba(161, 185, 218, 0.16) 0%, transparent 72%)',
    vignette:
      'radial-gradient(circle at 50% 42%, transparent 24%, rgba(120, 22, 18, 0.58) 76%, rgba(45, 8, 8, 0.88) 100%)',
    flash:
      'radial-gradient(circle, rgba(212, 59, 44, 0.45) 0%, rgba(161, 185, 218, 0.18) 45%, transparent 72%)',
    ringBorder: 'rgba(161, 185, 218, 0.28)',
    waveColor: 'rgba(161, 185, 218, 0.55)',
    ruleColor: 'linear-gradient(90deg, transparent, rgba(161, 185, 218, 0.55), transparent)',
    pillClass: 'border-[#a1b9da]/35 bg-[#121821] text-[#b8cce6]',
  },
  ballot: {
    title: 'You were voted out',
    emblem: 'ballot',
    color: '#dbad57',
    glow: 'radial-gradient(ellipse 85% 65% at 50% 34%, rgba(234, 200, 138, 0.15) 0%, transparent 72%)',
    vignette:
      'radial-gradient(circle at 50% 40%, transparent 28%, rgba(62, 42, 14, 0.52) 78%, rgba(14, 10, 4, 0.85) 100%)',
    flash:
      'radial-gradient(circle, rgba(234, 200, 138, 0.65) 0%, rgba(219, 173, 87, 0.22) 48%, transparent 74%)',
    ringBorder: 'rgba(234, 200, 138, 0.30)',
    waveColor: 'rgba(234, 200, 138, 0.72)',
    ruleColor: 'linear-gradient(90deg, transparent, rgba(234, 200, 138, 0.6), transparent)',
    pillClass: 'border-ochre/35 bg-[#201a11] text-ochre',
  },
  caught: {
    title: 'The village caught you',
    emblem: 'caught',
    color: '#ef8d82',
    glow: 'radial-gradient(ellipse 85% 65% at 50% 34%, rgba(212, 59, 44, 0.22) 0%, transparent 72%)',
    vignette:
      'radial-gradient(circle at 50% 40%, transparent 22%, rgba(155, 28, 22, 0.62) 75%, rgba(42, 8, 8, 0.92) 100%)',
    flash:
      'radial-gradient(circle, rgba(234, 210, 167, 0.75) 0%, rgba(239, 111, 98, 0.35) 48%, transparent 74%)',
    ringBorder: 'rgba(212, 59, 44, 0.38)',
    waveColor: 'rgba(239, 111, 98, 0.82)',
    ruleColor: 'linear-gradient(90deg, transparent, rgba(239, 111, 98, 0.72), transparent)',
    pillClass: 'border-[#9e3f35]/60 bg-[#2a1310] text-[#f3a095]',
  },
  masked: {
    title: 'You were voted out',
    emblem: 'ballot',
    color: '#dbad57',
    glow: 'radial-gradient(ellipse 85% 65% at 50% 34%, rgba(234, 200, 138, 0.15) 0%, transparent 72%)',
    vignette:
      'radial-gradient(circle at 50% 40%, transparent 28%, rgba(62, 42, 14, 0.52) 78%, rgba(14, 10, 4, 0.85) 100%)',
    flash:
      'radial-gradient(circle, rgba(234, 200, 138, 0.65) 0%, rgba(219, 173, 87, 0.22) 48%, transparent 74%)',
    ringBorder: 'rgba(234, 200, 138, 0.30)',
    waveColor: 'rgba(234, 200, 138, 0.72)',
    ruleColor: 'linear-gradient(90deg, transparent, rgba(234, 200, 138, 0.6), transparent)',
    pillClass: 'border-ochre/35 bg-[#201a11] text-ochre',
  },
} as const;

const CANDLE_WISPS = [
  { left: '46%', top: '34%', size: 8, dx: -18, dy: -82, delay: 0.0, dur: 2.8 },
  { left: '50%', top: '30%', size: 10, dx: 12, dy: -102, delay: 0.45, dur: 3.1 },
  { left: '53%', top: '36%', size: 7, dx: 24, dy: -74, delay: 0.9, dur: 2.7 },
  { left: '48%', top: '38%', size: 9, dx: -26, dy: -94, delay: 1.25, dur: 3.2 },
  { left: '51%', top: '32%', size: 6, dx: 6, dy: -88, delay: 1.65, dur: 2.9 },
  { left: '44%', top: '40%', size: 7, dx: -12, dy: -72, delay: 2.05, dur: 2.6 },
  { left: '55%', top: '34%', size: 8, dx: 18, dy: -96, delay: 2.4, dur: 3.0 },
];

const CAUGHT_SHARDS = Array.from({ length: 14 }, (_, i) => {
  const angle = (i / 14) * Math.PI * 2 + (i % 2 === 0 ? 0.1 : -0.06);
  const dist = i % 3 === 0 ? 128 : i % 3 === 1 ? 98 : 74;
  return {
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist * 0.82),
    rot: (i % 2 === 0 ? 1 : -1) * (120 + (i % 4) * 55),
    w: i % 3 === 0 ? 10 : 6,
    h: i % 2 === 0 ? 4 : 6,
    color: i % 3 === 0 ? '#ef6f62' : i % 3 === 1 ? '#ead2a7' : '#f4efe4',
  };
});

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

interface Props {
  snapshot: ClientGameSnapshot;
  elimination: NonNullable<ReturnType<typeof getElimination>>;
  onOpenHostMenu: () => void;
  children: ReactNode;
}

export function SpectatorScreen({ snapshot, elimination, onOpenHostMenu, children }: Props) {
  const [watching, setWatching] = useState(defaultWatchGame(snapshot.me));
  const scopeRef = useRef<HTMLDivElement>(null);

  const variant = variants[elimination.kind];
  const { title, emblem, color } = variant;
  const phase = spectatorPhase(snapshot.phase);
  const night = phase === 'Night';
  const alive = snapshot.players.filter((player) => player.isAlive).length;

  useGSAP(
    () => {
      if (watching || prefersReducedMotion()) return;

      const tl = gsap.timeline();

      if (elimination.kind === 'candle') {
        // "Snuffed Out in the Dark": crimson edge pulse, shudder, flame dimming, rising smoke wisps, slow tracking death headline
        tl.fromTo(
          '.spec-vignette',
          { opacity: 0.85 },
          { opacity: 0.34, duration: 1.15, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.spec-flash',
            { scale: 0.5, opacity: 0.55 },
            { scale: 1.9, opacity: 0, duration: 0.72, ease: 'power2.out' },
            0,
          )
          .to(scopeRef.current, { x: 3.5, duration: 0.06, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.04)
          .to(scopeRef.current, { x: 0, duration: 0.08 }, 0.42)
          .fromTo(
            '.spec-halo',
            { scale: 0.75, opacity: 0 },
            { scale: 1, opacity: 0.82, duration: 0.9, ease: 'power2.out' },
            0.05,
          )
          .fromTo(
            '.spec-emblem',
            { scale: 0.92, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.42, ease: 'power2.out' },
            0.05,
          )
          .to('.spec-emblem', { opacity: 0.78, duration: 0.75, ease: 'power1.inOut' }, 0.5)
          .fromTo(
            '.spec-pill',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.44, ease: 'power2.out' },
            0.24,
          )
          .fromTo(
            '.spec-title',
            { scale: 0.92, letterSpacing: '0.02em', opacity: 0 },
            {
              scale: 1,
              letterSpacing: '0.11em',
              opacity: 1,
              duration: 0.95,
              ease: 'power2.out',
            },
            0.26,
          )
          .fromTo(
            '.spec-rule',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.65, ease: 'power3.out' },
            0.48,
          )
          .fromTo(
            '.spec-sub',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.48, ease: 'power2.out' },
            0.64,
          )
          .fromTo(
            '.spec-status',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.42, ease: 'power2.out' },
            0.72,
          );

        gsap.fromTo(
          '.spec-wisp',
          { x: 0, y: 0, opacity: 0, scale: 0.6 },
          {
            x: (i: number) => CANDLE_WISPS[i]?.dx ?? 0,
            y: (i: number) => CANDLE_WISPS[i]?.dy ?? -80,
            opacity: 0.44,
            scale: 1.9,
            duration: (i: number) => CANDLE_WISPS[i]?.dur ?? 2.8,
            delay: (i: number) => CANDLE_WISPS[i]?.delay ?? 0,
            repeat: -1,
            ease: 'sine.inOut',
          },
        );
      } else if (elimination.kind === 'caught') {
        // "Unmasked & Exposed": crimson flash, physical mask split, dual shockwaves, 14 bursting shards, screen shake
        tl.fromTo(
          '.spec-vignette',
          { opacity: 0.92 },
          { opacity: 0.36, duration: 0.85, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.spec-emblem',
            { scale: 0.72, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.24, ease: 'back.out(2)' },
            0,
          )
          .fromTo(
            '.mask-crack',
            { scaleY: 0, opacity: 0, transformOrigin: 'center center' },
            { scaleY: 1, opacity: 1, duration: 0.16, ease: 'power4.in' },
            0.14,
          )
          .to(
            '.mask-left',
            { x: -14, y: -5, rotation: -12, transformOrigin: 'center center', duration: 0.44, ease: 'power3.out' },
            0.22,
          )
          .to(
            '.mask-right',
            { x: 14, y: 5, rotation: 12, transformOrigin: 'center center', duration: 0.44, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.spec-flash',
            { scale: 0.35, opacity: 0.82 },
            { scale: 2.35, opacity: 0, duration: 0.56, ease: 'power2.out' },
            0.2,
          )
          .fromTo(
            '.spec-wave',
            { scale: 0.35, opacity: 0.9 },
            { scale: 2.8, opacity: 0, duration: 0.82, stagger: 0.12, ease: 'power2.out' },
            0.21,
          )
          .fromTo(
            '.spec-shard',
            { x: 0, y: 0, scale: 0, rotation: 0, opacity: 1 },
            {
              x: (i: number) => CAUGHT_SHARDS[i]?.dx ?? 0,
              y: (i: number) => CAUGHT_SHARDS[i]?.dy ?? 0,
              rotation: (i: number) => CAUGHT_SHARDS[i]?.rot ?? 0,
              scale: 1,
              opacity: 0,
              duration: 1.0,
              stagger: { amount: 0.09, from: 'center' },
              ease: 'power3.out',
            },
            0.22,
          )
          .to(scopeRef.current, { x: 5.5, duration: 0.042, yoyo: true, repeat: 6, ease: 'sine.inOut' }, 0.22)
          .to(scopeRef.current, { x: 0, duration: 0.06 }, 0.52)
          .fromTo(
            '.spec-halo',
            { scale: 0.6, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.55, ease: 'power3.out' },
            0.2,
          )
          .fromTo(
            '.spec-pill',
            { scale: 1.3, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(1.8)' },
            0.26,
          )
          .fromTo(
            '.spec-title',
            { scale: 1.24, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.42, ease: 'back.out(1.6)' },
            0.3,
          )
          .fromTo(
            '.spec-rule',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.45, ease: 'power3.out' },
            0.42,
          )
          .fromTo(
            '.spec-sub',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
            0.48,
          )
          .fromTo(
            '.spec-status',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
            0.54,
          );
      } else {
        // "The Gavel Drops" (ballot / masked): heavy drop from above, vertical impact thud, flash, 2 ochre shockwave rings
        tl.fromTo(
          '.spec-vignette',
          { opacity: 0.72 },
          { opacity: 0.28, duration: 0.85, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.spec-emblem',
            { y: -44, scale: 1.32, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'power4.in' },
            0,
          )
          .to(scopeRef.current, { y: 5, duration: 0.06, ease: 'power2.out' }, 0.31)
          .to(scopeRef.current, { y: -3, duration: 0.07, ease: 'power2.inOut' }, 0.37)
          .to(scopeRef.current, { y: 0, duration: 0.1, ease: 'power2.out' }, 0.44)
          .fromTo(
            '.spec-flash',
            { scale: 0.35, opacity: 0.68 },
            { scale: 2.1, opacity: 0, duration: 0.54, ease: 'power2.out' },
            0.31,
          )
          .fromTo(
            '.spec-wave',
            { scale: 0.35, opacity: 0.85 },
            { scale: 2.65, opacity: 0, duration: 0.78, stagger: 0.14, ease: 'power2.out' },
            0.31,
          )
          .fromTo(
            '.spec-halo',
            { scale: 0.7, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.5, ease: 'power3.out' },
            0.31,
          )
          .fromTo(
            '.spec-pill',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, ease: 'power2.out' },
            0.34,
          )
          .fromTo(
            '.spec-title',
            { scale: 1.15, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.36, ease: 'power3.out' },
            0.36,
          )
          .fromTo(
            '.spec-rule',
            { scaleX: 0, opacity: 0 },
            { scaleX: 1, opacity: 1, duration: 0.44, ease: 'power3.out' },
            0.46,
          )
          .fromTo(
            '.spec-sub',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
            0.52,
          )
          .fromTo(
            '.spec-status',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.36, ease: 'power2.out' },
            0.56,
          );
      }
    },
    { scope: scopeRef, dependencies: [watching, elimination.kind] },
  );

  if (watching) {
    return (
      <div className="flex h-full flex-col">
        <div
          className={`flex min-h-14 shrink-0 items-center justify-between border-b px-4 text-sm ${
            night
              ? 'border-[#171717] bg-sleep text-[#93908a]'
              : 'border-hairline/80 bg-[#0c0b0a] text-stone'
          }`}
        >
          <button
            type="button"
            onClick={() => setWatching(false)}
            className="tactile-press inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium hover:text-bone"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Spectator</span>
          </button>
          {phase === 'Night' && snapshot.me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-9 w-9 min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-full border border-[#2a2722] bg-black/60 text-[#93908a] hover:text-bone"
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    );
  }

  return (
    <div
      ref={scopeRef}
      className="relative flex h-full flex-col overflow-hidden bg-[#0c0b0a]"
    >
      {/* Variant-keyed ambient radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[460px]"
        style={{ background: variant.glow }}
      />
      {/* Full-screen emotional edge vignette */}
      <div
        aria-hidden="true"
        className="spec-vignette pointer-events-none absolute inset-0"
        style={{ background: variant.vignette, opacity: elimination.kind === 'candle' ? 0.34 : 0.25 }}
      />
      <div
        aria-hidden="true"
        className="mafia-grain pointer-events-none absolute inset-0 opacity-[0.04]"
      />

      {/* Minimal Top Bar */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 px-5 py-3">
        <span className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.16em] text-stone uppercase">
          <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Spectator
        </span>
        {snapshot.me.isHost && (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-10 w-10 min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-full border border-hairline/90 bg-black/40 text-stone hover:border-edge hover:text-bone"
          >
            <Settings2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </header>

      {/* Theatrical Hero */}
      <div className="ledger-scroll relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-4 text-center">
        <div className="relative flex w-full items-center justify-center py-4">
          {/* Center impact flash */}
          <span
            aria-hidden="true"
            className="spec-flash pointer-events-none absolute left-1/2 top-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: variant.flash, opacity: 0 }}
          />

          {/* Shockwave rings for gavel / unmasking */}
          {(elimination.kind === 'caught' ||
            elimination.kind === 'ballot' ||
            elimination.kind === 'masked') && (
            <>
              <span
                aria-hidden="true"
                className="spec-wave pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                style={{ borderColor: variant.waveColor, opacity: 0 }}
              />
              <span
                aria-hidden="true"
                className="spec-wave pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border"
                style={{
                  borderColor: elimination.kind === 'caught' ? '#ead2a7' : variant.waveColor,
                  opacity: 0,
                }}
              />
            </>
          )}

          {/* Glow ring halo */}
          <div
            aria-hidden="true"
            className="spec-halo pointer-events-none absolute left-1/2 top-1/2 h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full border"
            style={{
              borderColor: variant.ringBorder,
              boxShadow: `0 0 60px -10px ${variant.ringBorder}`,
            }}
          />

          {/* Variant particles */}
          {elimination.kind === 'candle' && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible">
              {CANDLE_WISPS.map((w, idx) => (
                <span
                  key={idx}
                  className="spec-wisp absolute rounded-full blur-[2px]"
                  style={{
                    left: w.left,
                    top: w.top,
                    width: `${w.size}px`,
                    height: `${w.size}px`,
                    backgroundColor: idx % 2 === 0 ? '#b8cce6' : '#d8d2c8',
                    opacity: 0,
                  }}
                />
              ))}
            </div>
          )}

          {elimination.kind === 'caught' && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible">
              {CAUGHT_SHARDS.map((shard, idx) => (
                <span
                  key={idx}
                  className="spec-shard absolute rounded-[1px]"
                  style={{
                    width: `${shard.w}px`,
                    height: `${shard.h}px`,
                    backgroundColor: shard.color,
                    boxShadow: `0 0 8px ${shard.color}`,
                    opacity: 0,
                  }}
                />
              ))}
            </div>
          )}

          <div className="spec-emblem relative z-10 w-full" style={{ color }}>
            <Emblem kind={emblem} />
          </div>
        </div>

        <p
          className={`spec-pill mt-4 inline-flex items-center rounded-full border px-3.5 py-1 text-[11px] font-semibold tracking-[0.14em] uppercase ${variant.pillClass}`}
        >
          {elimination.kind === 'candle'
            ? `Killed on Night ${elimination.round}`
            : `Voted out on Day ${elimination.round}`}
        </p>

        <h1 className="spec-title mt-4 max-w-[330px] font-cinzel text-[clamp(30px,9.5vw,40px)] leading-[1.08] font-semibold tracking-[0.06em] text-balance text-bone">
          {title}
        </h1>

        {/* Expanding hairline accent rule */}
        <span
          aria-hidden="true"
          className="spec-rule mt-3.5 h-[1px] w-36 origin-center"
          style={{ background: variant.ruleColor }}
        />

        <p className="spec-sub mt-3.5 max-w-[280px] text-[14px] leading-relaxed text-stone">
          {elimination.kind === 'caught'
            ? 'Stay silent — keep your teammates’ roles secret.'
            : 'Stay silent — keep your role secret.'}
        </p>
      </div>

      {/* Live Status Card + Action Footer */}
      <footer className="safe-bottom relative z-10 shrink-0 px-4 pt-2 sm:px-5">
        <div
          aria-live="polite"
          className="spec-status mb-3.5 flex items-center justify-between gap-3 rounded-2xl border border-hairline/80 bg-surface/50 px-4 py-3.5"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="text-[14px] font-semibold text-bone">
              Round {snapshot.roundNumber}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                night
                  ? 'border-[#333642] bg-[#14171f] text-[#b4c4dc]'
                  : 'border-ochre/30 bg-[#1f1a12] text-ochre'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full animate-pulse ${
                  night ? 'bg-[#a1b9da]' : 'bg-ochre'
                }`}
              />
              {phase}
            </span>
          </div>
          <span className="shrink-0 font-mono text-[13px] font-medium tabular-nums text-stone">
            {alive}/{snapshot.players.length} alive
          </span>
        </div>

        <Button variant="bone" onClick={() => setWatching(true)}>
          <Eye className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
          Watch game
        </Button>
      </footer>
    </div>
  );
}
