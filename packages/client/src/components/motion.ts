const MAX_MOTION_KEYS = 64;
const playedKeys = new Set<string>();
const keyOrder: string[] = [];

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

/**
 * Deduplicates one-shot dramatic gameplay animations by authoritative event key
 * (roomCode + round/phase/outcome) so reconnects or repeated snapshots never replay them.
 */
export function shouldPlayMotionOnce(key: string): boolean {
  if (!key) return true;
  if (playedKeys.has(key)) return false;
  playedKeys.add(key);
  keyOrder.push(key);
  if (keyOrder.length > MAX_MOTION_KEYS) {
    const oldest = keyOrder.shift();
    if (oldest !== undefined) {
      playedKeys.delete(oldest);
    }
  }
  return true;
}

export function resetMotionHistory(): void {
  playedKeys.clear();
  keyOrder.length = 0;
}
