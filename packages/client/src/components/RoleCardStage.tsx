import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { LockKeyhole } from 'lucide-react';
import type { Role } from '@mafia/shared';

gsap.registerPlugin(useGSAP);

interface RoleTheme {
  title: string;
  teamLabel: string;
  solidBg: string;
  border: string;
  innerBorder: string;
  accentHex: string;
  glowBg: string;
  particleColor: string;
  teamText: string;
}

export const ROLE_THEMES: Record<Role, RoleTheme> = {
  KILLER: {
    title: 'KILLER',
    teamLabel: 'MAFIA TEAM',
    solidBg: '#110505',
    border: 'border-[#b33c30]',
    innerBorder: 'border-[#5e1e18]',
    accentHex: '#ef5345',
    glowBg: 'radial-gradient(circle at 64% 38%, rgba(176, 36, 26, 0.48), #110505 70%)',
    particleColor: '#ff7b6b',
    teamText: 'text-danger-ink',
  },
  DOCTOR: {
    title: 'DOCTOR',
    teamLabel: 'CITY TEAM',
    solidBg: '#06120c',
    border: 'border-[#4a9c75]',
    innerBorder: 'border-[#214f3a]',
    accentHex: '#6ee0a7',
    glowBg: 'radial-gradient(circle at 50% 40%, rgba(44, 152, 102, 0.45), #06120c 72%)',
    particleColor: '#8cf0be',
    teamText: 'text-success-ink',
  },
  POLICE: {
    title: 'POLICE',
    teamLabel: 'CITY TEAM',
    solidBg: '#0c0d14',
    border: 'border-[#d4b06a]',
    innerBorder: 'border-[#4c4228]',
    accentHex: '#f1d18a',
    glowBg: 'radial-gradient(circle at 50% 42%, rgba(212, 176, 106, 0.28), #0c0d14 72%)',
    particleColor: '#f4dc9e',
    teamText: 'text-ochre',
  },
  VILLAGER: {
    title: 'VILLAGER',
    teamLabel: 'CITY TEAM',
    solidBg: '#110f0c',
    border: 'border-[#b3a48b]',
    innerBorder: 'border-[#474035]',
    accentHex: '#ead2a7',
    glowBg: 'radial-gradient(circle at 50% 36%, rgba(234, 210, 167, 0.28), #110f0c 72%)',
    particleColor: '#f0dfbe',
    teamText: 'text-[#e6dcc8]',
  },
};

const GUN_SPARKS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i / 16) * Math.PI * 2;
  const dist = i % 3 === 0 ? 58 : i % 2 === 0 ? 40 : 28;
  return {
    dx: Math.round(Math.cos(angle) * dist),
    dy: Math.round(Math.sin(angle) * dist),
    size: i % 3 === 0 ? 4 : 3,
  };
});

const DOC_PLUSES = [
  { x: 18, y: 74, s: 12 },
  { x: 78, y: 70, s: 10 },
  { x: 30, y: 86, s: 8 },
  { x: 66, y: 84, s: 11 },
  { x: 14, y: 42, s: 8 },
  { x: 84, y: 38, s: 9 },
];

const MOTES = [
  { x: 20, y: 30, size: 3 },
  { x: 80, y: 26, size: 3 },
  { x: 16, y: 66, size: 3 },
  { x: 84, y: 60, size: 4 },
  { x: 34, y: 78, size: 3 },
  { x: 70, y: 76, size: 3 },
];

export interface RoleCardStageProps {
  role: Role;
  holding: boolean;
  charging?: boolean;
  tapHint?: boolean;
  minimal?: boolean;
  summary?: string;
  footerSlot?: ReactNode;
  extraSlot?: ReactNode;
  compact?: boolean;
  ariaLabel?: string;
  onHoldStart: (e: PointerEvent<HTMLDivElement>) => void;
  onHoldEnd: () => void;
  onHoldCancel: () => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onKeyUp?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function CornerFiligree({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 28"
      className={`pointer-events-none absolute h-6 w-6 text-ochre/45 ${className}`}
      fill="none"
    >
      <path d="M2 26V6a4 4 0 0 1 4-4h20" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 22V10a4 4 0 0 1 4-4h12" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
    </svg>
  );
}

function RoleHeroEmblem({ role, compact = false }: { role: Role; compact?: boolean }) {
  const svgClass = compact
    ? 'h-[clamp(56px,10svh,74px)] w-auto max-w-full overflow-visible'
    : 'h-[clamp(76px,14svh,100px)] w-auto max-w-full overflow-visible';

  if (role === 'KILLER') {
    // Noir silenced pistol shooting a tracer round into a crimson crosshair
    return (
      <svg aria-hidden="true" viewBox="0 0 240 110" className={svgClass}>
        {/* Impact crosshair on the right */}
        <g className="gun-target" transform="translate(186 50)">
          <circle r="24" fill="none" stroke="#b33c30" strokeWidth="1.8" opacity="0.85" />
          <circle r="13" fill="none" stroke="#ef6052" strokeWidth="1.5" />
          <path d="M-32 0h16M16 0h16M0-32v16M0 16v16" stroke="#ef6052" strokeWidth="1.8" strokeLinecap="round" />
          <circle r="3" fill="#ff9f94" />
        </g>

        {/* Impact rings */}
        <circle className="gun-impact-ring" cx="186" cy="50" r="12" fill="none" stroke="#ff7b6b" strokeWidth="2.5" opacity="0" />
        <circle className="gun-impact-ring" cx="186" cy="50" r="12" fill="none" stroke="#ead2a7" strokeWidth="1.8" opacity="0" />

        {/* Radial impact sparks */}
        <g transform="translate(186 50)">
          {GUN_SPARKS.map((sp, i) => (
            <circle
              key={i}
              className="gun-spark"
              cx="0"
              cy="0"
              r={sp.size / 2}
              fill={i % 3 === 0 ? '#ffe09e' : '#ff6f61'}
              opacity="0"
            />
          ))}
        </g>

        {/* Bullet tracer streak */}
        <line
          className="gun-tracer"
          x1="98"
          y1="48"
          x2="186"
          y2="48"
          stroke="url(#bullet-grad)"
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0"
        />
        <defs>
          <linearGradient id="bullet-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ff6f61" stopOpacity="0" />
            <stop offset="55%" stopColor="#ffc570" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
          </linearGradient>
        </defs>

        {/* Multi-spike muzzle flash */}
        <g className="gun-flash" transform="translate(96 48)" opacity="0">
          <polygon
            points="0,-4 10,-18 10,-5 28,-8 14,1 32,4 14,7 22,19 8,8 2,20 -2,6 -10,0"
            fill="#ffe2a8"
          />
          <polygon points="0,-2 14,-7 10,0 16,6 0,3" fill="#ffffff" />
        </g>

        {/* Ejected brass shell casing */}
        <rect
          className="gun-shell"
          x="50"
          y="42"
          width="8"
          height="3.5"
          rx="1"
          fill="#ead2a7"
          opacity="0"
        />

        {/* Stylized silenced noir pistol */}
        <g className="gun-pistol" transform="translate(22 36)">
          {/* Grip */}
          <path d="M12 24 L26 24 L20 50 L6 48 Z" fill="#2c2424" stroke="#d89d95" strokeWidth="1.4" strokeLinejoin="round" />
          {/* Trigger guard */}
          <path d="M26 24 Q36 24 34 34 L24 34" fill="none" stroke="#c88a82" strokeWidth="1.4" />
          {/* Slide & frame */}
          <rect x="6" y="7" width="46" height="16" rx="2" fill="#3a2c2b" stroke="#f0a89d" strokeWidth="1.5" />
          {/* Suppressor barrel */}
          <rect x="52" y="9" width="22" height="10" rx="2" fill="#231c1c" stroke="#f0a89d" strokeWidth="1.4" />
          <line x1="58" y1="9" x2="58" y2="19" stroke="#9e5047" strokeWidth="1" />
          <line x1="65" y1="9" x2="65" y2="19" stroke="#9e5047" strokeWidth="1" />
          {/* Rear sight */}
          <rect x="10" y="3" width="6" height="4" rx="1" fill="#f0a89d" />
          <rect x="44" y="4" width="4" height="3" rx="0.5" fill="#f0a89d" />
        </g>
      </svg>
    );
  }

  if (role === 'DOCTOR') {
    // Glowing emerald medical shield with cross + live ECG pulse
    return (
      <svg aria-hidden="true" viewBox="0 0 220 110" className={svgClass}>
        <defs>
          <radialGradient id="doc-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#6ee0a7" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#6ee0a7" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle className="doc-halo" cx="110" cy="54" r="52" fill="url(#doc-halo)" opacity="0" />
        <circle className="doc-ring" cx="110" cy="54" r="34" fill="none" stroke="#6ee0a7" strokeWidth="2" opacity="0" />
        <circle className="doc-ring" cx="110" cy="54" r="34" fill="none" stroke="#a6f5cd" strokeWidth="1.4" opacity="0" />

        {/* Shield silhouette */}
        <g className="doc-shield">
          <path
            d="M110 12 L146 25 V54 C146 76 130 90 110 98 C90 90 74 76 74 54 V25 Z"
            fill="#0d261a"
            stroke="#6ee0a7"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M110 20 L138 30 V53 C138 71 125 83 110 90 C95 83 82 71 82 53 V30 Z"
            fill="none"
            stroke="#8cf0be"
            strokeWidth="1"
            opacity="0.45"
          />
          {/* Medical Cross */}
          <path
            className="doc-cross"
            d="M104 36 H116 V48 H128 V60 H116 V72 H104 V60 H92 V48 H104 Z"
            fill="#7feab3"
          />
        </g>

        {/* Live ECG pulse waveform */}
        <path
          className="doctor-ecg"
          d="M0 56 H48 L60 36 L72 78 L84 42 L94 60 H126 L138 38 L150 72 L162 48 L172 56 H220"
          fill="none"
          stroke="#9ef7c8"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset="100"
        />
      </svg>
    );
  }

  if (role === 'POLICE') {
    // Embossed golden 6-point star badge + rotating radar ring
    return (
      <svg aria-hidden="true" viewBox="0 0 220 110" className={svgClass}>
        <g className="pol-radar" transform="translate(110 54)">
          <circle r="46" fill="none" stroke="#f1d18a" strokeWidth="1" strokeDasharray="6 6" opacity="0.55" />
          <path d="M-52 0 H-40 M40 0 H52 M0-52 V-40 M0 40 V52" stroke="#f1d18a" strokeWidth="1.8" strokeLinecap="round" />
        </g>
        <circle className="pol-ring-pop" cx="110" cy="54" r="28" fill="none" stroke="#f1d18a" strokeWidth="2.2" opacity="0" />
        <g className="pol-star-badge" transform="translate(110 54)">
          {/* 6-point sheriff / police star */}
          <polygon
            points="0,-34 9,-12 31,-17 16,0 31,17 9,12 0,34 -9,12 -31,17 -16,0 -31,-17 -9,-12"
            fill="#241c0d"
            stroke="#f1d18a"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle r="13" fill="#3a2d13" stroke="#f7dfa4" strokeWidth="1.4" />
          <polygon
            points="0,-8 2.4,-2.4 8.2,-2.4 3.5,1.2 5.2,6.8 0,3.4 -5.2,6.8 -3.5,1.2 -8.2,-2.4 -2.4,-2.4"
            fill="#f7dfa4"
          />
          {/* Corner ball tips */}
          {[0, 60, 120, 180, 240, 300].map((deg) => {
            const rad = ((deg - 90) * Math.PI) / 180;
            return (
              <circle
                key={deg}
                cx={Math.cos(rad) * 35}
                cy={Math.sin(rad) * 35}
                r="3"
                fill="#f7dfa4"
              />
            );
          })}
        </g>
      </svg>
    );
  }

  // VILLAGER: warm swaying street lantern
  return (
    <svg aria-hidden="true" viewBox="0 0 180 110" className={svgClass}>
      <defs>
        <radialGradient id="vil-glow" cx="50%" cy="55%" r="50%">
          <stop offset="0%" stopColor="#f5dfa8" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#f5dfa8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="vil-halo" cx="90" cy="58" r="52" fill="url(#vil-glow)" opacity="0" />
      <g className="vil-lantern" transform="translate(90 8)">
        <line x1="0" y1="0" x2="0" y2="16" stroke="#ead2a7" strokeWidth="2" />
        <path d="M-16 24 L0 12 L16 24 Z" fill="#2c261d" stroke="#ead2a7" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M-13 24 H13 L10 66 H-10 Z" fill="#3a2f1d" stroke="#ead2a7" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M0 32 Q7 44 0 56 Q-7 44 0 32 Z" fill="#ffe5a3" />
        <rect x="-14" y="66" width="28" height="6" rx="2" fill="#2c261d" stroke="#ead2a7" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

export function RoleCardStage({
  role,
  holding,
  charging = false,
  tapHint = false,
  minimal = false,
  summary,
  footerSlot,
  extraSlot,
  compact = false,
  ariaLabel = 'Press and hold to reveal your secret role',
  onHoldStart,
  onHoldEnd,
  onHoldCancel,
  onKeyDown,
  onKeyUp,
}: RoleCardStageProps) {
  const theme = ROLE_THEMES[role];
  const cardRef = useRef<HTMLDivElement>(null);
  const rotXTo = useRef<gsap.QuickToFunc | null>(null);
  const rotYTo = useRef<gsap.QuickToFunc | null>(null);
  const scaleTo = useRef<gsap.QuickToFunc | null>(null);
  const revealTlRef = useRef<gsap.core.Timeline | null>(null);

  useGSAP(
    () => {
      const card = cardRef.current;
      if (!card || prefersReducedMotion()) return;
      rotXTo.current = gsap.quickTo(card, 'rotationX', { duration: 0.28, ease: 'power3.out' });
      rotYTo.current = gsap.quickTo(card, 'rotationY', { duration: 0.28, ease: 'power3.out' });
      scaleTo.current = gsap.quickTo(card, 'scale', { duration: 0.24, ease: 'power3.out' });
    },
    { scope: cardRef },
  );

  // Charge ring during the 250ms hold threshold
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      if (charging) {
        gsap.fromTo(
          '.charge-ring',
          { strokeDashoffset: 100, opacity: 0.9 },
          { strokeDashoffset: 0, opacity: 1, duration: 0.26, ease: 'power2.out' },
        );
      } else {
        gsap.killTweensOf('.charge-ring');
        gsap.set('.charge-ring', { strokeDashoffset: 100, opacity: 0 });
      }
    },
    { scope: cardRef, dependencies: [charging] },
  );

  // Bespoke role animations; instant synchronous kill on release
  useGSAP(
    () => {
      revealTlRef.current?.kill();
      revealTlRef.current = null;
      if (!holding) {
        gsap.set(
          [
            '.foil-sweep',
            '.reveal-pop',
            '.role-mote',
            '.gun-pistol',
            '.gun-flash',
            '.gun-tracer',
            '.gun-shell',
            '.gun-target',
            '.gun-impact-ring',
            '.gun-spark',
            '.killer-hit-flash',
            '.doc-shield',
            '.doc-halo',
            '.doc-ring',
            '.doctor-ecg',
            '.doc-plus',
            '.pol-star-badge',
            '.pol-radar',
            '.pol-ring-pop',
            '.siren-red',
            '.siren-blue',
            '.vil-lantern',
            '.vil-halo',
          ],
          { clearProps: 'transform,opacity,strokeDashoffset' },
        );
        return;
      }
      if (prefersReducedMotion()) return;

      const tl = gsap.timeline();
      revealTlRef.current = tl;

      tl.fromTo(
        '.foil-sweep',
        { xPercent: -135, opacity: 0 },
        { xPercent: 145, opacity: 0.85, duration: 0.65, ease: 'power2.out' },
        0,
      );

      if (role === 'KILLER') {
        // Silenced gunshot sequence: aim -> fire -> flash + tracer + shell -> target burst + recoil shake
        tl.fromTo('.gun-pistol', { x: -24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.2, ease: 'power3.out' }, 0)
          .fromTo('.gun-target', { scale: 1.5, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.22, ease: 'power3.out' }, 0.04)
          // Fire!
          .fromTo('.gun-flash', { scale: 0, opacity: 1, transformOrigin: '0% 50%' }, { scale: 1.35, opacity: 1, duration: 0.07, ease: 'power4.out' }, 0.22)
          .to('.gun-flash', { scale: 0.3, opacity: 0, duration: 0.1, ease: 'power2.in' }, 0.29)
          .to('.gun-pistol', { x: -12, rotation: -18, transformOrigin: '18% 60%', duration: 0.08, ease: 'power4.out' }, 0.22)
          .to('.gun-pistol', { x: 0, rotation: 0, duration: 0.28, ease: 'back.out(2)' }, 0.31)
          // Spinning brass shell casing
          .fromTo('.gun-shell', { x: 0, y: 0, rotation: 0, opacity: 1 }, { x: -28, y: -26, rotation: -360, opacity: 0, duration: 0.55, ease: 'power2.out' }, 0.24)
          // Bullet tracer streaking to target
          .fromTo('.gun-tracer', { scaleX: 0, opacity: 1, transformOrigin: '0% 50%' }, { scaleX: 1, opacity: 1, duration: 0.09, ease: 'none' }, 0.24)
          .to('.gun-tracer', { opacity: 0, duration: 0.14 }, 0.33)
          // Hit! Crimson flash + impact rings + sparks + card shake
          .fromTo('.killer-hit-flash', { opacity: 0.55 }, { opacity: 0, duration: 0.34, ease: 'power2.out' }, 0.31)
          .fromTo('.gun-impact-ring', { scale: 0.3, opacity: 0.95, transformOrigin: 'center center' }, { scale: 2.5, opacity: 0, duration: 0.65, stagger: 0.1, ease: 'power2.out' }, 0.31)
          .fromTo(
            '.gun-spark',
            { x: 0, y: 0, opacity: 1, scale: 0.8 },
            {
              x: (i: number) => GUN_SPARKS[i]?.dx ?? 20,
              y: (i: number) => GUN_SPARKS[i]?.dy ?? 20,
              opacity: 0,
              scale: 0.2,
              duration: 0.62,
              ease: 'power3.out',
            },
            0.31,
          )
          .fromTo('.gun-target', { scale: 1.25 }, { scale: 0.95, opacity: 0.85, duration: 0.28, ease: 'power3.out' }, 0.31)
          .to('.reveal-face', { x: 5, duration: 0.04, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.31)
          .to('.reveal-face', { x: 0, duration: 0.05 }, 0.56)
          .fromTo('.reveal-role-title', { scale: 1.65, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(2.2)' }, 0.32);
      } else if (role === 'DOCTOR') {
        tl.fromTo('.doc-shield', { scale: 0.5, opacity: 0, transformOrigin: 'center center' }, { scale: 1, opacity: 1, duration: 0.45, ease: 'back.out(1.8)' }, 0.04)
          .fromTo('.doc-halo', { scale: 0.6, opacity: 0, transformOrigin: 'center center' }, { scale: 1.15, opacity: 1, duration: 0.6, ease: 'power2.out' }, 0.08)
          .fromTo('.doc-ring', { scale: 0.6, opacity: 0.85, transformOrigin: 'center center' }, { scale: 1.85, opacity: 0, duration: 1.1, stagger: 0.22, ease: 'power2.out', repeat: -1 }, 0.22)
          .fromTo('.doctor-ecg', { strokeDashoffset: 100, opacity: 1 }, { strokeDashoffset: 0, opacity: 0.9, duration: 1.05, ease: 'power2.out' }, 0.14)
          .fromTo(
            '.doc-plus',
            { y: 12, scale: 0, opacity: 0 },
            { y: -42, scale: 1, opacity: 0.8, duration: 1.3, stagger: { amount: 0.55, from: 'random' }, ease: 'power1.out' },
            0.15,
          )
          .fromTo('.reveal-role-title', { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.36, ease: 'back.out(1.6)' }, 0.16);
      } else if (role === 'POLICE') {
        // Red & blue cruiser siren light-bar sweep + golden star badge lock
        tl.fromTo('.pol-star-badge', { scale: 0.45, rotation: -30, opacity: 0, transformOrigin: 'center center' }, { scale: 1, rotation: 0, opacity: 1, duration: 0.5, ease: 'back.out(2)' }, 0.06)
          .fromTo('.pol-ring-pop', { scale: 0.5, opacity: 0.9, transformOrigin: 'center center' }, { scale: 2.1, opacity: 0, duration: 0.75, ease: 'power2.out' }, 0.18)
          .to('.pol-radar', { rotation: 360, transformOrigin: 'center center', duration: 9, ease: 'none', repeat: -1 }, 0)
          .fromTo('.siren-red', { opacity: 0 }, { opacity: 0.48, duration: 0.28, yoyo: true, repeat: -1, ease: 'sine.inOut' }, 0)
          .fromTo('.siren-blue', { opacity: 0.48 }, { opacity: 0, duration: 0.28, yoyo: true, repeat: -1, ease: 'sine.inOut' }, 0)
          .fromTo('.reveal-role-title', { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.36, ease: 'back.out(1.6)' }, 0.18);
      } else {
        tl.fromTo('.vil-halo', { scale: 0.7, opacity: 0, transformOrigin: 'center center' }, { scale: 1.1, opacity: 1, duration: 0.65, ease: 'power2.out' }, 0.05)
          .fromTo('.vil-lantern', { rotation: -10, opacity: 0, transformOrigin: 'top center' }, { rotation: 0, opacity: 1, duration: 0.55, ease: 'back.out(1.5)' }, 0.04)
          .to('.vil-lantern', { rotation: 5, duration: 1.4, yoyo: true, repeat: -1, ease: 'sine.inOut' }, 0.6)
          .fromTo('.reveal-role-title', { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.38, ease: 'power3.out' }, 0.14);
      }

      tl.fromTo('.reveal-pop', { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.32, stagger: 0.05, ease: 'power3.out' }, 0.2)
        .fromTo(
          '.role-mote',
          { scale: 0, y: 10, opacity: 0 },
          { scale: 1, y: -32, opacity: 0.75, duration: 1.2, stagger: { amount: 0.4, from: 'random' }, ease: 'power1.out' },
          0.14,
        );
    },
    { scope: cardRef, dependencies: [holding, role] },
  );

  useEffect(() => {
    return () => {
      revealTlRef.current?.kill();
    };
  }, []);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const card = cardRef.current;
    if (!card || prefersReducedMotion()) return;
    const rect = card.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    rotYTo.current?.((px - 0.5) * 16);
    rotXTo.current?.((0.5 - py) * 16);
    card.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
    card.style.setProperty('--glare-o', '1');
  };

  const resetTilt = () => {
    const card = cardRef.current;
    if (!card) return;
    rotXTo.current?.(0);
    rotYTo.current?.(0);
    scaleTo.current?.(1);
    card.style.setProperty('--glare-o', '0');
  };

  return (
    <div className="card-stage flex w-full justify-center">
      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerMove={handlePointerMove}
        onPointerDown={(e) => {
          if (!prefersReducedMotion()) {
            scaleTo.current?.(0.975);
          }
          handlePointerMove(e);
          onHoldStart(e);
        }}
        onPointerUp={() => {
          resetTilt();
          onHoldEnd();
        }}
        onPointerCancel={() => {
          resetTilt();
          onHoldCancel();
        }}
        onPointerLeave={() => {
          resetTilt();
          onHoldCancel();
        }}
        onBlur={() => {
          resetTilt();
          onHoldCancel();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        className={`card-3d relative grid w-full cursor-pointer touch-none overflow-hidden rounded-[14px] border border-[#524837] bg-[#141210] p-2.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85),0_0_0_1px_rgba(234,210,167,0.08)] select-none ${
          compact ? 'max-w-[324px]' : 'max-w-[300px]'
        } ${tapHint ? 'animate-shake-x' : ''}`}
      >
        {/* Covered Secret Back — shares grid cell with face-up card so zero height mismatch or clipping */}
        <div
          aria-hidden={holding}
          className={`ornate-frame-bg col-start-1 row-start-1 relative flex w-full flex-col items-center justify-center overflow-hidden rounded-[10px] border border-[#3f382d] px-5 text-center ${
            compact ? 'min-h-[264px]' : 'min-h-[clamp(270px,42svh,372px)]'
          } ${holding ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        >
          <CornerFiligree className="top-2 left-2" />
          <CornerFiligree className="top-2 right-2 rotate-90" />
          <CornerFiligree className="bottom-2 left-2 -rotate-90" />
          <CornerFiligree className="right-2 bottom-2 rotate-180" />

          <div className="relative flex h-24 w-24 items-center justify-center">
            <span
              aria-hidden="true"
              className="animate-seal-breathe absolute inset-0 rounded-full border border-ochre/35"
            />
            <span
              aria-hidden="true"
              className="absolute inset-2 rounded-full border border-ochre/20 bg-ochre/[0.06]"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            >
              <circle
                cx="50"
                cy="50"
                r="46"
                fill="none"
                stroke="#ead2a7"
                strokeWidth="2.5"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset="100"
                className="charge-ring opacity-0"
              />
            </svg>
            <LockKeyhole className="relative size-8 text-ochre" strokeWidth={1.35} aria-hidden="true" />
          </div>

          <p className="mt-5 font-display text-[22px] leading-none text-bone">
            Hold to reveal
          </p>
          <p className="mt-2 text-[11px] font-semibold tracking-[0.14em] text-ochre/70 uppercase">
            Release to snap shut
          </p>
        </div>

        {/* Face-Up Secret Role — 100% opaque solid base + instant 0ms snap-mask close */}
        <div
          aria-hidden={!holding}
          style={{ backgroundColor: theme.solidBg, backgroundImage: theme.glowBg }}
          className={`reveal-face col-start-1 row-start-1 relative flex flex-col overflow-hidden rounded-[10px] border-2 text-bone ${
            compact ? 'gap-2 p-3.5' : 'gap-2 p-4'
          } ${minimal ? 'items-center justify-center' : 'justify-between'} ${theme.border} ${
            holding ? 'reveal-curtain-open' : 'reveal-curtain-closed'
          }`}
        >
          {/* Inner double border */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-1.5 rounded-[7px] border ${theme.innerBorder}`}
          />

          {/* Role-specific ambient overlays */}
          {role === 'KILLER' && (
            <div
              aria-hidden="true"
              className="killer-hit-flash pointer-events-none absolute inset-0 z-10 bg-[#b82d22]"
              style={{ opacity: 0 }}
            />
          )}

          {role === 'POLICE' && (
            <>
              <div
                aria-hidden="true"
                className="siren-red pointer-events-none absolute -top-6 -left-8 z-10 h-44 w-44 rounded-full"
                style={{
                  opacity: 0,
                  background: 'radial-gradient(circle, rgba(220, 58, 48, 0.7), transparent 68%)',
                }}
              />
              <div
                aria-hidden="true"
                className="siren-blue pointer-events-none absolute -top-6 -right-8 z-10 h-44 w-44 rounded-full"
                style={{
                  opacity: 0,
                  background: 'radial-gradient(circle, rgba(64, 132, 240, 0.7), transparent 68%)',
                }}
              />
            </>
          )}

          {role === 'DOCTOR' && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              {DOC_PLUSES.map((p, i) => (
                <span
                  key={i}
                  className="doc-plus absolute font-mono font-bold text-[#74e8ad]"
                  style={{
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    fontSize: `${p.s}px`,
                    opacity: 0,
                    textShadow: '0 0 8px rgba(116,232,173,0.75)',
                  }}
                >
                  +
                </span>
              ))}
            </div>
          )}

          {/* Subtle floating motes */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {MOTES.map((pt, idx) => (
              <span
                key={idx}
                className="role-mote absolute rounded-full"
                style={{
                  left: `${pt.x}%`,
                  top: `${pt.y}%`,
                  width: `${pt.size}px`,
                  height: `${pt.size}px`,
                  backgroundColor: theme.particleColor,
                  boxShadow: `0 0 8px ${theme.accentHex}`,
                  opacity: 0,
                }}
              />
            ))}
          </div>

          {/* Metallic foil sweep */}
          <div aria-hidden="true" className="foil-sweep absolute inset-0 z-20" />

          {!minimal && (
            <div className="reveal-pop relative z-20 text-center">
              <span className={`text-[10px] font-bold tracking-[0.2em] ${theme.teamText}`}>
                {theme.teamLabel}
              </span>
            </div>
          )}

          <div className="relative z-20 flex w-full max-w-full flex-col items-center text-center">
            <div className={minimal ? 'mb-2.5 w-full flex justify-center' : 'mb-1 w-full flex justify-center'}>
              <RoleHeroEmblem role={role} compact={compact} />
            </div>

            <h2
              className={`reveal-role-title font-display max-w-full leading-none font-bold tracking-[0.04em] ${
                role === 'KILLER'
                  ? 'text-[#ffd0c9]'
                  : role === 'DOCTOR'
                    ? 'text-[#c9f7df]'
                    : role === 'POLICE'
                      ? 'text-[#fae3ad]'
                      : 'text-bone'
              } ${compact ? 'text-[clamp(24px,7.2vw,30px)]' : minimal ? 'text-[clamp(28px,8.5vw,38px)]' : 'text-[clamp(26px,7.8vw,34px)]'}`}
              style={{ textShadow: `0 0 28px ${theme.accentHex}70` }}
            >
              {theme.title}
            </h2>

            {!minimal && summary && (
              <p className="reveal-pop mx-auto mt-2 max-w-[225px] text-[12px] leading-snug text-[#ded6c6]">
                {summary}
              </p>
            )}
            {extraSlot && <div className="reveal-pop mt-2.5 w-full">{extraSlot}</div>}
          </div>

          {!minimal && (
            <div className="reveal-pop relative z-20 border-t border-white/10 pt-2 text-center">
              {footerSlot ?? (
                <span className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">
                  Release to hide
                </span>
              )}
            </div>
          )}

          {minimal && footerSlot && (
            <div className="reveal-pop relative z-20 mt-3 w-full text-center">
              {footerSlot}
            </div>
          )}
        </div>

        {/* Dynamic pointer-tracked specular glare */}
        <div aria-hidden="true" className="card-glare absolute inset-0 z-30 rounded-[14px]" />
      </div>
    </div>
  );
}
