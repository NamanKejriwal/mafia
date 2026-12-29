/**
 * S04 SleepingScreen — Ultra-dark neutral #090909 canvas.
 * ZERO animations, transitions, icons, timers, role colors, sounds, or haptics (SRS-CON-008, SRS-NFR-015).
 * Identical across Villagers, inactive roles, locked actors, and dead players.
 */
export function SleepingScreen() {
  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-sleep px-7 pb-[8svh] text-center select-none">
      {/* Static grayscale silhouettes. No phase-dependent detail or light changes. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 400 300"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[36%] w-full"
      >
        <defs>
          <radialGradient id="night-haze" cx="50%" cy="85%" r="75%">
            <stop stopColor="#242424" />
            <stop offset="1" stopColor="#090909" />
          </radialGradient>
        </defs>
        <path fill="url(#night-haze)" d="M0 0h400v300H0z" />
        <path fill="#141414" d="M0 185h24v-24h18v12h14v-23h24v38h26v-23h11v-15h14v-6h9v6h7v43h18v-17h22v14h18v-32h20v12h10v-35h6v-9h6l4-21 4 21h6v9h6v43h16v-18h10v-12h15v39h42v-17h30v-14h20v144H0Z" />
        <path fill="#0d0d0d" d="M0 149h19v-13h7v13h9v31h11v20h9v-66h4v-13h6l5-33 5 33h6v13h5v76h14v-24h23v31h26v-19h7v-6h13v6h8v33h24v-22h14v-8h11v8h8v18h36v-32h8v-13h21v23h11v-51h29v34h13v-26h18v-43h9v-8h16v8h5v181H0Z" />
        <path fill="#282828" d="M63 149h3v5h-3zm10 0h3v5h-3zm0 13h3v5h-3zm37 35h3v4h-3zm207-25h3v5h-3zm10 0h3v5h-3zm0 11h3v5h-3zm49-45h4v6h-4zm10 0h4v6h-4z" />
        <path fill="#090909" d="M0 198h25v-8h14v8h15v40h26v-9h37v24h39v-12h40v28h33v-10h16v-16h33v-10h12v-10h18v20h40v-33h29v-17h23v107H0Z" />
      </svg>
      <div className="relative">
        <h1 className="font-display text-[clamp(46px,14vw,62px)] leading-[0.98] tracking-[-0.025em] text-[#868480]">
          City is <em className="block">sleeping.</em>
        </h1>
        <p className="mx-auto mt-6 max-w-[24ch] text-[15px] leading-relaxed text-[#74736f]">
          Keep your eyes closed and wait for the voice.
        </p>
      </div>
    </div>
  );
}
