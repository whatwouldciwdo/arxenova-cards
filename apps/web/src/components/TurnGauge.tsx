import { useEffect, useId, useState } from 'react';

interface TurnGaugeProps {
  deadline: number | null;
  totalMs: number;
  variant?: 'ring' | 'bar';
  size?: number;
}

/**
 * Smooth 60fps animated timeout gauge with luminous multi-stop gradient ring
 * (mint -> sky-cyan -> lavender, shifting to coral-crimson <= 5s).
 */
export function TurnGauge({
  deadline,
  totalMs,
  variant = 'ring',
  size = 44,
}: TurnGaugeProps) {
  const gradId = useId();
  const [remainingMs, setRemainingMs] = useState<number>(() =>
    deadline ? Math.max(0, deadline - Date.now()) : 0,
  );

  useEffect(() => {
    if (!deadline) {
      setRemainingMs(0);
      return;
    }

    let rafId = 0;
    const update = () => {
      const left = Math.max(0, deadline - Date.now());
      setRemainingMs(left);
      if (left > 0) {
        rafId = requestAnimationFrame(update);
      }
    };

    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [deadline]);

  if (!deadline) return null;

  const progress = Math.max(0, Math.min(1, remainingMs / Math.max(1000, totalMs)));
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const isDanger = remainingMs <= 5000;
  const isWarning = !isDanger && remainingMs <= 10000;

  if (variant === 'bar') {
    return (
      <div
        className="w-full"
        role="progressbar"
        aria-valuenow={secondsLeft}
        aria-valuemin={0}
        aria-valuemax={Math.round(totalMs / 1000)}
      >
        <div className="h-1.5 w-full rounded-full bg-[#1e2738]/80 overflow-hidden">
          <div
            className={`h-full rounded-full transition-colors duration-200 ${
              isDanger
                ? 'bg-gradient-to-r from-[#ff6b8b] to-[#f03e3e] animate-pulse'
                : isWarning
                  ? 'bg-gradient-to-r from-[#ffe066] to-[#ff922b]'
                  : 'bg-gradient-to-r from-[#63e6be] via-[#50b8f7] to-[#b197fc]'
            }`}
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      </div>
    );
  }

  const strokeWidth = Math.max(3.5, size * 0.1);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 rounded-full bg-[#2f3a50]/90 shadow-[0_4px_12px_rgba(12,18,30,0.45)] ${
        isDanger ? 'animate-pulse' : ''
      }`}
      style={{ width: size, height: size }}
      aria-label={`Sisa waktu ${secondsLeft} detik`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            {isDanger ? (
              <>
                <stop offset="0%" stopColor="#ff87a6" />
                <stop offset="100%" stopColor="#f03e3e" />
              </>
            ) : isWarning ? (
              <>
                <stop offset="0%" stopColor="#ffe066" />
                <stop offset="100%" stopColor="#ff922b" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#63e6be" />
                <stop offset="50%" stopColor="#50b8f7" />
                <stop offset="100%" stopColor="#b197fc" />
              </>
            )}
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span
        className={`absolute font-black tabular-nums ${
          size < 34 ? 'text-[10px]' : 'text-xs'
        } ${isDanger ? 'text-[#ffa8b8]' : isWarning ? 'text-[#ffe699]' : 'text-[#f1f5ff]'}`}
      >
        {secondsLeft}
      </span>
    </div>
  );
}
