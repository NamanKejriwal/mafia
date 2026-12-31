/**
 * S04 SleepingScreen — True OLED black #000000 canvas with low-glare static text.
 * ZERO animations, transitions, icons, timers, role colors, sounds, or haptics (SRS-CON-008, SRS-NFR-015).
 * Identical across Villagers, inactive roles, locked actors, and dead players.
 */
export function SleepingScreen() {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-sleep px-6 pb-[8svh] text-center select-none">
      {/* Ultra-dim static grayscale silhouettes. No phase-dependent detail or light changes. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 400 300"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[36%] w-full"
      >
        <path fill="#0b0b0b" d="M0 185h24v-24h18v12h14v-23h24v38h26v-23h11v-15h14v-6h9v6h7v43h18v-17h22v14h18v-32h20v12h10v-35h6v-9h6l4-21 4 21h6v9h6v43h16v-18h10v-12h15v39h42v-17h30v-14h20v144H0Z" />
        <path fill="#080808" d="M0 149h19v-13h7v13h9v31h11v20h9v-66h4v-13h6l5-33 5 33h6v13h5v76h14v-24h23v31h26v-19h7v-6h13v6h8v33h24v-22h14v-8h11v8h8v18h36v-32h8v-13h21v23h11v-51h29v34h13v-26h18v-43h9v-8h16v8h5v181H0Z" />
        <path fill="#000000" d="M0 198h25v-8h14v8h15v40h26v-9h37v24h39v-12h40v28h33v-10h16v-16h33v-10h12v-10h18v20h40v-33h29v-17h23v107H0Z" />
      </svg>
      <div className="relative">
        <h1 className="font-display text-balance text-[clamp(36px,11vw,52px)] leading-[1.06] font-semibold tracking-[-0.02em] text-[#6e685f]">
          City is sleeping.
        </h1>
        <p className="mx-auto mt-4 max-w-[26ch] text-[15px] leading-relaxed text-[#7d7468]">
          Keep your eyes closed and wait for the next cue.
        </p>
      </div>
    </div>
  );
}
