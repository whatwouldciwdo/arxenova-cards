export const SUITS = ['D', 'C', 'H', 'S'] as const;
export type Suit = (typeof SUITS)[number];

export const RANKS = [
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
  'A',
  '2',
] as const;
export type Rank = (typeof RANKS)[number];

export type StandardCardId = `${Rank}${Suit}`;
export type JokerCardId = 'JB' | 'JR'; // Black Joker, Red Joker
export type CardId = StandardCardId | JokerCardId;

export interface Card {
  id: CardId;
  rank: Rank | 'JK';
  suit: Suit | 'JK';
  rankValue: number; // 0 (3) .. 12 (2), 13 (JB), 14 (JR)
  suitValue: number; // 0 (D) .. 3 (S), 4 (JB), 5 (JR)
  isJoker: boolean;
}

export const SUIT_VALUE: Record<Suit, number> = {
  D: 0, // Wajik ♦
  C: 1, // Keriting ♣
  H: 2, // Hati ♥
  S: 3, // Sekop ♠
};

export const RANK_VALUE: Record<Rank, number> = {
  '3': 0,
  '4': 1,
  '5': 2,
  '6': 3,
  '7': 4,
  '8': 5,
  '9': 6,
  '10': 7,
  J: 8,
  Q: 9,
  K: 10,
  A: 11,
  '2': 12,
};

export const SUIT_SYMBOL: Record<Suit, string> = {
  D: '♦',
  C: '♣',
  H: '♥',
  S: '♠',
};

const VALID_CARD_SET = new Set<string>(['JB', 'JR']);

export const FULL_DECK: readonly StandardCardId[] = (() => {
  const deck: StandardCardId[] = [];
  for (const rank of RANKS) {
    for (const suit of SUITS) {
      const id: StandardCardId = `${rank}${suit}`;
      deck.push(id);
      VALID_CARD_SET.add(id);
    }
  }
  return deck;
})();

export const JOKER_CARDS: readonly JokerCardId[] = ['JB', 'JR'];

export const FULL_DECK_WITH_JOKERS: readonly CardId[] = [...FULL_DECK, ...JOKER_CARDS];

export function isJokerCard(id: CardId): id is JokerCardId {
  return id === 'JB' || id === 'JR';
}

export function isValidCardId(value: string): value is CardId {
  return VALID_CARD_SET.has(value);
}

export function parseCard(id: CardId): Card {
  if (id === 'JB') {
    return { id, rank: 'JK', suit: 'JK', rankValue: 13, suitValue: 4, isJoker: true };
  }
  if (id === 'JR') {
    return { id, rank: 'JK', suit: 'JK', rankValue: 14, suitValue: 5, isJoker: true };
  }
  const suit = id.slice(-1) as Suit;
  const rank = id.slice(0, -1) as Rank;
  return {
    id,
    rank,
    suit,
    rankValue: RANK_VALUE[rank],
    suitValue: SUIT_VALUE[suit],
    isJoker: false,
  };
}

export function compareCapsaCard(a: CardId, b: CardId): number {
  const ca = parseCard(a);
  const cb = parseCard(b);
  if (ca.rankValue !== cb.rankValue) {
    return ca.rankValue - cb.rankValue;
  }
  return ca.suitValue - cb.suitValue;
}

export function sortCapsaCardsByRank(cards: readonly CardId[]): CardId[] {
  return [...cards].sort(compareCapsaCard);
}

export function sortCapsaCardsBySuit(cards: readonly CardId[]): CardId[] {
  return [...cards].sort((a, b) => {
    const ca = parseCard(a);
    const cb = parseCard(b);
    if (ca.suitValue !== cb.suitValue) {
      return ca.suitValue - cb.suitValue;
    }
    return ca.rankValue - cb.rankValue;
  });
}
