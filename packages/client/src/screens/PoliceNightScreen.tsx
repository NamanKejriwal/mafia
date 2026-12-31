import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, AlertTriangle, Check } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { getNextRovingIndex } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { CountdownDial } from '../components/CountdownDial.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { prefersReducedMotion, shouldPlayMotionOnce } from '../components/motion.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

gsap.registerPlugin(useGSAP);

export interface PoliceNightScreenProps {
  snapshot: ClientGameSnapshot;
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

export function PoliceNightScreen({ snapshot }: PoliceNightScreenProps) {
  const { roomCode, me, players, config, roundNumber, phase, wakeBufferEndsAt, phaseEndsAt, isPaused } = snapshot;
  const policeResult = useGameStore((s) => s.policeResult);
  const resultScopeRef = useRef<HTMLDivElement>(null);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [unlockedEarly, setUnlockedEarly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockedEarly(false);
    setSelectedId(null);
    setError(null);
  }, [roundNumber, phase]);

  // Distinct, silent, GPU-only verdict reveal (<=580ms, deduplicated across reconnects)
  useGSAP(
    () => {
      if (!policeResult || prefersReducedMotion()) return;
      const key = `police:${roomCode}:${policeResult.nightNumber}:${policeResult.targetId}:${policeResult.isKiller}`;
      if (!shouldPlayMotionOnce(key)) return;

      const tl = gsap.timeline();
      tl.fromTo(
        '.pol-target',
        { clipPath: 'inset(0 0 100% 0)', y: 6 },
        { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.22, ease: 'power3.out' },
        0,
      );

      if (policeResult.isKiller) {
        tl.fromTo(
          '.pol-bracket',
          { scale: 1.24, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, ease: 'power3.out' },
          0.04,
        )
          .fromTo(
            '.pol-verdict',
            { scale: 1.55, rotation: -5, opacity: 0 },
            { scale: 1, rotation: -1.5, opacity: 1, duration: 0.28, ease: 'back.out(1.9)' },
            0.14,
          )
          .fromTo(
            '.pol-ring',
            { scale: 0.55, opacity: 0.72 },
            { scale: 1.9, opacity: 0, duration: 0.48, ease: 'power2.out' },
            0.16,
          )
          .to(
            '.pol-card',
            { x: 3, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' },
            0.16,
          )
          .to('.pol-card', { x: 0, duration: 0.04 }, 0.34)
          .fromTo(
            '.pol-sub',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.22, ease: 'power2.out' },
            0.28,
          );
      } else {
        tl.fromTo(
          '.pol-verdict',
          { y: -6, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
          0.12,
        ).fromTo(
          '.pol-sub',
          { opacity: 0 },
          { opacity: 1, duration: 0.22, ease: 'power1.out' },
          0.22,
        );
      }
    },
    {
      scope: resultScopeRef,
      dependencies: [
        roomCode,
        policeResult?.nightNumber,
        policeResult?.targetId,
        policeResult?.isKiller,
      ],
    },
  );

  const handleGateReady = useCallback(() => {
    setUnlockedEarly(true);
  }, []);

  const { secondsLeft } = useCountdown(phaseEndsAt, isPaused);
  const wakeRemainingMs = clockSync.computeRemainingMs(wakeBufferEndsAt);
  const showGate = !unlockedEarly && wakeBufferEndsAt !== null && wakeRemainingMs > 0;

  const eligible = players.filter((p) => p.isAlive && p.id !== me.id);
  const chosenPlayer = eligible.find((p) => p.id === selectedId);
  const totalActionSec = config.wakeBufferSec + config.nightActionSec;

  const handleInvestigate = async () => {
    if (!selectedId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      // Strictly silent — zero sound or vibration on player phones (SRS-CON-008)
      const res = await emitAck(CLIENT_EVENTS.NIGHT_POLICE_CONFIRM, { targetId: selectedId });
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (showGate && !me.hasSubmittedCurrentAction && !policeResult) {
    return (
      <WakeBufferGate
        roleLabel="Police"
        wakeBufferEndsAt={wakeBufferEndsAt}
        wakeBufferSec={config.wakeBufferSec}
        isPaused={isPaused}
        onReady={handleGateReady}
      />
    );
  }

  if (policeResult) {
    const isHit = policeResult.isKiller;
    return (
      <div ref={resultScopeRef} className="night-stealth flex h-full flex-col bg-sleep">
        <TimeBar
          secondsLeft={secondsLeft}
          totalSeconds={totalActionSec}
          accent={isHit ? 'vermilion' : 'ochre'}
        />

        <header className="flex shrink-0 items-center justify-between border-b border-night-border px-4 py-3">
          <span className="text-[12px] font-semibold tracking-[0.08em] text-night-muted uppercase">
            {isHit ? 'Match found' : 'Cleared'}
          </span>
          <CountdownTimer
            secondsLeft={secondsLeft}
            size="sm"
            urgentThresholdSec={2}
            isPaused={isPaused}
          />
        </header>

        <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-6 text-center">
          <div className="my-auto flex w-full flex-col items-center">
          <div
            className={`pol-card relative w-full max-w-[320px] rounded-[16px] border px-6 py-8 ${
              isHit
                ? 'border-danger-border bg-danger-surface shadow-card-killer'
                : 'border-night-border bg-night-surface'
            }`}
          >
            {isHit && (
              <div aria-hidden="true" className="pol-bracket pointer-events-none absolute -inset-2">
                <span className="absolute top-0 left-0 h-4 w-4 border-t-2 border-l-2 border-vermilion" />
                <span className="absolute top-0 right-0 h-4 w-4 border-t-2 border-r-2 border-vermilion" />
                <span className="absolute bottom-0 left-0 h-4 w-4 border-b-2 border-l-2 border-vermilion" />
                <span className="absolute right-0 bottom-0 h-4 w-4 border-r-2 border-b-2 border-vermilion" />
              </div>
            )}
            <h1
              className={`pol-target font-display text-balance break-words text-[clamp(28px,8.5vw,38px)] leading-tight font-semibold ${
                isHit ? 'text-bone' : 'text-night-ink'
              }`}
            >
              {policeResult.targetName}
            </h1>

            <div className="relative mt-6 flex items-center justify-center">
              {isHit && (
                <span
                  aria-hidden="true"
                  className="pol-ring pointer-events-none absolute h-12 w-32 rounded-full border border-vermilion opacity-0"
                />
              )}
              <div
                className={`pol-verdict relative z-10 inline-flex items-center gap-2 rounded-panel border px-4 py-2 text-[15px] font-bold tracking-[0.04em] uppercase ${
                  isHit
                    ? 'border-vermilion bg-sleep text-danger-ink'
                    : 'border-night-border bg-sleep text-stone'
                }`}
              >
                {isHit ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                )}
                <span>{isHit ? 'Killer' : 'Not a Killer'}</span>
              </div>
            </div>

            <p className="pol-sub mt-4 text-[13px] text-night-muted">
              {isHit ? 'Mafia team confirmed.' : 'Not on the Mafia team.'}
            </p>
          </div>

          <p className="mt-6 text-[12px] text-night-muted">
            Saved in your private My role log during the day.
          </p>
          </div>
        </div>
      </div>
    );
  }

  if (me.hasSubmittedCurrentAction) {
    return (
      <div className="night-stealth flex h-full flex-col bg-sleep">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />
        <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 py-6 text-center">
          <div className="my-auto flex flex-col items-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <div
            aria-hidden="true"
            className="mt-5 h-[2px] w-[140px] overflow-hidden rounded-full bg-night-border"
          >
            <div className="pol-scan-line h-full w-14 rounded-full bg-ochre" />
          </div>
          <h1 className="font-display mt-4 text-balance text-[clamp(26px,8vw,32px)] leading-tight text-night-ink">
            Waiting for your result
          </h1>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="night-stealth flex h-full flex-col bg-sleep">
      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <header className="flex flex-col items-center pt-4 pb-6 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            phaseLabel={`Night ${roundNumber}`}
            urgentLabel="Final seconds"
            isPaused={isPaused}
            urgentThresholdSec={8}
            stealth
          />
          <h1 className="mt-4 font-display text-balance text-[clamp(24px,7vw,30px)] leading-tight font-semibold text-night-ink">
            Check a player
          </h1>
        </header>

        <div
          role="radiogroup"
          aria-label="Choose a player to investigate"
          className="divide-y divide-night-border overflow-hidden rounded-[16px] border border-night-border bg-night-surface"
        >
          {eligible.map((p, idx) => {
            const isSelected = selectedId === p.id;
            const hasSelection = eligible.some((el) => el.id === selectedId);
            return (
              <button
                key={p.id}
                ref={(el) => {
                  radioRefs.current[idx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected || (!hasSelection && idx === 0) ? 0 : -1}
                onKeyDown={(e) => {
                  const nextIdx = getNextRovingIndex(idx, eligible.length, e.key, 'vertical');
                  if (nextIdx === null) return;
                  e.preventDefault();
                  const nextTarget = eligible[nextIdx];
                  if (nextTarget) {
                    radioRefs.current[nextIdx]?.focus();
                    setSelectedId(nextTarget.id);
                    setError(null);
                  }
                }}
                onClick={() => {
                  setSelectedId(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                  isSelected ? 'bg-ochre-surface' : 'hover:bg-night-hover'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold ${
                      isSelected
                        ? 'border-ochre-border bg-sleep text-ochre'
                        : 'border-night-border bg-sleep text-night-muted'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <span
                    className={`break-words text-[15px] leading-snug font-medium ${
                      isSelected ? 'text-ochre' : 'text-night-ink'
                    }`}
                  >
                    {p.displayName}
                  </span>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-ochre bg-ochre text-sleep'
                      : 'border-night-disabled bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="check-spring h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-center text-[12px] text-night-muted">
          You cannot investigate yourself.
        </p>
      </div>

      <footer className="safe-bottom shrink-0 border-t border-night-border bg-night-surface px-4 pt-3">
        {error && (
          <p
            role="alert"
            className="animate-shake-x mb-2 flex items-start gap-1.5 text-[13px] font-medium text-danger-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </p>
        )}
        {chosenPlayer && (
          <p className="mb-2 break-words text-center text-[13px] text-night-ink">
            Checking: <span className="font-semibold text-ochre">{chosenPlayer.displayName}</span>{' '}
            <span className="text-night-muted">— final once confirmed</span>
          </p>
        )}
        <Button
          variant={chosenPlayer ? 'stealth-ochre' : 'stealth'}
          disabled={!selectedId}
          loading={submitting}
          onClick={() => {
            void handleInvestigate();
          }}
        >
          {chosenPlayer ? 'Investigate' : 'Select a player'}
        </Button>
      </footer>
    </div>
  );
}
