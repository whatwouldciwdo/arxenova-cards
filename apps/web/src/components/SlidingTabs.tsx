import { KeyboardEvent, ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';

export interface SlidingTabItem<T extends string> {
  id: T;
  label: ReactNode;
  badge?: number;
}

interface SlidingTabsProps<T extends string> {
  items: readonly SlidingTabItem<T>[];
  value: T;
  onChange: (next: T, direction: 'forward' | 'backward') => void;
  compact?: boolean;
  accent?: 'cyan' | 'gold' | 'subtle';
  ariaLabel?: string;
}

/**
 * Segmented tab control with a GPU-accelerated sliding indicator pill
 * and automatic forward/backward direction reporting for panel animations.
 */
export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  compact = false,
  accent = 'cyan',
  ariaLabel,
}: SlidingTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const activeBtn = buttonRefs.current[value];
    if (!activeBtn) return;
    setThumb({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    Object.values(buttonRefs.current).forEach((btn) => {
      if (btn) ro.observe(btn);
    });
    return () => ro.disconnect();
  }, [measure, items.length, compact]);

  const thumbClass =
    accent === 'gold'
      ? 'bg-gradient-to-r from-[#f6d57a] to-[#d4a24c] shadow'
      : accent === 'subtle'
        ? 'bg-white/18 shadow-sm'
        : 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] shadow';

  const activeTextClass =
    accent === 'gold'
      ? 'text-[#1d1404]'
      : accent === 'subtle'
        ? 'text-white'
        : 'text-[#0f2033]';

  function handleSelect(nextId: T) {
    if (nextId === value) return;
    const prevIdx = items.findIndex((i) => i.id === value);
    const nextIdx = items.findIndex((i) => i.id === nextId);
    onChange(nextId, nextIdx >= prevIdx ? 'forward' : 'backward');
  }

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) {
    if (items.length <= 1) return;
    let targetIdx: number | null = null;
    if (e.key === 'ArrowRight') targetIdx = (currentIdx + 1) % items.length;
    else if (e.key === 'ArrowLeft') targetIdx = (currentIdx - 1 + items.length) % items.length;
    else if (e.key === 'Home') targetIdx = 0;
    else if (e.key === 'End') targetIdx = items.length - 1;
    if (targetIdx === null) return;
    e.preventDefault();
    const target = items[targetIdx];
    if (!target) return;
    handleSelect(target.id);
    buttonRefs.current[target.id]?.focus();
  }

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className="relative inline-flex items-center self-start rounded-full bg-[#242e42]/80 border border-white/15 p-0.5 shrink-0"
    >
      {/* Smooth sliding active thumb */}
      {thumb.width > 0 && (
        <span
          aria-hidden="true"
          style={{
            width: `${thumb.width}px`,
            transform: `translateX(${thumb.left}px)`,
          }}
          className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full will-change-transform motion-reduce:transition-none ${
            thumb.ready
              ? 'transition-[transform,width] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
              : ''
          } ${thumbClass}`}
        />
      )}

      {items.map((item, idx) => {
        const isActive = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              buttonRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => handleSelect(item.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-10 rounded-full font-black transition-colors duration-200 flex items-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#63e6be]/80 ${
              compact ? 'min-h-[26px] px-3 text-[10px]' : 'min-h-[32px] px-4 text-xs'
            } ${isActive ? activeTextClass : 'text-white/75 hover:text-white'}`}
          >
            <span>{item.label}</span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#c2255c] text-white text-[9px] font-black flex items-center justify-center">
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
