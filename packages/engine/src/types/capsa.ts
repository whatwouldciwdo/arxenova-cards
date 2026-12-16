// coded by : arxenovasocial.com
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
  primaryRank: number;
  primarySuit: number;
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
  | 'PLAY_STRAIGHT'
  | 'PLAY_FLUSH'
  | 'PLAY_FULL_HOUSE'
  | 'PLAY_FOUR_OF_A_KIND'
  | 'PLAY_STRAIGHT_FLUSH';

export interface CapsaRoundMission {
  type: CapsaRoundMissionType;
  requiredCombo: CapsaComboType | null;
  multiplier: number;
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
  jokerSpawnChance: number;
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
  pendingShowSeats: number[];
  showOffs: ShowOffRecord[];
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
  myPendingShowDecision: boolean;
  myShowableOptions: ShowableHandHighlight[];
  showOffs: ShowOffRecord[];
  roundMission: CapsaRoundMission | null;
  currentTurnSeat: number;
  tableOwnerSeat: number | null;
  tablePlay: TablePlay | null;
  mustInclude3D: boolean;
  lastResult: CapsaRoundResult | null;
  turnDeadline: number | null;
  prePlayShowDeadline: number | null;
}
