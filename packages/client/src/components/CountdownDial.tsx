import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { formatClock } from './CountdownTimer.js';

gsap.registerPlugin(useGSAP);

const DIAL_RADIUS = 96;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;
const TICK_COUNT = 60;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

interface CountdownDialProps {
  secondsLeft: number;
  totalSeconds: number;
  phaseLabel: string;
  isPaused: boolean;
  urgentThresholdSec?: number;
  stealth?: boolean;
}

export function CountdownDial({
  secondsLeft,
  totalSeconds,
  phaseLabel,
  isPaused,
  urgentThresholdSec = 15,
  stealth = false,
}: CountdownDialProps) {
  const scopeRef = useRef<HTMLDivElement>(null);
  const isFinalStretch = secondsLeft <= urgentThresholdSec;
  const fraction = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;
  const strokeDashoffset = DIAL_CIRCUMFERENCE * (1 - fraction);

  // Subtle heartbeat pulse on the dial during the final stretch
  useGSAP(
    () => {
      if (!isFinalStretch || isPaused || prefersReducedMotion()) return;
      gsap.fromTo(
        '.dial-heart',
        { scale: 1.045 },
        { scale: 1, duration: 0.42, ease: 'power3.out' },
      );
    },
    { scope: scopeRef, dependencies: [secondsLeft, isFinalStretch, isPaused] },
  );

  // Crisp entrance on mount
  useGSAP(
    () => {
      if (!scopeRef.current || prefersReducedMotion()) return;
      gsap.fromTo(
        scopeRef.current,
        { scale: 0.88, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(1.4)' },
      );
    },
    { scope: scopeRef },
  );

  return (
    <div ref={scopeRef} className="dial-wrap relative flex h-[clamp(176px,46vw,228px)] w-[clamp(176px,46vw,228px)] items-center justify-center">
      {!stealth && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-4 rounded-full transition-colors duration-300 ${
            isFinalStretch
              ? 'bg-vermilion/12 shadow-[0_0_50px_-10px_rgba(180,68,58,0.5)]'
              : 'bg-ochre/[0.04] shadow-[0_0_50px_-14px_rgba(234,210,167,0.3)]'
          }`}
        />
      )}

      <svg
        aria-hidden="true"
        viewBox="0 0 228 228"
        className="absolute inset-0 h-full w-full -rotate-90"
      >
        {/* 60 perimeter watch ticks */}
        {Array.from({ length: TICK_COUNT }, (_, i) => {
          const angle = (i / TICK_COUNT) * 360;
          const isMajor = i % 5 === 0;
          const stroke = stealth
            ? isMajor
              ? 'rgba(164,156,142,0.22)'
              : 'rgba(164,156,142,0.12)'
            : isMajor
              ? 'rgba(234,210,167,0.45)'
              : 'rgba(164,156,142,0.2)';
          return (
            <line
              key={i}
              x1="114"
              y1={isMajor ? '4' : '7'}
              x2="114"
              y2="11"
              stroke={stroke}
              strokeWidth={isMajor ? '1.6' : '1'}
              transform={`rotate(${angle} 114 114)`}
            />
          );
        })}

        {/* Track ring */}
        <circle
          cx="114"
          cy="114"
          r={DIAL_RADIUS}
          fill="none"
          stroke={stealth ? '#1e1c18' : '#2b2822'}
          strokeWidth="7"
        />

        {/* Progress arc */}
        <circle
          cx="114"
          cy="114"
          r={DIAL_RADIUS}
          fill="none"
          stroke={
            stealth
              ? isFinalStretch
                ? '#8b3f38'
                : '#6b645a'
              : isFinalStretch
                ? '#c95246'
                : '#ead2a7'
          }
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={DIAL_CIRCUMFERENCE}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 280ms linear, stroke 260ms ease' }}
        />
      </svg>

      <div className="dial-heart relative flex flex-col items-center justify-center text-center">
        <span
          className={`text-[10px] font-bold tracking-[0.22em] uppercase ${
            stealth ? 'text-[#6b645a]' : 'text-dim'
          }`}
        >
          {isPaused ? 'Paused' : phaseLabel}
        </span>
        <span
          role="timer"
          aria-label="Time remaining"
          className={`font-mono tabular-nums mt-1 text-[clamp(40px,12.5vw,58px)] leading-none font-semibold tracking-[-0.04em] transition-colors duration-200 ${
            stealth
              ? isPaused
                ? 'text-[#6b645a]'
                : isFinalStretch
                  ? 'text-[#c98b83]'
                  : 'text-[#a39988]'
              : isPaused
                ? 'text-stone'
                : isFinalStretch
                  ? 'text-[#ef8d82]'
                  : 'text-bone'
          }`}
        >
          {formatClock(secondsLeft)}
        </span>
      </div>
    </div>
  );
}
