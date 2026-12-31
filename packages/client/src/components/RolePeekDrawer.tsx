import { useEffect, useState, type PointerEvent } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { ClientGameSnapshot, Role } from '@mafia/shared';
import { nextRoleRevealKeyboardState } from './a11y.js';
import { BottomSheet } from './BottomSheet.js';
import { RoleCardStage } from './RoleCardStage.js';

const ROLE_SUMMARIES: Record<Role, string> = {
  KILLER: 'Blend in by day and pick the same target at night.',
  DOCTOR: 'Protect one living player each night, including yourself.',
  POLICE: 'Investigate one player each night to learn if they are a Killer.',
  VILLAGER: 'Listen, discuss, and vote out the Killers.',
  JESTER: 'Get voted out during the day to win solo.',
};

export interface RolePeekDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: ClientGameSnapshot;
}

/**
 * Day-time hold-to-peek private role & Police investigation notebook.
 * Opens covered; snaps closed in 0ms on release/cancel/blur/drag.
 * Never persists anything to localStorage.
 */
export function RolePeekDrawer({ open, onClose, snapshot }: RolePeekDrawerProps) {
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    if (!open) {
      setHolding(false);
      return undefined;
    }
    const hideRole = () => {
      setHolding(false);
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
    };
  }, [open]);

  if (!snapshot.me.isAlive || !snapshot.me.role) {
    return null;
  }

  const role = snapshot.me.role;
  const fellowKillerNames =
    role === 'KILLER' && snapshot.me.fellowKillerIds
      ? snapshot.me.fellowKillerIds
          .map((id) => snapshot.players.find((p) => p.id === id)?.displayName)
          .filter((name): name is string => Boolean(name))
      : [];
  const investigations = role === 'POLICE' ? (snapshot.me.myInvestigations ?? []) : [];

  const startHold = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) {
      setHolding(false);
      return;
    }
    setHolding(true);
  };

  const endHold = () => {
    setHolding(false);
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        setHolding(false);
        onClose();
      }}
      onDragStart={() => setHolding(false)}
      ariaLabel="My role"
      title="My role"
      subtitle="Shield your screen, then hold to peek."
      closeLabel="Close My role"
      maxHeightClass="max-h-[min(90svh,calc(var(--visible-height,100svh)-env(safe-area-inset-top,0px)-16px))]"
    >
      <RoleCardStage
        role={role}
        holding={holding}
        compact
        summary={ROLE_SUMMARIES[role]}
        ariaLabel="Press and hold, or press Space or Enter to toggle your role and private notes"
        onHoldStart={startHold}
        onHoldEnd={endHold}
        onHoldCancel={endHold}
        onKeyDown={(e) => {
          const { nextHolding, handled } = nextRoleRevealKeyboardState(
            holding,
            e.key,
            e.repeat,
          );
          if (!handled) return;
          e.preventDefault();
          setHolding(nextHolding);
        }}
        extraSlot={
          role === 'KILLER' ? (
            <div className="rounded-[8px] border border-danger-border bg-sleep/40 px-3 py-2 text-center">
              <p className="text-[12px] font-semibold text-dim">Living teammates</p>
              <p className="mt-0.5 break-words text-[13px] font-medium text-bone">
                {fellowKillerNames.length > 0 ? fellowKillerNames.join(', ') : 'Only you'}
              </p>
            </div>
          ) : role === 'POLICE' ? (
            <div className="rounded-[8px] border border-ochre-border bg-sleep/40 px-3 py-2 text-left">
              <p className="mb-1.5 text-[12px] font-semibold text-dim">Your checks</p>
              {investigations.length === 0 ? (
                <p className="text-[12px] text-stone">No investigations yet.</p>
              ) : (
                <ul className="ledger-scroll max-h-[150px] space-y-1.5 overflow-y-auto pr-1">
                  {investigations.map((inv) => (
                    <li
                      key={`${inv.nightNumber}-${inv.targetId}`}
                      className="flex items-start justify-between gap-2 text-[12px]"
                    >
                      <span className="min-w-0 break-words text-bone">
                        <span className="font-mono tabular-nums mr-1.5 text-dim">
                          N{inv.nightNumber}
                        </span>
                        {inv.targetName}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 font-semibold ${
                          inv.isKiller ? 'text-danger-ink' : 'text-success-ink'
                        }`}
                      >
                        {inv.isKiller ? (
                          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <Check className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
                        )}
                        {inv.isKiller ? 'Killer' : 'Clear'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : undefined
        }
      />
    </BottomSheet>
  );
}
