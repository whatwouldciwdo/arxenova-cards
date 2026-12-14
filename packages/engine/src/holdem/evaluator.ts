import { StandardCardId, Suit } from '../types/cards.js';
import {
  EvaluatedHoldemHand,
  getHoldemRankValue,
  HOLDEM_CATEGORY_RANK,
  HoldemHandCategory,
} from '../types/holdem.js';

const RANK_NAME_PLURAL: Record<number, string> = {
  2: 'Twos',
  3: 'Threes',
  4: 'Fours',
  5: 'Fives',
  6: 'Sixes',
  7: 'Sevens',
  8: 'Eights',
  9: 'Nines',
  10: 'Tens',
  11: 'Jacks',
  12: 'Queens',
  13: 'Kings',
  14: 'Aces',
};

const RANK_SHORT: Record<number, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

function encodeScore(categoryRank: number, tiebreakers: number[]): number {
  let score = categoryRank;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreakers[i] ?? 0);
  }
  return score;
}

function getSuit(cardId: StandardCardId): Suit {
  return cardId.slice(-1) as Suit;
}

/**
 * Evaluates an exact 5-card Texas Hold'em hand.
 */
export function evaluateFiveCardHoldem(cards: readonly StandardCardId[]): EvaluatedHoldemHand {
  if (cards.length !== 5) {
    throw new Error(`evaluateFiveCardHoldem expects 5 cards, got ${cards.length}`);
  }

  const parsed = cards
    .map((id) => ({
      id,
      rank: getHoldemRankValue(id),
      suit: getSuit(id),
    }))
    .sort((a, b) => b.rank - a.rank);

  const isFlush = parsed.every((c) => c.suit === parsed[0]!.suit);

  const rankCounts = new Map<number, typeof parsed>();
  for (const c of parsed) {
    const bucket = rankCounts.get(c.rank);
    if (bucket) bucket.push(c);
    else rankCounts.set(c.rank, [c]);
  }

  // Group counts sorted by (count DESC, rank DESC)
  const groups = [...rankCounts.entries()].sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return b[0] - a[0];
  });

  // Straight check (only possible when all 5 ranks are distinct)
  let straightHigh = 0;
  let isWheel = false;
  if (groups.length === 5) {
    const r0 = parsed[0]!.rank;
    const r1 = parsed[1]!.rank;
    const r2 = parsed[2]!.rank;
    const r3 = parsed[3]!.rank;
    const r4 = parsed[4]!.rank;
    if (r0 - r4 === 4) {
      straightHigh = r0;
    } else if (r0 === 14 && r1 === 5 && r2 === 4 && r3 === 3 && r4 === 2) {
      // Wheel straight: A-2-3-4-5 (5-high)
      straightHigh = 5;
      isWheel = true;
    }
  }
  const isStraight = straightHigh > 0;

  let category: HoldemHandCategory;
  let tiebreakers: number[];
  let orderedCards: StandardCardId[];
  let label: string;

  if (isFlush && isStraight) {
    orderedCards = isWheel
      ? [...parsed.slice(1).map((c) => c.id), parsed[0]!.id]
      : parsed.map((c) => c.id);
    if (straightHigh === 14) {
      category = 'ROYAL_FLUSH';
      tiebreakers = [14];
      label = 'Royal Flush';
    } else {
      category = 'STRAIGHT_FLUSH';
      tiebreakers = [straightHigh];
      label = `Straight Flush (${RANK_SHORT[straightHigh]}-High)`;
    }
  } else if (groups[0]![1].length === 4) {
    category = 'FOUR_OF_A_KIND';
    const quadRank = groups[0]![0];
    const kickerRank = groups[1]![0];
    tiebreakers = [quadRank, kickerRank];
    orderedCards = [...groups[0]![1], ...groups[1]![1]].map((c) => c.id);
    label = `Four of a Kind (${RANK_NAME_PLURAL[quadRank]})`;
  } else if (groups[0]![1].length === 3 && groups[1]![1].length === 2) {
    category = 'FULL_HOUSE';
    const tripRank = groups[0]![0];
    const pairRank = groups[1]![0];
    tiebreakers = [tripRank, pairRank];
    orderedCards = [...groups[0]![1], ...groups[1]![1]].map((c) => c.id);
    label = `Full House (${RANK_NAME_PLURAL[tripRank]} full of ${RANK_NAME_PLURAL[pairRank]})`;
  } else if (isFlush) {
    category = 'FLUSH';
    tiebreakers = parsed.map((c) => c.rank);
    orderedCards = parsed.map((c) => c.id);
    label = `Flush (${RANK_SHORT[parsed[0]!.rank]}-High)`;
  } else if (isStraight) {
    category = 'STRAIGHT';
    tiebreakers = [straightHigh];
    orderedCards = isWheel
      ? [...parsed.slice(1).map((c) => c.id), parsed[0]!.id]
      : parsed.map((c) => c.id);
    label = isWheel ? 'Straight (5-High)' : `Straight (${RANK_SHORT[straightHigh]}-High)`;
  } else if (groups[0]![1].length === 3) {
    category = 'THREE_OF_A_KIND';
    const tripRank = groups[0]![0];
    const k1 = groups[1]![0];
    const k2 = groups[2]![0];
    tiebreakers = [tripRank, k1, k2];
    orderedCards = [...groups[0]![1], ...groups[1]![1], ...groups[2]![1]].map((c) => c.id);
    label = `Three of a Kind (${RANK_NAME_PLURAL[tripRank]})`;
  } else if (groups[0]![1].length === 2 && groups[1]![1].length === 2) {
    category = 'TWO_PAIR';
    const highPair = groups[0]![0];
    const lowPair = groups[1]![0];
    const kicker = groups[2]![0];
    tiebreakers = [highPair, lowPair, kicker];
    orderedCards = [...groups[0]![1], ...groups[1]![1], ...groups[2]![1]].map((c) => c.id);
    label = `Two Pair (${RANK_NAME_PLURAL[highPair]} & ${RANK_NAME_PLURAL[lowPair]})`;
  } else if (groups[0]![1].length === 2) {
    category = 'ONE_PAIR';
    const pairRank = groups[0]![0];
    const k1 = groups[1]![0];
    const k2 = groups[2]![0];
    const k3 = groups[3]![0];
    tiebreakers = [pairRank, k1, k2, k3];
    orderedCards = [
      ...groups[0]![1],
      ...groups[1]![1],
      ...groups[2]![1],
      ...groups[3]![1],
    ].map((c) => c.id);
    label = `Pair of ${RANK_NAME_PLURAL[pairRank]}`;
  } else {
    category = 'HIGH_CARD';
    tiebreakers = parsed.map((c) => c.rank);
    orderedCards = parsed.map((c) => c.id);
    label = `High Card (${RANK_SHORT[parsed[0]!.rank]})`;
  }

  const categoryRank = HOLDEM_CATEGORY_RANK[category];
  return {
    category,
    categoryRank,
    tiebreakers,
    score: encodeScore(categoryRank, tiebreakers),
    bestCards: orderedCards,
    label,
  };
}

/**
 * Evaluates the best 5-card Texas Hold'em hand from 5, 6, or 7 cards.
 */
export function evaluateHoldemHand(cards: readonly StandardCardId[]): EvaluatedHoldemHand {
  const n = cards.length;
  if (n < 5 || n > 7) {
    throw new Error(`evaluateHoldemHand expects 5 to 7 cards, got ${n}`);
  }
  if (n === 5) {
    return evaluateFiveCardHoldem(cards);
  }

  let best: EvaluatedHoldemHand | null = null;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const candidate = evaluateFiveCardHoldem([
              cards[a]!,
              cards[b]!,
              cards[c]!,
              cards[d]!,
              cards[e]!,
            ]);
            if (!best || candidate.score > best.score) {
              best = candidate;
            }
          }
        }
      }
    }
  }
  return best!;
}

/**
 * Compares two evaluated Hold'em hands. Returns > 0 if `a` wins, < 0 if `b` wins, 0 for exact tie.
 */
export function compareHoldemHands(a: EvaluatedHoldemHand, b: EvaluatedHoldemHand): number {
  return a.score - b.score;
}

const SUIT_INDEX: Record<Suit, number> = { D: 0, C: 1, H: 2, S: 3 };
const STRAIGHT_MASKS: ReadonlyArray<{ mask: number; high: number }> = [
  { mask: (1 << 14) | (1 << 13) | (1 << 12) | (1 << 11) | (1 << 10), high: 14 },
  { mask: (1 << 13) | (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9), high: 13 },
  { mask: (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8), high: 12 },
  { mask: (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 7), high: 11 },
  { mask: (1 << 10) | (1 << 9) | (1 << 8) | (1 << 7) | (1 << 6), high: 10 },
  { mask: (1 << 9) | (1 << 8) | (1 << 7) | (1 << 6) | (1 << 5), high: 9 },
  { mask: (1 << 8) | (1 << 7) | (1 << 6) | (1 << 5) | (1 << 4), high: 8 },
  { mask: (1 << 7) | (1 << 6) | (1 << 5) | (1 << 4) | (1 << 3), high: 7 },
  { mask: (1 << 6) | (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2), high: 6 },
  { mask: (1 << 14) | (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2), high: 5 }, // Wheel A-2-3-4-5
];

function straightHighFromMask(mask: number): number {
  for (let i = 0; i < STRAIGHT_MASKS.length; i++) {
    const entry = STRAIGHT_MASKS[i]!;
    if ((mask & entry.mask) === entry.mask) return entry.high;
  }
  return 0;
}

function encode5(cat: number, t0: number, t1 = 0, t2 = 0, t3 = 0, t4 = 0): number {
  return ((((cat * 15 + t0) * 15 + t1) * 15 + t2) * 15 + t3) * 15 + t4;
}

/**
 * Ultra-fast O(n) 5-to-7-card Hold'em hand scorer for Monte Carlo equity simulations.
 * Produces the EXACT same comparable integer `score` as `evaluateHoldemHand(cards).score`.
 */
export function fastScoreHoldemCards(cards: readonly StandardCardId[]): number {
  const rankCounts = new Int8Array(15);
  const suitCounts = new Int8Array(4);
  const suitMasks = new Int32Array(4);
  let rankMask = 0;

  for (let i = 0; i < cards.length; i++) {
    const id = cards[i]!;
    const r = getHoldemRankValue(id);
    const s = SUIT_INDEX[getSuit(id)];
    rankCounts[r] = rankCounts[r]! + 1;
    suitCounts[s] = suitCounts[s]! + 1;
    const bit = 1 << r;
    rankMask |= bit;
    suitMasks[s] = suitMasks[s]! | bit;
  }

  // 1. Check Flush / Straight Flush / Royal Flush
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s]! >= 5) {
      flushSuit = s;
      break;
    }
  }
  if (flushSuit >= 0) {
    const sfHigh = straightHighFromMask(suitMasks[flushSuit]!);
    if (sfHigh === 14) return encode5(9, 14);
    if (sfHigh > 0) return encode5(8, sfHigh);
  }

  // Gather rank groups descending
  let quadRank = 0;
  let trip1 = 0;
  let trip2 = 0;
  let pair1 = 0;
  let pair2 = 0;

  for (let r = 14; r >= 2; r--) {
    const c = rankCounts[r]!;
    if (c === 4) {
      quadRank = r;
    } else if (c === 3) {
      if (!trip1) trip1 = r;
      else if (!trip2) trip2 = r;
    } else if (c === 2) {
      if (!pair1) pair1 = r;
      else if (!pair2) pair2 = r;
    }
  }

  // 2. Four of a Kind
  if (quadRank > 0) {
    let kicker = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== quadRank && rankCounts[r]! > 0) {
        kicker = r;
        break;
      }
    }
    return encode5(7, quadRank, kicker);
  }

  // 3. Full House
  if (trip1 > 0 && (trip2 > 0 || pair1 > 0)) {
    const fhPair = Math.max(trip2, pair1);
    return encode5(6, trip1, fhPair);
  }

  // 4. Flush
  if (flushSuit >= 0) {
    const fMask = suitMasks[flushSuit]!;
    let f0 = 0,
      f1 = 0,
      f2 = 0,
      f3 = 0,
      f4 = 0,
      found = 0;
    for (let r = 14; r >= 2 && found < 5; r--) {
      if ((fMask & (1 << r)) !== 0) {
        if (found === 0) f0 = r;
        else if (found === 1) f1 = r;
        else if (found === 2) f2 = r;
        else if (found === 3) f3 = r;
        else f4 = r;
        found++;
      }
    }
    return encode5(5, f0, f1, f2, f3, f4);
  }

  // 5. Straight
  const stHigh = straightHighFromMask(rankMask);
  if (stHigh > 0) return encode5(4, stHigh);

  // 6. Three of a Kind
  if (trip1 > 0) {
    let k1 = 0,
      k2 = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== trip1 && rankCounts[r]! > 0) {
        if (!k1) k1 = r;
        else {
          k2 = r;
          break;
        }
      }
    }
    return encode5(3, trip1, k1, k2);
  }

  // 7. Two Pair
  if (pair1 > 0 && pair2 > 0) {
    let kicker = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== pair1 && r !== pair2 && rankCounts[r]! > 0) {
        kicker = r;
        break;
      }
    }
    return encode5(2, pair1, pair2, kicker);
  }

  // 8. One Pair
  if (pair1 > 0) {
    let k1 = 0,
      k2 = 0,
      k3 = 0;
    for (let r = 14; r >= 2; r--) {
      if (r !== pair1 && rankCounts[r]! > 0) {
        if (!k1) k1 = r;
        else if (!k2) k2 = r;
        else {
          k3 = r;
          break;
        }
      }
    }
    return encode5(1, pair1, k1, k2, k3);
  }

  // 9. High Card
  let h0 = 0,
    h1 = 0,
    h2 = 0,
    h3 = 0,
    h4 = 0,
    found = 0;
  for (let r = 14; r >= 2 && found < 5; r--) {
    if (rankCounts[r]! > 0) {
      if (found === 0) h0 = r;
      else if (found === 1) h1 = r;
      else if (found === 2) h2 = r;
      else if (found === 3) h3 = r;
      else h4 = r;
      found++;
    }
  }
  return encode5(0, h0, h1, h2, h3, h4);
}

/**
 * Lightweight preflop hand strength heuristic (0.0 .. 1.0) used for UI helper & Bot AI.
 */
export function evaluatePreflopStrength(holeCards: readonly StandardCardId[]): number {
  if (holeCards.length !== 2) return 0.5;
  const r1 = getHoldemRankValue(holeCards[0]!);
  const r2 = getHoldemRankValue(holeCards[1]!);
  const high = Math.max(r1, r2);
  const low = Math.min(r1, r2);
  const suited = getSuit(holeCards[0]!) === getSuit(holeCards[1]!);
  const isPair = r1 === r2;
  const gap = high - low;

  // Chen-inspired normalized strength mapped into [0.15, 0.99]
  let score = 0;
  if (isPair) {
    // AA=14 -> ~0.98, 22 -> ~0.52
    score = 0.44 + ((high - 2) / 12) * 0.54;
  } else {
    // High card contribution
    score = 0.14 + ((high - 2) / 12) * 0.36 + ((low - 2) / 12) * 0.24;
    if (suited) score += 0.08;
    if (gap === 1) score += 0.06;
    else if (gap === 2) score += 0.03;
    else if (gap >= 4) score -= 0.05;
    if (high === 14 && low >= 10) score += 0.08;
    if (high === 13 && low >= 11) score += 0.05;
  }

  return Math.max(0.12, Math.min(0.99, Number(score.toFixed(3))));
}
