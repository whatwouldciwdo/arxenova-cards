import { createShuffledDeck } from '../core/deck.js';
import { StandardCardId } from '../types/cards.js';
import {
  DEFAULT_HOLDEM_CONFIG,
  EvaluatedHoldemHand,
  HoldemActionType,
  HoldemActorEvent,
  HoldemClientSeat,
  HoldemClientState,
  HoldemConfig,
  HoldemEngineState,
  HoldemHandHistoryEntry,
  HoldemHandResult,
  HoldemLegalActions,
  HoldemPhase,
  HoldemPlayerInput,
  HoldemPot,
  HoldemPotAward,
  HoldemRevealedHand,
  HoldemSeatState,
  HoldemSettlement,
} from '../types/holdem.js';
import { evaluateHoldemHand } from './evaluator.js';

export type HoldemActionResult =
  | { ok: true; state: HoldemEngineState; handResult?: HoldemHandResult }
  | { ok: false; error: string };

/**
 * Creates an initial Hold'em table state in WAITING phase.
 */
export function createHoldemState(
  players: HoldemPlayerInput[],
  partialConfig?: Partial<HoldemConfig>,
): HoldemEngineState {
  const config: HoldemConfig = { ...DEFAULT_HOLDEM_CONFIG, ...partialConfig };
  if (players.length < 2 || players.length > config.maxSeats) {
    throw new Error(`Texas Hold'em requires 2 to ${config.maxSeats} players`);
  }

  const seats: HoldemSeatState[] = players.map((p, idx) => ({
    seatIndex: idx,
    playerId: p.playerId,
    username: p.username,
    displayName: p.displayName,
    avatar: p.avatar,
    isBot: p.isBot,
    botDifficulty: p.botDifficulty,
    isConnected: p.isConnected ?? true,
    stack: Math.max(0, Math.floor(p.stack)),
    holeCards: [],
    currentBet: 0,
    totalCommitted: 0,
    hasFolded: false,
    isAllIn: false,
    isSittingOut: Boolean(p.isSittingOut),
    hasActedThisStreet: false,
    inHand: false,
    lastAction: undefined,
    timeBankRemainingMs: config.timeBankMs,
  }));

  return {
    version: 0,
    handNumber: 0,
    phase: 'WAITING',
    config,
    deck: [],
    communityCards: [],
    seats,
    dealerSeat: 0,
    smallBlindSeat: 0,
    bigBlindSeat: 1 % seats.length,
    currentTurnSeat: null,
    currentBet: 0,
    minRaiseIncrement: config.bigBlind,
    pots: [],
    lastActorAction: null,
    lastResult: null,
    handHistory: [],
  };
}

/**
 * Computes exact Main Pot + Side Pots from every seat's totalCommitted.
 * Dead money from folded players stays in pots; only non-folded players are eligible to win.
 */
export function calculateSidePots(seats: readonly HoldemSeatState[]): HoldemPot[] {
  const contributors = seats.filter((s) => s.totalCommitted > 0);
  if (contributors.length === 0) return [];

  const levels = [...new Set(contributors.map((s) => s.totalCommitted))].sort((a, b) => a - b);
  const rawPots: HoldemPot[] = [];
  let prev = 0;

  for (const level of levels) {
    const slice = level - prev;
    if (slice <= 0) continue;
    const atOrAbove = contributors.filter((s) => s.totalCommitted >= level);
    const amount = slice * atOrAbove.length;
    const eligible = atOrAbove
      .filter((s) => s.inHand && !s.hasFolded)
      .map((s) => s.seatIndex)
      .sort((a, b) => a - b);

    if (eligible.length === 0) {
      // Defensive fallback: attach dead slice to last pot with eligible players
      const prevPot = rawPots[rawPots.length - 1];
      if (prevPot) {
        prevPot.amount += amount;
      } else {
        const allAlive = seats
          .filter((s) => s.inHand && !s.hasFolded)
          .map((s) => s.seatIndex)
          .sort((a, b) => a - b);
        rawPots.push({ amount, eligibleSeatIndices: allAlive });
      }
    } else {
      const last = rawPots[rawPots.length - 1];
      if (
        last &&
        last.eligibleSeatIndices.length === eligible.length &&
        last.eligibleSeatIndices.every((v, i) => v === eligible[i])
      ) {
        last.amount += amount;
      } else {
        rawPots.push({ amount, eligibleSeatIndices: eligible });
      }
    }
    prev = level;
  }

  return rawPots;
}

function findNextSeatMatching(
  seats: readonly HoldemSeatState[],
  fromSeat: number,
  predicate: (seat: HoldemSeatState) => boolean,
): number | null {
  const n = seats.length;
  if (n === 0) return null;
  for (let step = 1; step <= n; step++) {
    const idx = (fromSeat + step) % n;
    const seat = seats[idx];
    if (seat && predicate(seat)) return idx;
  }
  return null;
}

function postChips(seat: HoldemSeatState, rawAmount: number): number {
  const paid = Math.max(0, Math.min(seat.stack, Math.floor(rawAmount)));
  seat.stack -= paid;
  seat.currentBet += paid;
  seat.totalCommitted += paid;
  if (seat.stack === 0) {
    seat.isAllIn = true;
  }
  return paid;
}

/**
 * Starts a new Texas Hold'em hand:
 * - Rotates Dealer button clockwise among eligible players (stack > 0 & not sitting out)
 * - Handles Heads-Up rule (Dealer = Small Blind, acts first preflop)
 * - Posts Small Blind & Big Blind automatically
 * - Deals 2 hole cards to each active seat using CSPRNG (or deterministic seed)
 */
export function startHoldemHand(
  prevState: HoldemEngineState,
  seed?: number | string,
): HoldemEngineState {
  const eligibleCount = prevState.seats.filter((s) => !s.isSittingOut && s.stack > 0).length;
  if (eligibleCount < 2) {
    throw new Error('At least 2 active players with chips are required to deal a Hold’em hand.');
  }

  const deck = createShuffledDeck(seed, false, 0) as StandardCardId[];
  let deckCursor = 0;

  const seats: HoldemSeatState[] = prevState.seats.map((s) => {
    const canPlay = !s.isSittingOut && s.stack > 0;
    return {
      ...s,
      holeCards: [],
      currentBet: 0,
      totalCommitted: 0,
      hasFolded: !canPlay,
      isAllIn: false,
      hasActedThisStreet: false,
      inHand: canPlay,
      lastAction: undefined,
    };
  });

  // Rotate dealer button clockwise on hand 2+, or pick first eligible on hand 1
  const dealerSeat =
    prevState.handNumber === 0
      ? seats.find((s) => s.inHand)!.seatIndex
      : (findNextSeatMatching(seats, prevState.dealerSeat, (s) => s.inHand) ??
        seats.find((s) => s.inHand)!.seatIndex);

  const isHeadsUp = eligibleCount === 2;
  const smallBlindSeat = isHeadsUp
    ? dealerSeat
    : findNextSeatMatching(seats, dealerSeat, (s) => s.inHand)!;
  const bigBlindSeat = findNextSeatMatching(seats, smallBlindSeat, (s) => s.inHand)!;

  // Deal 2 hole cards to every active player (clockwise starting from SB)
  for (let round = 0; round < 2; round++) {
    for (let offset = 0; offset < seats.length; offset++) {
      const idx = (smallBlindSeat + offset) % seats.length;
      const seat = seats[idx]!;
      if (!seat.inHand) continue;
      seat.holeCards.push(deck[deckCursor++]!);
    }
  }

  // Post Small Blind & Big Blind
  const sbSeatObj = seats[smallBlindSeat]!;
  const sbPaid = postChips(sbSeatObj, prevState.config.smallBlind);
  sbSeatObj.lastAction = { type: 'sb', amount: sbPaid };

  const bbSeatObj = seats[bigBlindSeat]!;
  const bbPaid = postChips(bbSeatObj, prevState.config.bigBlind);
  bbSeatObj.lastAction = { type: 'bb', amount: bbPaid };

  const currentBet = Math.max(sbSeatObj.currentBet, bbSeatObj.currentBet);
  const pots = calculateSidePots(seats);

  const base: HoldemEngineState = {
    version: prevState.version + 1,
    handNumber: prevState.handNumber + 1,
    phase: 'PREFLOP',
    config: prevState.config,
    deck: deck.slice(deckCursor),
    communityCards: [],
    seats,
    dealerSeat,
    smallBlindSeat,
    bigBlindSeat,
    currentTurnSeat: null,
    currentBet,
    minRaiseIncrement: prevState.config.bigBlind,
    pots,
    lastActorAction: null,
    lastResult: null,
    handHistory: prevState.handHistory,
  };

  // Preflop first-to-act: Heads-Up -> SB (dealer); 3+ -> UTG (left of BB)
  const firstCandidateStart = isHeadsUp ? bigBlindSeat : bigBlindSeat;
  // Wait: in Heads-Up, findNextSeatMatching(seats, bigBlindSeat, ...) returns smallBlindSeat!
  // In 3+, findNextSeatMatching(seats, bigBlindSeat, ...) returns UTG!
  const firstToAct = findNextSeatMatching(
    seats,
    firstCandidateStart,
    (s) => s.inHand && !s.hasFolded && !s.isAllIn,
  );

  // Edge case: blinds put everyone (or all but one who already covers) all-in immediately!
  const nonAllInAlive = seats.filter((s) => s.inHand && !s.hasFolded && !s.isAllIn);
  const someoneOwesChips = nonAllInAlive.some((s) => s.currentBet < currentBet);
  if (firstToAct === null || (nonAllInAlive.length <= 1 && !someoneOwesChips)) {
    return runOutToShowdown(base);
  }

  return {
    ...base,
    currentTurnSeat: firstToAct,
  };
}

/**
 * Returns the exact set of legal actions and valid bet/raise boundaries for a player.
 */
export function getHoldemLegalActions(
  state: HoldemEngineState,
  playerId: string,
): HoldemLegalActions | null {
  if (
    state.phase === 'WAITING' ||
    state.phase === 'SHOWDOWN' ||
    state.currentTurnSeat === null
  ) {
    return null;
  }

  const seat = state.seats[state.currentTurnSeat];
  if (!seat || seat.playerId !== playerId || !seat.inHand || seat.hasFolded || seat.isAllIn) {
    return null;
  }

  const toCall = Math.max(0, state.currentBet - seat.currentBet);
  const maxTotal = seat.currentBet + seat.stack;
  const canCheck = toCall === 0;
  const canCall = toCall > 0 && seat.stack > 0;
  const callAmount = Math.min(toCall, seat.stack);

  const canBet = state.currentBet === 0 && seat.stack > 0;
  // Standard WSOP/TDA rule: cannot re-raise if already acted on this street and facing only a short all-in
  const canRaise =
    state.currentBet > 0 && !seat.hasActedThisStreet && maxTotal > state.currentBet;

  const minTarget =
    state.currentBet === 0
      ? Math.min(maxTotal, state.config.bigBlind)
      : Math.min(maxTotal, state.currentBet + state.minRaiseIncrement);

  const canAllIn = seat.stack > 0 && (canBet || canRaise || toCall >= seat.stack);

  return {
    canFold: true,
    canCheck,
    canCall,
    callAmount,
    canBet,
    canRaise,
    minBetOrRaiseTo: minTarget,
    maxBetOrRaiseTo: maxTotal,
    canAllIn,
    allInTo: maxTotal,
  };
}

/**
 * Applies a player's betting action ('fold' | 'check' | 'call' | 'bet' | 'raise' | 'all_in').
 * For 'bet' and 'raise', `amount` is the TOTAL street bet target (e.g., raise to 2500).
 */
export function applyHoldemAction(
  state: HoldemEngineState,
  playerId: string,
  action: HoldemActionType,
  amount?: number,
): HoldemActionResult {
  if (state.phase === 'WAITING' || state.phase === 'SHOWDOWN') {
    return { ok: false, error: 'Hand is not currently active.' };
  }
  if (state.currentTurnSeat === null) {
    return { ok: false, error: 'No active turn right now.' };
  }

  const legal = getHoldemLegalActions(state, playerId);
  if (!legal) {
    return { ok: false, error: 'It is not your turn to act.' };
  }

  const seats: HoldemSeatState[] = state.seats.map((s) => ({
    ...s,
    holeCards: [...s.holeCards],
    lastAction: s.lastAction ? { ...s.lastAction } : undefined,
  }));
  const actorIdx = state.currentTurnSeat;
  const seat = seats[actorIdx]!;

  let nextCurrentBet = state.currentBet;
  let nextMinRaise = state.minRaiseIncrement;
  let reopenedBetting = false;

  if (action === 'fold') {
    seat.hasFolded = true;
    seat.hasActedThisStreet = true;
    seat.lastAction = { type: 'fold' };
  } else if (action === 'check') {
    if (!legal.canCheck) {
      return { ok: false, error: `Cannot check — you must call ${legal.callAmount} or fold.` };
    }
    seat.hasActedThisStreet = true;
    seat.lastAction = { type: 'check' };
  } else if (action === 'call') {
    if (!legal.canCall) {
      return { ok: false, error: 'Nothing to call — you can check.' };
    }
    const paid = postChips(seat, legal.callAmount);
    seat.hasActedThisStreet = true;
    seat.lastAction = { type: seat.isAllIn ? 'all_in' : 'call', amount: paid };
  } else if (action === 'bet') {
    if (!legal.canBet) {
      return { ok: false, error: 'Cannot bet right now — use raise or call.' };
    }
    const target = Math.floor(Number(amount ?? 0));
    if (!Number.isFinite(target) || target <= 0) {
      return { ok: false, error: 'Invalid bet amount.' };
    }
    const clampedTarget = Math.min(target, legal.maxBetOrRaiseTo);
    if (clampedTarget < legal.minBetOrRaiseTo && clampedTarget < legal.maxBetOrRaiseTo) {
      return {
        ok: false,
        error: `Minimum bet is ${legal.minBetOrRaiseTo.toLocaleString()}.`,
      };
    }
    const paid = postChips(seat, clampedTarget - seat.currentBet);
    nextCurrentBet = seat.currentBet;
    if (seat.currentBet >= state.config.bigBlind) {
      nextMinRaise = seat.currentBet;
    }
    reopenedBetting = true;
    seat.hasActedThisStreet = true;
    seat.lastAction = { type: seat.isAllIn ? 'all_in' : 'bet', amount: paid };
  } else if (action === 'raise') {
    if (!legal.canRaise) {
      return { ok: false, error: 'Raising is not available right now.' };
    }
    const target = Math.floor(Number(amount ?? 0));
    if (!Number.isFinite(target) || target <= state.currentBet) {
      return {
        ok: false,
        error: `Raise must exceed current bet (${state.currentBet.toLocaleString()}).`,
      };
    }
    const clampedTarget = Math.min(target, legal.maxBetOrRaiseTo);
    if (clampedTarget < legal.minBetOrRaiseTo && clampedTarget < legal.maxBetOrRaiseTo) {
      return {
        ok: false,
        error: `Minimum raise to ${legal.minBetOrRaiseTo.toLocaleString()}.`,
      };
    }
    const raiseDelta = clampedTarget - state.currentBet;
    postChips(seat, clampedTarget - seat.currentBet);
    nextCurrentBet = seat.currentBet;
    if (raiseDelta >= state.minRaiseIncrement) {
      nextMinRaise = raiseDelta;
      reopenedBetting = true;
    }
    seat.hasActedThisStreet = true;
    seat.lastAction = {
      type: seat.isAllIn ? 'all_in' : 'raise',
      amount: seat.currentBet,
    };
  } else if (action === 'all_in') {
    if (!legal.canAllIn) {
      return { ok: false, error: 'All-in is not available right now.' };
    }
    const prevBet = state.currentBet;
    postChips(seat, seat.stack);
    if (seat.currentBet > prevBet) {
      const raiseDelta = seat.currentBet - prevBet;
      nextCurrentBet = seat.currentBet;
      if (prevBet === 0) {
        if (seat.currentBet >= state.config.bigBlind) {
          nextMinRaise = seat.currentBet;
        }
        reopenedBetting = true;
      } else if (raiseDelta >= state.minRaiseIncrement) {
        nextMinRaise = raiseDelta;
        reopenedBetting = true;
      }
    }
    seat.hasActedThisStreet = true;
    seat.lastAction = { type: 'all_in', amount: seat.currentBet };
  } else {
    return { ok: false, error: 'Unknown poker action.' };
  }

  if (reopenedBetting) {
    for (const s of seats) {
      if (s.seatIndex !== actorIdx && s.inHand && !s.hasFolded && !s.isAllIn) {
        s.hasActedThisStreet = false;
      }
    }
  }

  const lastActorAction: HoldemActorEvent = {
    seatIndex: actorIdx,
    playerId: seat.playerId,
    displayName: seat.displayName,
    type:
      seat.lastAction?.type === 'all_in'
        ? 'all_in'
        : action,
    amount: seat.lastAction?.amount,
  };

  const pots = calculateSidePots(seats);
  const nextBase: HoldemEngineState = {
    ...state,
    version: state.version + 1,
    seats,
    currentBet: nextCurrentBet,
    minRaiseIncrement: nextMinRaise,
    pots,
    lastActorAction,
  };

  // 1. Check if everyone else folded -> immediate fold win!
  const remainingAlive = seats.filter((s) => s.inHand && !s.hasFolded);
  if (remainingAlive.length === 1) {
    const resolved = resolveFoldWin(nextBase, remainingAlive[0]!.seatIndex);
    return { ok: true, state: resolved, handResult: resolved.lastResult! };
  }

  // 2. Find next player who still needs to act on this street
  const nextTurn = findNextSeatMatching(
    seats,
    actorIdx,
    (s) =>
      s.inHand &&
      !s.hasFolded &&
      !s.isAllIn &&
      (!s.hasActedThisStreet || s.currentBet < nextCurrentBet),
  );

  if (nextTurn !== null) {
    return {
      ok: true,
      state: {
        ...nextBase,
        currentTurnSeat: nextTurn,
      },
    };
  }

  // 3. Current street betting is complete -> advance street or showdown
  const advanced = advanceStreetOrShowdown(nextBase);
  return {
    ok: true,
    state: advanced,
    handResult: advanced.lastResult ?? undefined,
  };
}

function advanceStreetOrShowdown(state: HoldemEngineState): HoldemEngineState {
  if (state.phase === 'RIVER') {
    return resolveShowdown(state);
  }

  // If <= 1 non-folded player still has chips to bet, run out remaining community cards directly!
  const canStillBet = state.seats.filter((s) => s.inHand && !s.hasFolded && !s.isAllIn);
  if (canStillBet.length <= 1) {
    return runOutToShowdown(state);
  }

  const deck = [...state.deck];
  const communityCards = [...state.communityCards];
  let nextPhase: HoldemPhase;

  if (state.phase === 'PREFLOP') {
    // Burn 1, deal 3 (Flop)
    deck.shift();
    communityCards.push(deck.shift()!, deck.shift()!, deck.shift()!);
    nextPhase = 'FLOP';
  } else if (state.phase === 'FLOP') {
    // Burn 1, deal 1 (Turn)
    deck.shift();
    communityCards.push(deck.shift()!);
    nextPhase = 'TURN';
  } else {
    // Burn 1, deal 1 (River)
    deck.shift();
    communityCards.push(deck.shift()!);
    nextPhase = 'RIVER';
  }

  const seats: HoldemSeatState[] = state.seats.map((s) => ({
    ...s,
    currentBet: 0,
    hasActedThisStreet: false,
    lastAction: s.hasFolded || s.isAllIn ? s.lastAction : undefined,
  }));

  // Postflop always starts clockwise from Dealer button
  const firstToAct = findNextSeatMatching(
    seats,
    state.dealerSeat,
    (s) => s.inHand && !s.hasFolded && !s.isAllIn,
  );

  if (firstToAct === null) {
    return runOutToShowdown({
      ...state,
      phase: nextPhase,
      deck,
      communityCards,
      seats,
      currentBet: 0,
      minRaiseIncrement: state.config.bigBlind,
    });
  }

  return {
    ...state,
    phase: nextPhase,
    deck,
    communityCards,
    seats,
    currentBet: 0,
    minRaiseIncrement: state.config.bigBlind,
    currentTurnSeat: firstToAct,
    pots: calculateSidePots(seats),
  };
}

function runOutToShowdown(state: HoldemEngineState): HoldemEngineState {
  const deck = [...state.deck];
  const communityCards = [...state.communityCards];

  if (communityCards.length === 0) {
    deck.shift(); // burn
    communityCards.push(deck.shift()!, deck.shift()!, deck.shift()!);
  }
  while (communityCards.length < 5 && deck.length >= 2) {
    deck.shift(); // burn
    communityCards.push(deck.shift()!);
  }

  return resolveShowdown({
    ...state,
    deck,
    communityCards,
  });
}

function resolveFoldWin(state: HoldemEngineState, winnerSeatIdx: number): HoldemEngineState {
  const seats = state.seats.map((s) => ({ ...s, currentBet: 0 }));
  const totalPot = seats.reduce((sum, s) => sum + s.totalCommitted, 0);
  const winner = seats[winnerSeatIdx]!;
  winner.stack += totalPot;

  const wonBySeat = new Map<number, number>([[winnerSeatIdx, totalPot]]);
  const settlements = buildSettlements(seats, wonBySeat);

  const potAwards: HoldemPotAward[] = [
    {
      amount: totalPot,
      winnerSeats: [winnerSeatIdx],
      sharePerWinner: totalPot,
    },
  ];

  const handResult: HoldemHandResult = {
    handNumber: state.handNumber,
    wonByFold: true,
    communityCards: [...state.communityCards],
    pots: potAwards,
    revealedHands: [],
    settlements,
  };

  const historyEntry: HoldemHandHistoryEntry = {
    handNumber: state.handNumber,
    winnerNames: [winner.displayName],
    totalPot,
    wonByFold: true,
    communityCards: [...state.communityCards],
    timestamp: Date.now(),
  };

  return {
    ...state,
    phase: 'SHOWDOWN',
    seats,
    currentTurnSeat: null,
    currentBet: 0,
    pots: [{ amount: totalPot, eligibleSeatIndices: [winnerSeatIdx] }],
    lastResult: handResult,
    handHistory: [historyEntry, ...state.handHistory].slice(0, 12),
  };
}

function resolveShowdown(state: HoldemEngineState): HoldemEngineState {
  const seats = state.seats.map((s) => ({ ...s, currentBet: 0 }));
  const pots = calculateSidePots(seats);

  const contenders = seats.filter((s) => s.inHand && !s.hasFolded);
  const evalMap = new Map<number, EvaluatedHoldemHand>();
  const revealedHands: HoldemRevealedHand[] = [];

  for (const s of contenders) {
    const evaluation = evaluateHoldemHand([...s.holeCards, ...state.communityCards]);
    evalMap.set(s.seatIndex, evaluation);
    revealedHands.push({
      seatIndex: s.seatIndex,
      playerId: s.playerId,
      holeCards: [...s.holeCards],
      evaluation,
    });
  }

  const wonBySeat = new Map<number, number>();
  const potAwards: HoldemPotAward[] = [];
  const allWinnerNames = new Set<string>();
  let mainHandLabel: string | undefined;

  for (let pIdx = 0; pIdx < pots.length; pIdx++) {
    const pot = pots[pIdx]!;
    let bestScore = -1;
    let winners: number[] = [];

    for (const seatIdx of pot.eligibleSeatIndices) {
      const ev = evalMap.get(seatIdx);
      if (!ev) continue;
      if (ev.score > bestScore) {
        bestScore = ev.score;
        winners = [seatIdx];
      } else if (ev.score === bestScore) {
        winners.push(seatIdx);
      }
    }

    if (winners.length === 0) continue;

    // Order winners clockwise from left of dealer so odd chip goes to earliest position
    const orderedWinners = [...winners].sort((a, b) => {
      const da = (a - state.dealerSeat - 1 + seats.length) % seats.length;
      const db = (b - state.dealerSeat - 1 + seats.length) % seats.length;
      return da - db;
    });

    const share = Math.floor(pot.amount / orderedWinners.length);
    const remainder = pot.amount % orderedWinners.length;
    const oddChipSeats: number[] = [];

    orderedWinners.forEach((seatIdx, idx) => {
      const extra = idx < remainder ? 1 : 0;
      if (extra > 0) oddChipSeats.push(seatIdx);
      const payout = share + extra;
      wonBySeat.set(seatIdx, (wonBySeat.get(seatIdx) ?? 0) + payout);
      const seatObj = seats[seatIdx]!;
      seatObj.stack += payout;
      allWinnerNames.add(seatObj.displayName);
    });

    const handLabel = evalMap.get(orderedWinners[0]!)?.label;
    if (pIdx === 0) mainHandLabel = handLabel;

    potAwards.push({
      amount: pot.amount,
      winnerSeats: orderedWinners,
      sharePerWinner: share,
      oddChipSeats: oddChipSeats.length > 0 ? oddChipSeats : undefined,
      handLabel,
    });
  }

  const settlements = buildSettlements(seats, wonBySeat);
  const totalPot = pots.reduce((sum, p) => sum + p.amount, 0);

  const handResult: HoldemHandResult = {
    handNumber: state.handNumber,
    wonByFold: false,
    communityCards: [...state.communityCards],
    pots: potAwards,
    revealedHands,
    settlements,
  };

  const historyEntry: HoldemHandHistoryEntry = {
    handNumber: state.handNumber,
    winnerNames: [...allWinnerNames],
    totalPot,
    wonByFold: false,
    winningHandLabel: mainHandLabel,
    communityCards: [...state.communityCards],
    timestamp: Date.now(),
  };

  return {
    ...state,
    phase: 'SHOWDOWN',
    seats,
    currentTurnSeat: null,
    currentBet: 0,
    pots,
    lastResult: handResult,
    handHistory: [historyEntry, ...state.handHistory].slice(0, 12),
  };
}

function buildSettlements(
  seats: readonly HoldemSeatState[],
  wonBySeat: ReadonlyMap<number, number>,
): HoldemSettlement[] {
  return seats
    .filter((s) => s.inHand || s.totalCommitted > 0)
    .map((s) => {
      const totalWon = wonBySeat.get(s.seatIndex) ?? 0;
      return {
        seatIndex: s.seatIndex,
        playerId: s.playerId,
        displayName: s.displayName,
        totalCommitted: s.totalCommitted,
        totalWon,
        netDelta: totalWon - s.totalCommitted,
        newStack: s.stack,
      };
    });
}

/**
 * Produces a strictly filtered per-player view (TH-04 information hiding).
 * Opponent hole cards are NEVER included unless the hand reached SHOWDOWN without folding.
 */
export function toHoldemClientState(
  state: HoldemEngineState,
  viewerId: string,
  turnDeadline: number | null = null,
): HoldemClientState {
  const viewerSeat = state.seats.find((s) => s.playerId === viewerId) ?? null;
  const revealedBySeat = new Map<number, HoldemRevealedHand>();
  if (state.phase === 'SHOWDOWN' && state.lastResult && !state.lastResult.wonByFold) {
    for (const r of state.lastResult.revealedHands) {
      revealedBySeat.set(r.seatIndex, r);
    }
  }

  const seats: HoldemClientSeat[] = state.seats.map((s) => {
    const rev = revealedBySeat.get(s.seatIndex);
    return {
      seatIndex: s.seatIndex,
      playerId: s.playerId,
      username: s.username,
      displayName: s.displayName,
      avatar: s.avatar,
      isBot: s.isBot,
      botDifficulty: s.botDifficulty,
      isConnected: s.isConnected,
      stack: s.stack,
      hasCards: s.holeCards.length === 2 && !s.hasFolded,
      revealedCards: rev ? [...rev.holeCards] : undefined,
      revealedLabel: rev ? rev.evaluation.label : undefined,
      currentBet: s.currentBet,
      totalCommitted: s.totalCommitted,
      hasFolded: s.hasFolded,
      isAllIn: s.isAllIn,
      isSittingOut: s.isSittingOut,
      inHand: s.inHand,
      lastAction: s.lastAction ? { ...s.lastAction } : undefined,
      timeBankRemainingMs: s.timeBankRemainingMs,
    };
  });

  const myHoleCards =
    viewerSeat && viewerSeat.inHand && viewerSeat.holeCards.length === 2
      ? [...viewerSeat.holeCards]
      : [];

  let myBestHand: EvaluatedHoldemHand | null = null;
  if (myHoleCards.length === 2 && state.communityCards.length >= 3 && !viewerSeat?.hasFolded) {
    myBestHand = evaluateHoldemHand([...myHoleCards, ...state.communityCards]);
  }

  const totalPot = state.pots.reduce((sum, p) => sum + p.amount, 0);
  const legalActions = viewerSeat ? getHoldemLegalActions(state, viewerSeat.playerId) : null;

  return {
    version: state.version,
    handNumber: state.handNumber,
    phase: state.phase,
    config: state.config,
    communityCards: [...state.communityCards],
    seats,
    mySeatIndex: viewerSeat ? viewerSeat.seatIndex : null,
    myHoleCards,
    myBestHand,
    dealerSeat: state.dealerSeat,
    smallBlindSeat: state.smallBlindSeat,
    bigBlindSeat: state.bigBlindSeat,
    currentTurnSeat: state.currentTurnSeat,
    currentBet: state.currentBet,
    minRaiseIncrement: state.minRaiseIncrement,
    pots: state.pots.map((p) => ({
      amount: p.amount,
      eligibleSeatIndices: [...p.eligibleSeatIndices],
    })),
    totalPot,
    legalActions,
    turnDeadline,
    lastActorAction: state.lastActorAction ? { ...state.lastActorAction } : null,
    lastResult: state.lastResult,
    handHistory: state.handHistory,
  };
}
