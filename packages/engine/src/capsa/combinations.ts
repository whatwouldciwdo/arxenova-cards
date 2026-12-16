// coded by : arxenovasocial.com
import { Card, CardId, parseCard, sortCapsaCardsByRank } from '../types/cards.js';
import {
  CapsaCombo,
  FIVE_CARD_TIER,
  InstantWinType,
  ShowableHandHighlight,
} from '../types/capsa.js';

export function evaluateCombo(rawCards: readonly CardId[]): CapsaCombo | null {
  if (rawCards.length === 0) return null;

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

export function isBig2BombPlay(candidate: CapsaCombo, target: CapsaCombo): boolean {
  return (
    candidate.type === 'PAIR' &&
    candidate.primaryRank === 12 &&
    target.type !== 'JOKER' &&
    target.fiveCardTier >= FIVE_CARD_TIER.FOUR_OF_A_KIND
  );
}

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

export function compareCombos(a: CapsaCombo, b: CapsaCombo): number {
  if (a.fiveCardTier !== b.fiveCardTier) {
    return a.fiveCardTier - b.fiveCardTier;
  }
  if (a.primaryRank !== b.primaryRank) {
    return a.primaryRank - b.primaryRank;
  }
  return a.primarySuit - b.primarySuit;
}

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

export function detectShowableHighlights(hand: readonly CardId[]): ShowableHandHighlight[] {
  const highlights: ShowableHandHighlight[] = [];
  const sorted = sortCapsaCardsByRank(hand);
  const parsed = sorted.map(parseCard);

  const jokers = parsed.filter((c) => c.isJoker).map((c) => c.id);
  if (jokers.length > 0) {
    highlights.push({
      category: 'JOKER',
      cards: jokers,
      label: 'Joker',
    });
  }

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

  if (sorted.includes('2S')) {
    highlights.push({
      category: 'TWO_SPADE',
      cards: ['2S'],
      label: '2♠ Sekop',
    });
  }

  return highlights;
}
