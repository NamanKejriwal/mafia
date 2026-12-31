export type EmblemKind = 'caught' | 'notKiller' | 'vote' | 'night' | 'ballot' | 'candle';

export function GameEmblem({ kind }: { kind: EmblemKind }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 100"
      className="mx-auto h-[clamp(72px,14svh,104px)] w-full max-w-[240px]"
    >
      <path d="M12 50h50m116 0h50" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
      <circle
        cx="120"
        cy="50"
        r="40"
        fill="currentColor"
        fillOpacity="0.06"
        stroke="currentColor"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      {kind === 'caught' ? (
        <g>
          <path
            className="mask-left"
            d="M84 35q15-6 35 7l-7 11 6 4-8 10Q85 68 84 35Zm9 9q6 14 18 10-6-9-18-10Z"
            fill="currentColor"
            fillRule="evenodd"
          />
          <path
            className="mask-right"
            d="M156 35q-15-6-31 7l-7 10 6 4-6 12 11-1q26 1 27-32Zm-9 9q-6 14-18 10 6-9 18-10Z"
            fill="currentColor"
            fillRule="evenodd"
          />
          <path
            className="mask-crack"
            d="m132 20-9 15 4 7-7 15 5 7-8 15"
            fill="none"
            stroke="#ead2a7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : kind === 'candle' ? (
        <g fill="currentColor">
          <path d="M106 44q7-5 15-2t13-1v35h-28Z" />
          <path d="M98 78h44m-22-36v-6" stroke="currentColor" strokeWidth="2" />
          <path
            className="candle-flame"
            d="M120 32c-13-9 17-10 4-18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      ) : kind === 'ballot' ? (
        <g fill="currentColor" fillRule="evenodd">
          <path d="M92 28l28-5-8 17 4 7-11 10 5 15-12 2Z" />
          <path d="M127 25l21 5-9 45-23-5-5-11 13-11-5-9Zm-4 30 4 7 12-12-3-3-8 8-3-3Z" />
        </g>
      ) : kind === 'vote' ? (
        <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M92 58h56v19H92zM92 58l8-10h40l8 10" fill="none" />
          <path d="m103 31 28-9 9 30h-31z" fill="currentColor" />
          <path d="m115 39 6 4 6-11" fill="none" stroke="#12110f" strokeWidth="2.5" />
        </g>
      ) : (
        <g fill="currentColor">
          <path d="M125 20a21 21 0 1 0 18 29 24 24 0 0 1-18-29Z" />
          <path
            d="M90 68l12-11 9 8 11-13 12 13 7-5 11 8M96 63v9h48v-8"
            stroke="currentColor"
            strokeWidth="2"
            fill="#12110f"
          />
        </g>
      )}
    </svg>
  );
}
