import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, Check, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

const ROLE_META: Record<
  Role,
  { title: string; corner: string; teamLabel: string; summary: string; border: string; teamText: string }
> = {
  KILLER: {
    title: 'Killer',
    corner: 'K',
    teamLabel: 'Mafia Team',
    summary: 'Wake at night to silently pick a target with your team.',
    border: 'border-[#d43b2c]',
    teamText: 'text-[#b3261a]',
  },
  DOCTOR: {
    title: 'Doctor',
    corner: 'D',
    teamLabel: 'City Team',
    summary: 'Wake at night to protect one living player (even yourself).',
    border: 'border-[#3b8c5e]',
    teamText: 'text-[#286b45]',
  },
  POLICE: {
    title: 'Police',
    corner: 'P',
    teamLabel: 'City Team',
    summary: 'Wake at night to check if one player is a Killer.',
    border: 'border-[#c89b3c]',
    teamText: 'text-[#8c681c]',
  },
  VILLAGER: {
    title: 'Villager',
    corner: 'V',
    teamLabel: 'City Team',
    summary: 'Talk, deduce, and vote out all Killers during the day.',
    border: 'border-[#c8c1b4]',
    teamText: 'text-[#5c5850]',
  },
};

export interface RoleRevealScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

const HOLD_THRESHOLD_MS = 250;

export function RoleRevealScreen({ snapshot, onOpenHostMenu }: RoleRevealScreenProps) {
  const { me, players } = snapshot;
  const role: Role = me.role ?? 'VILLAGER';
  const meta = ROLE_META[role];

  const [holding, setHolding] = useState(false);
  const [hasPeeked, setHasPeeked] = useState(false);
  const [tapHint, setTapHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const holdTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const holdSatisfiedRef = useRef(false);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHoldTimer();
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  const fellowKillerNames =
    role === 'KILLER' && me.fellowKillerIds
      ? me.fellowKillerIds
          .map((id) => players.find((p) => p.id === id)?.displayName)
          .filter((name): name is string => Boolean(name))
      : [];

  const readyCount = players.filter((p) => p.roleAcked).length;
  const totalCount = players.filter((p) => p.isAlive).length;

  const startHold = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      clearHoldTimer();
      setHolding(false);
      return;
    }
    setTapHint(false);
    setHolding(true);
    holdSatisfiedRef.current = false;
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      holdSatisfiedRef.current = true;
      setHasPeeked(true);
    }, HOLD_THRESHOLD_MS);
  };

  // Instant 0ms snap-mask on release (zero peeking frames)
  const endHold = () => {
    clearHoldTimer();
    setHolding(false);
    if (!holdSatisfiedRef.current) {
      setTapHint(true);
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
      hintTimerRef.current = window.setTimeout(() => {
        hintTimerRef.current = null;
        setTapHint(false);
      }, 1_600);
    }
  };

  const cancelHold = () => {
    clearHoldTimer();
    setHolding(false);
  };

  const handleConfirm = async () => {
    if (!hasPeeked || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await emitAck(CLIENT_EVENTS.ROLE_ACK, {});
      if (!res.ok) {
        setError(formatErrorCode(res.code, res.message));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (me.hasSubmittedCurrentAction) {
    return (
      <div className="flex h-full flex-col bg-[#111110]">
        {me.isHost && (
          <div className="flex justify-end border-b border-[#282622] px-5 py-1.5">
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-3 text-[12px] font-semibold text-[#f2ede4]"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          </div>
        )}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mx-auto mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-[#3b8c5e] text-[#f2ede4]">
            <Check className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </div>
          <h2 className="font-display text-[42px] leading-none tracking-[-0.02em] text-[#f2ede4]">
            You’re ready.
          </h2>
          <p className="mt-3 text-[14px] text-[#a19b91]">
            Waiting for other players ({readyCount} of {totalCount} ready).
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110]">
      <div className="flex items-center justify-between px-5 pt-4">
        <div className="w-16" />
        {me.isHost ? (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#33302b] px-3 text-[12px] font-semibold text-[#f2ede4]"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Host
          </button>
        ) : (
          <div className="h-12" />
        )}
      </div>

      <div className="px-6 text-center">
        <h1 className="font-display text-[42px] leading-none tracking-[-0.02em] text-[#f2ede4]">
          Your secret role
        </h1>
        <p className="mt-2 text-[13px] text-[#a19b91]">
          Keep your screen shielded from nearby eyes.
        </p>
      </div>

      {/* Physical Double-Framed Parlor Playing Card */}
      <div className="flex flex-col items-center gap-4 px-6">
        <div
          role="button"
          tabIndex={0}
          aria-label="Press and hold to reveal your secret role"
          onPointerDown={startHold}
          onPointerUp={endHold}
          onPointerCancel={cancelHold}
          onPointerLeave={cancelHold}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setHolding(true);
              setHasPeeked(true);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setHolding(false);
            }
          }}
          className={`relative h-[340px] w-full max-w-[272px] cursor-pointer touch-none overflow-hidden rounded-[16px] border border-[#3a362f] bg-[#1a1917] p-2.5 select-none ${
            tapHint ? 'animate-shake-x' : ''
          }`}
        >
          {/* Face-Down Sealed Print */}
          <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] border border-[#2f2c27] px-6 text-center">
            <span className="font-display text-[30px] tracking-[0.08em] text-[#f2ede4]">
              MAFIA
            </span>
            <span className="my-4 h-[1px] w-10 bg-[#3a362f]" aria-hidden="true" />
            <p className="text-[14px] font-medium text-[#a19b91]">Press and hold to peek</p>
            <p className="mt-1 text-[12px] text-[#6e6a62]">Hides instantly when you let go</p>
          </div>

          {/* Face-Up Secret Role — 320ms open, instant 0ms close */}
          <div
            aria-hidden={!holding}
            className={`absolute inset-2.5 flex flex-col justify-between rounded-[10px] border bg-[#f2ede4] p-5 text-[#111110] ${
              meta.border
            } ${holding ? 'reveal-curtain-open' : 'reveal-curtain-closed'}`}
          >
            <div className="flex items-start justify-between">
              <span className="font-display text-[26px] leading-none font-normal">
                {meta.corner}
              </span>
              <span className={`text-[11px] font-bold tracking-[0.08em] uppercase ${meta.teamText}`}>
                {meta.teamLabel}
              </span>
            </div>

            <div className="text-center">
              <h2 className="font-display text-[56px] leading-[0.9] tracking-[-0.02em] text-[#111110]">
                {meta.title}
              </h2>
              <p className="mx-auto mt-3 max-w-[190px] text-[13px] leading-snug text-[#3d3a35]">
                {meta.summary}
              </p>
            </div>

            <div className="flex items-end justify-between border-t border-[#d8d0c3] pt-2.5">
              <span className="text-[11px] font-medium text-[#5c5850]">
                {role === 'KILLER'
                  ? fellowKillerNames.length > 0
                    ? `With: ${fellowKillerNames.join(', ')}`
                    : 'Only you'
                  : 'Release to hide'}
              </span>
              <span className="font-display rotate-180 text-[26px] leading-none">
                {meta.corner}
              </span>
            </div>
          </div>
        </div>

        <p
          className={`min-h-[18px] text-[12px] font-medium ${
            tapHint ? 'text-[#c89b3c]' : 'text-[#6e6a62]'
          }`}
        >
          {tapHint
            ? 'Keep your finger pressed down to peek.'
            : hasPeeked
              ? 'Hold again anytime before confirming.'
              : 'No sound or vibration will play.'}
        </p>

        {error && (
          <p role="alert" className="flex items-center gap-2 text-[13px] font-medium text-[#ef8d82]">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>

      <div className="safe-bottom px-6 pt-4">
        <Button
          variant="bone"
          disabled={!hasPeeked}
          loading={submitting}
          onClick={() => {
            void handleConfirm();
          }}
        >
          I’ve seen my role — ready
        </Button>
      </div>
    </div>
  );
}
