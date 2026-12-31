import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { formatClock } from './CountdownTimer.js';
import { prefersReducedMotion } from './motion.js';

gsap.registerPlugin(useGSAP);

const DIAL_RADIUS = 96;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;
const TICK_COUNT = 60;

interface CountdownDialProps {
  secondsLeft: number;
  totalSeconds: number;
  phaseLabel: string;
  isPaused: boolean;
  urgentThresholdSec?: number;
  urgentLabel?: string;
  stealth?: boolean;
}

export function CountdownDial({
  secondsLeft,
  totalSeconds,
  phaseLabel,
  isPaused,
  urgentThresholdSec = 15,
  urgentLabel = 'Final seconds',
  stealth = false,
}: CountdownDialProps) {
  const scopeRef = useRef<HTMLDivElement>(null);
  const wasFinalStretchRef = useRef(false);
  const [urgencyAnnouncement, setUrgencyAnnouncement] = useState('');
  const isFinalStretch = urgentThresholdSec >= 0 && secondsLeft <= urgentThresholdSec;
  const isLastFive = !isPaused && isFinalStretch && secondsLeft > 0 && secondsLeft <= 5;
  const fraction = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;
  const strokeDashoffset = DIAL_CIRCUMFERENCE * (1 - fraction);
  const statusLabel = isPaused ? 'Paused' : isFinalStretch ? urgentLabel : phaseLabel;

  // A11Y-09: Announce entering final seconds once (never every tick)
  useEffect(() => {
    const activeFinal = isFinalStretch && !isPaused;
    if (activeFinal && !wasFinalStretchRef.current) {
      setUrgencyAnnouncement(urgentLabel);
    } else if (!activeFinal && wasFinalStretchRef.current) {
      setUrgencyAnnouncement('');
    }
    wasFinalStretchRef.current = activeFinal;
  }, [isFinalStretch, isPaused, urgentLabel]);

  // Pop the verbal urgency label once on entering the final stretch
  useGSAP(
    () => {
      if (!isFinalStretch || isPaused || prefersReducedMotion()) return;
      gsap.fromTo(
        '.dial-label',
        { scale: 0.88, opacity: 0.7 },
        { scale: 1, opacity: 1, duration: 0.22, ease: 'power3.out' },
      );
    },
    { scope: scopeRef, dependencies: [isFinalStretch, isPaused] },
  );

  // Subtle GPU-only heartbeat on digits only during the final 5 seconds
  useGSAP(
    () => {
      if (!isLastFive || prefersReducedMotion()) return;
      gsap.fromTo(
        '.dial-digits',
        { scale: 1.05 },
        { scale: 1, duration: 0.26, ease: 'power2.out' },
      );
    },
    { scope: scopeRef, dependencies: [secondsLeft, isLastFive] },
  );

  return (
    <div
      ref={scopeRef}
      className="relative flex h-[clamp(172px,44vw,216px)] w-[clamp(172px,44vw,216px)] items-center justify-center"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 228 228"
        className="absolute inset-0 h-full w-full -rotate-90"
      >
        {Array.from({ length: TICK_COUNT }, (_, i) => {
          const angle = (i / TICK_COUNT) * 360;
          const isMajor = i % 5 === 0;
          const stroke = stealth
            ? isMajor
              ? '#4b463b'
              : '#26231e'
            : isMajor
              ? '#6b5938'
              : '#2e2a25';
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

        <circle
          cx="114"
          cy="114"
          r={DIAL_RADIUS}
          fill="none"
          stroke={stealth ? '#1f1c18' : '#2e2a25'}
          strokeWidth="6"
        />

        <circle
          cx="114"
          cy="114"
          r={DIAL_RADIUS}
          fill="none"
          stroke={
            stealth
              ? isFinalStretch
                ? '#9e3f35'
                : '#857d72'
              : isFinalStretch
                ? '#c95246'
                : '#ead2a7'
          }
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={DIAL_CIRCUMFERENCE}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 260ms linear, stroke 240ms ease' }}
        />
      </svg>

      <div className="relative flex flex-col items-center justify-center px-4 text-center">
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {urgencyAnnouncement}
        </span>
        <span
          className={`dial-label inline-block text-[12px] font-semibold tracking-[0.06em] transition-colors duration-200 ${
            stealth
              ? isFinalStretch && !isPaused
                ? 'text-danger-ink'
                : 'text-night-muted'
              : isFinalStretch && !isPaused
                ? 'text-danger-ink'
                : 'text-dim'
          }`}
        >
          {statusLabel}
        </span>
        <span
          role="timer"
          aria-label="Time remaining"
          className={`dial-digits font-mono tabular-nums mt-1 inline-block text-[clamp(38px,11.5vw,52px)] leading-none font-semibold tracking-[-0.04em] transition-colors duration-200 ${
            stealth
              ? isPaused
                ? 'text-night-muted'
                : isFinalStretch
                  ? 'text-danger-ink'
                  : 'text-night-ink'
              : isPaused
                ? 'text-stone'
                : isFinalStretch
                  ? 'text-danger-ink'
                  : 'text-bone'
          }`}
        >
          {formatClock(secondsLeft)}
        </span>
      </div>
    </div>
  );
}
