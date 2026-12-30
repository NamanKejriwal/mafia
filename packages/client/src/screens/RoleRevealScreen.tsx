import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, Check, Settings2 } from 'lucide-react';
import { CLIENT_EVENTS, type ClientGameSnapshot, type Role } from '@mafia/shared';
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
          <div className="animate-stamp-settle mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-sage/60 bg-sage/20 text-success-ink">
            <Check className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
          </div>
          <h2 className="font-display text-[clamp(30px,9.5vw,42px)] leading-none tracking-[-0.02em] text-bone">
            {readyCount === totalCount ? 'Everyone is ready' : 'Role confirmed'}
          </h2>
          <p className="mt-3 font-mono tabular-nums text-[13px] text-stone">
            {readyCount === totalCount ? 'Night begins now' : `${readyCount} / ${totalCount} ready`}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="ledger-scroll flex h-full flex-col justify-between gap-2 overflow-y-auto bg-canvas">
      <div className="flex items-center justify-between px-5 pt-3">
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

      <div className="px-4 text-center sm:px-6">
        <h1 className="font-display text-[clamp(28px,9vw,40px)] leading-none tracking-[-0.02em] text-bone">
          Your secret role
        </h1>
      </div>

      <div className="flex flex-col items-center gap-3 px-4 sm:px-6">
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
          footerSlot={
            role === 'KILLER' && fellowKillerNames.length > 0 ? (
              <span className="text-[11px] font-medium text-[#e0b8b2]">
                With {fellowKillerNames.join(', ')}
              </span>
            ) : undefined
          }
        />

        <p
          className={`min-h-[16px] text-[12px] font-medium ${
            tapHint ? 'text-ochre' : 'text-dim'
          }`}
        >
          {tapHint
            ? 'Keep holding to reveal your card.'
            : hasPeeked
              ? 'Hold anytime before confirming.'
              : ''}
        </p>

        {error && (
          <p role="alert" className="flex items-center gap-2 text-[13px] font-medium text-[#ef8d82]">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>

      <div className="safe-bottom px-4 pt-2 sm:px-6">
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
