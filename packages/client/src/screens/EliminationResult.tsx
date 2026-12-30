import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import type { GameMode, PublicHistoryEntry } from '@mafia/shared';

gsap.registerPlugin(useGSAP);

const outcomes = {
  caught: { title: 'Killer caught', detail: 'was voted out — they were a Killer.', color: '#ef8d82' },
  notKiller: { title: 'Not a Killer', detail: 'was voted out.', color: '#dbad57' },
  vote: { title: 'Voted out', detail: 'was voted out.', color: '#dbad57' },
  night: { title: 'Killed at night', detail: 'was killed last night.', color: '#a1b9da' },
};

// Precomputed radial shards for GPU burst (zero layout thrash)
const CELEBRATION_SHARDS = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2 + (i % 2 === 0 ? 0.08 : -0.05);
  const dist = i % 3 === 0 ? 118 : i % 3 === 1 ? 88 : 64;
  return {
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist * 0.72),
    rot: (i % 2 === 0 ? 1 : -1) * (120 + (i % 5) * 45),
    w: i % 3 === 0 ? 9 : 6,
    h: i % 2 === 0 ? 4 : 6,
    color: i % 3 === 0 ? '#ead2a7' : i % 3 === 1 ? '#ef6f62' : '#f4efe4',
  };
});

const ASH_SPECKS = Array.from({ length: 16 }, (_, i) => ({
  x: 12 + ((i * 37) % 76),
  y: 18 + ((i * 23) % 62),
  dx: ((i % 2 === 0 ? 1 : -1) * (10 + (i % 4) * 8)),
  dy: 28 + (i % 5) * 14,
  size: i % 3 === 0 ? 4 : 3,
}));

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

export function Emblem({ kind }: { kind: keyof typeof outcomes | 'ballot' | 'candle' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 100" className="mx-auto h-[clamp(80px,15svh,126px)] overflow-visible">
      <path d="M5 50h56m118 0h56" stroke="currentColor" opacity=".4" />
      <path d="m62 50 4-4 4 4-4 4zm108 0 4-4 4 4-4 4z" fill="currentColor" />
      <circle cx="120" cy="50" r="45" fill="currentColor" fillOpacity=".07" stroke="currentColor" strokeOpacity=".36" />
      {kind === 'caught' ? (
        <g>
          <g className="mask-left" fill="currentColor" fillRule="evenodd">
            <path d="M82 34q15-6 37 7l-7 12 6 4-8 11Q83 69 82 34Zm9 9q6 15 19 11-6-10-19-11Z" />
          </g>
          <g className="mask-right" fill="currentColor" fillRule="evenodd">
            <path d="M158 34q-15-6-33 7l-7 10 6 5-6 13 12-1q27 1 28-34Zm-9 9q-6 15-19 11 6-10 19-11Z" />
          </g>
          <path className="mask-crack" d="m134 18-10 16 4 8-8 16 6 8-9 16" fill="none" stroke="#ead2a7" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      ) : kind === 'candle' ? (
        <g fill="currentColor">
          <path d="M105 43q7-6 16-2t14-1v37h-30Z" />
          <path d="M97 80h46m-23-40v-6" stroke="currentColor" strokeWidth="2" />
          <path d="M119 30c-15-10 19-11 4-20m2 21q8-3 6-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M108 47q5-3 5 4v8q4 6 5-1v-8q3-6 7 0" fill="none" stroke="#111110" strokeWidth="1.5" />
        </g>
      ) : kind === 'ballot' ? (
        <g fill="currentColor" fillRule="evenodd">
          <path d="M89 26l31-6-9 19 5 8-13 11 6 17-13 2Zm7 6 13-3-1 4-11 2Zm2 9 9-2-1 4-8 1Z" />
          <path d="M128 23l23 5-10 50-26-5-5-13 14-12-6-10Zm-5 33 5 8 13-13-3-3-9 9-3-4Z" />
          <path d="m85 52-7 3m10 5-5 6m69-24 7-4m-7 11 9 1" stroke="currentColor" strokeWidth="2" />
        </g>
      ) : kind === 'vote' ? (
        <g className="verdict-box" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M90 58h60v21H90zM90 58l9-11h42l9 11" fill="none" />
          <path className="verdict-slip" d="m101 29 31-10 10 33h-34z" fill="currentColor" />
          <path d="m114 37 7 5 7-13" fill="none" stroke="#111110" strokeWidth="3" />
          <path className="verdict-crack" d="M104 48l12 11-5 10 14 14" fill="none" stroke="#ef8d82" strokeWidth="2" opacity="0" />
        </g>
      ) : (
        <g fill="currentColor">
          <path d="M126 16a23 23 0 1 0 20 32 26 26 0 0 1-20-32Z" />
          <path d="m142 20 1.5 6 5 1-5 1.5-1.5 6-1.5-6-5-1.5 5-1zM94 35l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />
          <path d="M87 70l13-12 10 9 12-15 13 15 8-6 12 10M93 65v10h56v-9" stroke="currentColor" strokeWidth="2" fill="#111110" />
          <path d="M100 67h3v5h-3zm20-4h4v9h-4zm21 5h3v4h-3z" />
          <path className="night-slash" d="M78 24 162 76" stroke="#ef6f62" strokeWidth="2.4" strokeLinecap="round" opacity="0" />
        </g>
      )}
    </svg>
  );
}

// Use only public evidence. A hidden vote must look identical for every role.
export function EliminationResult({ outcome, mode }: { outcome: PublicHistoryEntry; mode: GameMode }) {
  const scopeRef = useRef<HTMLElement>(null);
  const kind =
    outcome.kind === 'NIGHT_OUTCOME'
      ? 'night'
      : mode === 'CLASSIC'
        ? outcome.revealedRole === 'KILLER'
          ? 'caught'
          : 'notKiller'
        : 'vote';
  const emblemKind = kind === 'notKiller' ? 'vote' : kind;
  const { title, detail, color } = outcomes[kind];

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;

      if (kind === 'caught') {
        // EXPLOSIVE VICTORY: shatter mask + golden/crimson shards + twin shockwaves + slam
        const tl = gsap.timeline();
        tl.fromTo(
          '.elim-emblem',
          { scale: 0.72, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(2)' },
          0,
        )
          .fromTo(
            '.mask-crack',
            { scaleY: 0, opacity: 0, transformOrigin: 'center center' },
            { scaleY: 1, opacity: 1, duration: 0.2, ease: 'power4.in' },
            0.18,
          )
          .to('.mask-left', { x: -16, y: -6, rotation: -14, transformOrigin: 'center center', duration: 0.45, ease: 'power3.out' }, 0.28)
          .to('.mask-right', { x: 16, y: 6, rotation: 14, transformOrigin: 'center center', duration: 0.45, ease: 'power3.out' }, 0.28)
          .fromTo(
            '.elim-flash',
            { opacity: 0.55, scale: 0.4 },
            { opacity: 0, scale: 2.2, duration: 0.5, ease: 'power2.out' },
            0.26,
          )
          .fromTo(
            '.elim-ring',
            { scale: 0.3, opacity: 0.9 },
            { scale: 2.6, opacity: 0, duration: 0.85, stagger: 0.12, ease: 'power2.out' },
            0.26,
          )
          .fromTo(
            '.elim-shard',
            { x: 0, y: 0, scale: 0, rotation: 0, opacity: 1 },
            {
              x: (i: number) => CELEBRATION_SHARDS[i]?.dx ?? 0,
              y: (i: number) => CELEBRATION_SHARDS[i]?.dy ?? 0,
              rotation: (i: number) => CELEBRATION_SHARDS[i]?.rot ?? 0,
              scale: 1,
              opacity: 0,
              duration: 1.05,
              stagger: { amount: 0.12, from: 'center' },
              ease: 'power3.out',
            },
            0.27,
          )
          .fromTo(
            '.elim-badge',
            { scale: 1.9, rotation: -6, opacity: 0 },
            { scale: 1, rotation: 0, opacity: 1, duration: 0.36, ease: 'back.out(2.2)' },
            0.32,
          )
          .fromTo(
            '.elim-name',
            { y: 18, scale: 0.92, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: 0.38, ease: 'power3.out' },
            0.4,
          )
          .to(scopeRef.current, { x: 5, duration: 0.045, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.32)
          .to(scopeRef.current, { x: 0, duration: 0.05 }, 0.6);
      } else if (kind === 'notKiller') {
        // DRAMATIC TRAGEDY: heavy verdict drop + micro-shake + fracture + somber ash
        const tl = gsap.timeline();
        tl.fromTo(
          '.verdict-slip',
          { y: -22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.28, ease: 'power3.in' },
          0,
        )
          .fromTo(
            '.verdict-crack',
            { opacity: 0, scale: 0.6, transformOrigin: 'center center' },
            { opacity: 1, scale: 1, duration: 0.18, ease: 'power4.out' },
            0.26,
          )
          .fromTo(
            '.elim-flash',
            { opacity: 0.32, scale: 0.5 },
            { opacity: 0, scale: 1.8, duration: 0.45, ease: 'power2.out' },
            0.26,
          )
          .to(scopeRef.current, { x: 6, duration: 0.05, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.27)
          .to(scopeRef.current, { x: 0, duration: 0.06 }, 0.58)
          .fromTo(
            '.elim-badge',
            { scale: 1.65, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.34, ease: 'power3.out' },
            0.3,
          )
          .fromTo(
            '.elim-name',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.4, ease: 'power2.out' },
            0.38,
          )
          .fromTo(
            '.elim-ash',
            { y: -6, x: 0, opacity: 0 },
            {
              y: (i: number) => ASH_SPECKS[i]?.dy ?? 40,
              x: (i: number) => ASH_SPECKS[i]?.dx ?? 0,
              opacity: 0.55,
              duration: 1.3,
              stagger: { amount: 0.4, from: 'random' },
              ease: 'power1.out',
            },
            0.28,
          );
      } else if (kind === 'night') {
        const tl = gsap.timeline();
        tl.fromTo(
          '.elim-emblem',
          { scale: 0.88, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.35, ease: 'power2.out' },
          0,
        )
          .fromTo(
            '.night-slash',
            { opacity: 0, scale: 0.2, transformOrigin: 'center center' },
            { opacity: 0.9, scale: 1, duration: 0.24, ease: 'power4.inOut' },
            0.24,
          )
          .fromTo(
            '.elim-badge',
            { y: -6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, ease: 'power2.out' },
            0.3,
          )
          .fromTo(
            '.elim-name',
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.4, ease: 'power3.out' },
            0.36,
          )
          .fromTo(
            '.elim-ash',
            { y: 0, opacity: 0 },
            {
              y: -36,
              opacity: 0.5,
              duration: 1.2,
              stagger: { amount: 0.3, from: 'random' },
              ease: 'power1.out',
            },
            0.3,
          );
      } else {
        // Masked mode: mysterious veil reveal
        const tl = gsap.timeline();
        tl.fromTo(
          '.elim-emblem',
          { scale: 0.78, rotation: -6, opacity: 0 },
          { scale: 1, rotation: 0, opacity: 1, duration: 0.5, ease: 'power3.out' },
          0,
        )
          .fromTo(
            '.elim-badge',
            { opacity: 0, y: 6 },
            { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' },
            0.2,
          )
          .fromTo(
            '.elim-name',
            { opacity: 0, y: 12 },
            { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out' },
            0.28,
          );
      }
    },
    { scope: scopeRef, dependencies: [kind, outcome.eliminatedPlayerId, outcome.number] },
  );

  return (
    <section
      ref={scopeRef}
      role="status"
      className="relative overflow-hidden py-2 text-center"
      style={{ color }}
    >
      {/* Radial burst & flash layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-10 flex items-center justify-center"
      >
        <span
          className="elim-flash h-28 w-28 rounded-full"
          style={{
            opacity: 0,
            background:
              kind === 'caught'
                ? 'radial-gradient(circle, rgba(234,210,167,0.75), rgba(239,111,98,0.25) 55%, transparent 72%)'
                : 'radial-gradient(circle, rgba(219,173,87,0.45), transparent 70%)',
          }}
        />
        {kind === 'caught' && (
          <>
            <span
              className="elim-ring absolute h-20 w-20 rounded-full border-2 border-ochre"
              style={{ opacity: 0 }}
            />
            <span
              className="elim-ring absolute h-20 w-20 rounded-full border border-[#ef6f62]"
              style={{ opacity: 0 }}
            />
            {CELEBRATION_SHARDS.map((shard, idx) => (
              <span
                key={idx}
                className="elim-shard absolute rounded-[1px]"
                style={{
                  width: `${shard.w}px`,
                  height: `${shard.h}px`,
                  backgroundColor: shard.color,
                  boxShadow: `0 0 8px ${shard.color}`,
                  opacity: 0,
                }}
              />
            ))}
          </>
        )}
      </div>

      {/* Somber ash specks for Classic miss / Night kill */}
      {(kind === 'notKiller' || kind === 'night') && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {ASH_SPECKS.map((pt, idx) => (
            <span
              key={idx}
              className="elim-ash absolute rounded-full"
              style={{
                left: `${pt.x}%`,
                top: `${pt.y}%`,
                width: `${pt.size}px`,
                height: `${pt.size}px`,
                backgroundColor: kind === 'night' ? '#ef6f62' : '#c1b9aa',
                opacity: 0,
              }}
            />
          ))}
        </div>
      )}

      <div className="elim-emblem relative z-10">
        <Emblem kind={emblemKind} />
      </div>

      <p
        className={`elim-badge relative z-10 mx-auto mt-3 inline-flex items-center rounded-full px-3.5 py-1 text-[11px] font-bold tracking-[0.14em] uppercase ${
          kind === 'caught'
            ? 'border border-[#9e3f35] bg-[#2c120f] text-[#f3a095] shadow-[0_0_24px_-6px_rgba(239,111,98,0.65)]'
            : kind === 'notKiller'
              ? 'border border-[#8c703b] bg-[#211a0e] text-[#ecc97c]'
              : 'border border-edge bg-surface text-current'
        }`}
      >
        {title}
      </p>

      <h1
        className={`elim-name relative z-10 mt-3 font-display text-[clamp(30px,10.5vw,56px)] leading-none [overflow-wrap:anywhere] ${
          kind === 'caught' ? 'name-shimmer' : 'text-bone'
        }`}
      >
        {outcome.eliminatedPlayerName}
        <span className="mt-1.5 block text-[clamp(18px,5.5vw,24px)] leading-tight text-[#d8d2c8]">{detail}</span>
      </h1>

      {kind !== 'caught' && (
        <p className="relative z-10 mt-3 text-[13px] text-stone">
          {kind === 'notKiller'
            ? 'The city missed. City role stays hidden until game over.'
            : kind === 'vote'
              ? 'Roles stay hidden until game over.'
              : 'Exact role stays hidden.'}
        </p>
      )}
    </section>
  );
}
