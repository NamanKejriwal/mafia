import { useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ArrowLeft, Eye, Settings2 } from 'lucide-react';
import type { ClientGameSnapshot } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { GameEmblem } from '../components/GameEmblems.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { defaultWatchGame, type getElimination, spectatorPhase } from './spectator.js';

gsap.registerPlugin(useGSAP);

const variants = {
  candle: {
    title: 'You were killed',
    emblem: 'candle',
    color: '#c2bab0',
    labelClass: 'text-danger-ink',
  },
  ballot: {
    title: 'You were voted out',
    emblem: 'ballot',
    color: '#ead2a7',
    labelClass: 'text-ochre',
  },
  caught: {
    title: 'The village caught you',
    emblem: 'caught',
    color: '#f2a99c',
    labelClass: 'text-danger-ink',
  },
  masked: {
    title: 'You were voted out',
    emblem: 'ballot',
    color: '#ead2a7',
    labelClass: 'text-ochre',
  },
} as const;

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

  // Distinct, finite GPU-only personal elimination sequence (<=750ms, deduplicated)
  useGSAP(
    () => {
      if (watching || prefersReducedMotion()) return;
      const key = `spec:${snapshot.roomCode}:${elimination.kind}:${elimination.round}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.spec-footer',
        { opacity: 0.45 },
        { opacity: 1, duration: 0.38, ease: 'power2.out' },
        0.16,
      );
      if (elimination.kind === 'caught') {
        const crack = scopeRef.current?.querySelector<SVGGeometryElement>('.mask-crack');
        if (crack) {
          const len = crack.getTotalLength();
          gsap.set(crack, { strokeDasharray: len, strokeDashoffset: len });
        }
        tl.fromTo(
          '.spec-emblem',
          { scale: 0.85, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'back.out(1.8)' },
          0,
        );
        if (crack) {
          tl.to(crack, { strokeDashoffset: 0, duration: 0.18, ease: 'power4.in' }, 0.14);
        }
        tl.to(
          '.mask-left',
          { x: -10, y: -3, rotation: -9, transformOrigin: 'center center', duration: 0.36, ease: 'power3.out' },
          0.22,
        )
          .to(
            '.mask-right',
            { x: 10, y: 3, rotation: 9, transformOrigin: 'center center', duration: 0.36, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.spec-ring',
            { scale: 0.55, opacity: 0.72 },
            { scale: 2.2, opacity: 0, duration: 0.52, ease: 'power2.out' },
            0.22,
          )
          .to('.spec-stage', { x: 3.5, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.22)
          .to('.spec-stage', { x: 0, duration: 0.05 }, 0.4)
          .fromTo(
            '.spec-title',
            { clipPath: 'inset(0 0 100% 0)', y: 6 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.32, ease: 'power3.out' },
            0.28,
          )
          .fromTo(
            '.spec-copy',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
            0.4,
          );
      } else if (elimination.kind === 'candle') {
        tl.fromTo(
          '.spec-emblem',
          { scale: 0.94, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.34, ease: 'power2.out' },
          0,
        )
          .to(
            '.candle-flame',
            { opacity: 0.65, scaleY: 1.15, transformOrigin: 'center bottom', duration: 0.08, ease: 'sine.inOut' },
            0.1,
          )
          .to(
            '.candle-flame',
            { opacity: 0.2, scaleY: 0.35, transformOrigin: 'center bottom', duration: 0.36, ease: 'power2.out' },
            0.18,
          )
          .fromTo(
            '.spec-title',
            { clipPath: 'inset(0 0 100% 0)', y: 6 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.36, ease: 'power3.out' },
            0.22,
          )
          .fromTo(
            '.spec-copy',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
            0.36,
          );
      } else {
        // ballot & masked — strictly identical heavy gavel drop
        tl.fromTo(
          '.spec-emblem',
          { y: -22, scale: 1.12, opacity: 0 },
          { y: 0, scale: 1, opacity: 1, duration: 0.28, ease: 'power4.in' },
          0,
        )
          .to('.spec-stage', { y: 3, duration: 0.05, ease: 'power2.out' }, 0.28)
          .to('.spec-stage', { y: 0, duration: 0.09, ease: 'power2.out' }, 0.33)
          .fromTo(
            '.spec-ring',
            { scale: 0.55, opacity: 0.68 },
            { scale: 2.1, opacity: 0, duration: 0.5, ease: 'power2.out' },
            0.28,
          )
          .fromTo(
            '.spec-title',
            { clipPath: 'inset(0 0 100% 0)', y: 6 },
            { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.32, ease: 'power3.out' },
            0.3,
          )
          .fromTo(
            '.spec-copy',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
            0.42,
          );
      }
    },
    { scope: scopeRef, dependencies: [watching, snapshot.roomCode, elimination.kind, elimination.round] },
  );

  if (watching) {
    return (
      <div className="flex h-full flex-col">
        <div
          className={`flex min-h-[56px] shrink-0 items-center justify-between border-b px-4 ${
            night
              ? 'border-night-border bg-sleep text-night-ink'
              : 'border-hairline bg-canvas text-stone'
          }`}
        >
          <button
            type="button"
            onClick={() => setWatching(false)}
            className="tactile-press inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-panel px-2 text-[13px] font-medium whitespace-nowrap hover:text-bone"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Spectator</span>
          </button>
          {phase === 'Night' && snapshot.me.isHost && (
            <button
              type="button"
              aria-label="Host controls"
              onClick={onOpenHostMenu}
              className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-night-border bg-night-surface text-night-ink hover:text-bone"
            >
              <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    );
  }

  return (
    <div ref={scopeRef} className="flex h-full flex-col bg-canvas">
      <header className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
        <span className="inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.1em] text-stone uppercase">
          <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Spectator
        </span>
        {snapshot.me.isHost ? (
          <button
            type="button"
            aria-label="Host controls"
            onClick={onOpenHostMenu}
            className="tactile-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-stone hover:border-edge hover:text-bone"
          >
            <Settings2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : (
          <div className="h-11 w-11" aria-hidden="true" />
        )}
      </header>

      <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-4 text-center">
        <div className="spec-stage my-auto flex w-full max-w-[320px] flex-col items-center">
          <div className="relative flex w-full items-center justify-center">
            {elimination.kind !== 'candle' && (
              <span
                aria-hidden="true"
                className={`spec-ring pointer-events-none absolute h-20 w-20 rounded-full border opacity-0 ${
                  elimination.kind === 'caught' ? 'border-vermilion' : 'border-ochre'
                }`}
              />
            )}
            <div style={{ color }} className="spec-emblem relative z-10 w-full">
              <GameEmblem kind={emblem} />
            </div>
          </div>

          <p className={`mt-5 text-[12px] font-semibold tracking-[0.1em] uppercase ${variant.labelClass}`}>
            {elimination.kind === 'candle'
              ? `Killed on Night ${elimination.round}`
              : `Voted out on Day ${elimination.round}`}
          </p>

          <h1 className="spec-title mt-3 font-display text-balance text-[clamp(28px,8.5vw,38px)] leading-[1.1] font-semibold text-bone">
            {title}
          </h1>

          <p className="spec-copy mt-4 max-w-[260px] text-[15px] leading-relaxed text-stone">
            {elimination.kind === 'caught'
              ? 'Stay silent — keep your teammates’ roles secret.'
              : 'Stay silent — keep your role secret.'}
          </p>
        </div>
      </div>

      <footer className="spec-footer safe-bottom shrink-0 border-t border-hairline bg-canvas px-4 pt-3">
        <div
          aria-live="polite"
          className="mb-3 flex items-center justify-between gap-3 rounded-panel border border-hairline bg-surface px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="tabular-nums text-[15px] font-semibold text-bone">
              Round {snapshot.roundNumber}
            </span>
            <span className="text-[13px] font-medium text-ochre">{phase}</span>
          </div>
          <span className="font-mono tabular-nums shrink-0 text-[13px] font-medium text-stone">
            {alive}/{snapshot.players.length} alive
          </span>
        </div>

        <Button variant="bone" onClick={() => setWatching(true)}>
          <Eye className="mr-1.5 inline-block h-4 w-4 align-[-2px]" strokeWidth={1.85} aria-hidden="true" />
          Watch game
        </Button>
      </footer>
    </div>
  );
}
