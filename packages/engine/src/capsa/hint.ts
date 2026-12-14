import { Card, CardId, parseCard, sortCapsaCardsByRank } from '../types/cards.js';
import { CapsaCombo, CapsaComboType } from '../types/capsa.js';
import { canBeatCombo, compareCombos, evaluateCombo } from './combinations.js';

export interface ScannedComboGroup {
  type: CapsaComboType;
  combos: CapsaCombo[];
  /** Subset of `combos` that can legally be played right now against the active table */
  playableCombos: CapsaCombo[];
}

export interface HandCardGroup {
  label: string;
  type: CapsaComboType | 'SINGLE';
  cards: CardId[];
}

const SCAN_ORDER: CapsaComboType[] = [
  'JOKER',
  'ROYAL_FLUSH',
  'STRAIGHT_FLUSH',
  'FOUR_OF_A_KIND',
  'FULL_HOUSE',
  'FLUSH',
  'STRAIGHT',
  'TRIPLE',
  'PAIR',
];

/**
 * Enumerates all legal combinations from `hand` that can be played given
 * the current `tableCombo` (or null for free lead) and `mustInclude3D`.
 * Results are sorted from weakest to strongest within each length group.
 */
export function findLegalPlays(
  hand: readonly CardId[],
  tableCombo: CapsaCombo | null,
  mustInclude3D: boolean,
): CapsaCombo[] {
  const sorted = sortCapsaCardsByRank(hand);
  const parsed = sorted.map(parseCard);

  const candidates: CapsaCombo[] = [];
  const targetLen = tableCombo ? tableCombo.cards.length : null;

  if (targetLen === null || targetLen === 1) {
    for (const c of sorted) {
      const combo = evaluateCombo([c]);
      if (combo) candidates.push(combo);
    }
  } else {
    // A single Joker can beat ANY combo (Pair, Triple, Straight, ..., 4 of a Kind, Royal Flush)
    for (const c of sorted) {
      if (c === 'JR' || c === 'JB') {
        const combo = evaluateCombo([c]);
        if (combo) candidates.push(combo);
      }
    }
  }

  if (
    targetLen === null ||
    targetLen === 2 ||
    (tableCombo && tableCombo.fiveCardTier >= 4 && tableCombo.type !== 'JOKER')
  ) {
    generatePairs(parsed, candidates);
  }

  if (targetLen === null || targetLen === 3) {
    generateTriples(parsed, candidates);
  }

  if (targetLen === null || targetLen === 5) {
    generateFiveCardCombos(parsed, candidates);
  }

  const filtered = candidates.filter((combo) => {
    if (mustInclude3D && !combo.cards.includes('3D')) return false;
    if (tableCombo && !canBeatCombo(combo, tableCombo)) return false;
    return true;
  });

  // Deduplicate by sorted card key
  const seen = new Set<string>();
  const unique: CapsaCombo[] = [];
  for (const combo of filtered) {
    const key = combo.cards.join(',');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(combo);
    }
  }

  unique.sort((a, b) => {
    // Keep JOKER at the end of its group so hints/bots prefer normal beaters before burning Joker
    if (a.type === 'JOKER' && b.type !== 'JOKER') return 1;
    if (b.type === 'JOKER' && a.type !== 'JOKER') return -1;
    if (a.cards.length !== b.cards.length) {
      return a.cards.length - b.cards.length;
    }
    return compareCombos(a, b);
  });

  return unique;
}

/**
 * Scans the entire hand for all distinct combo types (Pair, Triple, Straight, Flush,
 * Full House, Four of a Kind, Straight Flush, Royal Flush) for the UI quick-select / hint bar.
 */
export function scanHandCombos(
  hand: readonly CardId[],
  tableCombo: CapsaCombo | null = null,
  mustInclude3D = false,
): ScannedComboGroup[] {
  const allCombos = findLegalPlays(hand, null, false);
  const byType = new Map<CapsaComboType, CapsaCombo[]>();

  for (const combo of allCombos) {
    if (combo.type === 'SINGLE') continue;
    const list = byType.get(combo.type);
    if (list) list.push(combo);
    else byType.set(combo.type, [combo]);
  }

  const groups: ScannedComboGroup[] = [];
  for (const type of SCAN_ORDER) {
    const combos = byType.get(type);
    if (!combos || combos.length === 0) continue;

    // Limit extreme permutation bloat per type while keeping best variety
    const trimmed = deduplicateRepresentativeCombos(combos, 12);
    const playableCombos = trimmed.filter((c) => {
      if (mustInclude3D && !c.cards.includes('3D')) return false;
      if (tableCombo && !canBeatCombo(c, tableCombo)) return false;
      return true;
    });

    groups.push({ type, combos: trimmed, playableCombos });
  }

  return groups;
}

/**
 * Partitions a player's hand greedily into non-overlapping visual groups
 * (Royal Flush / Straight Flush / Four of a Kind / Full House / Flush / Straight -> Triple -> Pair -> Singles)
 * so the player can organize their hand cleanly with one tap.
 */
export function groupHandByCombos(hand: readonly CardId[]): {
  orderedCards: CardId[];
  groups: HandCardGroup[];
} {
  let remaining = sortCapsaCardsByRank(hand);
  const groups: HandCardGroup[] = [];

  const extractionPriority: Array<{ type: CapsaComboType; label: string }> = [
    { type: 'ROYAL_FLUSH', label: 'Royal Flush' },
    { type: 'STRAIGHT_FLUSH', label: 'Straight Flush' },
    { type: 'FOUR_OF_A_KIND', label: '4 of a Kind' },
    { type: 'FULL_HOUSE', label: 'Full House' },
    { type: 'FLUSH', label: 'Flush' },
    { type: 'STRAIGHT', label: 'Straight' },
    { type: 'TRIPLE', label: 'Triple' },
    { type: 'PAIR', label: 'Pair' },
  ];

  for (const target of extractionPriority) {
    while (remaining.length >= 2) {
      const all = findLegalPlays(remaining, null, false).filter((c) => c.type === target.type);
      if (all.length === 0) break;
      const picked = all[0]!;
      groups.push({ label: target.label, type: target.type, cards: picked.cards });
      const used = new Set(picked.cards);
      remaining = remaining.filter((c) => !used.has(c));
    }
  }

  if (remaining.length > 0) {
    groups.push({ label: 'Single', type: 'SINGLE', cards: remaining });
  }

  const orderedCards = groups.flatMap((g) => g.cards);
  return { orderedCards, groups };
}

/**
 * Returns the smallest legal combination to play (used by the Hint button).
 */
export function getHintCombo(
  hand: readonly CardId[],
  tableCombo: CapsaCombo | null,
  mustInclude3D: boolean,
): CapsaCombo | null {
  const legal = findLegalPlays(hand, tableCombo, mustInclude3D);
  if (legal.length === 0) return null;

  if (tableCombo) {
    return legal[0]!;
  }

  const fiveCards = legal.filter(
    (c) =>
      c.cards.length === 5 &&
      !c.cards.some((id) => id.startsWith('2') || id === 'JB' || id === 'JR'),
  );
  if (fiveCards.length > 0) return fiveCards[0]!;

  const pairsOrTriples = legal.filter(
    (c) => (c.cards.length === 2 || c.cards.length === 3) && c.primaryRank < 10,
  );
  if (pairsOrTriples.length > 0) return pairsOrTriples[0]!;

  return legal[0]!;
}

function deduplicateRepresentativeCombos(combos: CapsaCombo[], maxCount: number): CapsaCombo[] {
  if (combos.length <= maxCount) return combos;
  const out: CapsaCombo[] = [];
  const seenKey = new Set<string>();
  for (const c of combos) {
    const key = `${c.type}:${c.primaryRank}:${c.primarySuit}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      out.push(c);
    }
    if (out.length >= maxCount) break;
  }
  return out;
}

function generatePairs(cards: Card[], out: CapsaCombo[]): void {
  // Joker is standalone only and cannot be combined into a Pair
  const normals = cards.filter((c) => !c.isJoker);
  const byRank = groupByRank(normals);

  for (const group of byRank.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const combo = evaluateCombo([group[i]!.id, group[j]!.id]);
        if (combo) out.push(combo);
      }
    }
  }
}

function generateTriples(cards: Card[], out: CapsaCombo[]): void {
  // Joker is standalone only and cannot be combined into a Triple
  const normals = cards.filter((c) => !c.isJoker);
  const byRank = groupByRank(normals);

  for (const group of byRank.values()) {
    if (group.length >= 3) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          for (let k = j + 1; k < group.length; k++) {
            const combo = evaluateCombo([group[i]!.id, group[j]!.id, group[k]!.id]);
            if (combo) out.push(combo);
          }
        }
      }
    }
  }
}

function generateFiveCardCombos(cards: Card[], out: CapsaCombo[]): void {
  // Joker is standalone only and cannot be combined into any 5-card combination
  const normals = cards.filter((c) => !c.isJoker);
  if (normals.length < 5) return;

  const byRank = groupByRank(normals);
  const bySuit = groupBySuit(normals);

  // 1. Straights, Straight Flushes & Royal Flushes (ranks 0..12, including 10-J-Q-K-A and J-Q-K-A-2)
  for (let start = 0; start <= 8; start++) {
    const bucket0 = byRank.get(start);
    const bucket1 = byRank.get(start + 1);
    const bucket2 = byRank.get(start + 2);
    const bucket3 = byRank.get(start + 3);
    const bucket4 = byRank.get(start + 4);
    if (!bucket0 || !bucket1 || !bucket2 || !bucket3 || !bucket4) continue;

    for (const c0 of bucket0) {
      for (const c1 of bucket1) {
        for (const c2 of bucket2) {
          for (const c3 of bucket3) {
            for (const c4 of bucket4) {
              const combo = evaluateCombo([c0.id, c1.id, c2.id, c3.id, c4.id]);
              if (combo) out.push(combo);
            }
          }
        }
      }
    }
  }

  // 2. Flushes (5 of same suit)
  for (const suited of bySuit.values()) {
    if (suited.length < 5) continue;
    const n = suited.length;
    for (let a = 0; a < n - 4; a++) {
      for (let b = a + 1; b < n - 3; b++) {
        for (let c = b + 1; c < n - 2; c++) {
          for (let d = c + 1; d < n - 1; d++) {
            for (let e = d + 1; e < n; e++) {
              const combo = evaluateCombo([
                suited[a]!.id,
                suited[b]!.id,
                suited[c]!.id,
                suited[d]!.id,
                suited[e]!.id,
              ]);
              if (combo) out.push(combo);
            }
          }
        }
      }
    }
  }

  // 3. Full Houses (3 + 2)
  const tripleGroups: Card[][] = [];
  const pairGroups: Card[][] = [];
  for (const group of byRank.values()) {
    if (group.length >= 3) tripleGroups.push(group.slice(0, 3));
    if (group.length >= 2) pairGroups.push(group.slice(0, 2));
  }
  for (const tri of tripleGroups) {
    for (const pair of pairGroups) {
      if (tri[0]!.rankValue === pair[0]!.rankValue) continue;
      const combo = evaluateCombo([tri[0]!.id, tri[1]!.id, tri[2]!.id, pair[0]!.id, pair[1]!.id]);
      if (combo) out.push(combo);
    }
  }

  // 4. Four of a Kind (4 + 1)
  for (const [rankValue, group] of byRank) {
    if (group.length === 4) {
      for (const kicker of normals) {
        if (kicker.rankValue === rankValue) continue;
        const combo = evaluateCombo([
          group[0]!.id,
          group[1]!.id,
          group[2]!.id,
          group[3]!.id,
          kicker.id,
        ]);
        if (combo) out.push(combo);
      }
    }
  }
}

function groupByRank(cards: Card[]): Map<number, Card[]> {
  const map = new Map<number, Card[]>();
  for (const c of cards) {
    const arr = map.get(c.rankValue);
    if (arr) arr.push(c);
    else map.set(c.rankValue, [c]);
  }
  return map;
}

function groupBySuit(cards: Card[]): Map<number, Card[]> {
  const map = new Map<number, Card[]>();
  for (const c of cards) {
    const arr = map.get(c.suitValue);
    if (arr) arr.push(c);
    else map.set(c.suitValue, [c]);
  }
  return map;
}
