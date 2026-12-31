import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../store/useGameStore.js';

export interface ConnectionBadgeProps {
  state: ConnectionState;
}

export function ConnectionBadge({ state }: ConnectionBadgeProps) {
  const prevStateRef = useRef<ConnectionState>(state);
  const [showRecovered, setShowRecovered] = useState(false);

  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;

    if ((prev === 'reconnecting' || prev === 'offline') && state === 'connected') {
      setShowRecovered(true);
      const timer = window.setTimeout(() => setShowRecovered(false), 1_500);
      return () => window.clearTimeout(timer);
    }
    if (state !== 'connected') {
      setShowRecovered(false);
    }
    return undefined;
  }, [state]);

  if (state === 'connected' && !showRecovered) {
    return null;
  }

  const isRecovered = state === 'connected' && showRecovered;
  const isOffline = state === 'offline';
  const label = isRecovered
    ? 'Back online'
    : state === 'connecting'
      ? 'Connecting'
      : state === 'reconnecting'
        ? 'Reconnecting'
        : 'Offline';

  return (
    <div className="pointer-events-none relative z-50 flex shrink-0 justify-center px-4 pt-2 pb-1">
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold ${
          isRecovered
            ? 'tactile-pop border-success-border bg-success-surface text-success-ink'
            : isOffline
              ? 'animate-fade-up border-danger-border bg-danger-surface text-danger-ink'
              : 'animate-fade-up border-ochre-border bg-ochre-surface text-ochre'
        }`}
      >
        {isRecovered ? (
          <Check className="check-spring h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
        ) : isOffline ? (
          <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
        )}
        <span>{label}</span>
      </div>
    </div>
  );
}
