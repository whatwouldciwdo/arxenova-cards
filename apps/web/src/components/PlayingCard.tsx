import { CardId, parseCard, SUIT_SYMBOL } from '@arxenova/engine';

interface PlayingCardProps {
  cardId: CardId;
  selected?: boolean;
  interactive?: boolean;
  compact?: boolean;
  size?: 'xs' | 'sm' | 'md';
  fourColor?: boolean;
  cardStyle?: 'modern' | 'classic';
  dealAnimIndex?: number | null;
  className?: string;
  onClick?: () => void;
}

export function PlayingCard({
  cardId,
  selected = false,
  interactive = false,
  compact = false,
  size,
  fourColor = true,
  cardStyle = 'modern',
  dealAnimIndex = null,
  className = '',
  onClick,
}: PlayingCardProps) {
  const parsed = parseCard(cardId);
  const isJoker = parsed.isJoker;

  const resolvedSize: 'xs' | 'sm' | 'md' = size ?? (compact ? 'sm' : 'md');
  const symbol = isJoker ? '★' : SUIT_SYMBOL[parsed.suit as 'D' | 'C' | 'H' | 'S'];
  const displayRank = isJoker ? 'JK' : parsed.rank;

  const isModern = cardStyle === 'modern';

  // Suit & Rank Colors:
  // Modern dark-slate 4-color palette matches the sculpted slate-blue table reference:
  // Hearts = coral-pink, Clubs = lavender-purple, Diamonds = sky-cyan, Spades = bright ice-blue
  const colorClass = (() => {
    if (isJoker) return 'text-[#ffe399]';
    if (isModern) {
      if (parsed.suit === 'H') return 'text-[#ff87a6]';
      if (parsed.suit === 'C') return 'text-[#c0a6ff]';
      if (parsed.suit === 'D') return 'text-[#74c0fc]';
      return 'text-[#a5d8ff]';
    }
    if (fourColor) {
      if (parsed.suit === 'H') return 'text-[#c92a2a]';
      if (parsed.suit === 'D') return 'text-[#1864ab]';
      if (parsed.suit === 'C') return 'text-[#2b8a3e]';
      return 'text-[#16191b]';
    }
    return parsed.suit === 'H' || parsed.suit === 'D' ? 'text-[#c92a2a]' : 'text-[#16191b]';
  })();

  const sizeClass =
    resolvedSize === 'xs'
      ? 'w-10 h-[3.4rem] rounded-lg p-1'
      : resolvedSize === 'sm'
        ? 'w-11 h-[4.1rem] rounded-lg p-1'
        : 'w-[3.4rem] h-[4.9rem] sm:w-[4.4rem] sm:h-[6.3rem] rounded-xl p-1.5';

  const liftClass =
    resolvedSize === 'xs' || resolvedSize === 'sm'
      ? selected
        ? '-translate-y-3 border-[#63e6be] ring-2 ring-[#63e6be]/80 shadow-xl z-10'
        : isJoker
          ? 'border-[#e5b85c] shadow-md'
          : isModern
            ? 'border-white/20'
            : 'border-[#d6cfc0] shadow-sm'
      : selected
        ? '-translate-y-4 border-[#63e6be] ring-2 ring-[#63e6be]/80 shadow-xl z-10'
        : isJoker
          ? 'border-[#e5b85c] shadow-md'
          : isModern
            ? 'border-white/20'
            : 'border-[#d6cfc0] shadow-sm';

  const surfaceClass = isJoker
    ? 'bg-[#0b0d0c] overflow-hidden p-0'
    : isModern
      ? 'card-face-modern'
      : 'bg-[#faf7f0]';

  const baseClass = [
    'relative select-none border transition-transform duration-150 flex flex-col justify-between text-left shrink-0 touch-manipulation',
    isJoker
      ? resolvedSize === 'xs'
        ? 'w-10 h-[3.4rem] rounded-lg'
        : resolvedSize === 'sm'
          ? 'w-11 h-[4.1rem] rounded-lg'
          : 'w-[3.4rem] h-[4.9rem] sm:w-[4.4rem] sm:h-[6.3rem] rounded-xl'
      : sizeClass,
    surfaceClass,
    liftClass,
    interactive ? 'hover:-translate-y-1.5 focus-visible:-translate-y-1.5' : '',
    dealAnimIndex !== null ? 'animate-hand-deal' : '',
    className,
  ].join(' ');

  const animStyle =
    dealAnimIndex !== null ? { animationDelay: `${100 + dealAnimIndex * 55}ms` } : undefined;

  const label = isJoker
    ? cardId === 'JR'
      ? 'Red Joker'
      : 'Black Joker'
    : `Kartu ${displayRank} ${symbol}`;

  const content = isJoker ? (
    <img
      src="/icons/joker.png"
      alt=""
      width={313}
      height={512}
      draggable={false}
      className="w-full h-full object-cover pointer-events-none select-none"
    />
  ) : isModern ? (
    /* Clean modern dark-slate layout matching reference: crisp top-left suit pip + huge bold centered rank */
    <>
      <div className={`flex items-center justify-between leading-none font-bold ${colorClass}`}>
        <span
          className={
            resolvedSize === 'xs'
              ? 'text-xs'
              : resolvedSize === 'sm'
                ? 'text-sm'
                : 'text-base sm:text-lg'
          }
        >
          {symbol}
        </span>
        <span
          className={`opacity-80 font-extrabold ${
            resolvedSize === 'xs' ? 'text-[9px]' : resolvedSize === 'sm' ? 'text-[10px]' : 'text-xs'
          }`}
        >
          {displayRank}
        </span>
      </div>
      <div
        className={`self-center my-auto font-black leading-none tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.35)] ${colorClass} ${
          resolvedSize === 'xs'
            ? 'text-lg'
            : resolvedSize === 'sm'
              ? 'text-xl'
              : 'text-2xl sm:text-3xl'
        }`}
        aria-hidden="true"
      >
        {displayRank}
      </div>
      <div className="h-0.5" aria-hidden="true" />
    </>
  ) : (
    <>
      <div className={`flex flex-col leading-none font-bold ${colorClass}`}>
        <span
          className={
            resolvedSize === 'xs' ? 'text-[11px]' : resolvedSize === 'sm' ? 'text-xs' : 'text-sm sm:text-base'
          }
        >
          {displayRank}
        </span>
        <span
          className={
            resolvedSize === 'xs' ? 'text-[10px]' : resolvedSize === 'sm' ? 'text-[11px]' : 'text-xs sm:text-sm'
          }
        >
          {symbol}
        </span>
      </div>
      <div
        className={`self-center leading-none font-extrabold ${colorClass} ${
          resolvedSize === 'xs' ? 'text-base' : resolvedSize === 'sm' ? 'text-lg' : 'text-2xl sm:text-3xl'
        }`}
        aria-hidden="true"
      >
        {symbol}
      </div>
      <div
        className={`flex flex-col items-end leading-none font-bold rotate-180 ${colorClass}`}
        aria-hidden="true"
      >
        <span className={resolvedSize === 'md' ? 'text-xs sm:text-sm' : 'text-[9px]'}>
          {displayRank}
        </span>
      </div>
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        data-sfx="card_select"
        onClick={onClick}
        aria-pressed={selected}
        aria-label={label}
        style={animStyle}
        className={baseClass}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={baseClass} style={animStyle} aria-label={label}>
      {content}
    </div>
  );
}
