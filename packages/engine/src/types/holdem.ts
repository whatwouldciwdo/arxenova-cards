import { BotDifficulty } from './capsa.js';
import { Rank, StandardCardId } from './cards.js';

export const HOLDEM_RANK_VALUE: Record<Rank, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  '10': 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

export function getHoldemRankValue(cardId: StandardCardId): number {
  const rank = cardId.slice(0, -1) as Rank;
  return HOLDEM_RANK_VALUE[rank];
}

export type HoldemHandCategory =
  | 'HIGH_CARD'
  | 'ONE_PAIR'
  | 'TWO_PAIR'
  | 'THREE_OF_A_KIND'
  | 'STRAIGHT'
  | 'FLUSH'
  | 'FULL_HOUSE'
  | 'FOUR_OF_A_KIND'
  | 'STRAIGHT_FLUSH'
  | 'ROYAL_FLUSH';

export const HOLDEM_CATEGORY_RANK: Record<HoldemHandCategory, number> = {
  HIGH_CARD: 0,
  ONE_PAIR: 1,
  TWO_PAIR: 2,
  THREE_OF_A_KIND: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  FOUR_OF_A_KIND: 7,
  STRAIGHT_FLUSH: 8,
  ROYAL_FLUSH: 9,
};

export interface EvaluatedHoldemHand {
  category: HoldemHandCategory;
  categoryRank: number; // 0..9
  tiebreakers: number[]; // descending high-to-low values for comparisons
  score: number; // comparable integer: higher always wins, equal = exact tie
  bestCards: StandardCardId[]; // exact 5 cards making the best hand
  label: string;
}

export type HoldemPhase = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN';

export type HoldemActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'all_in';

export interface HoldemConfig {
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  maxSeats: 6 | 9;
  turnTimeoutMs: number;
  timeBankMs: number;
}

export const DEFAULT_HOLDEM_CONFIG: HoldemConfig = {
  smallBlind: 500,
  bigBlind: 1_000,
  minBuyIn: 20_000,
  maxBuyIn: 100_000,
  maxSeats: 6,
  turnTimeoutMs: 20_000,
  timeBankMs: 30_000,
};

export function createHoldemConfigForBlinds(
  smallBlind: number,
  bigBlind: number,
  maxSeats: 6 | 9 = 6,
): HoldemConfig {
  const sb = Math.max(10, Math.floor(smallBlind));
  const bb = Math.max(sb * 2, Math.floor(bigBlind));
  return {
    smallBlind: sb,
    bigBlind: bb,
    minBuyIn: bb * 20,
    maxBuyIn: bb * 100,
    maxSeats,
    turnTimeoutMs: 20_000,
    timeBankMs: 30_000,
  };
}

export interface HoldemPlayerInput {
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  stack: number;
  isConnected?: boolean;
  isSittingOut?: boolean;
}

export interface HoldemLastAction {
  type: HoldemActionType | 'sb' | 'bb';
  amount?: number;
}

export interface HoldemActorEvent {
  seatIndex: number;
  playerId: string;
  displayName: string;
  type: HoldemActionType;
  amount?: number;
}

export interface HoldemSeatState {
  seatIndex: number;
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isConnected: boolean;
  stack: number;
  holeCards: StandardCardId[];
  currentBet: number;
  totalCommitted: number;
  hasFolded: boolean;
  isAllIn: boolean;
  isSittingOut: boolean;
  hasActedThisStreet: boolean;
  inHand: boolean;
  lastAction?: HoldemLastAction;
  timeBankRemainingMs: number;
}

export interface HoldemPot {
  amount: number;
  eligibleSeatIndices: number[];
}

export interface HoldemPotAward {
  amount: number;
  winnerSeats: number[];
  sharePerWinner: number;
  oddChipSeats?: number[];
  handLabel?: string;
}

export interface HoldemRevealedHand {
  seatIndex: number;
  playerId: string;
  holeCards: StandardCardId[];
  evaluation: EvaluatedHoldemHand;
}

export interface HoldemSettlement {
  seatIndex: number;
  playerId: string;
  displayName: string;
  totalCommitted: number;
  totalWon: number;
  netDelta: number;
  newStack: number;
}

export interface HoldemHandResult {
  handNumber: number;
  wonByFold: boolean;
  communityCards: StandardCardId[];
  pots: HoldemPotAward[];
  revealedHands: HoldemRevealedHand[];
  settlements: HoldemSettlement[];
}

export interface HoldemHandHistoryEntry {
  handNumber: number;
  winnerNames: string[];
  totalPot: number;
  wonByFold: boolean;
  winningHandLabel?: string;
  communityCards: StandardCardId[];
  timestamp: number;
}

export interface HoldemLegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minBetOrRaiseTo: number;
  maxBetOrRaiseTo: number;
  canAllIn: boolean;
  allInTo: number;
}

export interface HoldemEngineState {
  version: number;
  handNumber: number;
  phase: HoldemPhase;
  config: HoldemConfig;
  deck: StandardCardId[];
  communityCards: StandardCardId[];
  seats: HoldemSeatState[];
  dealerSeat: number;
  smallBlindSeat: number;
  bigBlindSeat: number;
  currentTurnSeat: number | null;
  currentBet: number;
  minRaiseIncrement: number;
  pots: HoldemPot[];
  lastActorAction: HoldemActorEvent | null;
  lastResult: HoldemHandResult | null;
  handHistory: HoldemHandHistoryEntry[];
}

export interface HoldemClientSeat {
  seatIndex: number;
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isConnected: boolean;
  stack: number;
  hasCards: boolean;
  revealedCards?: StandardCardId[];
  revealedLabel?: string;
  currentBet: number;
  totalCommitted: number;
  hasFolded: boolean;
  isAllIn: boolean;
  isSittingOut: boolean;
  inHand: boolean;
  lastAction?: HoldemLastAction;
  timeBankRemainingMs: number;
}

export interface HoldemClientState {
  version: number;
  handNumber: number;
  phase: HoldemPhase;
  config: HoldemConfig;
  communityCards: StandardCardId[];
  seats: HoldemClientSeat[];
  mySeatIndex: number | null;
  myHoleCards: StandardCardId[];
  myBestHand: EvaluatedHoldemHand | null;
  dealerSeat: number;
  smallBlindSeat: number;
  bigBlindSeat: number;
  currentTurnSeat: number | null;
  currentBet: number;
  minRaiseIncrement: number;
  pots: HoldemPot[];
  totalPot: number;
  legalActions: HoldemLegalActions | null;
  turnDeadline: number | null;
  lastActorAction: HoldemActorEvent | null;
  lastResult: HoldemHandResult | null;
  handHistory: HoldemHandHistoryEntry[];
}
