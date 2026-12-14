import { Card, CardId, parseCard, sortCapsaCardsByRank } from '../types/cards.js';
import {
  CapsaCombo,
  FIVE_CARD_TIER,
  InstantWinType,
  ShowableHandHighlight,
} from '../types/capsa.js';

/**
 * Evaluates a set of cards into a valid Capsa Banting (New Big2) combination,
 * or returns null if the cards do not form a legal combination.
 *
 * Rules applied:
 * - Ranks: 3 (0) < 4 (1) < ... < A (11) < 2 (12)
 * - Suits: D (0) < C (1) < H (2) < S (3)
 * - Valid straights: 3-4-5-6-7 up to J-Q-K-A-2 (no A-2-3-4-5 or 2-3-4-5-6).
 * - Royal Flush: 10-J-Q-K-A and J-Q-K-A-2 of the same suit (highest 5-card tier).
 * - Joker: standalone ONLY (cannot be combined with any other card); beats ANY combo!
 */
export function evaluateCombo(rawCards: readonly CardId[]): CapsaCombo | null {
  if (rawCards.length === 0) return null;

  // Reject duplicate cards
  const unique = new Set(rawCards);
  if (unique.size !== rawCards.length) return null;

  const sortedIds = sortCapsaCardsByRank(rawCards);
  const cards: Card[] = sortedIds.map(parseCard);
  const count = cards.length;

  const hasJoker = cards.some((c) => c.isJoker);

  if (count === 1) {
    const c = cards[0]!;
    if (c.isJoker) {
      return {
        type: 'JOKER',
        cards: sortedIds,
        primaryRank: c.rankValue,
        primarySuit: c.suitValue,
        fiveCardTier: 99,
      };
    }
    return {
      type: 'SINGLE',
      cards: sortedIds,
      primaryRank: c.rankValue,
      primarySuit: c.suitValue,
      fiveCardTier: 0,
    };
  }

  // Joker can NEVER be combined with any other card (no Joker in Pair, Triple, Full House, Straight, etc.)
  if (hasJoker) {
    return null;
  }

  if (count === 2) {
    const [a, b] = cards as [Card, Card];
    if (a.rankValue !== b.rankValue) return null;
    return {
      type: 'PAIR',
      cards: sortedIds,
      primaryRank: b.rankValue,
      primarySuit: Math.max(a.suitValue, b.suitValue),
      fiveCardTier: 0,
    };
  }

  if (count === 3) {
    const [a, b, c] = cards as [Card, Card, Card];
    if (a.rankValue !== b.rankValue || b.rankValue !== c.rankValue) return null;
    return {
      type: 'TRIPLE',
      cards: sortedIds,
      primaryRank: c.rankValue,
      primarySuit: Math.max(a.suitValue, b.suitValue, c.suitValue),
      fiveCardTier: 0,
    };
  }

  if (count === 5) {
    return evaluateFiveCardCombo(cards, sortedIds);
  }

  return null;
}

function evaluateFiveCardCombo(cards: Card[], sortedIds: CardId[]): CapsaCombo | null {
  const isFlush = cards.every((c) => c.suit === cards[0]!.suit);

  // Straight check: consecutive ranks from 3 (0) up to 2 (12), including 10-J-Q-K-A and J-Q-K-A-2.
  // No wrap-around (A-2-3-4-5 and 2-3-4-5-6 are invalid because '2' is rankValue 12).
  let isStraight = true;
  for (let i = 1; i < 5; i++) {
    if (cards[i]!.rankValue !== cards[i - 1]!.rankValue + 1) {
      isStraight = false;
      break;
    }
  }

  const highest = cards[4]!;

  if (isStraight && isFlush) {
    // 10-J-Q-K-A (7..11) and J-Q-K-A-2 (8..12) of the same suit = Royal Flush (J-Q-K-A-2 beats 10-J-Q-K-A)
    if (cards[0]!.rankValue >= 7 && highest.rankValue >= 11) {
      return {
        type: 'ROYAL_FLUSH',
        cards: sortedIds,
        primaryRank: highest.rankValue,
        primarySuit: highest.suitValue,
        fiveCardTier: FIVE_CARD_TIER.ROYAL_FLUSH,
      };
    }
    return {
      type: 'STRAIGHT_FLUSH',
      cards: sortedIds,
      primaryRank: highest.rankValue,
      primarySuit: highest.suitValue,
      fiveCardTier: FIVE_CARD_TIER.STRAIGHT_FLUSH,
    };
  }

  const rankGroups = new Map<number, Card[]>();
  for (const card of cards) {
    const list = rankGroups.get(card.rankValue);
    if (list) list.push(card);
    else rankGroups.set(card.rankValue, [card]);
  }

  // Four of a kind (4 + 1)
  for (const [rankValue, group] of rankGroups) {
    if (group.length === 4) {
      return {
        type: 'FOUR_OF_A_KIND',
        cards: sortedIds,
        primaryRank: rankValue,
        primarySuit: Math.max(...group.map((c) => c.suitValue)),
        fiveCardTier: FIVE_CARD_TIER.FOUR_OF_A_KIND,
      };
    }
  }

  // Full house (3 + 2)
  if (rankGroups.size === 2) {
    let tripleGroup: Card[] | undefined;
    let pairGroup: Card[] | undefined;
    for (const group of rankGroups.values()) {
      if (group.length === 3) tripleGroup = group;
      else if (group.length === 2) pairGroup = group;
    }
    if (tripleGroup && pairGroup) {
      return {
        type: 'FULL_HOUSE',
        cards: sortedIds,
        primaryRank: tripleGroup[0]!.rankValue,
        primarySuit: Math.max(...tripleGroup.map((c) => c.suitValue)),
        fiveCardTier: FIVE_CARD_TIER.FULL_HOUSE,
      };
    }
  }

  if (isFlush) {
    return {
      type: 'FLUSH',
      cards: sortedIds,
      primaryRank: highest.rankValue,
      primarySuit: highest.suitValue,
      fiveCardTier: FIVE_CARD_TIER.FLUSH,
    };
  }

  if (isStraight) {
    return {
      type: 'STRAIGHT',
      cards: sortedIds,
      primaryRank: highest.rankValue,
      primarySuit: highest.suitValue,
      fiveCardTier: FIVE_CARD_TIER.STRAIGHT,
    };
  }

  return null;
}

/**
 * New Big2 "Bomb" rule:
 * Playing a Pair of 2s (Big 2 Pair) against a Four of a Kind or higher
 * (Four of a Kind, Straight Flush, Royal Flush) beats it AND wins the round immediately!
 */
export function isBig2BombPlay(candidate: CapsaCombo, target: CapsaCombo): boolean {
  return (
    candidate.type === 'PAIR' &&
    candidate.primaryRank === 12 &&
    target.type !== 'JOKER' &&
    target.fiveCardTier >= FIVE_CARD_TIER.FOUR_OF_A_KIND
  );
}

/**
 * Returns true if `candidate` legally beats `target`.
 * Special rules:
 * - Standalone JOKER beats ANY non-Joker combination.
 * - Big2 Bomb: Pair of 2s beats Four of a Kind and above (instant win!).
 */
export function canBeatCombo(candidate: CapsaCombo, target: CapsaCombo): boolean {
  if (candidate.type === 'JOKER') {
    if (target.type === 'JOKER') {
      return candidate.primaryRank > target.primaryRank;
    }
    return true;
  }

  if (target.type === 'JOKER') {
    return false;
  }

  if (isBig2BombPlay(candidate, target)) {
    return true;
  }

  if (candidate.cards.length !== target.cards.length) {
    return false;
  }

  if (candidate.cards.length === 5) {
    if (candidate.fiveCardTier !== target.fiveCardTier) {
      return candidate.fiveCardTier > target.fiveCardTier;
    }
    if (candidate.primaryRank !== target.primaryRank) {
      return candidate.primaryRank > target.primaryRank;
    }
    return candidate.primarySuit > target.primarySuit;
  }

  if (candidate.type !== target.type) {
    return false;
  }

  if (candidate.primaryRank !== target.primaryRank) {
    return candidate.primaryRank > target.primaryRank;
  }
  return candidate.primarySuit > target.primarySuit;
}

/**
 * Compares two combinations of the same card length.
 */
export function compareCombos(a: CapsaCombo, b: CapsaCombo): number {
  if (a.fiveCardTier !== b.fiveCardTier) {
    return a.fiveCardTier - b.fiveCardTier;
  }
  if (a.primaryRank !== b.primaryRank) {
    return a.primaryRank - b.primaryRank;
  }
  return a.primarySuit - b.primarySuit;
}

/**
 * Detects instant-win hands (Dragon / 13 unique ranks, or Four 2s).
 */
export function detectInstantWin(hand: readonly CardId[]): InstantWinType | null {
  if (hand.length !== 13) return null;
  const parsed = hand.map(parseCard);
  const normals = parsed.filter((c) => !c.isJoker);

  if (normals.length === 13) {
    const uniqueRanks = new Set(normals.map((c) => c.rankValue));
    if (uniqueRanks.size === 13) {
      return 'DRAGON';
    }
  }

  const twoCount = normals.filter((c) => c.rank === '2').length;
  if (twoCount === 4) {
    return 'FOUR_TWOS';
  }

  return null;
}

/**
 * Detects special cards/combos in a player's hand that can be flashed via "Show Off":
 * - Joker (JR / JB)
 * - Royal Flush (10-J-Q-K-A or J-Q-K-A-2 same suit)
 * - Straight Flush (5 consecutive same suit)
 * - Four of a Kind (4 cards of the same rank)
 * - 2 Spade (2♠)
 */
export function detectShowableHighlights(hand: readonly CardId[]): ShowableHandHighlight[] {
  const highlights: ShowableHandHighlight[] = [];
  const sorted = sortCapsaCardsByRank(hand);
  const parsed = sorted.map(parseCard);

  // 1. Joker
  const jokers = parsed.filter((c) => c.isJoker).map((c) => c.id);
  if (jokers.length > 0) {
    highlights.push({
      category: 'JOKER',
      cards: jokers,
      label: 'Joker',
    });
  }

  // 2. Royal Flush & Straight Flush (natural same-suit consecutive)
  const normals = parsed.filter((c) => !c.isJoker);
  const bySuit = new Map<number, Card[]>();
  for (const c of normals) {
    const arr = bySuit.get(c.suitValue);
    if (arr) arr.push(c);
    else bySuit.set(c.suitValue, [c]);
  }

  let bestRoyal: CardId[] | null = null;
  let bestSF: CardId[] | null = null;

  for (const suited of bySuit.values()) {
    const rankMap = new Map<number, Card>();
    for (const c of suited) {
      rankMap.set(c.rankValue, c);
    }
    if (
      rankMap.has(8) &&
      rankMap.has(9) &&
      rankMap.has(10) &&
      rankMap.has(11) &&
      rankMap.has(12)
    ) {
      bestRoyal = [8, 9, 10, 11, 12].map((r) => rankMap.get(r)!.id);
    } else if (
      rankMap.has(7) &&
      rankMap.has(8) &&
      rankMap.has(9) &&
      rankMap.has(10) &&
      rankMap.has(11)
    ) {
      bestRoyal = [7, 8, 9, 10, 11].map((r) => rankMap.get(r)!.id);
    } else {
      for (let start = 6; start >= 0; start--) {
        if (
          rankMap.has(start) &&
          rankMap.has(start + 1) &&
          rankMap.has(start + 2) &&
          rankMap.has(start + 3) &&
          rankMap.has(start + 4)
        ) {
          bestSF = [start, start + 1, start + 2, start + 3, start + 4].map(
            (r) => rankMap.get(r)!.id,
          );
          break;
        }
      }
    }
  }

  if (bestRoyal) {
    highlights.push({
      category: 'ROYAL_FLUSH',
      cards: bestRoyal,
      label: 'Royal Flush',
    });
  }

  if (bestSF) {
    highlights.push({
      category: 'STRAIGHT_FLUSH',
      cards: bestSF,
      label: 'Straight Flush',
    });
  }

  // 3. Four of a Kind
  const byRank = new Map<number, Card[]>();
  for (const c of normals) {
    const arr = byRank.get(c.rankValue);
    if (arr) arr.push(c);
    else byRank.set(c.rankValue, [c]);
  }
  for (const group of byRank.values()) {
    if (group.length === 4) {
      highlights.push({
        category: 'FOUR_OF_A_KIND',
        cards: group.map((c) => c.id),
        label: `4 of a Kind (${group[0]!.rank})`,
      });
      break;
    }
  }

  // 4. 2 Spade
  if (sorted.includes('2S')) {
    highlights.push({
      category: 'TWO_SPADE',
      cards: ['2S'],
      label: '2♠ Sekop',
    });
  }

  return highlights;
}
