/**
 * S04 SleepingScreen — Ultra-dark neutral #090909 canvas.
 * ZERO animations, transitions, icons, timers, role colors, sounds, or haptics (SRS-CON-008, SRS-NFR-015).
 * Identical across Villagers, inactive roles, locked actors, and dead players.
 */
export function SleepingScreen() {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-[#090909] px-8 text-center select-none">
      <h1 className="font-display text-[40px] leading-tight tracking-[-0.01em] text-[#7a766e]">
        City is sleeping.
      </h1>
      <p className="mt-2 max-w-[220px] text-[13px] leading-relaxed text-[#4f4c46]">
        Keep your eyes closed and wait for the voice.
      </p>
    </div>
  );
}
