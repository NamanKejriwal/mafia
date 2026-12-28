interface TimeBarProps {
  secondsLeft: number;
  totalSeconds: number;
  accent?: 'bone' | 'vermilion' | 'sage' | 'ochre';
}

const BAR_COLOR = {
  bone: 'bg-[#f2ede4]',
  vermilion: 'bg-[#d43b2c]',
  sage: 'bg-[#3b8c5e]',
  ochre: 'bg-[#c89b3c]',
};

export function TimeBar({
  secondsLeft,
  totalSeconds,
  accent = 'bone',
}: TimeBarProps) {
  const fraction =
    totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;

  return (
    <div className="h-[2px] w-full overflow-hidden bg-[#282622]">
      <div
        className={`h-full w-full origin-left ${BAR_COLOR[accent]}`}
        style={{
          transform: `scaleX(${fraction})`,
          transition: 'transform 1000ms linear',
        }}
      />
    </div>
  );
}
