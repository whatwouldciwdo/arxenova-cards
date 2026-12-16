import { CardId } from './cards.js';

export type CapsaComboType =
  | 'SINGLE'
  | 'PAIR'
  | 'TRIPLE'
  | 'STRAIGHT'
  | 'FLUSH'
  | 'FULL_HOUSE'
  | 'FOUR_OF_A_KIND'
  | 'STRAIGHT_FLUSH'
  | 'ROYAL_FLUSH'
  | 'JOKER';

export const FIVE_CARD_TIER: Record<
  'STRAIGHT' | 'FLUSH' | 'FULL_HOUSE' | 'FOUR_OF_A_KIND' | 'STRAIGHT_FLUSH' | 'ROYAL_FLUSH',
  number
> = {
  STRAIGHT: 1,
  FLUSH: 2,
  FULL_HOUSE: 3,
  FOUR_OF_A_KIND: 4,
  STRAIGHT_FLUSH: 5,
  ROYAL_FLUSH: 6,
};

export interface CapsaCombo {
  type: CapsaComboType;
  cards: CardId[];
  /** Primary rank value used for comparison */
  primaryRank: number;
  /** Suit value used for tie-breaking when primaryRank is equal */
  primarySuit: number;
  /** 0 for 1/2/3-card combos, 1..6 for 5-card combos */
  fiveCardTier: number;
}

export type ShowCardCategory =
  | 'JOKER'
  | 'TWO_SPADE'
  | 'FOUR_OF_A_KIND'
  | 'STRAIGHT_FLUSH'
  | 'ROYAL_FLUSH';

export interface ShowableHandHighlight {
  category: ShowCardCategory;
  cards: CardId[];
  label: string;
}

export interface CardsShownEventData {
  seatIndex: number;
  playerId: string;
  displayName: string;
  category: ShowCardCategory;
  cards: CardId[];
  multiplier: number;
  timestamp: number;
}

export interface ShowOffRecord {
  seatIndex: number;
  playerId: string;
  displayName: string;
  category: ShowCardCategory;
  cards: CardId[];
  multiplier: 2;
}

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type CapsaRoundMissionType =
  | 'WIN_ROUND'
  | 'PLAY_TRIPLE'
  | 'PLAY_STRAIGHT'
  | 'PLAY_FLUSH'
  | 'PLAY_FULL_HOUSE'
  | 'PLAY_FOUR_OF_A_KIND'
  | 'PLAY_STRAIGHT_FLUSH';

export interface CapsaRoundMission {
  type: CapsaRoundMissionType;
  /** Combo type required during the round, or null for WIN_ROUND */
  requiredCombo: CapsaComboType | null;
  /** Random multiplier rolled for this round (e.g. 2, 3, 4, 5) */
  multiplier: number;
  /** Seat indices that have already played the required combo in this round */
  completedBySeats: number[];
}

export interface CapsaRoundMissionResult {
  type: CapsaRoundMissionType;
  multiplier: number;
  triggered: boolean;
}

export interface CapsaConfig {
  baseStake: number;
  instantWinEnabled: boolean;
  jokerEnabled: boolean;
  /** Probability (0..1) that a single rare Joker spawns in a round when jokerEnabled is true */
  jokerSpawnChance: number;
  /** Enables a random per-round New Big2 mission multiplier (e.g. 4 of a Kind x4, Flush x3, Win x2) */
  roundMissionEnabled: boolean;
  prePlayShowTimeoutMs: number;
  turnTimeoutMs: number;
  passLocksRound: boolean;
}

export const DEFAULT_CAPSA_CONFIG: CapsaConfig = {
  baseStake: 1_000,
  instantWinEnabled: true,
  jokerEnabled: true,
  jokerSpawnChance: 0.2,
  roundMissionEnabled: true,
  prePlayShowTimeoutMs: 5_000,
  turnTimeoutMs: 20_000,
  passLocksRound: true,
};

export type InstantWinType = 'DRAGON' | 'FOUR_TWOS' | 'BOMB';

export interface CapsaPlayerInput {
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  chips: number;
  isConnected?: boolean;
}

export interface CapsaSeatInternal {
  seatIndex: number;
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isConnected: boolean;
  chips: number;
  hand: CardId[];
  hasPassed: boolean;
  hasPlayedAnyCard: boolean;
  lastAction?: 'play' | 'pass';
}

export interface CapsaSeatPublic {
  seatIndex: number;
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  isConnected: boolean;
  chips: number;
  cardCount: number;
  hasPassed: boolean;
  lastAction?: 'play' | 'pass';
}

export interface TablePlay {
  seatIndex: number;
  playerId: string;
  combo: CapsaCombo;
}

export interface CapsaSeatSettlement {
  seatIndex: number;
  playerId: string;
  displayName: string;
  remainingCards: CardId[];
  remainingCount: number;
  multiplier: number;
  showOffMultiplier: number;
  missionMultiplier: number;
  didShowOff: boolean;
  chipDelta: number;
  newChips: number;
  isBankrupt?: boolean;
}

export interface CapsaRoundResult {
  roundNumber: number;
  winnerSeat: number;
  winnerId: string;
  winnerName: string;
  instantWinType?: InstantWinType;
  missionBonus?: CapsaRoundMissionResult;
  settlements: CapsaSeatSettlement[];
}

export interface CapsaActionLogEntry {
  version: number;
  seatIndex: number;
  playerId: string;
  action: 'play' | 'pass' | 'instant_win';
  cards?: CardId[];
  comboType?: CapsaComboType;
  timestamp: number;
}

export type CapsaPhase = 'WAITING' | 'PRE_PLAY_SHOW' | 'PLAYING' | 'ROUND_END';

export interface CapsaEngineState {
  version: number;
  roundNumber: number;
  phase: CapsaPhase;
  config: CapsaConfig;
  seats: CapsaSeatInternal[];
  currentTurnSeat: number;
  tableOwnerSeat: number | null;
  tablePlay: TablePlay | null;
  mustInclude3D: boolean;
  previousWinnerSeat: number | null;
  /** Seat indices that have showable cards and have not yet decided Show vs Skip during PRE_PLAY_SHOW */
  pendingShowSeats: number[];
  /** Active Show Off (x2) declarations for the current round */
  showOffs: ShowOffRecord[];
  /** Random New Big2 bonus mission rolled at the start of the round */
  roundMission: CapsaRoundMission | null;
  playHistory: TablePlay[];
  actionLog: CapsaActionLogEntry[];
  lastResult: CapsaRoundResult | null;
}

export interface CapsaClientState {
  version: number;
  roundNumber: number;
  phase: CapsaPhase;
  config: CapsaConfig;
  seats: CapsaSeatPublic[];
  mySeatIndex: number | null;
  myHand: CardId[];
  /** True if the viewer must decide Show Off vs Skip during PRE_PLAY_SHOW */
  myPendingShowDecision: boolean;
  /** Showable special cards the viewer can declare right now during PRE_PLAY_SHOW */
  myShowableOptions: ShowableHandHighlight[];
  /** All active Show Offs declared in this round (visible to all seats!) */
  showOffs: ShowOffRecord[];
  /** Active random bonus mission for this round (visible top-left to all seats) */
  roundMission: CapsaRoundMission | null;
  currentTurnSeat: number;
  tableOwnerSeat: number | null;
  tablePlay: TablePlay | null;
  mustInclude3D: boolean;
  lastResult: CapsaRoundResult | null;
  turnDeadline: number | null;
  prePlayShowDeadline: number | null;
}
