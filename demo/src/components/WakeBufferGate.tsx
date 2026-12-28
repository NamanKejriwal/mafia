import { useEffect, useState } from 'react';
import { TactileButton } from './TactileButton';
import { TimeBar } from './TimeBar';

interface WakeBufferGateProps {
  roleLabel: string;
  onReady: () => void;
  initialSeconds?: number;
}

export function WakeBufferGate({
  roleLabel,
  onReady,
  initialSeconds = 5,
}: WakeBufferGateProps) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    setSecondsLeft(initialSeconds);
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [initialSeconds]);

  useEffect(() => {
    if (secondsLeft === 0) {
      const t = window.setTimeout(onReady, 220);
      return () => window.clearTimeout(t);
    }
  }, [secondsLeft, onReady]);

  return (
    <div className="flex h-full flex-col justify-between bg-[#111110]">
      <TimeBar secondsLeft={secondsLeft} totalSeconds={initialSeconds} accent="ochre" />

      <div className="flex flex-1 flex-col justify-center px-6">
        <h2 className="font-display text-[48px] leading-[0.98] tracking-[-0.02em] text-[#f2ede4]">
          {roleLabel} wake up.
        </h2>
        <div className="mt-8 flex items-baseline gap-3 border-t border-[#282622] pt-6">
          <span className="font-mono tabular-nums text-[64px] leading-none font-medium text-[#f2ede4]">
            {secondsLeft}
          </span>
          <span className="text-[14px] text-[#a19b91]">
            seconds before screen opens automatically
          </span>
        </div>
        <p className="mt-4 max-w-[260px] text-[14px] leading-relaxed text-[#a19b91]">
          Check that no one nearby can see your screen.
        </p>
      </div>

      <div className="px-5 pt-4 pb-6">
        <TactileButton variant="bone" onClick={onReady}>
          Ready to act
        </TactileButton>
      </div>
    </div>
  );
}
