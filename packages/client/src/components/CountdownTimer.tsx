export interface TimeBarProps {
  secondsLeft: number;
  totalSeconds: number;
  accent?: 'bone' | 'vermilion' | 'sage' | 'ochre';
}

const BAR_COLOR: Record<NonNullable<TimeBarProps['accent']>, string> = {
  bone: 'bg-[#f2ede4]',
  vermilion: 'bg-[#d43b2c]',
  sage: 'bg-[#3b8c5e]',
  ochre: 'bg-[#c89b3c]',
};

export function TimeBar({ secondsLeft, totalSeconds, accent = 'bone' }: TimeBarProps) {
  const fraction = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;

  return (
    <div className="h-[2px] w-full shrink-0 overflow-hidden bg-[#282622]" aria-hidden="true">
      <div
        className={`h-full w-full origin-left ${BAR_COLOR[accent]}`}
        style={{
          transform: `scaleX(${fraction})`,
          transition: 'transform 220ms linear',
        }}
      />
    </div>
  );
}

export interface CountdownTimerProps {
  secondsLeft: number;
  size?: 'sm' | 'md' | 'xl';
  urgentThresholdSec?: number;
  isPaused?: boolean;
  label?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountdownTimerProps['size']>, string> = {
  sm: 'text-[15px] font-medium',
  md: 'text-[20px] font-medium',
  xl: 'text-[68px] leading-none font-medium tracking-[-0.03em]',
};

export function formatClock(secondsLeft: number): string {
  const safe = Math.max(0, Math.floor(secondsLeft));
  const mins = Math.floor(safe / 60);
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function CountdownTimer({
  secondsLeft,
  size = 'md',
  urgentThresholdSec,
  isPaused = false,
  label = 'Time remaining',
}: CountdownTimerProps) {
  const isUrgent = urgentThresholdSec !== undefined && secondsLeft <= urgentThresholdSec;

  return (
    <span
      role="timer"
      aria-label={label}
      className={`font-mono tabular-nums transition-colors duration-150 ${SIZE_CLASSES[size]} ${
        isPaused ? 'text-[#a19b91]' : isUrgent ? 'text-[#d43b2c]' : 'text-[#f2ede4]'
      }`}
    >
      {formatClock(secondsLeft)}
    </span>
  );
}
