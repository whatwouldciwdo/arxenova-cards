import {
  BotDifficulty,
  CapsaClientState,
  CapsaConfig,
  CapsaRoundResult,
  CardsShownEventData,
  ShowCardCategory,
} from './capsa.js';
import { CardId } from './cards.js';
import {
  HoldemActionType,
  HoldemClientState,
  HoldemConfig,
  HoldemHandResult,
} from './holdem.js';

export type GameType = 'capsa' | 'holdem';
export type RoomMode = 'bot' | 'private' | 'public';

export type UserRole = 'user' | 'admin';

export interface UserProfile {
  id: string;
  type: 'guest' | 'registered';
  role: UserRole;
  username: string;
  displayName: string;
  avatar: string;
  email?: string;
  chips: number;
  level: number;
  xp: number;
  blockedUserIds: string[];
  stats: {
    capsa: {
      multiplayerPlayed: number;
      multiplayerWon: number;
      botPlayed: number;
      botWon: number;
      biggestWin: number;
    };
    holdem?: {
      multiplayerPlayed: number;
      multiplayerWon: number;
      botPlayed: number;
      botWon: number;
      biggestWin: number;
    };
  };
  lastDailyBonusAt?: string;
  lastRefillAt?: string;
  bankruptcyClaimAmount?: number;
}

export type FriendshipStatus = 'none' | 'friends' | 'outgoing_pending' | 'incoming_pending';

export interface PlayerRoomPresence {
  roomId: string;
  gameType?: GameType;
  roomName: string;
  baseStake: number;
  smallBlind?: number;
  bigBlind?: number;
  minChips: number;
  playerCount: number;
  maxPlayers: number;
  status: 'waiting' | 'playing';
  canJoin: boolean;
}

export interface PublicPlayerProfile {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  type: 'guest' | 'registered';
  role: UserRole;
  level: number;
  xp: number;
  chips: number;
  stats: UserProfile['stats'];
  isOnline: boolean;
  friendshipStatus: FriendshipStatus;
  isBlocked: boolean;
  currentRoom?: PlayerRoomPresence;
}

export interface FriendEntry {
  userId: string;
  username: string;
  displayName: string;
  avatar: string;
  level: number;
  xp: number;
  chips: number;
  isOnline: boolean;
  status: 'accepted' | 'incoming' | 'outgoing';
  since: string;
  currentRoom?: PlayerRoomPresence;
}

export interface InviteCandidate {
  userId: string;
  username: string;
  displayName: string;
  avatar: string;
  level: number;
  chips: number;
  isOnline: boolean;
  inLobby: boolean;
  isFriend: boolean;
  canAfford: boolean;
  alreadyInRoom: boolean;
}

export interface RoomInvitePayload {
  inviteId: string;
  roomId: string;
  gameType?: GameType;
  roomName: string;
  inviteCode?: string;
  baseStake: number;
  smallBlind?: number;
  bigBlind?: number;
  minChips: number;
  playerCount: number;
  maxPlayers: number;
  isGameInProgress: boolean;
  fromUserId: string;
  fromDisplayName: string;
  fromUsername: string;
  fromAvatar: string;
  timestamp: number;
}

export interface WaitingPlayerSummary {
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  chips: number;
}

export interface SocialNotice {
  type: 'friend_request' | 'friend_accepted';
  fromUserId: string;
  fromDisplayName: string;
  fromUsername: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  delta: number;
  balanceAfter: number;
  reason: 'initial' | 'round_win' | 'round_loss' | 'daily_bonus' | 'refill' | 'admin_inject';
  note?: string;
  refId?: string;
  createdAt: string;
}

export type ReportReason = 'abusive_chat' | 'cheating_collusion' | 'stalling' | 'inappropriate_name';

export interface PlayerReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetId: string;
  targetName: string;
  roomId?: string;
  reason: ReportReason;
  details?: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: string;
}

export interface RoomSummary {
  roomId: string;
  inviteCode?: string;
  gameType: GameType;
  mode: RoomMode;
  name: string;
  baseStake: number;
  smallBlind?: number;
  bigBlind?: number;
  minBuyIn?: number;
  maxBuyIn?: number;
  playerCount: number;
  maxPlayers: number;
  botCount: number;
  status: 'waiting' | 'playing';
  instantWinEnabled: boolean;
  jokerEnabled?: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  isReaction?: boolean;
  timestamp: number;
}

export type ThrowableItemId =
  | 'tomato'
  | 'egg'
  | 'rose'
  | 'coffee'
  | 'confetti'
  | 'prank';

export interface TableThrowEvent {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  targetId: string;
  item: ThrowableItemId;
  timestamp: number;
}

export type LeaderboardPeriod = 'daily' | 'weekly' | 'all';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username?: string;
  displayName: string;
  avatar: string;
  wins: number;
  played: number;
  winRate: number;
  chips: number;
  netChips?: number;
}

// Client -> Server socket events
export interface ClientToServerEvents {
  'room:create': (
    payload: {
      gameType: GameType;
      mode: RoomMode;
      name?: string;
      botDifficulty?: BotDifficulty;
      botCount?: number;
      config?: Partial<CapsaConfig>;
      holdemConfig?: Partial<HoldemConfig>;
      buyIn?: number;
    },
    ack: (res: { ok: true; roomId: string; inviteCode?: string } | { ok: false; error: string }) => void,
  ) => void;

  'room:join': (
    payload: { roomId?: string; inviteCode?: string; buyIn?: number },
    ack: (res: { ok: true; roomId: string } | { ok: false; error: string }) => void,
  ) => void;

  'room:quick_match': (
    payload: {
      gameType: GameType;
      baseStake?: number;
      smallBlind?: number;
      bigBlind?: number;
      maxSeats?: 6 | 9;
      buyIn?: number;
    },
    ack: (res: { ok: true; roomId: string } | { ok: false; error: string }) => void,
  ) => void;

  'room:leave': (ack?: (res: { ok: boolean }) => void) => void;

  'room:fill_bots': (
    payload: { botDifficulty?: BotDifficulty },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'room:start': (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  'room:invite': (
    payload: { targetUserId: string },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'capsa:play': (
    payload: { actionId: string; version: number; cards: CardId[] },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'capsa:pass': (
    payload: { actionId: string; version: number },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'capsa:show_cards': (
    payload: { category: ShowCardCategory },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'capsa:pre_play_decision': (
    payload: { show: boolean; category?: ShowCardCategory },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'capsa:next_round': (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  'holdem:action': (
    payload: { actionId: string; version: number; action: HoldemActionType; amount?: number },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'holdem:next_hand': (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  'holdem:sit_out': (
    payload: { sitOut: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'holdem:top_up': (
    payload: { amount: number },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'holdem:use_timebank': (ack?: (res: { ok: boolean; error?: string }) => void) => void;

  'chat:send': (
    payload: { text: string; isReaction?: boolean },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;

  'table:throw': (
    payload: { targetId: string; item: ThrowableItemId },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ) => void;
}

// Server -> Client socket events
export interface ServerToClientEvents {
  'room:state': (payload: {
    roomId: string;
    gameType?: 'capsa';
    inviteCode?: string;
    mode: RoomMode;
    name: string;
    hostId: string;
    countdownSeconds?: number | null;
    isWaiting?: boolean;
    waitingPlayers?: WaitingPlayerSummary[];
    state: CapsaClientState;
  }) => void;

  'holdem:state': (payload: {
    roomId: string;
    gameType: 'holdem';
    inviteCode?: string;
    mode: RoomMode;
    name: string;
    hostId: string;
    countdownSeconds?: number | null;
    isWaiting?: boolean;
    waitingPlayers?: WaitingPlayerSummary[];
    state: HoldemClientState;
  }) => void;

  'room:event': (payload: {
    name:
      | 'round_result'
      | 'hand_result'
      | 'player_joined'
      | 'player_left'
      | 'player_bankrupt'
      | 'player_reconnected'
      | 'table_reset'
      | 'cards_shown'
      | 'countdown_tick';
    data:
      | CapsaRoundResult
      | HoldemHandResult
      | CardsShownEventData
      | { seconds: number }
      | Record<string, unknown>;
  }) => void;

  'chat:message': (msg: ChatMessage) => void;
  'table:thrown': (payload: TableThrowEvent) => void;
  'wallet:updated': (payload: {
    chips: number;
    bankruptcyClaimAmount?: number;
    xp?: number;
    level?: number;
    xpDelta?: number;
    leveledUp?: boolean;
    notice?: string;
  }) => void;
  'social:notice': (payload: SocialNotice) => void;
  'room:invited': (payload: RoomInvitePayload) => void;
  'error:notice': (payload: { message: string }) => void;
}
