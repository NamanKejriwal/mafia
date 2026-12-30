import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { AlertCircle, AlertTriangle, Check } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot } from '@mafia/shared';
import { CountdownDial } from '../components/CountdownDial.js';
import { CountdownTimer, TimeBar } from '../components/CountdownTimer.js';
import { WakeBufferGate } from '../components/WakeBufferGate.js';
import { clockSync, useCountdown } from '../net/clockSync.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';
import { useGameStore } from '../store/useGameStore.js';

gsap.registerPlugin(useGSAP);

export interface PoliceNightScreenProps {
  snapshot: ClientGameSnapshot;
}

const DARK_EMBERS = [
  { x: 18, y: 78, size: 3 },
  { x: 30, y: 86, size: 2 },
  { x: 48, y: 82, size: 3 },
  { x: 64, y: 88, size: 2 },
  { x: 78, y: 76, size: 3 },
  { x: 86, y: 84, size: 2 },
  { x: 24, y: 68, size: 2 },
  { x: 72, y: 66, size: 2 },
];

const COLD_SPECKS = [
  { x: 22, y: 20, size: 2 },
  { x: 44, y: 28, size: 2 },
  { x: 68, y: 22, size: 2 },
  { x: 82, y: 34, size: 2 },
  { x: 34, y: 40, size: 2 },
];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function getInitial(name: string): string {
  const ch = name.trim().charAt(0);
  return ch ? ch.toUpperCase() : '?';
}

export function PoliceNightScreen({ snapshot }: PoliceNightScreenProps) {
  const { me, players, config, roundNumber, phase, wakeBufferEndsAt, phaseEndsAt, isPaused } = snapshot;
  const policeResult = useGameStore((s) => s.policeResult);
  const resultScopeRef = useRef<HTMLDivElement>(null);

  const [unlockedEarly, setUnlockedEarly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setUnlockedEarly(false);
    setSelectedId(null);
    setError(null);
  }, [roundNumber, phase]);

  // Low-glare, silent GSAP reveal: thrilling crimson stealth hit vs. dull slate cold lead
  useGSAP(
    () => {
      if (!policeResult || prefersReducedMotion()) return;

      if (policeResult.isKiller) {
        const tl = gsap.timeline();
        tl.fromTo(
          '.pol-scanline',
          { yPercent: -100, opacity: 0.9 },
          { yPercent: 520, opacity: 0, duration: 0.55, ease: 'power1.inOut' },
          0,
        )
          .fromTo(
            '.pol-bracket-tl',
            { x: -16, y: -16, opacity: 0 },
            { x: 0, y: 0, opacity: 1, duration: 0.36, ease: 'power4.out' },
            0.08,
          )
          .fromTo(
            '.pol-bracket-tr',
            { x: 16, y: -16, opacity: 0 },
            { x: 0, y: 0, opacity: 1, duration: 0.36, ease: 'power4.out' },
            0.08,
          )
          .fromTo(
            '.pol-bracket-bl',
            { x: -16, y: 16, opacity: 0 },
            { x: 0, y: 0, opacity: 1, duration: 0.36, ease: 'power4.out' },
            0.08,
          )
          .fromTo(
            '.pol-bracket-br',
            { x: 16, y: 16, opacity: 0 },
            { x: 0, y: 0, opacity: 1, duration: 0.36, ease: 'power4.out' },
            0.08,
          )
          .fromTo(
            '.pol-target-name',
            { scale: 1.08, opacity: 0 },
            { scale: 1, opacity: 1, duration: 0.32, ease: 'power3.out' },
            0.12,
          )
          .fromTo(
            '.pol-stamp-killer',
            { scale: 1.9, rotation: -9, opacity: 0 },
            { scale: 1, rotation: -2, opacity: 1, duration: 0.34, ease: 'back.out(1.7)' },
            0.34,
          )
          .to(
            '.pol-dossier',
            { x: 4, duration: 0.045, yoyo: true, repeat: 5, ease: 'sine.inOut' },
            0.46,
          )
          .to('.pol-dossier', { x: 0, duration: 0.06 }, 0.72)
          .fromTo(
            '.pol-shock-ring',
            { scale: 0.35, opacity: 0.65 },
            { scale: 2.1, opacity: 0, duration: 0.9, stagger: 0.14, ease: 'power2.out' },
            0.44,
          )
          .fromTo(
            '.pol-ember',
            { y: 0, scale: 0.6, opacity: 0 },
            {
              y: -58,
              scale: 1,
              opacity: 0.75,
              duration: 1.5,
              stagger: { amount: 0.5, from: 'random' },
              ease: 'power1.out',
            },
            0.48,
          )
          .fromTo(
            '.pol-sub',
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.28, ease: 'power2.out' },
            0.52,
          );
      } else {
        const tl = gsap.timeline();
        tl.fromTo(
          '.pol-scanline-cold',
          { yPercent: -100, opacity: 0.4 },
          { yPercent: 210, opacity: 0, duration: 0.85, ease: 'power1.out' },
          0,
        )
          .fromTo(
            '.pol-target-name',
            { opacity: 0 },
            { opacity: 1, duration: 0.45, ease: 'power2.out' },
            0.1,
          )
          .fromTo(
            '.pol-stamp-clear',
            { y: -6, opacity: 0 },
            { y: 0, opacity: 0.92, duration: 0.5, ease: 'power2.out' },
            0.32,
          )
          .fromTo(
            '.pol-cold-speck',
            { y: -8, opacity: 0 },
            {
              y: 36,
              opacity: 0.3,
              duration: 1.4,
              stagger: 0.12,
              ease: 'none',
            },
            0.25,
          )
          .fromTo(
            '.pol-sub',
            { opacity: 0 },
            { opacity: 1, duration: 0.4, ease: 'power1.out' },
            0.55,
          );
      }
    },
    { scope: resultScopeRef, dependencies: [policeResult?.nightNumber, policeResult?.targetId, policeResult?.isKiller] },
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
      <div
        ref={resultScopeRef}
        className="night-stealth relative flex h-full flex-col overflow-hidden bg-sleep"
      >
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />

        <div className="flex items-center justify-between border-b border-[#221f1b] px-5 py-3">
          <span className="text-[11px] font-semibold tracking-[0.14em] text-[#6b645a] uppercase">
            {isHit ? 'Match found' : 'Cold lead'}
          </span>
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
        </div>

        <div className="ledger-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 py-4 text-center sm:px-6">
          <div
            className={`pol-dossier relative my-auto w-full max-w-[306px] overflow-hidden rounded-[12px] border px-4 py-7 sm:px-6 sm:py-10 ${
              isHit
                ? 'border-[#5c231e] bg-[#0a0404]'
                : 'border-[#252725] bg-[#060706]'
            }`}
          >
            {isHit ? (
              <div
                aria-hidden="true"
                className="pol-scanline pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#9b342b] shadow-[0_0_18px_2px_rgba(155,52,43,0.65)]"
              />
            ) : (
              <div
                aria-hidden="true"
                className="pol-scanline-cold pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-[#5e6661]"
              />
            )}

            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              {isHit
                ? DARK_EMBERS.map((pt, i) => (
                    <span
                      key={i}
                      className="pol-ember absolute rounded-full bg-[#b8463b]"
                      style={{
                        left: `${pt.x}%`,
                        top: `${pt.y}%`,
                        width: `${pt.size}px`,
                        height: `${pt.size}px`,
                        boxShadow: '0 0 6px rgba(184,70,59,0.75)',
                        opacity: 0,
                      }}
                    />
                  ))
                : COLD_SPECKS.map((pt, i) => (
                    <span
                      key={i}
                      className="pol-cold-speck absolute rounded-full bg-[#5b625d]"
                      style={{
                        left: `${pt.x}%`,
                        top: `${pt.y}%`,
                        width: `${pt.size}px`,
                        height: `${pt.size}px`,
                        opacity: 0,
                      }}
                    />
                  ))}
            </div>

            {isHit && (
              <>
                <span aria-hidden="true" className="pol-bracket-tl absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-[#8c342c]" />
                <span aria-hidden="true" className="pol-bracket-tr absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-[#8c342c]" />
                <span aria-hidden="true" className="pol-bracket-bl absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-[#8c342c]" />
                <span aria-hidden="true" className="pol-bracket-br absolute right-3 bottom-3 h-5 w-5 border-r-2 border-b-2 border-[#8c342c]" />
              </>
            )}

            <h2
              className={`pol-target-name relative font-display [overflow-wrap:anywhere] text-[clamp(28px,9vw,40px)] leading-none tracking-[-0.02em] ${
                isHit ? 'text-[#c2afa0]' : 'text-[#848784]'
              }`}
            >
              {policeResult.targetName}
            </h2>

            <div className="relative mt-6 flex items-center justify-center">
              {isHit && (
                <>
                  <span
                    aria-hidden="true"
                    className="pol-shock-ring pointer-events-none absolute h-12 w-28 rounded-full border border-[#8c342c]"
                    style={{ opacity: 0 }}
                  />
                  <span
                    aria-hidden="true"
                    className="pol-shock-ring pointer-events-none absolute h-12 w-28 rounded-full border border-[#6e2721]"
                    style={{ opacity: 0 }}
                  />
                </>
              )}

              <div
                className={`relative inline-flex items-center gap-2 rounded-panel border px-5 py-2 text-[14px] font-bold tracking-[0.08em] uppercase ${
                  isHit
                    ? 'pol-stamp-killer border-[#8f352d] bg-[#240e0c] text-[#cf847a] shadow-[0_0_24px_-6px_rgba(143,53,45,0.65)]'
                    : 'pol-stamp-clear border-[#323634] bg-[#0f1110] text-[#757c77]'
                }`}
              >
                {isHit ? (
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                )}
                <span>{isHit ? 'Killer' : 'Not a Killer'}</span>
              </div>
            </div>

            <p className={`pol-sub relative mt-5 text-[12px] ${isHit ? 'text-[#8f746f]' : 'text-[#525653]'}`}>
              {isHit ? 'Mafia team confirmed' : 'Nothing found — move on'}
            </p>
          </div>

          <p className="mt-5 text-[11px] text-[#5e574e]">
            Saved in your private “My role” log during the day.
          </p>
        </div>
      </div>
    );
  }

  if (me.hasSubmittedCurrentAction) {
    return (
      <div className="night-stealth flex h-full flex-col bg-sleep">
        <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <CountdownTimer secondsLeft={secondsLeft} size="sm" isPaused={isPaused} />
          <h2 className="font-display mt-3 text-[clamp(26px,8vw,34px)] leading-none text-[#a39988]">
            Waiting for your result
          </h2>
        </div>
      </div>
    );
  }

  return (
    <div className="night-stealth flex h-full flex-col bg-sleep">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={totalActionSec} accent="ochre" />

      <div className="ledger-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <header className="flex flex-col items-center pt-3 pb-4 text-center">
          <CountdownDial
            secondsLeft={secondsLeft}
            totalSeconds={totalActionSec}
            phaseLabel={`Night ${roundNumber}`}
            isPaused={isPaused}
            urgentThresholdSec={8}
            stealth
          />
          <h2 className="mt-2 font-display text-[clamp(24px,7vw,30px)] leading-none tracking-[-0.02em] text-[#b5ac9c]">
            Check a player
          </h2>
        </header>

        <div
          role="radiogroup"
          aria-label="Choose a player to investigate"
          className="divide-y divide-[#151310] overflow-hidden rounded-2xl border border-[#1d1a16] bg-[#070706]"
        >
          {eligible.map((p) => {
            const isSelected = selectedId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setSelectedId(p.id);
                  setError(null);
                }}
                className={`tactile-press flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  isSelected ? 'bg-[#16130c]' : 'hover:bg-[#0d0c0a]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] font-semibold ${
                      isSelected
                        ? 'border-[#6e5d3a] bg-[#211b10] text-[#d4bd8d]'
                        : 'border-[#26231e] bg-[#0e0d0b] text-[#8b8274]'
                    }`}
                  >
                    {getInitial(p.displayName)}
                  </span>
                  <span
                    className={`truncate text-[15px] font-medium ${
                      isSelected ? 'text-[#dfd0b1]' : 'text-[#a39988]'
                    }`}
                  >
                    {p.displayName}
                  </span>
                </div>

                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-[#c9a96e] bg-[#c9a96e] text-[#0c0a06]'
                      : 'border-[#332e27] bg-transparent'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-3 text-center text-[11px] text-[#5e574e]">
          You cannot investigate yourself.
        </p>
      </div>

      <footer className="safe-bottom border-t border-[#1d1a16] bg-[#050504] px-4 pt-3 sm:px-5">
        {error && (
          <p
            role="alert"
            className="mb-2.5 flex items-center gap-1.5 text-[13px] font-medium text-[#c98b83]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <button
          type="button"
          disabled={!selectedId || submitting}
          onClick={() => {
            void handleInvestigate();
          }}
          className={`tactile-press flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-xl border px-3 py-2 text-center text-[15px] leading-snug font-semibold ${
            selectedId
              ? 'border-[#6e5d3a] bg-[#1a160e] text-[#bfb089] hover:bg-[#241e13]'
              : 'cursor-not-allowed border-[#1e1b17] bg-[#0b0a09] text-[#4d4841]'
          } disabled:opacity-60`}
        >
          {submitting
            ? 'Checking…'
            : chosenPlayer
              ? `Investigate ${chosenPlayer.displayName}`
              : 'Select a player'}
        </button>
      </footer>
    </div>
  );
}
