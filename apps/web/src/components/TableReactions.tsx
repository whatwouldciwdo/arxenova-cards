import { CSSProperties, useEffect, useRef, useState } from 'react';
import type { TableThrowEvent, ThrowableItemId } from '@arxenova/engine';

export interface ThrowableItemMeta {
  id: ThrowableItemId;
  labelId: string;
  labelEn: string;
}

export const THROWABLE_ITEMS: readonly ThrowableItemMeta[] = [
  { id: 'tomato', labelId: 'Tomat', labelEn: 'Tomato' },
  { id: 'egg', labelId: 'Telur', labelEn: 'Egg' },
  { id: 'prank', labelId: 'Prank', labelEn: 'Prank' },
  { id: 'coffee', labelId: 'Kopi', labelEn: 'Coffee' },
  { id: 'rose', labelId: 'Mawar', labelEn: 'Rose' },
  { id: 'confetti', labelId: 'Cheers', labelEn: 'Cheers' },
];

export const CAPSA_QUICK_EMOTES = ['Hi~', 'Mantap!', 'Gas!', 'Aduh!', 'Banting!', 'GG!'] as const;
export const HOLDEM_QUICK_EMOTES = ['Hi~', 'Nice Hand!', 'All-In?', 'Aduh!', 'Mantap!', 'GG!'] as const;

/**
 * Custom crisp SVG game props for both the in-flight item and the on-avatar impact burst.
 */
export function ThrowablePropSvg({
  item,
  impact = false,
  size = 32,
}: {
  item: ThrowableItemId;
  impact?: boolean;
  size?: number;
}) {
  switch (item) {
    case 'tomato':
      return impact ? (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path
            d="M32 6C36 14 45 10 49 16C52 21 47 26 55 31C61 35 56 44 48 44C44 44 46 54 39 56C33 58 31 50 25 54C18 58 12 51 16 44C19 39 8 40 8 33C8 27 17 25 14 18C12 12 20 8 25 13C28 16 29 8 32 6Z"
            fill="#E03131"
            stroke="#9C1D1D"
            strokeWidth="2.5"
          />
          <circle cx="24" cy="28" r="3" fill="#FFC9C9" />
          <circle cx="38" cy="36" r="2.2" fill="#FFE066" />
          <circle cx="29" cy="39" r="2" fill="#FFE066" />
          <circle cx="40" cy="24" r="2.2" fill="#FFE066" />
          <circle cx="56" cy="18" r="3.5" fill="#E03131" />
          <circle cx="11" cy="49" r="3" fill="#E03131" />
        </svg>
      ) : (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="36" r="21" fill="#E03131" stroke="#9C1D1D" strokeWidth="2.5" />
          <ellipse cx="24" cy="29" rx="5.5" ry="3.5" transform="rotate(-24 24 29)" fill="#FF8787" opacity="0.7" />
          <path d="M32 16C28 11 21 12 19 16C24 17 27 18 32 19C37 18 40 17 45 16C43 12 36 11 32 16Z" fill="#2F9E44" />
          <path d="M32 10V18" stroke="#2B8A3E" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );

    case 'egg':
      return impact ? (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path
            d="M28 10C38 8 44 16 51 22C58 28 57 42 47 46C40 49 38 56 28 55C18 54 10 47 10 36C10 27 17 24 19 17C20 12 24 11 28 10Z"
            fill="#F8F9FA"
            stroke="#CED4DA"
            strokeWidth="2.5"
          />
          <circle cx="33" cy="33" r="11" fill="#FCC419" stroke="#F08C00" strokeWidth="2.2" />
          <ellipse cx="29" cy="29" rx="3.5" ry="2.2" transform="rotate(-25 29 29)" fill="#FFF3BF" />
        </svg>
      ) : (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path
            d="M32 10C22 10 15 26 15 39C15 49 22 55 32 55C42 55 49 49 49 39C49 26 42 10 32 10Z"
            fill="#F8F5EE"
            stroke="#C9BFA8"
            strokeWidth="2.5"
          />
          <ellipse cx="25" cy="28" rx="4" ry="7" transform="rotate(14 25 28)" fill="#FFFFFF" opacity="0.85" />
        </svg>
      );

    case 'rose':
      return (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M32 34V56" stroke="#2F9E44" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M32 45C24 44 20 39 20 35C26 35 30 39 32 45Z" fill="#40C057" />
          <path d="M32 47C40 46 44 41 44 37C38 37 34 41 32 47Z" fill="#2F9E44" />
          <circle cx="32" cy="23" r="13" fill="#D6336C" stroke="#9C194B" strokeWidth="2.2" />
          <path d="M24 21C25 15 35 14 39 19C41 24 36 30 30 29C26 28 24 24 27 21C29 19 34 20 34 23" stroke="#FFCCD5" strokeWidth="2.4" strokeLinecap="round" />
          {impact && (
            <>
              <circle cx="14" cy="18" r="3" fill="#FF87A6" />
              <circle cx="51" cy="20" r="3.2" fill="#FF87A6" />
              <circle cx="48" cy="48" r="2.5" fill="#FFD43B" />
            </>
          )}
        </svg>
      );

    case 'coffee':
      return (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M24 14C22 18 26 20 24 24" stroke="#E6EEFF" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M33 12C31 16 35 19 33 23" stroke="#E6EEFF" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M16 27H44V39C44 46 38 51 30 51C22 51 16 46 16 39V27Z" fill="#F1F5FF" stroke="#8FA0BF" strokeWidth="2.5" />
          <path d="M44 30H48C51 30 53 32.5 53 35.5C53 38.5 51 41 48 41H44" stroke="#CBD5E8" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="30" cy="27" rx="13" ry="3.5" fill="#79502F" />
          <rect x="13" y="51" width="34" height="4" rx="2" fill="#CBD5E8" />
        </svg>
      );

    case 'confetti':
      return (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path d="M14 52L24 24L40 40L14 52Z" fill="#FCC419" stroke="#D9480F" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M21 33L31 43" stroke="#E8590C" strokeWidth="2.6" />
          <path d="M31 21L38 11" stroke="#63E6BE" strokeWidth="3" strokeLinecap="round" />
          <path d="M40 28L53 23" stroke="#FF87A6" strokeWidth="3" strokeLinecap="round" />
          <path d="M43 38L54 42" stroke="#74C0fc" strokeWidth="3" strokeLinecap="round" />
          <circle cx="48" cy="14" r="3.2" fill="#FFE066" />
          <circle cx="29" cy="12" r="2.6" fill="#FF87A6" />
          <circle cx="52" cy="33" r="2.8" fill="#63E6BE" />
        </svg>
      );

    case 'prank':
      return (
        <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <path
            d="M32 10C32 15 39 17 39 22C39 24 37 25 36 25C43 26 46 31 45 36C51 37 54 43 52 48C50 53 43 54 32 54C21 54 14 53 12 48C10 43 13 37 19 36C18 31 21 26 28 25C25 22 27 14 32 10Z"
            fill="#8D5524"
            stroke="#5C3616"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="26" cy="39" r="4" fill="#FFFFFF" />
          <circle cx="38" cy="39" r="4" fill="#FFFFFF" />
          <circle cx="26.5" cy="39.5" r="1.9" fill="#1A1B1E" />
          <circle cx="38.5" cy="39.5" r="1.9" fill="#1A1B1E" />
          <path d="M27 46C29.5 48.5 34.5 48.5 37 46" stroke="#3D220D" strokeWidth="2.3" strokeLinecap="round" />
          {impact && (
            <>
              <path d="M16 20L12 15" stroke="#A9E34B" strokeWidth="2.6" strokeLinecap="round" />
              <path d="M48 20L52 15" stroke="#A9E34B" strokeWidth="2.6" strokeLinecap="round" />
            </>
          )}
        </svg>
      );
  }
}

/**
 * Overlay mounted inside Capsa & Hold'em oval containers to animate flying props & on-avatar bursts.
 */
export function TableThrowOverlay({
  throws,
  resolveCoords,
  compact,
}: {
  throws: readonly TableThrowEvent[];
  resolveCoords: (playerId: string) => { x: number; y: number } | null;
  compact: boolean;
}) {
  if (throws.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-40 overflow-visible" aria-hidden="true">
      {throws.map((ev) => {
        const from = resolveCoords(ev.senderId) ?? { x: 50, y: 95 };
        const to = resolveCoords(ev.targetId);
        if (!to) return null;
        return (
          <div key={ev.id}>
            {/* Flying prop across the oval table */}
            <div
              className="animate-prop-fly drop-shadow-[0_6px_12px_rgba(0,0,0,0.55)]"
              style={
                {
                  '--prop-sx': `${from.x}%`,
                  '--prop-sy': `${from.y}%`,
                  '--prop-ex': `${to.x}%`,
                  '--prop-ey': `${to.y}%`,
                } as CSSProperties
              }
            >
              <ThrowablePropSvg item={ev.item} size={compact ? 32 : 42} />
            </div>

            {/* Impact burst directly on target seat */}
            <div
              className="animate-prop-impact drop-shadow-[0_6px_14px_rgba(0,0,0,0.6)]"
              style={{ left: `${to.x}%`, top: `${to.y}%` }}
            >
              <ThrowablePropSvg item={ev.item} impact size={compact ? 46 : 62} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Compact speech bubble positioned beside an avatar whenever that player sends a quick reaction or short chat.
 */
export function AvatarSpeechBubble({
  text,
  compact,
  position,
}: {
  text: string;
  compact: boolean;
  position: 'top' | 'left' | 'right' | 'bottom';
}) {
  const posClass =
    position === 'top'
      ? 'top-full left-1/2 -translate-x-1/2 mt-1.5'
      : position === 'left'
        ? 'left-full top-1/2 -translate-y-1/2 ml-2'
        : position === 'right'
          ? 'right-full top-1/2 -translate-y-1/2 mr-2'
          : 'bottom-full left-1/2 -translate-x-1/2 mb-1.5';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none absolute z-40 animate-bubble-pop ${posClass}`}
    >
      <div
        className={`rounded-2xl bg-[#242e42]/95 border border-white/20 text-[#f1f5ff] font-bold shadow-lg whitespace-nowrap ${
          compact ? 'px-2 py-0.5 text-[10px] max-w-[130px] truncate' : 'px-3 py-1 text-xs max-w-[180px] truncate'
        }`}
      >
        {text}
      </div>
    </div>
  );
}

/**
 * Compact 1-tap quick reaction picker button placed right next to the Chat button.
 */
export function QuickEmotePicker({
  emotes,
  compact,
  lang,
  variant = 'capsa',
  onSend,
}: {
  emotes: readonly string[];
  compact: boolean;
  lang: 'id' | 'en';
  variant?: 'capsa' | 'holdem';
  onSend: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const btnStyle =
    variant === 'holdem'
      ? `poker-console-key rounded-2xl flex items-center justify-center text-[#ffe399] shrink-0 ${
          compact ? 'w-9 h-9' : 'w-11 h-11'
        }`
      : `sculpt-btn rounded-full flex items-center justify-center text-[#ffe399] shrink-0 ${
          compact ? 'w-9 h-9' : 'w-12 h-12'
        }`;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={lang === 'id' ? 'Reaksi Cepat' : 'Quick Emotes'}
        aria-expanded={open}
        title={lang === 'id' ? 'Reaksi Cepat (Bubble Avatar)' : 'Quick Emote Bubbles'}
        className={`${btnStyle} ${open ? 'ring-2 ring-[#ffe399]/75' : ''}`}
      >
        <svg
          width={compact ? 16 : 20}
          height={compact ? 16 : 20}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M8.5 14.5c1 1.6 2.2 2.2 3.5 2.2s2.5-.6 3.5-2.2" />
          <circle cx="9" cy="10" r="1" fill="currentColor" stroke="none" />
          <circle cx="15" cy="10" r="1" fill="currentColor" stroke="none" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={lang === 'id' ? 'Pilih Reaksi Cepat' : 'Pick Quick Reaction'}
          className={`absolute left-0 bottom-full mb-2 z-50 rounded-2xl bg-[#242e42]/96 border border-white/18 shadow-xl p-2 ${
            compact ? 'w-44' : 'w-52'
          }`}
        >
          <p className="text-[9px] font-extrabold uppercase tracking-wider text-[#a5d8ff] px-1 mb-1.5">
            {lang === 'id' ? 'Reaksi Cepat' : 'Quick Emotes'}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {emotes.map((rx) => (
              <button
                key={rx}
                type="button"
                data-sfx="none"
                onClick={() => {
                  onSend(rx);
                  setOpen(false);
                }}
                className={`rounded-xl bg-[#2f3c56] hover:bg-[#3a4a69] border border-white/12 text-[#f1f5ff] font-bold transition-colors ${
                  compact ? 'min-h-[28px] px-2 text-[10px]' : 'min-h-[34px] px-2.5 text-xs'
                }`}
              >
                {rx}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
