import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, Check, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
import { nextRoleRevealKeyboardState } from '../components/a11y.js';
import { Button } from '../components/Button.js';
import { RoleCardStage } from '../components/RoleCardStage.js';
import { emitAck, formatErrorCode } from '../net/socketClient.js';

export interface RoleRevealScreenProps {
  snapshot: ClientGameSnapshot;
  onOpenHostMenu: () => void;
}

const HOLD_THRESHOLD_MS = 250;

export function RoleRevealScreen({ snapshot, onOpenHostMenu }: RoleRevealScreenProps) {
  const { me, players } = snapshot;
  const role: Role = me.role ?? 'VILLAGER';

  const [holding, setHolding] = useState(false);
  const [charging, setCharging] = useState(false);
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
    const hideRole = () => {
      cancelHold();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        hideRole();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', hideRole);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', hideRole);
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
  const isConfirmed = me.hasSubmittedCurrentAction;

  const startHold = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      clearHoldTimer();
      setCharging(false);
      setHolding(false);
      return;
    }
    setTapHint(false);
    setCharging(true);
    holdSatisfiedRef.current = false;
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      holdSatisfiedRef.current = true;
      setCharging(false);
      setHolding(true);
      setHasPeeked(true);
    }, HOLD_THRESHOLD_MS);
  };

  // Instant 0ms snap-mask on release (zero peeking frames)
  const endHold = () => {
    clearHoldTimer();
    setCharging(false);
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
    setCharging(false);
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

  return (
    <div className="ledger-scroll flex h-full flex-col justify-between gap-2 overflow-y-auto bg-canvas">
      {/* Consistent top header with circular Host icon button */}
      <header className="flex shrink-0 items-center justify-end px-4 py-2">
        {me.isHost ? (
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

      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="font-display text-balance text-[clamp(28px,8.5vw,38px)] leading-tight font-semibold text-bone">
          {isConfirmed
            ? readyCount === totalCount
              ? 'Everyone is ready'
              : 'Role confirmed'
            : 'Your secret role'}
        </h1>

        {isConfirmed ? (
          <div className="animate-fade-up flex w-full max-w-[300px] flex-col items-center justify-center rounded-[20px] border border-success-border bg-surface px-6 py-10">
            <div className="animate-stamp-settle mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-success-border bg-success-surface text-success-ink">
              <Check className="check-spring h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
            </div>
            <p
              key={`${readyCount}-${totalCount}`}
              className="tactile-pop font-mono tabular-nums text-[15px] font-medium text-stone"
            >
              {readyCount === totalCount ? 'Night begins now' : `${readyCount} / ${totalCount} ready`}
            </p>
            <div aria-hidden="true" className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
              <div
                className="h-full w-full origin-left rounded-full bg-sage transition-transform duration-300"
                style={{
                  transform: `scaleX(${totalCount > 0 ? Math.max(0, Math.min(1, readyCount / totalCount)) : 0})`,
                }}
              />
            </div>
          </div>
        ) : (
          <>
            <RoleCardStage
              role={role}
              holding={holding}
              charging={charging}
              tapHint={tapHint}
              minimal
              onHoldStart={startHold}
              onHoldEnd={endHold}
              onHoldCancel={cancelHold}
              onKeyDown={(e) => {
                const { nextHolding, handled } = nextRoleRevealKeyboardState(
                  holding,
                  e.key,
                  e.repeat,
                );
                if (!handled) return;
                e.preventDefault();
                setHolding(nextHolding);
                if (nextHolding) setHasPeeked(true);
              }}
              ariaLabel="Press and hold, or press Space or Enter to toggle your secret role"
              srDetail={
                role === 'KILLER' && fellowKillerNames.length > 0
                  ? `With ${fellowKillerNames.join(', ')}`
                  : role === 'JESTER'
                    ? 'Get voted out during the day to win solo.'
                    : undefined
              }
              footerSlot={
                role === 'KILLER' && fellowKillerNames.length > 0 ? (
                  <span className="break-words text-[13px] font-medium text-danger-ink">
                    With {fellowKillerNames.join(', ')}
                  </span>
                ) : role === 'JESTER' ? (
                  <span className="break-words text-[13px] font-medium text-jester-ink">
                    Get voted out during the day to win solo.
                  </span>
                ) : undefined
              }
            />

            <p
              className={`min-h-[20px] text-[13px] font-medium ${
                tapHint ? 'text-ochre' : 'text-dim'
              }`}
            >
              {tapHint
                ? 'Keep holding to reveal your card.'
                : hasPeeked
                  ? 'Hold anytime before confirming.'
                  : 'Hold the card above to unlock.'}
            </p>

            {error && (
              <p role="alert" className="flex items-center gap-2 text-[13px] font-medium text-danger-ink">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="break-words">{error}</span>
              </p>
            )}
          </>
        )}
      </div>

      <footer className="safe-bottom shrink-0 px-4 pt-2">
        {!isConfirmed ? (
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
        ) : (
          <div className="min-h-[52px]" aria-hidden="true" />
        )}
      </footer>
    </div>
  );
}
