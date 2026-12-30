import { useEffect, useState, type PointerEvent } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import type { ClientGameSnapshot, Role } from '@mafia/shared';
import { RoleCardStage } from './RoleCardStage.js';

const ROLE_SUMMARIES: Record<Role, string> = {
  KILLER: 'Blend in by day. Pick the same target at night.',
  DOCTOR: 'Protect one living player each night. You can save yourself.',
  POLICE: 'Investigate one player each night. Only you see the results.',
  VILLAGER: 'Listen, discuss, and vote out the Killers.',
};

export interface RolePeekDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: ClientGameSnapshot;
}

/**
 * Day-time hold-to-peek private role & Police investigation notebook.
 * Opens covered; snaps closed in 0ms on release/cancel/blur.
 * Never persists anything to localStorage.
 */
export function RolePeekDrawer({ open, onClose, snapshot }: RolePeekDrawerProps) {
  const [holding, setHolding] = useState(false);

  useEffect(() => {
    if (!open) {
      setHolding(false);
    }
  }, [open]);

  if (!open || !snapshot.me.isAlive || !snapshot.me.role) {
    return null;
  }

  const role = snapshot.me.role;
  const fellowKillerNames =
    role === 'KILLER' && snapshot.me.fellowKillerIds
      ? snapshot.me.fellowKillerIds
          .map((id) => snapshot.players.find((p) => p.id === id)?.displayName)
          .filter((name): name is string => Boolean(name))
      : [];
  const investigations =
    role === 'POLICE' ? (snapshot.me.myInvestigations ?? []) : [];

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
    <div
      role="dialog"
      aria-modal="true"
      aria-label="My role and notes"
      className="absolute inset-0 z-50 flex flex-col justify-end"
    >
      <div
        aria-hidden="true"
        onClick={() => {
          setHolding(false);
          onClose();
        }}
        className="absolute inset-0 bg-black/80"
      />

      <div className="animate-sheet-up ledger-scroll safe-bottom relative z-10 max-h-[90dvh] overflow-y-auto rounded-t-[18px] border-t border-edge bg-surface px-4 pt-3 sm:px-5">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#3f3b35]" aria-hidden="true" />

        <div className="mb-3 flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
          <div className="min-w-0">
            <h2 className="font-display text-[clamp(22px,7vw,28px)] leading-none tracking-[-0.02em] text-bone">
              Private card
            </h2>
            <p className="mt-1 text-[12px] text-stone">
              Shield your screen, then hold to peek.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close private card"
            onClick={() => {
              setHolding(false);
              onClose();
            }}
            className="tactile-press flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-stone hover:bg-hover hover:text-bone"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <RoleCardStage
          role={role}
          holding={holding}
          compact
          summary={ROLE_SUMMARIES[role]}
          ariaLabel="Press and hold to view your role and private notes"
          onHoldStart={startHold}
          onHoldEnd={endHold}
          onHoldCancel={endHold}
          onKeyDown={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setHolding(true);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              setHolding(false);
            }
          }}
          extraSlot={
            role === 'KILLER' ? (
              <div className="rounded-[6px] border border-white/10 bg-black/30 px-2.5 py-1.5 text-center">
                <p className="text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">
                  Living teammates
                </p>
                <p className="mt-0.5 text-[12px] font-medium text-bone">
                  {fellowKillerNames.length > 0 ? fellowKillerNames.join(', ') : 'Only you'}
                </p>
              </div>
            ) : role === 'POLICE' ? (
              <div className="rounded-[6px] border border-white/10 bg-black/30 px-2.5 py-2 text-left">
                <p className="mb-1 text-[10px] font-semibold tracking-[0.12em] text-stone uppercase">
                  Your checks
                </p>
                {investigations.length === 0 ? (
                  <p className="text-[11px] text-stone">No investigations yet.</p>
                ) : (
                  <ul className="ledger-scroll max-h-[150px] space-y-1 overflow-y-auto pr-1">
                    {investigations.map((inv) => (
                      <li
                        key={`${inv.nightNumber}-${inv.targetId}`}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate text-bone">
                          <span className="font-mono text-dim">N{inv.nightNumber}</span>{' '}
                          {inv.targetName}
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 font-semibold ${
                            inv.isKiller ? 'text-[#ef8d82]' : 'text-[#7dd3a2]'
                          }`}
                        >
                          {inv.isKiller ? (
                            <AlertTriangle className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
                          ) : (
                            <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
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
      </div>
    </div>
  );
}
