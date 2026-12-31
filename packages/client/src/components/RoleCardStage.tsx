import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { LockKeyhole } from 'lucide-react';
import type { Role } from '@mafia/shared';
import { formatRoleRevealAnnouncement } from './a11y.js';
import { prefersReducedMotion } from './motion.js';

gsap.registerPlugin(useGSAP);

interface RoleTheme {
  title: string;
  teamLabel: string;
  solidBg: string;
  border: string;
  innerBorder: string;
  titleColor: string;
  teamText: string;
  shadowClass: string;
  emblemColor: string;
}

export const ROLE_THEMES: Record<Role, RoleTheme> = {
  KILLER: {
    title: 'KILLER',
    teamLabel: 'Mafia team',
    solidBg: '#1d0d0b',
    border: 'border-vermilion',
    innerBorder: 'border-danger-border',
    titleColor: 'text-danger-ink',
    teamText: 'text-danger-ink',
    shadowClass: 'shadow-card-killer',
    emblemColor: 'text-danger-ink',
  },
  DOCTOR: {
    title: 'DOCTOR',
    teamLabel: 'City team',
    solidBg: '#0c1913',
    border: 'border-sage',
    innerBorder: 'border-success-border',
    titleColor: 'text-success-ink',
    teamText: 'text-success-ink',
    shadowClass: 'shadow-card-doctor',
    emblemColor: 'text-success-ink',
  },
  POLICE: {
    title: 'POLICE',
    teamLabel: 'City team',
    solidBg: '#1a150d',
    border: 'border-ochre-border',
    innerBorder: 'border-[#4a3e27]',
    titleColor: 'text-ochre',
    teamText: 'text-ochre',
    shadowClass: 'shadow-card-police',
    emblemColor: 'text-ochre',
  },
  VILLAGER: {
    title: 'VILLAGER',
    teamLabel: 'City team',
    solidBg: '#181612',
    border: 'border-edge',
    innerBorder: 'border-hairline',
    titleColor: 'text-bone',
    teamText: 'text-stone',
    shadowClass: 'shadow-surface',
    emblemColor: 'text-bone',
  },
  JESTER: {
    title: 'JESTER',
    teamLabel: 'Independent',
    solidBg: '#191120',
    border: 'border-jester',
    innerBorder: 'border-jester-border',
    titleColor: 'text-jester-ink',
    teamText: 'text-jester-ink',
    shadowClass: 'shadow-card-jester',
    emblemColor: 'text-jester-ink',
  },
};

function RoleEmblem({ role, compact }: { role: Role; compact: boolean }) {
  const iconClass = compact ? 'h-14 w-14' : 'h-[72px] w-[72px]';
  switch (role) {
    case 'KILLER':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={iconClass}>
          <circle className="emblem-stroke" cx="32" cy="32" r="19" stroke="currentColor" strokeWidth="2" />
          <path className="emblem-stroke" d="M32 7v11M32 46v11M7 32h11M46 32h11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path className="emblem-stroke" d="M32 22 40 32 32 42 24 32Z" stroke="#ead2a7" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="32" cy="32" r="2.2" fill="currentColor" />
        </svg>
      );
    case 'DOCTOR':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={iconClass}>
          <path
            className="emblem-stroke"
            d="M32 8 51 15v15c0 13-8 22.5-19 26-11-3.5-19-13-19-26V15L32 8Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            className="emblem-stroke"
            d="M32 21v20M22 31h20"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'POLICE':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={iconClass}>
          <path
            className="emblem-stroke"
            d="M32 7 39 20l14 2-10 10 2.5 14L32 39.5 18.5 46 21 32 11 22l14-2 7-13Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle className="emblem-stroke" cx="32" cy="29" r="6" stroke="currentColor" strokeWidth="1.8" />
          <path className="emblem-stroke" d="M21 54h22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'VILLAGER':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={iconClass}>
          <path className="emblem-stroke" d="M24 14h16M27 14v5h10v-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path className="emblem-stroke" d="M20 24h24l-3 22H23l-3-22Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path className="emblem-stroke" d="M18 52h28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path className="emblem-stroke" d="M32 30c-3.5 4-4 7.5 0 10 4-2.5 3.5-6 0-10Z" stroke="#ead2a7" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case 'JESTER':
      return (
        <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={iconClass}>
          <path
            className="emblem-stroke"
            d="M18 46h28M20 46c0-11-3-21-9-26 6 1 11 5 14 11 2-8 4-15 7-18 3 3 5 10 7 18 3-6 8-10 14-11-6 5-9 15-9 26"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle className="emblem-stroke" cx="10" cy="19" r="3" stroke="#ead2a7" strokeWidth="1.8" />
          <circle className="emblem-stroke" cx="32" cy="11" r="3" stroke="#ead2a7" strokeWidth="1.8" />
          <circle className="emblem-stroke" cx="54" cy="19" r="3" stroke="#ead2a7" strokeWidth="1.8" />
        </svg>
      );
  }
}

export interface RoleCardStageProps {
  role: Role;
  holding: boolean;
  charging?: boolean;
  tapHint?: boolean;
  minimal?: boolean;
  summary?: string;
  srDetail?: string | undefined;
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

/**
 * Tactile hold-to-reveal playing card.
 * - Concentric geometry: outer rounded-[20px] - p-2 (8px) = inner rounded-[12px]
 * - Distinct finite GPU-only role reveal per role (<=520ms, zero infinite loops)
 * - Instant 0ms clip-path snap-mask & synchronous tween kill on release
 */
export function RoleCardStage({
  role,
  holding,
  charging = false,
  tapHint = false,
  minimal = false,
  summary,
  srDetail,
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
      rotXTo.current = gsap.quickTo(card, 'rotationX', { duration: 0.24, ease: 'power3.out' });
      rotYTo.current = gsap.quickTo(card, 'rotationY', { duration: 0.24, ease: 'power3.out' });
      scaleTo.current = gsap.quickTo(card, 'scale', { duration: 0.2, ease: 'power3.out' });
    },
    { scope: cardRef },
  );

  // 250ms hold charge ring
  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      if (charging) {
        gsap.fromTo(
          '.charge-ring',
          { strokeDashoffset: 100, opacity: 0.9 },
          { strokeDashoffset: 0, opacity: 1, duration: 0.25, ease: 'power2.out' },
        );
      } else {
        gsap.killTweensOf('.charge-ring');
        gsap.set('.charge-ring', { strokeDashoffset: 100, opacity: 0 });
      }
    },
    { scope: cardRef, dependencies: [charging] },
  );

  // Distinct role-identity reveal (finite, GPU-only, killed synchronously on release)
  useGSAP(
    () => {
      revealTlRef.current?.kill();
      revealTlRef.current = null;
      if (!holding) {
        gsap.set(
          [
            '.role-face-inner',
            '.role-emblem-wrap',
            '.role-title-wrap',
            '.role-ring-once',
            '.role-detail',
          ],
          { clearProps: 'transform,opacity' },
        );
        return;
      }
      if (prefersReducedMotion()) return;

      const tl = gsap.timeline();
      revealTlRef.current = tl;

      const strokes = cardRef.current?.querySelectorAll<SVGGeometryElement>('.emblem-stroke') ?? [];
      strokes.forEach((s) => {
        const len = s.getTotalLength();
        gsap.set(s, { strokeDasharray: len, strokeDashoffset: len });
      });

      if (role === 'KILLER') {
        tl.fromTo(
          '.role-emblem-wrap',
          { scale: 1.3, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'power3.out' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.34, stagger: 0.04, ease: 'power3.out' }, 0.02)
          .fromTo(
            '.role-title-wrap',
            { scale: 1.18, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(1.8)' },
            0.08,
          )
          .to(
            '.role-face-inner',
            { x: 2.5, duration: 0.04, yoyo: true, repeat: 3, ease: 'sine.inOut' },
            0.12,
          )
          .to('.role-face-inner', { x: 0, duration: 0.04 }, 0.28);
      } else if (role === 'DOCTOR') {
        tl.fromTo(
          '.role-emblem-wrap',
          { scale: 0.72, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.34, ease: 'back.out(1.7)' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.38, stagger: 0.05, ease: 'power2.out' }, 0.03)
          .fromTo(
            '.role-ring-once',
            { scale: 0.7, opacity: 0.65 },
            { scale: 1.65, opacity: 0, duration: 0.52, ease: 'power2.out' },
            0.06,
          )
          .fromTo(
            '.role-title-wrap',
            { y: 10, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power3.out' },
            0.08,
          );
      } else if (role === 'POLICE') {
        tl.fromTo(
          '.role-emblem-wrap',
          { rotation: -18, scale: 0.75, opacity: 0 },
          { rotation: 0, scale: 1, opacity: 1, duration: 0.34, ease: 'back.out(1.7)' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.38, stagger: 0.045, ease: 'power2.out' }, 0.03)
          .fromTo(
            '.role-title-wrap',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power3.out' },
            0.1,
          );
      } else if (role === 'JESTER') {
        tl.fromTo(
          '.role-emblem-wrap',
          { scale: 0.72, rotation: -12, opacity: 0 },
          { scale: 1, rotation: 0, opacity: 1, duration: 0.34, ease: 'back.out(2)' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.38, stagger: 0.045, ease: 'power2.out' }, 0.03)
          .fromTo(
            '.role-title-wrap',
            { scale: 1.12, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(1.8)' },
            0.09,
          );
      } else {
        tl.fromTo(
          '.role-emblem-wrap',
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.3, ease: 'power3.out' },
          0,
        )
          .to(strokes, { strokeDashoffset: 0, duration: 0.36, stagger: 0.04, ease: 'power2.out' }, 0.04)
          .fromTo(
            '.role-title-wrap',
            { y: 8, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power3.out' },
            0.08,
          );
      }

      if (cardRef.current) {
        tl.fromTo(
          cardRef.current,
          { scale: 0.975 },
          { scale: 1, duration: 0.26, ease: 'back.out(1.7)' },
          0,
        );
      }

      tl.fromTo(
        '.role-detail',
        { y: 6, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.24, ease: 'power2.out' },
        0.16,
      );
    },
    { scope: cardRef, dependencies: [holding, role] },
  );

  useEffect(() => () => {
    revealTlRef.current?.kill();
  }, []);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const card = cardRef.current;
    if (!card || prefersReducedMotion()) return;
    const rect = card.getBoundingClientRect();
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    rotYTo.current?.((px - 0.5) * 12);
    rotXTo.current?.((0.5 - py) * 12);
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
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {formatRoleRevealAnnouncement(theme.title, theme.teamLabel, holding, srDetail ?? summary)}
      </div>
      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-pressed={holding}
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
        className={`card-3d relative grid w-full cursor-pointer touch-none overflow-hidden rounded-[20px] border border-edge bg-canvas p-2 select-none ${
          holding ? theme.shadowClass : 'shadow-surface'
        } ${compact ? 'max-w-[320px]' : 'max-w-[300px]'} ${tapHint ? 'animate-shake-x' : ''}`}
      >
        {/* Covered Secret Back — inner radius = 20 - 8 = 12px */}
        <div
          aria-hidden={holding}
          className={`ornate-frame-bg col-start-1 row-start-1 relative flex w-full flex-col items-center justify-center overflow-hidden rounded-[12px] border border-hairline px-5 text-center ${
            compact ? 'min-h-[256px]' : 'min-h-[clamp(264px,40svh,356px)]'
          } ${holding ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        >
          <div className="relative flex h-20 w-20 items-center justify-center">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-ochre-border bg-ochre-surface"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            >
              <circle
                cx="50"
                cy="50"
                r="47"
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
            <LockKeyhole className="relative h-7 w-7 text-ochre" strokeWidth={1.5} aria-hidden="true" />
          </div>

          <p className="mt-5 font-display text-[20px] leading-tight font-semibold text-bone">
            Hold to reveal
          </p>
          <p className="mt-2 text-[12px] font-medium text-stone">
            Release to snap shut
          </p>
        </div>

        {/* Face-Up Secret Role — solid opaque surface + 0ms snap close */}
        <div
          aria-hidden={!holding}
          style={{ backgroundColor: theme.solidBg }}
          className={`col-start-1 row-start-1 relative flex flex-col overflow-hidden rounded-[12px] border-2 text-bone ${
            compact ? 'gap-2 p-4' : 'gap-2 p-5'
          } ${minimal ? 'items-center justify-center' : 'justify-between'} ${theme.border} ${
            holding ? 'reveal-curtain-open' : 'reveal-curtain-closed'
          }`}
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-1.5 rounded-[6px] border ${theme.innerBorder}`}
          />

          <div className="role-face-inner relative z-10 flex w-full flex-col items-center text-center">
            {!minimal && (
              <span className={`role-detail mb-3 text-[12px] font-semibold tracking-[0.06em] ${theme.teamText}`}>
                {theme.teamLabel}
              </span>
            )}

            <div className={`relative mb-3 flex items-center justify-center ${theme.emblemColor}`}>
              {role === 'DOCTOR' && (
                <span
                  aria-hidden="true"
                  className="role-ring-once pointer-events-none absolute h-16 w-16 rounded-full border border-success-ink opacity-0"
                />
              )}
              <div className="role-emblem-wrap relative z-10">
                <RoleEmblem role={role} compact={compact} />
              </div>
            </div>

            <h2
              className={`role-title-wrap font-display text-balance text-[clamp(28px,8.5vw,34px)] leading-none font-bold tracking-[0.04em] ${theme.titleColor}`}
            >
              {theme.title}
            </h2>

            {!minimal && summary && (
              <p className="role-detail mx-auto mt-3 max-w-[230px] text-[13px] leading-relaxed text-bone/90">
                {summary}
              </p>
            )}

            {extraSlot && <div className="role-detail mt-3 w-full">{extraSlot}</div>}
          </div>

          {!minimal && (
            <div className="role-detail relative z-10 mt-2 border-t border-bone/10 pt-2 text-center">
              {footerSlot ?? (
                <span className="text-[12px] font-medium text-stone">
                  Release to hide
                </span>
              )}
            </div>
          )}

          {minimal && footerSlot && (
            <div className="role-detail relative z-10 mt-3 w-full text-center">
              {footerSlot}
            </div>
          )}
        </div>

        <div aria-hidden="true" className="card-glare absolute inset-0 z-20 rounded-[20px]" />
      </div>
    </div>
  );
}
