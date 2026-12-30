import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, Check, Drama, House, LockKeyhole, Search, Settings2, ShieldPlus, type LucideIcon } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
import { Button } from '../components/Button.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

const ROLE_META: Record<
  Role,
  { title: string; icon: LucideIcon; teamLabel: string; summary: string; border: string; teamText: string }
> = {
  KILLER: {
    title: 'Killer',
    icon: Drama,
    teamLabel: 'Mafia team',
    summary: 'Choose the same target as your teammate.',
    border: 'border-vermilion',
    teamText: 'text-danger-ink',
  },
  DOCTOR: {
    title: 'Doctor',
    icon: ShieldPlus,
    teamLabel: 'City team',
    summary: 'Protect one living player. You can choose yourself.',
    border: 'border-sage',
    teamText: 'text-success-ink',
  },
  POLICE: {
    title: 'Police',
    icon: Search,
    teamLabel: 'City team',
    summary: 'Check one player tonight. Only you see the result.',
    border: 'border-ochre',
    teamText: 'text-ochre',
  },
  VILLAGER: {
    title: 'Villager',
    icon: House,
    teamLabel: 'City team',
    summary: 'Sleep tonight. Listen and vote during the day.',
    border: 'border-[#c8c1b4]',
    teamText: 'text-stone',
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
  const RoleIcon = meta.icon;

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
      <div className="flex h-full flex-col bg-canvas">
        {me.isHost && (
          <div className="flex justify-end border-b border-hairline px-5 py-1.5">
            <button
              type="button"
              onClick={onOpenHostMenu}
              className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone"
            >
              <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Host
            </button>
          </div>
        )}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mx-auto mb-5 flex h-11 w-11 items-center justify-center rounded-full bg-sage text-bone">
            <Check className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </div>
          <h2 className="font-display text-[42px] leading-none tracking-[-0.02em] text-bone">
            {readyCount === totalCount ? 'Everyone is ready' : 'Role confirmed'}
          </h2>
          <p className="mt-3 text-[14px] text-stone">
            {readyCount === totalCount ? 'Wait for the night cue.' : `${readyCount} of ${totalCount} players ready`}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="ledger-scroll flex h-full flex-col justify-between gap-3 overflow-y-auto bg-canvas">
      <div className="flex items-center justify-between px-5 pt-4">
        <div className="w-16" />
        {me.isHost ? (
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="tactile-press inline-flex min-h-[48px] cursor-pointer items-center gap-1.5 rounded-panel border border-edge px-3 text-[12px] font-semibold text-bone"
          >
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Host
          </button>
        ) : (
          <div className="h-12" />
        )}
      </div>

      <div className="px-6 text-center">
        <h1 className="font-display text-[42px] leading-none tracking-[-0.02em] text-bone">
          Your secret role
        </h1>
        <p className="mt-2 text-[13px] text-stone">
          Shield your screen before you reveal your role.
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
          onBlur={cancelHold}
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
          className={`relative h-[clamp(272px,40svh,340px)] shrink-0 w-full max-w-[290px] cursor-pointer touch-none overflow-hidden rounded-panel border border-[#3a362f] bg-surface p-2.5 select-none ${
            tapHint ? 'animate-shake-x' : ''
          }`}
        >
          {/* Covered card */}
          <div className="flex h-full w-full flex-col items-center justify-center rounded-panel border border-edge px-6 text-center">
            <LockKeyhole className="mb-5 size-9 text-ochre" strokeWidth={1.25} aria-hidden="true" />
            <p className="text-[14px] font-medium text-stone">Hold to reveal your role</p>
            <p className="mt-1 text-[12px] text-dim">Release to hide</p>
          </div>

          {/* Face-Up Secret Role — 320ms open, instant 0ms close */}
          <div
            aria-hidden={!holding}
            className={`absolute inset-2.5 flex flex-col justify-between rounded-panel border bg-surface p-4 text-bone ${
              meta.border
            } ${holding ? 'reveal-curtain-open' : 'reveal-curtain-closed'}`}
          >
            <div className="text-center">
              <span className={`text-[11px] font-bold tracking-[0.04em] ${meta.teamText}`}>
                {meta.teamLabel}
              </span>
            </div>

            <div className="text-center">
              <RoleIcon className={`mx-auto mb-3 size-11 ${meta.teamText}`} strokeWidth={1.25} aria-hidden="true" />
              <h2 className="font-display text-[clamp(38px,10vw,50px)] leading-none tracking-[-0.02em] text-bone">
                {meta.title}
              </h2>
              <p className="mx-auto mt-3 max-w-[190px] text-[13px] leading-snug text-stone">
                {role === 'KILLER'
                  ? fellowKillerNames.length === 0
                    ? 'Wake at night to choose a target.'
                    : fellowKillerNames.length === 1
                      ? 'Choose the same target as your teammate.'
                      : 'Choose the same target as your teammates.'
                  : meta.summary}
              </p>
            </div>

            <div className="text-center border-t border-hairline pt-2.5">
              <span className="text-[11px] font-medium text-stone">
                {role === 'KILLER'
                  ? fellowKillerNames.length > 0
                    ? `Teammates: ${fellowKillerNames.join(', ')}`
                    : 'Only you'
                  : 'Release to hide'}
              </span>
              </div>
          </div>
        </div>

        <p
          className={`min-h-[18px] text-[12px] font-medium ${
            tapHint ? 'text-ochre' : 'text-dim'
          }`}
        >
          {tapHint
            ? 'Keep your finger pressed down to peek.'
            : hasPeeked
              ? 'Hold again anytime before confirming.'
              : ''}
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
          I’ve seen my role
        </Button>
      </div>
    </div>
  );
}
