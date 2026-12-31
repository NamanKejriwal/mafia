export interface TimeBarProps {
  secondsLeft: number;
  totalSeconds: number;
  accent?: 'bone' | 'vermilion' | 'sage' | 'ochre';
}

const BAR_COLOR: Record<NonNullable<TimeBarProps['accent']>, string> = {
  bone: 'bg-bone',
  vermilion: 'bg-vermilion',
  sage: 'bg-sage',
  ochre: 'bg-ochre',
};

export function TimeBar({ secondsLeft, totalSeconds, accent = 'bone' }: TimeBarProps) {
  const fraction = totalSeconds > 0 ? Math.max(0, Math.min(1, secondsLeft / totalSeconds)) : 0;

  return (
    <div className="h-[2px] w-full shrink-0 overflow-hidden bg-hairline" aria-hidden="true">
      <div
        className={`game-progress h-full w-full origin-left ${BAR_COLOR[accent]}`}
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
  urgentLabel?: string;
  isPaused?: boolean;
  label?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountdownTimerProps['size']>, string> = {
  sm: 'text-[15px] font-medium',
  md: 'text-[20px] font-medium',
  xl: 'text-[clamp(40px,12vw,54px)] leading-none font-medium tracking-[-0.03em]',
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
  urgentLabel,
  isPaused = false,
  label = 'Time remaining',
}: CountdownTimerProps) {
  const isUrgent = urgentThresholdSec !== undefined && secondsLeft <= urgentThresholdSec;

  return (
    <span className="inline-flex items-baseline gap-2">
      <span
        role="timer"
        aria-label={label}
        className={`font-mono tabular-nums transition-colors duration-150 ${SIZE_CLASSES[size]} ${
          isPaused ? 'text-stone' : isUrgent ? 'text-danger-ink' : 'text-bone'
        }`}
      >
        {formatClock(secondsLeft)}
      </span>
      {isUrgent && !isPaused && urgentLabel && (
        <span className="text-[12px] font-semibold text-danger-ink">{urgentLabel}</span>
      )}
    </span>
  );
}
