import { createCryptoRng, createSeededRng, Rng } from '../core/rng.js';
import { BotDifficulty } from '../types/capsa.js';
import { FULL_DECK, StandardCardId } from '../types/cards.js';
import { HoldemActionType, HoldemClientState } from '../types/holdem.js';
import { evaluatePreflopStrength, fastScoreHoldemCards } from './evaluator.js';

export interface HoldemBotDecision {
  action: HoldemActionType;
  amount?: number;
}

/**
 * Lightweight Monte Carlo win/tie equity estimator using ONLY the bot's hole cards
 * and public community cards (100% fair — never inspects real opponent hands or deck).
 */
function estimateEquity(
  holeCards: readonly StandardCardId[],
  communityCards: readonly StandardCardId[],
  activeOpponents: number,
  iterations: number,
  rng: Rng,
): number {
  if (holeCards.length !== 2) return 0.5;
  const oppCount = Math.max(1, Math.min(8, activeOpponents));

  const known = new Set<StandardCardId>([...holeCards, ...communityCards]);
  const pool: StandardCardId[] = FULL_DECK.filter((c) => !known.has(c));
  const neededBoard = 5 - communityCards.length;
  const neededTotal = neededBoard + oppCount * 2;
  if (pool.length < neededTotal) return 0.5;

  let wins = 0;
  const deckCopy = [...pool];

  for (let iter = 0; iter < iterations; iter++) {
    // Partial Fisher-Yates for only `neededTotal` draws (fast!)
    for (let i = 0; i < neededTotal; i++) {
      const swapIdx = i + rng.nextInt(deckCopy.length - i);
      const tmp = deckCopy[i]!;
      deckCopy[i] = deckCopy[swapIdx]!;
      deckCopy[swapIdx] = tmp;
    }

    const board: StandardCardId[] = [...communityCards];
    let cursor = 0;
    for (let b = 0; b < neededBoard; b++) {
      board.push(deckCopy[cursor++]!);
    }

    const myScore = fastScoreHoldemCards([...holeCards, ...board]);
    let beaten = false;
    let ties = 0;

    for (let o = 0; o < oppCount; o++) {
      const oppScore = fastScoreHoldemCards([
        deckCopy[cursor++]!,
        deckCopy[cursor++]!,
        ...board,
      ]);
      if (oppScore > myScore) {
        beaten = true;
        break;
      }
      if (oppScore === myScore) {
        ties++;
      }
    }

    if (!beaten) {
      wins += ties > 0 ? 1 / (ties + 1) : 1;
    }
  }

  return wins / Math.max(1, iterations);
}

function roundToBlindUnit(amount: number, unit: number): number {
  const step = Math.max(10, Math.floor(unit));
  return Math.max(step, Math.round(amount / step) * step);
}

/**
 * Decides a legal Texas Hold'em move strictly from the bot's filtered client state.
 */
export function decideHoldemBotMove(
  view: HoldemClientState,
  difficulty: BotDifficulty = 'medium',
  seed?: number | string,
): HoldemBotDecision {
  const legal = view.legalActions;
  if (!legal) return { action: 'fold' };

  const rng = seed !== undefined ? createSeededRng(seed) : createCryptoRng();
  const roll = () => rng.nextInt(1000) / 1000;

  const mySeat = view.mySeatIndex !== null ? view.seats[view.mySeatIndex] : null;
  if (!mySeat) return legal.canCheck ? { action: 'check' } : { action: 'fold' };

  const activeOpponents = Math.max(
    1,
    view.seats.filter((s) => s.inHand && !s.hasFolded && s.seatIndex !== view.mySeatIndex).length,
  );

  // Position bonus: closer to dealer (late position) plays slightly wider
  const seatCount = Math.max(2, view.seats.length);
  const distFromDealer = (mySeat.seatIndex - view.dealerSeat + seatCount) % seatCount;
  const isLatePosition = distFromDealer === 0 || distFromDealer >= seatCount - 1;
  const positionBonus = isLatePosition ? 0.04 : 0;

  let strength: number;
  if (view.phase === 'PREFLOP') {
    const rawPre = evaluatePreflopStrength(view.myHoleCards);
    if (difficulty === 'easy') {
      strength = rawPre;
    } else {
      // Adjust preflop strength slightly for multiway pots
      const multiwayPenalty = Math.min(0.14, (activeOpponents - 1) * 0.03);
      strength = Math.max(0.1, rawPre - multiwayPenalty + positionBonus);
    }
  } else if (difficulty === 'easy') {
    const catRank = view.myBestHand?.categoryRank ?? 0;
    strength = Math.min(0.96, 0.22 + catRank * 0.14 + (roll() - 0.5) * 0.12);
  } else {
    const iterations = difficulty === 'hard' ? 85 : 42;
    const equity = estimateEquity(
      view.myHoleCards,
      view.communityCards,
      activeOpponents,
      iterations,
      rng,
    );
    strength = Math.min(0.99, equity + (difficulty === 'hard' ? positionBonus * 0.6 : 0));
  }

  const pot = Math.max(view.config.bigBlind, view.totalPot);
  const toCall = legal.canCall ? legal.callAmount : 0;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;

  // Helpers to build valid bet/raise/all-in safely within legal boundaries
  const makeAggressiveMove = (desiredTotal: number): HoldemBotDecision => {
    const clamped = Math.max(
      legal.minBetOrRaiseTo,
      Math.min(legal.maxBetOrRaiseTo, roundToBlindUnit(desiredTotal, view.config.smallBlind)),
    );
    if (clamped >= legal.maxBetOrRaiseTo && legal.canAllIn) {
      return { action: 'all_in' };
    }
    if (legal.canBet) {
      return { action: 'bet', amount: clamped };
    }
    if (legal.canRaise) {
      return { action: 'raise', amount: clamped };
    }
    if (legal.canCall) return { action: 'call' };
    if (legal.canCheck) return { action: 'check' };
    return { action: 'fold' };
  };

  // --- EASY BOT: loose, straightforward, occasional small bluff ---
  if (difficulty === 'easy') {
    if (legal.canCheck) {
      if (strength >= 0.72 && (legal.canBet || legal.canRaise) && roll() < 0.65) {
        return makeAggressiveMove(view.currentBet + Math.max(view.config.bigBlind, Math.floor(pot * 0.5)));
      }
      if (roll() < 0.12 && (legal.canBet || legal.canRaise)) {
        return makeAggressiveMove(legal.minBetOrRaiseTo);
      }
      return { action: 'check' };
    }

    if (strength >= 0.8 && (legal.canRaise || legal.canBet) && roll() < 0.5) {
      return makeAggressiveMove(view.currentBet + Math.max(view.minRaiseIncrement, Math.floor(pot * 0.6)));
    }
    if (strength >= potOdds * 0.85 || toCall <= view.config.bigBlind) {
      return { action: 'call' };
    }
    return roll() < 0.12 ? { action: 'call' } : { action: 'fold' };
  }

  // --- MEDIUM & HARD BOT: equity vs pot odds + adaptive sizing + controlled bluffs ---
  const bluffRate = difficulty === 'hard' ? (isLatePosition ? 0.16 : 0.09) : 0.07;
  const valueRaiseThreshold = difficulty === 'hard' ? 0.64 : 0.68;
  const monsterThreshold = difficulty === 'hard' ? 0.82 : 0.84;

  if (legal.canCheck) {
    if (strength >= monsterThreshold && (legal.canBet || legal.canRaise)) {
      // Occasionally slow-play monsters on flop (20% on hard)
      if (difficulty === 'hard' && view.phase === 'FLOP' && roll() < 0.2) {
        return { action: 'check' };
      }
      const sizing = view.currentBet + Math.floor(pot * (0.65 + roll() * 0.35));
      return makeAggressiveMove(sizing);
    }
    if (strength >= 0.56 && (legal.canBet || legal.canRaise) && roll() < 0.72) {
      const sizing = view.currentBet + Math.floor(pot * (0.45 + roll() * 0.25));
      return makeAggressiveMove(sizing);
    }
    // Controlled bluff when checked to
    if (roll() < bluffRate && (legal.canBet || legal.canRaise)) {
      const sizing = view.currentBet + Math.max(view.config.bigBlind, Math.floor(pot * 0.55));
      return makeAggressiveMove(sizing);
    }
    return { action: 'check' };
  }

  // Facing a bet/raise: compare equity against pot odds
  if (strength >= monsterThreshold) {
    if ((legal.canRaise || legal.canBet) && roll() < 0.8) {
      const target =
        mySeat.stack <= pot * 1.35
          ? legal.maxBetOrRaiseTo
          : view.currentBet + Math.max(view.minRaiseIncrement, Math.floor(pot * 0.85));
      return makeAggressiveMove(target);
    }
    return { action: 'call' };
  }

  if (strength >= valueRaiseThreshold && strength > potOdds + 0.14) {
    if ((legal.canRaise || legal.canBet) && roll() < 0.45) {
      const target = view.currentBet + Math.max(view.minRaiseIncrement, Math.floor(pot * 0.65));
      return makeAggressiveMove(target);
    }
    return { action: 'call' };
  }

  // Profitable call based on equity vs pot odds (with slight tolerance for drawing hands preflop/flop)
  const drawSlack = view.phase === 'PREFLOP' || view.phase === 'FLOP' ? 0.04 : 0.01;
  if (strength + drawSlack >= potOdds) {
    return { action: 'call' };
  }

  // Occasional controlled re-raise bluff on Hard when facing a small bet
  if (
    difficulty === 'hard' &&
    isLatePosition &&
    toCall <= pot * 0.35 &&
    (legal.canRaise || legal.canBet) &&
    roll() < 0.06
  ) {
    return makeAggressiveMove(view.currentBet + Math.max(view.minRaiseIncrement, Math.floor(pot * 0.6)));
  }

  return { action: 'fold' };
}
