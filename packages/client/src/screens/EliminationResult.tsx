import type { GameMode, PublicHistoryEntry } from '@mafia/shared';

const outcomes = {
  caught: { title: 'Killer caught', detail: 'was voted out.', color: '#ef8d82' },
  vote: { title: 'Vote result', detail: 'was voted out.', color: '#dbad57' },
  night: { title: 'Killed at night', detail: 'was killed last night.', color: '#a1b9da' },
};

export function Emblem({ kind }: { kind: keyof typeof outcomes | 'ballot' | 'candle' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 100" className="mx-auto h-[clamp(76px,14svh,120px)]">
      <path d="M5 50h56m118 0h56" stroke="currentColor" opacity=".4" />
      <path d="m62 50 4-4 4 4-4 4zm108 0 4-4 4 4-4 4z" fill="currentColor" />
      <circle cx="120" cy="50" r="45" fill="currentColor" fillOpacity=".07" stroke="currentColor" strokeOpacity=".36" />
      {kind === 'caught' ? (
        <g fill="currentColor" fillRule="evenodd">
          {/* A broken masquerade mask */}
          <path d="M82 34q15-6 37 7l-7 12 6 4-8 11Q83 69 82 34Zm9 9q6 15 19 11-6-10-19-11Z" />
          <path d="M158 34q-15-6-33 7l-7 10 6 5-6 13 12-1q27 1 28-34Zm-9 9q-6 15-19 11 6-10 19-11Z" />
          <path d="m134 18-10 16m-10 39-9 11" stroke="currentColor" strokeWidth="2" />
        </g>
      ) : kind === 'candle' ? (
        <g fill="currentColor">
          <path d="M105 43q7-6 16-2t14-1v37h-30Z" />
          <path d="M97 80h46m-23-40v-6" stroke="currentColor" strokeWidth="2" />
          <path d="M119 30c-15-10 19-11 4-20m2 21q8-3 6-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M108 47q5-3 5 4v8q4 6 5-1v-8q3-6 7 0" fill="none" stroke="#111110" strokeWidth="1.5" />
        </g>
      ) : kind === 'ballot' ? (
        <g fill="currentColor" fillRule="evenodd">
          <path d="M89 26l31-6-9 19 5 8-13 11 6 17-13 2Zm7 6 13-3-1 4-11 2Zm2 9 9-2-1 4-8 1Z" />
          <path d="M128 23l23 5-10 50-26-5-5-13 14-12-6-10Zm-5 33 5 8 13-13-3-3-9 9-3-4Z" />
          <path d="m85 52-7 3m10 5-5 6m69-24 7-4m-7 11 9 1" stroke="currentColor" strokeWidth="2" />
        </g>
      ) : kind === 'vote' ? (
        <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M90 58h60v21H90zM90 58l9-11h42l9 11" fill="none" />
          <path d="m101 29 31-10 10 33h-34z" fill="currentColor" />
          <path d="m114 37 7 5 7-13" fill="none" stroke="#111110" strokeWidth="3" />
        </g>
      ) : (
        <g fill="currentColor">
          <path d="M126 16a23 23 0 1 0 20 32 26 26 0 0 1-20-32Z" />
          <path d="m142 20 1.5 6 5 1-5 1.5-1.5 6-1.5-6-5-1.5 5-1zM94 35l1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />
          <path d="M87 70l13-12 10 9 12-15 13 15 8-6 12 10M93 65v10h56v-9" stroke="currentColor" strokeWidth="2" fill="#111110" />
          <path d="M100 67h3v5h-3zm20-4h4v9h-4zm21 5h3v4h-3z" />
        </g>
      )}
    </svg>
  );
}

// Use only public evidence. A hidden vote must look identical for every role.
export function EliminationResult({ outcome, mode }: { outcome: PublicHistoryEntry; mode: GameMode }) {
  const kind = outcome.kind === 'NIGHT_OUTCOME' ? 'night'
    : mode === 'CLASSIC' && outcome.revealedRole === 'KILLER' ? 'caught' : 'vote';
  const { title, detail, color } = outcomes[kind];
  return (
    <section role="status" className="text-center" style={{ color }}>
      <Emblem kind={kind} />
      <p className="mt-3 text-[12px] font-semibold tracking-[0.04em]">{title}</p>
      <h1 className="mt-2 font-display text-[clamp(40px,13vw,60px)] leading-none text-bone [overflow-wrap:anywhere]">
        {outcome.eliminatedPlayerName}
        <span className="mt-1 block text-[28px] leading-tight text-[#d8d2c8]">{detail}</span>
      </h1>
      {kind !== 'caught' && (
        <p className="mt-3 text-[13px] text-stone">
          {kind === 'vote' && mode === 'MASKED' ? 'Roles stay hidden until game over.' : 'Role hidden'}
        </p>
      )}
    </section>
  );
}
