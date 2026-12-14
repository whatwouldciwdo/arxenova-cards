import { CardId } from '../types/cards.js';
import { BotDifficulty, CapsaClientState, CapsaCombo } from '../types/capsa.js';
import { findLegalPlays } from './hint.js';

export type BotDecision =
  | { action: 'play'; cards: CardId[] }
  | { action: 'pass' };

/**
 * Decides a bot's next action using ONLY its own hand and public table state
 * (fairness guarantee: bot never inspects opponents' hands or undealt deck).
 */
export function decideCapsaBotMove(
  clientState: CapsaClientState,
  difficulty: BotDifficulty = 'medium',
): BotDecision {
  const tableCombo = clientState.tablePlay?.combo ?? null;
  const legal = findLegalPlays(clientState.myHand, tableCombo, clientState.mustInclude3D);

  if (legal.length === 0) {
    return { action: 'pass' };
  }

  // If any single play empties our hand immediately, always take it!
  const winningPlay = legal.find((c) => c.cards.length === clientState.myHand.length);
  if (winningPlay) {
    return { action: 'play', cards: winningPlay.cards };
  }

  if (difficulty === 'easy') {
    return chooseEasyMove(legal, tableCombo);
  }

  if (difficulty === 'hard') {
    return chooseHardMove(legal, clientState, tableCombo);
  }

  return chooseMediumMove(legal, clientState, tableCombo);
}

function chooseEasyMove(legal: CapsaCombo[], tableCombo: CapsaCombo | null): BotDecision {
  // Easy bot simply plays one of the lowest 2 legal options
  const pickIndex = legal.length > 1 && Math.random() < 0.35 ? 1 : 0;
  const picked = legal[pickIndex]!;

  // Occasionally passes on a high card if not leading
  if (tableCombo && picked.primaryRank >= 12 && Math.random() < 0.3) {
    return { action: 'pass' };
  }
  return { action: 'play', cards: picked.cards };
}

function chooseMediumMove(
  legal: CapsaCombo[],
  state: CapsaClientState,
  tableCombo: CapsaCombo | null,
): BotDecision {
  const minOpponentCards = getMinOpponentCardCount(state);

  // Leading freely: shed 5-card combos first (without burning 2s), then low pairs/triples, then low singles
  if (!tableCombo) {
    const safeFive = legal.filter(
      (c) => c.cards.length === 5 && !c.cards.some((id) => id.startsWith('2')),
    );
    if (safeFive.length > 0) return { action: 'play', cards: safeFive[0]!.cards };

    const lowMulti = legal.filter(
      (c) => (c.cards.length === 2 || c.cards.length === 3) && c.primaryRank <= 9,
    );
    if (lowMulti.length > 0) return { action: 'play', cards: lowMulti[0]!.cards };

    // If an opponent is down to 1 card, lead with our highest single or a multi-card combo
    if (minOpponentCards === 1) {
      const multi = legal.filter((c) => c.cards.length > 1);
      if (multi.length > 0) return { action: 'play', cards: multi[0]!.cards };
      const singles = legal.filter((c) => c.cards.length === 1);
      if (singles.length > 0) return { action: 'play', cards: singles[singles.length - 1]!.cards };
    }

    return { action: 'play', cards: legal[0]!.cards };
  }

  // Responding to a combo: play weakest winning combo, but conserve 2s early unless opponent is low
  const best = legal[0]!;
  if (best.primaryRank === 12 && state.myHand.length > 6 && minOpponentCards > 4) {
    return { action: 'pass' };
  }

  return { action: 'play', cards: best.cards };
}

function chooseHardMove(
  legal: CapsaCombo[],
  state: CapsaClientState,
  tableCombo: CapsaCombo | null,
): BotDecision {
  const minOpponentCards = getMinOpponentCardCount(state);

  if (!tableCombo) {
    // Score each lead option: prefer shedding more cards with lower average rank,
    // while keeping high control cards (A, 2) for later.
    let bestScore = -Infinity;
    let bestCombo = legal[0]!;

    for (const combo of legal) {
      const hasTwo = combo.cards.some((id) => id.startsWith('2'));
      let score = combo.cards.length * 14 - combo.primaryRank * 1.5;
      if (hasTwo && state.myHand.length > 4) score -= 22;

      // Danger defense: if opponent has 1 card left, strongly prefer multi-card or high single
      if (minOpponentCards === 1) {
        if (combo.cards.length > 1) score += 25;
        else score += combo.primaryRank * 3;
      }

      if (score > bestScore) {
        bestScore = score;
        bestCombo = combo;
      }
    }

    return { action: 'play', cards: bestCombo.cards };
  }

  // Responding: if opponent is about to win (<= 2 cards), play our strongest stopper!
  if (minOpponentCards <= 2) {
    const strongest = legal[legal.length - 1]!;
    return { action: 'play', cards: strongest.cards };
  }

  // Otherwise choose weakest beater, passing if it forces breaking a strong 2 too early
  const weakest = legal[0]!;
  if (weakest.primaryRank === 12 && state.myHand.length > 7 && minOpponentCards > 5) {
    return { action: 'pass' };
  }

  return { action: 'play', cards: weakest.cards };
}

function getMinOpponentCardCount(state: CapsaClientState): number {
  let min = 13;
  for (const seat of state.seats) {
    if (seat.seatIndex === state.mySeatIndex) continue;
    if (seat.cardCount < min) min = seat.cardCount;
  }
  return min;
}
