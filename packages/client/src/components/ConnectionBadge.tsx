import { Loader2, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../store/useGameStore.js';

export interface ConnectionBadgeProps {
  state: ConnectionState;
}

export function ConnectionBadge({ state }: ConnectionBadgeProps) {
  if (state === 'connected') {
    return null;
  }

  const isOffline = state === 'offline';
  const label =
    state === 'connecting'
      ? 'Connecting'
      : state === 'reconnecting'
        ? 'Reconnecting'
        : 'Offline';

  return (
    <div className="pointer-events-none relative z-50 flex shrink-0 justify-center px-3 pt-2 pb-1">
      <div
        role="status"
        aria-live="polite"
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-semibold shadow-md backdrop-blur-md ${
          isOffline
            ? 'border-[#9e3f35]/55 bg-[#241210]/95 text-[#ef8d82]'
            : 'border-ochre/35 bg-[#171512]/95 text-ochre'
        }`}
      >
        {isOffline ? (
          <WifiOff className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden="true" />
        ) : (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin" strokeWidth={2} aria-hidden="true" />
        )}
        <span>{label}</span>
      </div>
    </div>
  );
}
