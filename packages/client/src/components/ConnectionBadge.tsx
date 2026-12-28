import { Loader2, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../store/useGameStore.js';

export interface ConnectionBadgeProps {
  state: ConnectionState;
}

export function ConnectionBadge({ state }: ConnectionBadgeProps) {
  if (state === 'connected') {
    return null;
  }

  const label =
    state === 'connecting'
      ? 'Connecting...'
      : state === 'reconnecting'
        ? 'Reconnecting...'
        : 'Offline';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute top-1 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[#3a362f] bg-[#1a1917] px-3 py-1.5 text-[12px] font-medium text-[#c89b3c]"
    >
      {state === 'offline' ? (
        <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{label}</span>
    </div>
  );
}
