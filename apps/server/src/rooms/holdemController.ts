// coded by : arxenovasocial.com
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  applyHoldemAction,
  BotDifficulty,
  ClientToServerEvents,
  createHoldemConfigForBlinds,
  createHoldemState,
  decideHoldemBotMove,
  DEFAULT_HOLDEM_CONFIG,
  getHoldemLegalActions,
  HoldemActionType,
  HoldemConfig,
  HoldemEngineState,
  HoldemHandResult,
  HoldemPlayerInput,
  InviteCandidate,
  PlayerRoomPresence,
  RoomInvitePayload,
  RoomMode,
  RoomSummary,
  ServerToClientEvents,
  startHoldemHand,
  toHoldemClientState,
  WaitingPlayerSummary,
} from '@arxenova/engine';
import { Database, StoredUser } from '../store/database.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const QUICK_MATCH_BOT_FILL_MS = 15_000;
const AUTO_NEXT_HAND_MS = 6_500;
const INVITE_TTL_MS = 10 * 60 * 1000;

const ALLOWED_HOLDEM_BLINDS = new Map<number, number>([
  [100, 50],
  [500, 250],
  [1_000, 500],
  [2_000, 1_000],
  [5_000, 2_500],
  [10_000, 5_000],
  [50_000, 25_000],
]);

function resolveAllowedHoldemConfig(
  requested?: { smallBlind?: number; bigBlind?: number; maxSeats?: number },
): HoldemConfig | null {
  const rawBb = requested?.bigBlind ?? DEFAULT_HOLDEM_CONFIG.bigBlind;
  if (typeof rawBb !== 'number' || !Number.isSafeInteger(rawBb)) return null;
  const expectedSb = ALLOWED_HOLDEM_BLINDS.get(rawBb);
  if (!expectedSb) return null;
  const maxSeats: 6 | 9 = requested?.maxSeats === 9 ? 9 : 6;
  return createHoldemConfigForBlinds(expectedSb, rawBb, maxSeats);
}

const HOLDEM_BOT_PROFILES = [
  { name: 'Raka [BOT]', avatar: 'RK' },
  { name: 'Sinta [BOT]', avatar: 'SN' },
  { name: 'Bima [BOT]', avatar: 'BM' },
  { name: 'Nadia [BOT]', avatar: 'ND' },
  { name: 'Tegar [BOT]', avatar: 'TG' },
  { name: 'Dina [BOT]', avatar: 'DN' },
  { name: 'Fajar [BOT]', avatar: 'FJ' },
  { name: 'Laras [BOT]', avatar: 'LR' },
];

export interface HoldemMember {
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  originallyHuman: boolean;
  isBot: boolean;
  autopilot?: boolean;
  botDifficulty?: BotDifficulty;
  stack: number;
  isSittingOut: boolean;
  socketId: string | null;
  isConnected: boolean;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

export interface HoldemRoom {
  roomId: string;
  inviteCode?: string;
  mode: RoomMode;
  name: string;
  hostId: string;
  config: HoldemConfig;
  members: HoldemMember[];
  waitingQueue: HoldemMember[];
  invitedUsers: Map<string, number>;
  engine: HoldemEngineState | null;
  processedActionIds: Set<string>;
  settling: boolean;
  dealingNext: boolean;
  countdownSeconds: number | null;
  countdownTimer?: ReturnType<typeof setInterval>;
  quickMatchTimer?: ReturnType<typeof setTimeout>;
  nextHandTimer?: ReturnType<typeof setTimeout>;
  idleCleanupTimer?: ReturnType<typeof setTimeout>;
  botTimer?: ReturnType<typeof setTimeout>;
  turnTimer?: ReturnType<typeof setTimeout>;
  turnDeadline: number | null;
  timeBankActiveForSeat: number | null;
}

export interface HoldemSharedContext {
  io: TypedIO;
  db: Database;
  inviteIndex: Map<string, string>;
  userRoomMap: Map<string, string>;
  userSockets: Map<string, Set<string>>;
  generateInviteCode: () => string;
  leaveAnyRoom: (socket: TypedSocket, userId: string) => void;
  getPlayerRoomPresence: (userId: string) => PlayerRoomPresence | undefined;
  notifyWalletUpdated: (userId: string, chips: number, notice?: string) => void;
}

export class HoldemController {
  private rooms = new Map<string, HoldemRoom>();

  constructor(private readonly ctx: HoldemSharedContext) {}

  hasRoom(roomId: string): boolean {
    return this.rooms.has(roomId);
  }

  getRoom(roomId: string): HoldemRoom | undefined {
    return this.rooms.get(roomId);
  }

  getUserRoom(userId: string): HoldemRoom | null {
    const roomId = this.ctx.userRoomMap.get(userId);
    return roomId ? this.rooms.get(roomId) ?? null : null;
  }

  listPublicRooms(): RoomSummary[] {
    const list: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.mode !== 'public') continue;
      list.push(this.toSummary(room));
    }
    return list;
  }

  private toSummary(room: HoldemRoom): RoomSummary {
    return {
      roomId: room.roomId,
      inviteCode: room.inviteCode,
      gameType: 'holdem',
      mode: room.mode,
      name: room.name,
      baseStake: room.config.bigBlind,
      smallBlind: room.config.smallBlind,
      bigBlind: room.config.bigBlind,
      minBuyIn: room.config.minBuyIn,
      maxBuyIn: room.config.maxBuyIn,
      playerCount: room.members.length,
      maxPlayers: room.config.maxSeats,
      botCount: room.members.filter((m) => m.isBot && !m.autopilot).length,
      status:
        room.engine && room.engine.phase !== 'WAITING' ? 'playing' : 'waiting',
      instantWinEnabled: false,
      jokerEnabled: false,
    };
  }

  getPlayerRoomPresence(userId: string): PlayerRoomPresence | undefined {
    const room = this.getUserRoom(userId);
    if (!room || room.mode !== 'public') return undefined;
    const isGameRunning =
      room.countdownSeconds !== null ||
      (room.engine !== null && room.engine.phase !== 'WAITING');
    return {
      roomId: room.roomId,
      gameType: 'holdem',
      roomName: room.name,
      baseStake: room.config.bigBlind,
      smallBlind: room.config.smallBlind,
      bigBlind: room.config.bigBlind,
      minChips: room.config.minBuyIn,
      playerCount: room.members.length,
      maxPlayers: room.config.maxSeats,
      status: isGameRunning ? 'playing' : 'waiting',
      canJoin: room.waitingQueue.length < 6,
    };
  }

  syncWalletUpdate(userId: string, chips: number): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const member =
      room.members.find((m) => m.playerId === userId) ??
      room.waitingQueue.find((m) => m.playerId === userId);
    if (!member) return;
    if (!room.engine || room.engine.phase === 'WAITING' || room.engine.phase === 'SHOWDOWN') {
      if (member.stack > chips) {
        member.stack = Math.max(0, chips);
        if (member.stack <= 0) member.isSittingOut = true;
        const seat = room.engine?.seats.find((s) => s.playerId === userId);
        if (seat) {
          seat.stack = member.stack;
          seat.isSittingOut = member.isSittingOut;
        }
        this.broadcastRoomState(room);
      }
    }
  }

  getChatSenderName(roomId: string, userId: string): string | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const m =
      room.members.find((x) => x.playerId === userId) ??
      room.waitingQueue.find((x) => x.playerId === userId);
    return m?.displayName ?? null;
  }

  notifyProfileUpdated(
    userId: string,
    displayName: string,
    avatar: string,
    username?: string,
  ): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const m =
      room.members.find((x) => x.playerId === userId) ??
      room.waitingQueue.find((x) => x.playerId === userId);
    if (m) {
      m.displayName = displayName;
      m.avatar = avatar;
      if (username !== undefined) m.username = username;
    }
    if (room.engine) {
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) {
        seat.displayName = displayName;
        seat.avatar = avatar;
        if (username !== undefined) seat.username = username;
      }
    }
    this.broadcastRoomState(room);
  }

  async getRoomInviteCandidates(
    roomId: string,
    requesterId: string,
  ): Promise<
    | {
        ok: true;
        minChips: number;
        baseStake: number;
        friends: InviteCandidate[];
        lobbyPlayers: InviteCandidate[];
      }
    | { ok: false; error: string }
  > {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };
    const inRoom =
      room.members.some((m) => m.playerId === requesterId) ||
      room.waitingQueue.some((m) => m.playerId === requesterId);
    if (!inRoom) return { ok: false, error: 'You are not in this room.' };

    const minChips = room.config.minBuyIn;
    const onlineIds = new Set(this.ctx.userSockets.keys());
    const roomMemberIds = new Set<string>([
      ...room.members.map((m) => m.playerId),
      ...room.waitingQueue.map((m) => m.playerId),
    ]);
    const blockedIds = new Set(await this.ctx.db.getBlockedIds(requesterId));

    const allFriends = await this.ctx.db.listFriends(requesterId, onlineIds, (uid) =>
      this.ctx.getPlayerRoomPresence(uid),
    );
    const acceptedFriends = allFriends.filter(
      (f) => f.status === 'accepted' && !blockedIds.has(f.userId),
    );
    const friendIdSet = new Set(acceptedFriends.map((f) => f.userId));

    const friends: InviteCandidate[] = acceptedFriends.map((f) => ({
      userId: f.userId,
      username: f.username,
      displayName: f.displayName,
      avatar: f.avatar,
      level: f.level,
      chips: f.chips,
      isOnline: f.isOnline,
      inLobby: f.isOnline && !this.ctx.userRoomMap.has(f.userId),
      isFriend: true,
      canAfford: f.chips >= minChips,
      alreadyInRoom: roomMemberIds.has(f.userId),
    }));

    const lobbyUserIds = [...onlineIds].filter(
      (uid) =>
        uid !== requesterId &&
        !this.ctx.userRoomMap.has(uid) &&
        !blockedIds.has(uid) &&
        !roomMemberIds.has(uid),
    );
    const lobbyUsers = await this.ctx.db.getUsersByIds(lobbyUserIds);
    const lobbyPlayers: InviteCandidate[] = lobbyUsers.map((u) => ({
      userId: u.id,
      username: u.username,
      displayName: u.displayName,
      avatar: u.avatar,
      level: u.level,
      chips: u.chips,
      isOnline: true,
      inLobby: true,
      isFriend: friendIdSet.has(u.id),
      canAfford: u.chips >= minChips,
      alreadyInRoom: false,
    }));

    const sortCandidates = (a: InviteCandidate, b: InviteCandidate) => {
      const score = (c: InviteCandidate) =>
        (c.alreadyInRoom ? -100 : 0) +
        (c.isOnline ? 20 : 0) +
        (c.inLobby ? 10 : 0) +
        (c.canAfford ? 15 : 0);
      return score(b) - score(a) || b.chips - a.chips;
    };
    friends.sort(sortCandidates);
    lobbyPlayers.sort(sortCandidates);

    return {
      ok: true,
      minChips,
      baseStake: room.config.bigBlind,
      friends,
      lobbyPlayers,
    };
  }

  async handleInvitePlayer(
    user: StoredUser,
    targetId: string,
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): Promise<void> {
    const room = this.getUserRoom(user.id);
    if (!room) {
      ack?.({ ok: false, error: 'You are not in a room.' });
      return;
    }
    if (!targetId || targetId === user.id) {
      ack?.({ ok: false, error: 'Invalid player selected.' });
      return;
    }
    if (
      room.members.some((m) => m.playerId === targetId) ||
      room.waitingQueue.some((m) => m.playerId === targetId)
    ) {
      ack?.({ ok: false, error: 'Player is already in this table.' });
      return;
    }
    const targetSockets = this.ctx.userSockets.get(targetId);
    if (!targetSockets || targetSockets.size === 0) {
      ack?.({ ok: false, error: 'Player is currently offline.' });
      return;
    }

    const [senderFresh, targetUser, targetBlockedIds] = await Promise.all([
      this.ctx.db.getUserById(user.id),
      this.ctx.db.getUserById(targetId),
      this.ctx.db.getBlockedIds(targetId),
    ]);
    if (!targetUser) {
      ack?.({ ok: false, error: 'Player not found.' });
      return;
    }
    if (targetBlockedIds.includes(user.id)) {
      ack?.({ ok: false, error: 'Cannot invite this player.' });
      return;
    }
    const minChips = room.config.minBuyIn;
    if (targetUser.chips < minChips) {
      ack?.({
        ok: false,
        error: `${targetUser.displayName} does not have enough chips (min buy-in ${minChips.toLocaleString()}).`,
      });
      return;
    }

    const isGameInProgress =
      room.countdownSeconds !== null ||
      (room.engine !== null && room.engine.phase !== 'WAITING');

    const invitePayload: RoomInvitePayload = {
      inviteId: crypto.randomUUID(),
      roomId: room.roomId,
      gameType: 'holdem',
      roomName: room.name,
      inviteCode: room.inviteCode,
      baseStake: room.config.bigBlind,
      smallBlind: room.config.smallBlind,
      bigBlind: room.config.bigBlind,
      minChips,
      playerCount: room.members.length,
      maxPlayers: room.config.maxSeats,
      isGameInProgress,
      fromUserId: user.id,
      fromDisplayName: senderFresh?.displayName ?? user.displayName,
      fromUsername: senderFresh?.username ?? user.username,
      fromAvatar: senderFresh?.avatar ?? user.avatar,
      timestamp: Date.now(),
    };

    room.invitedUsers.set(targetId, Date.now() + INVITE_TTL_MS);
    for (const sid of targetSockets) {
      this.ctx.io.to(sid).emit('room:invited', invitePayload);
    }
    ack?.({ ok: true });
  }

  private resolveBuyIn(userChips: number, config: HoldemConfig, requested?: number): number {
    const maxAllowed = Math.min(userChips, config.maxBuyIn);
    if (typeof requested === 'number' && Number.isFinite(requested) && requested > 0) {
      return Math.max(config.minBuyIn, Math.min(maxAllowed, Math.floor(requested)));
    }
    const preferred = Math.min(config.maxBuyIn, config.bigBlind * 50);
    return Math.max(config.minBuyIn, Math.min(maxAllowed, preferred));
  }

  async createRoom(
    socket: TypedSocket,
    user: StoredUser,
    payload: {
      mode: RoomMode;
      name?: string;
      botDifficulty?: BotDifficulty;
      botCount?: number;
      holdemConfig?: Partial<HoldemConfig>;
      buyIn?: number;
    },
    ack: (res: { ok: true; roomId: string; inviteCode?: string } | { ok: false; error: string }) => void,
  ): Promise<void> {
    const config = resolveAllowedHoldemConfig(payload.holdemConfig);
    if (!config) {
      ack({ ok: false, error: 'Invalid Poker blind tier.' });
      return;
    }

    const freshUser = await this.ctx.db.getUserById(user.id);
    if (!freshUser) {
      ack({ ok: false, error: 'Account not found.' });
      return;
    }

    if (freshUser.chips < config.minBuyIn) {
      ack({
        ok: false,
        error: `Not enough chips for this Poker table (minimum buy-in ${config.minBuyIn.toLocaleString()} chips).`,
      });
      return;
    }

    this.ctx.leaveAnyRoom(socket, user.id);

    const buyIn = this.resolveBuyIn(freshUser.chips, config, payload.buyIn);
    const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
    const inviteCode = payload.mode !== 'bot' ? this.ctx.generateInviteCode() : undefined;

    const room: HoldemRoom = {
      roomId,
      inviteCode,
      mode: payload.mode,
      name:
        payload.name?.trim().slice(0, 32) ||
        (payload.mode === 'bot'
          ? `Hold'em vs Bots (${formatBlind(config.smallBlind)}/${formatBlind(config.bigBlind)})`
          : payload.mode === 'private'
            ? `${freshUser.displayName}'s Poker Room`
            : `Hold'em ${config.maxSeats}-Max (${formatBlind(config.smallBlind)}/${formatBlind(config.bigBlind)})`),
      hostId: freshUser.id,
      config,
      members: [
        {
          playerId: freshUser.id,
          username: freshUser.username,
          displayName: freshUser.displayName,
          avatar: freshUser.avatar,
          originallyHuman: true,
          isBot: false,
          stack: buyIn,
          isSittingOut: false,
          socketId: socket.id,
          isConnected: true,
        },
      ],
      waitingQueue: [],
      invitedUsers: new Map(),
      engine: null,
      processedActionIds: new Set(),
      settling: false,
      dealingNext: false,
      countdownSeconds: null,
      turnDeadline: null,
      timeBankActiveForSeat: null,
    };

    this.rooms.set(roomId, room);
    if (inviteCode) this.ctx.inviteIndex.set(inviteCode, roomId);
    this.ctx.userRoomMap.set(freshUser.id, roomId);
    socket.join(roomId);

    if (payload.mode === 'bot') {
      const diff = payload.botDifficulty ?? 'medium';
      const targetBots = Math.max(
        1,
        Math.min(config.maxSeats - 1, Math.floor(payload.botCount ?? config.maxSeats - 1)),
      );
      this.addBotsToRoom(room, targetBots, diff);
      this.beginCountdown(room, 3, () => this.startFirstHand(room));
    } else {
      this.broadcastRoomState(room);
    }

    ack({ ok: true, roomId, inviteCode });
  }

  async joinRoom(
    socket: TypedSocket,
    user: StoredUser,
    roomId: string,
    requestedBuyIn: number | undefined,
    ack: (res: { ok: true; roomId: string } | { ok: false; error: string }) => void,
    viaInviteCode = false,
  ): Promise<void> {
    const initialRoom = this.rooms.get(roomId);
    if (!initialRoom) {
      ack({ ok: false, error: 'Room is closed.' });
      return;
    }

    const existingInitial =
      initialRoom.members.find((m) => m.playerId === user.id && (!m.isBot || m.autopilot)) ??
      initialRoom.waitingQueue.find((m) => m.playerId === user.id);
    if (existingInitial) {
      this.restoreMemberConnection(initialRoom, existingInitial, socket);
      ack({ ok: true, roomId: initialRoom.roomId });
      return;
    }

    if (initialRoom.mode === 'bot' && initialRoom.hostId !== user.id) {
      ack({ ok: false, error: 'Cannot join another player bot practice room.' });
      return;
    }
    if (initialRoom.mode === 'private' && !viaInviteCode && initialRoom.hostId !== user.id) {
      const inviteExpiry = initialRoom.invitedUsers.get(user.id) ?? 0;
      if (Date.now() > inviteExpiry) {
        ack({ ok: false, error: 'Private room requires a valid invite code or invitation.' });
        return;
      }
    }

    const [freshUser, isBlockedByHost] = await Promise.all([
      this.ctx.db.getUserById(user.id),
      this.ctx.db.isBlockedBetween(initialRoom.hostId, user.id),
    ]);
    if (!freshUser) {
      ack({ ok: false, error: 'Account not found.' });
      return;
    }
    if (isBlockedByHost) {
      ack({ ok: false, error: 'Cannot join this table.' });
      return;
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      ack({ ok: false, error: 'Room is closed.' });
      return;
    }
    const existingAfter =
      room.members.find((m) => m.playerId === user.id && (!m.isBot || m.autopilot)) ??
      room.waitingQueue.find((m) => m.playerId === user.id);
    if (existingAfter) {
      this.restoreMemberConnection(room, existingAfter, socket);
      ack({ ok: true, roomId: room.roomId });
      return;
    }
    if (room.members.some((m) => m.playerId === user.id)) {
      ack({ ok: false, error: 'Wait for the current hand to finish before rejoining.' });
      return;
    }

    if (freshUser.chips < room.config.minBuyIn) {
      ack({
        ok: false,
        error: `Not enough chips to join this Poker table (min buy-in ${room.config.minBuyIn.toLocaleString()}).`,
      });
      return;
    }

    const buyIn = this.resolveBuyIn(freshUser.chips, room.config, requestedBuyIn);
    const newMember: HoldemMember = {
      playerId: freshUser.id,
      username: freshUser.username,
      displayName: freshUser.displayName,
      avatar: freshUser.avatar,
      originallyHuman: true,
      isBot: false,
      stack: buyIn,
      isSittingOut: false,
      socketId: socket.id,
      isConnected: true,
    };

    const isHandRunning =
      room.countdownSeconds !== null ||
      (room.engine !== null && room.engine.phase !== 'WAITING');

    if (isHandRunning) {
      if (room.waitingQueue.length >= 6) {
        ack({ ok: false, error: 'Waiting queue for this table is full.' });
        return;
      }
      this.ctx.leaveAnyRoom(socket, user.id);
      room.waitingQueue.push(newMember);
      this.ctx.userRoomMap.set(freshUser.id, room.roomId);
      socket.join(room.roomId);
      this.ctx.io.to(room.roomId).emit('room:event', {
        name: 'player_joined',
        data: { playerId: freshUser.id, displayName: freshUser.displayName, isWaiting: true },
      });
      this.broadcastRoomState(room);
      ack({ ok: true, roomId: room.roomId });
      return;
    }

    if (room.members.length < room.config.maxSeats) {
      this.ctx.leaveAnyRoom(socket, user.id);
      room.members.push(newMember);
    } else {
      const botIdx = room.members.findIndex((m) => m.isBot && !m.autopilot);
      if (botIdx >= 0) {
        this.ctx.leaveAnyRoom(socket, user.id);
        room.members[botIdx] = newMember;
      } else if (room.waitingQueue.length < 6) {
        this.ctx.leaveAnyRoom(socket, user.id);
        room.waitingQueue.push(newMember);
        this.ctx.userRoomMap.set(freshUser.id, room.roomId);
        socket.join(room.roomId);
        this.broadcastRoomState(room);
        ack({ ok: true, roomId: room.roomId });
        return;
      } else {
        ack({ ok: false, error: `Table is full (${room.config.maxSeats}/${room.config.maxSeats}).` });
        return;
      }
    }

    this.ctx.userRoomMap.set(freshUser.id, room.roomId);
    socket.join(room.roomId);
    this.ctx.io.to(room.roomId).emit('room:event', {
      name: 'player_joined',
      data: { playerId: freshUser.id, displayName: freshUser.displayName },
    });

    if (room.mode === 'public' && room.members.length >= room.config.maxSeats) {
      this.clearQuickMatchTimer(room);
      this.beginCountdown(room, 3, () => this.startFirstHand(room));
    } else {
      this.broadcastRoomState(room);
    }

    ack({ ok: true, roomId: room.roomId });
  }

  async quickMatch(
    socket: TypedSocket,
    user: StoredUser,
    payload: { smallBlind?: number; bigBlind?: number; maxSeats?: 6 | 9; buyIn?: number },
    ack: (res: { ok: true; roomId: string } | { ok: false; error: string }) => void,
  ): Promise<void> {
    const cfg = resolveAllowedHoldemConfig(payload);
    if (!cfg) {
      ack({ ok: false, error: 'Invalid Poker blind tier.' });
      return;
    }

    const freshUser = await this.ctx.db.getUserById(user.id);
    if (!freshUser) {
      ack({ ok: false, error: 'Account not found.' });
      return;
    }
    if (freshUser.chips < cfg.minBuyIn) {
      ack({
        ok: false,
        error: `Not enough chips for ${formatBlind(cfg.smallBlind)}/${formatBlind(cfg.bigBlind)} table (min buy-in ${cfg.minBuyIn.toLocaleString()}).`,
      });
      return;
    }

    const openRoom =
      [...this.rooms.values()].find(
        (r) =>
          r.mode === 'public' &&
          r.config.bigBlind === cfg.bigBlind &&
          r.config.maxSeats === cfg.maxSeats &&
          r.members.length < r.config.maxSeats &&
          !r.members.some((m) => m.playerId === user.id) &&
          freshUser.chips >= r.config.minBuyIn,
      ) ??
      [...this.rooms.values()].find(
        (r) =>
          r.mode === 'public' &&
          r.members.length < r.config.maxSeats &&
          !r.members.some((m) => m.playerId === user.id) &&
          freshUser.chips >= r.config.minBuyIn,
      );

    if (openRoom) {
      await this.joinRoom(socket, freshUser, openRoom.roomId, payload.buyIn, ack);
      return;
    }

    this.ctx.leaveAnyRoom(socket, user.id);
    const buyIn = this.resolveBuyIn(freshUser.chips, cfg, payload.buyIn);
    const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
    const inviteCode = this.ctx.generateInviteCode();

    const room: HoldemRoom = {
      roomId,
      inviteCode,
      mode: 'public',
      name: `Poker #${crypto.randomInt(100, 999)} (${formatBlind(cfg.smallBlind)}/${formatBlind(cfg.bigBlind)})`,
      hostId: freshUser.id,
      config: cfg,
      members: [
        {
          playerId: freshUser.id,
          username: freshUser.username,
          displayName: freshUser.displayName,
          avatar: freshUser.avatar,
          originallyHuman: true,
          isBot: false,
          stack: buyIn,
          isSittingOut: false,
          socketId: socket.id,
          isConnected: true,
        },
      ],
      waitingQueue: [],
      invitedUsers: new Map(),
      engine: null,
      processedActionIds: new Set(),
      settling: false,
      dealingNext: false,
      countdownSeconds: null,
      turnDeadline: null,
      timeBankActiveForSeat: null,
    };

    this.rooms.set(roomId, room);
    this.ctx.inviteIndex.set(inviteCode, roomId);
    this.ctx.userRoomMap.set(freshUser.id, roomId);
    socket.join(roomId);
    this.broadcastRoomState(room);

    room.quickMatchTimer = setTimeout(() => {
      room.quickMatchTimer = undefined;
      if (!this.rooms.has(room.roomId)) return;
      if (room.engine && room.engine.phase !== 'WAITING') return;
      if (room.countdownSeconds !== null) return;
      const desiredSeats = Math.min(room.config.maxSeats, 4);
      if (room.members.length < desiredSeats) {
        this.addBotsToRoom(room, desiredSeats - room.members.length, 'medium');
      }
      this.beginCountdown(room, 3, () => this.startFirstHand(room));
    }, QUICK_MATCH_BOT_FILL_MS);

    ack({ ok: true, roomId });
  }

  fillBots(
    userId: string,
    difficulty: BotDifficulty,
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): void {
    const room = this.getUserRoom(userId);
    if (!room) {
      ack?.({ ok: false, error: 'You are not in a room.' });
      return;
    }
    if (room.hostId !== userId) {
      ack?.({ ok: false, error: 'Only the host can add bots.' });
      return;
    }
    if ((room.engine && room.engine.phase !== 'WAITING') || room.countdownSeconds !== null) {
      ack?.({ ok: false, error: 'Cannot add bots while a hand is active.' });
      return;
    }
    const missing = room.config.maxSeats - room.members.length;
    if (missing > 0) {
      this.addBotsToRoom(room, missing, difficulty);
    }
    this.broadcastRoomState(room);
    ack?.({ ok: true });
  }

  startRoom(userId: string, ack?: (res: { ok: boolean; error?: string }) => void): void {
    const room = this.getUserRoom(userId);
    if (!room) {
      ack?.({ ok: false, error: 'You are not in a room.' });
      return;
    }
    if (room.hostId !== userId) {
      ack?.({ ok: false, error: 'Only the host can start the table.' });
      return;
    }
    if (room.engine && room.engine.phase !== 'WAITING') {
      ack?.({ ok: false, error: 'Table is already running.' });
      return;
    }
    if (room.countdownSeconds !== null || room.settling) {
      ack?.({ ok: true });
      return;
    }
    this.clearQuickMatchTimer(room);
    if (room.members.length < 2) {
      this.addBotsToRoom(room, 1, 'medium');
    }
    this.beginCountdown(room, 3, () => this.startFirstHand(room));
    ack?.({ ok: true });
  }

  handleAction(
    userId: string,
    payload: { actionId: string; version: number; action: HoldemActionType; amount?: number },
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): void {
    const room = this.getUserRoom(userId);
    if (!room || !room.engine || room.settling) {
      ack?.({ ok: false, error: 'Hand is not active.' });
      return;
    }
    if (!payload || typeof payload.actionId !== 'string' || !payload.actionId.trim() || payload.actionId.length > 64) {
      ack?.({ ok: false, error: 'Invalid action payload.' });
      return;
    }
    const actionKey = `${userId}:${payload.actionId}`;
    if (room.processedActionIds.has(actionKey)) {
      ack?.({ ok: true });
      return;
    }
    if (payload.version !== room.engine.version) {
      ack?.({ ok: false, error: 'Table state changed, please retry.' });
      return;
    }

    const res = applyHoldemAction(room.engine, userId, payload.action, payload.amount);
    if (!res.ok) {
      ack?.({ ok: false, error: res.error });
      return;
    }

    room.processedActionIds.add(actionKey);
    void this.afterEngineStep(room, res.state, res.handResult);
    ack?.({ ok: true });
  }

  handleUseTimeBank(userId: string, ack?: (res: { ok: boolean; error?: string }) => void): void {
    const room = this.getUserRoom(userId);
    if (!room || !room.engine || room.engine.currentTurnSeat === null) {
      ack?.({ ok: false, error: 'Not your turn.' });
      return;
    }
    const seat = room.engine.seats[room.engine.currentTurnSeat];
    if (!seat || seat.playerId !== userId) {
      ack?.({ ok: false, error: 'Not your turn.' });
      return;
    }
    if (seat.timeBankRemainingMs <= 0) {
      ack?.({ ok: false, error: 'No time bank remaining.' });
      return;
    }
    if (room.timeBankActiveForSeat === seat.seatIndex) {
      ack?.({ ok: true });
      return;
    }

    const extraMs = Math.min(15_000, seat.timeBankRemainingMs);
    seat.timeBankRemainingMs = Math.max(0, seat.timeBankRemainingMs - extraMs);
    room.timeBankActiveForSeat = seat.seatIndex;
    const baseNow = Math.max(Date.now(), room.turnDeadline ?? Date.now());
    const remainingTotal = baseNow - Date.now() + extraMs;
    this.armHumanTurnTimer(room, seat.playerId, remainingTotal, false);
    this.broadcastRoomState(room);
    ack?.({ ok: true });
  }

  handleSitOut(
    userId: string,
    sitOut: boolean,
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): void {
    const room = this.getUserRoom(userId);
    if (!room) {
      ack?.({ ok: false, error: 'You are not in a room.' });
      return;
    }
    const member = room.members.find((m) => m.playerId === userId);
    if (!member) {
      ack?.({ ok: false, error: 'You are not seated at this table.' });
      return;
    }
    if (!sitOut && member.stack <= 0) {
      ack?.({ ok: false, error: 'Top up your stack before sitting back in.' });
      return;
    }

    member.isSittingOut = Boolean(sitOut);
    if (room.engine) {
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) {
        seat.isSittingOut = Boolean(sitOut);
      }
      if (
        !sitOut &&
        (room.engine.phase === 'WAITING' || room.engine.phase === 'SHOWDOWN') &&
        !room.nextHandTimer &&
        room.members.filter((m) => !m.isSittingOut && m.stack > 0).length >= 2
      ) {
        this.broadcastRoomState(room);
        void this.dealNextHand(room);
        ack?.({ ok: true });
        return;
      }
    }
    this.broadcastRoomState(room);
    ack?.({ ok: true });
  }

  async handleTopUp(
    userId: string,
    rawAmount: number,
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): Promise<void> {
    const room = this.getUserRoom(userId);
    if (!room) {
      ack?.({ ok: false, error: 'You are not in a room.' });
      return;
    }
    const member = room.members.find((m) => m.playerId === userId);
    if (!member) {
      ack?.({ ok: false, error: 'You are not seated at this table.' });
      return;
    }

    if (room.settling) {
      ack?.({ ok: false, error: 'Wait for the current hand settlement to finish.' });
      return;
    }

    const engineSeat = room.engine?.seats.find((s) => s.playerId === userId);
    const handActive =
      room.engine !== null &&
      room.engine.phase !== 'WAITING' &&
      room.engine.phase !== 'SHOWDOWN';
    if (handActive && engineSeat && (engineSeat.totalCommitted > 0 || (engineSeat.inHand && !engineSeat.hasFolded))) {
      ack?.({ ok: false, error: 'Top-up is available after the current hand finishes.' });
      return;
    }

    const add = Math.floor(Number(rawAmount));
    if (!Number.isFinite(add) || add <= 0) {
      ack?.({ ok: false, error: 'Invalid top-up amount.' });
      return;
    }

    const freshUser = await this.ctx.db.getUserById(userId);
    if (!freshUser) {
      ack?.({ ok: false, error: 'Account not found.' });
      return;
    }
    if (!this.rooms.has(room.roomId) || room.settling) {
      ack?.({ ok: false, error: 'Table state changed, please retry.' });
      return;
    }

    const maxPossibleStack = Math.min(room.config.maxBuyIn, freshUser.chips);
    if (member.stack >= maxPossibleStack) {
      ack?.({
        ok: false,
        error: `Stack is already at maximum allowed (${maxPossibleStack.toLocaleString()}).`,
      });
      return;
    }

    const nextStack = Math.min(maxPossibleStack, member.stack + add);
    member.stack = nextStack;
    if (nextStack >= room.config.bigBlind) {
      member.isSittingOut = false;
    }
    if (engineSeat) {
      engineSeat.stack = nextStack;
      engineSeat.isSittingOut = member.isSittingOut;
    }

    this.broadcastRoomState(room);
    ack?.({ ok: true });
  }

  async handleNextHand(
    userId: string,
    ack?: (res: { ok: boolean; error?: string }) => void,
  ): Promise<void> {
    const room = this.getUserRoom(userId);
    if (!room) {
      ack?.({ ok: false, error: 'Room not found.' });
      return;
    }
    if (!room.members.some((m) => m.playerId === userId && (!m.isBot || m.autopilot))) {
      ack?.({ ok: false, error: 'Only seated players can advance the hand.' });
      return;
    }
    if (!room.engine || room.engine.phase !== 'SHOWDOWN') {
      ack?.({ ok: false, error: 'Current hand is not ready for next deal.' });
      return;
    }
    if (room.countdownSeconds !== null || room.settling || room.dealingNext) {
      ack?.({ ok: true });
      return;
    }
    await this.dealNextHand(room);
    ack?.({ ok: true });
  }

  handleReconnect(socket: TypedSocket, user: StoredUser): boolean {
    const room = this.getUserRoom(user.id);
    if (!room) return false;
    const member =
      room.members.find((m) => m.playerId === user.id) ??
      room.waitingQueue.find((m) => m.playerId === user.id);
    if (!member) return false;
    this.restoreMemberConnection(room, member, socket);
    return true;
  }

  handleDisconnect(socket: TypedSocket, userId: string): boolean {
    const room = this.getUserRoom(userId);
    if (!room) return false;

    const waiter = room.waitingQueue.find((m) => m.playerId === userId);
    if (waiter) {
      if (waiter.socketId && waiter.socketId !== socket.id) return true;
      waiter.isConnected = false;
      waiter.socketId = null;
      if (waiter.disconnectTimer) clearTimeout(waiter.disconnectTimer);
      waiter.disconnectTimer = setTimeout(() => {
        if (waiter.isConnected) return;
        const live = this.rooms.get(room.roomId);
        if (live) this.removeMemberFromRoom(live, userId);
      }, 60_000);
      return true;
    }

    const member = room.members.find((m) => m.playerId === userId);
    if (!member) return true;
    if (member.socketId && member.socketId !== socket.id) return true;

    member.isConnected = false;
    member.socketId = null;
    if (room.engine) {
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) seat.isConnected = false;
    }
    this.broadcastRoomState(room);

    if (member.disconnectTimer) clearTimeout(member.disconnectTimer);
    member.disconnectTimer = setTimeout(() => {
      if (member.isConnected) return;
      const live = this.rooms.get(room.roomId);
      if (!live) return;

      if (!live.engine || live.engine.phase === 'WAITING') {
        this.removeMemberFromRoom(live, userId);
      } else {
        member.autopilot = true;
        member.isBot = true;
        member.botDifficulty = 'medium';
        const seat = live.engine.seats.find((s) => s.playerId === userId);
        if (seat) {
          seat.isBot = true;
          seat.botDifficulty = 'medium';
          seat.isConnected = false;
        }
        this.broadcastRoomState(live);
        if (
          live.engine.phase !== 'SHOWDOWN' &&
          seat &&
          live.engine.currentTurnSeat === seat.seatIndex
        ) {
          this.scheduleNextAction(live);
        }
        this.scheduleIdleCleanupIfAbandoned(live);
      }
    }, 60_000);

    return true;
  }

  leaveRoom(socket: TypedSocket, userId: string): boolean {
    const room = this.getUserRoom(userId);
    if (!room) return false;
    socket.leave(room.roomId);
    const sids = this.ctx.userSockets.get(userId);
    if (sids) {
      for (const sid of sids) {
        this.ctx.io.sockets.sockets.get(sid)?.leave(room.roomId);
      }
    }
    this.removeMemberFromRoom(room, userId);
    return true;
  }

  forceRemoveUser(userId: string): boolean {
    const room = this.getUserRoom(userId);
    if (!room) return false;
    const sids = this.ctx.userSockets.get(userId);
    if (sids) {
      for (const sid of sids) {
        this.ctx.io.sockets.sockets.get(sid)?.leave(room.roomId);
      }
    }
    this.removeMemberFromRoom(room, userId);
    return true;
  }

  private removeMemberFromRoom(room: HoldemRoom, userId: string): void {
    this.ctx.userRoomMap.delete(userId);

    const wIdx = room.waitingQueue.findIndex((w) => w.playerId === userId);
    if (wIdx >= 0) {
      const removed = room.waitingQueue[wIdx];
      if (removed?.disconnectTimer) clearTimeout(removed.disconnectTimer);
      room.waitingQueue.splice(wIdx, 1);
      if (this.hasNoHumansLeft(room)) {
        this.destroyRoom(room);
        return;
      }
      this.broadcastRoomState(room);
      return;
    }

    const member = room.members.find((m) => m.playerId === userId);
    if (member?.disconnectTimer) clearTimeout(member.disconnectTimer);

    const remainingHumans = room.members.filter(
      (m) => (!m.isBot || m.autopilot) && m.playerId !== userId,
    );
    if (remainingHumans.length === 0 && room.waitingQueue.length === 0) {
      // Forfeit committed pot chips if abandoning an active hand against bots.
      if (
        member?.originallyHuman &&
        room.engine &&
        room.engine.phase !== 'WAITING' &&
        room.engine.phase !== 'SHOWDOWN'
      ) {
        const seat = room.engine.seats.find((s) => s.playerId === userId);
        if (seat && seat.totalCommitted > 0) {
          const forfeit = seat.totalCommitted;
          void this.ctx.db
            .recordHoldemHand(userId, {
              isMultiplayer: false,
              won: false,
              reachedShowdown: false,
              chipDelta: -forfeit,
            })
            .then((rec) => {
              if (rec) {
                this.ctx.notifyWalletUpdated(
                  userId,
                  rec.user.chips,
                  `Keluar saat hand aktif: -${forfeit.toLocaleString()} chip dipotong.`,
                );
              }
            })
            .catch((err) => console.error('[HoldemController] abandon forfeit error:', err));
        }
      }
      this.destroyRoom(room);
      return;
    }

    const nextHostId = remainingHumans[0]?.playerId ?? room.waitingQueue[0]?.playerId;
    if (room.hostId === userId && nextHostId) {
      room.hostId = nextHostId;
    }

    if (!room.engine || room.engine.phase === 'WAITING' || room.engine.phase === 'SHOWDOWN') {
      room.members = room.members.filter((m) => m.playerId !== userId);
      if (room.waitingQueue.length > 0 && room.members.length < room.config.maxSeats) {
        room.members.push(room.waitingQueue.shift()!);
      }
      if (room.engine && room.engine.phase === 'WAITING') {
        room.engine = null;
      }
      this.broadcastRoomState(room);
    } else if (member) {
      member.autopilot = false;
      member.isBot = true;
      member.botDifficulty = 'easy';
      member.isSittingOut = true;
      member.socketId = null;
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) {
        seat.isBot = true;
        seat.isSittingOut = true;
        seat.isConnected = false;
        seat.displayName = `${seat.displayName} [LEFT]`;
        if (room.engine.currentTurnSeat === seat.seatIndex) {
          const foldRes = applyHoldemAction(room.engine, seat.playerId, 'fold');
          if (foldRes.ok) {
            void this.afterEngineStep(room, foldRes.state, foldRes.handResult);
            return;
          }
        }
      }
      this.broadcastRoomState(room);
    }

    this.ctx.io.to(room.roomId).emit('room:event', {
      name: 'player_left',
      data: { playerId: userId },
    });
  }

  private restoreMemberConnection(room: HoldemRoom, member: HoldemMember, socket: TypedSocket): void {
    if (member.disconnectTimer) {
      clearTimeout(member.disconnectTimer);
      member.disconnectTimer = undefined;
    }
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = undefined;
    }

    const wasAutopilot = Boolean(member.autopilot);
    member.socketId = socket.id;
    member.isConnected = true;
    if (wasAutopilot) {
      member.autopilot = false;
      member.isBot = false;
      member.botDifficulty = undefined;
    }

    let reclaimedActiveTurn = false;
    if (room.engine) {
      const seat = room.engine.seats.find((s) => s.playerId === member.playerId);
      if (seat) {
        seat.isConnected = true;
        if (wasAutopilot) {
          seat.isBot = false;
          seat.botDifficulty = undefined;
          if (
            room.engine.phase !== 'WAITING' &&
            room.engine.phase !== 'SHOWDOWN' &&
            room.engine.currentTurnSeat === seat.seatIndex
          ) {
            reclaimedActiveTurn = true;
          }
        }
      }
    }

    socket.join(room.roomId);
    if (reclaimedActiveTurn) {
      this.scheduleNextAction(room);
    }
    this.broadcastRoomState(room);
    this.ctx.io.to(room.roomId).emit('room:event', {
      name: 'player_reconnected',
      data: { playerId: member.playerId, displayName: member.displayName, wasAutopilot },
    });
  }

  private addBotsToRoom(room: HoldemRoom, count: number, difficulty: BotDifficulty): void {
    const botStack = Math.min(room.config.maxBuyIn, room.config.bigBlind * 50);
    const usedNames = new Set(room.members.map((m) => m.displayName));
    let added = 0;
    for (let i = 0; i < HOLDEM_BOT_PROFILES.length && added < count; i++) {
      if (room.members.length >= room.config.maxSeats) break;
      const profile = HOLDEM_BOT_PROFILES[i]!;
      if (usedNames.has(profile.name)) continue;
      usedNames.add(profile.name);
      room.members.push({
        playerId: `bot_${crypto.randomUUID().slice(0, 6)}`,
        displayName: profile.name,
        avatar: profile.avatar,
        originallyHuman: false,
        isBot: true,
        botDifficulty: difficulty,
        stack: botStack,
        isSittingOut: false,
        socketId: null,
        isConnected: true,
      });
      added++;
    }
  }

  private beginCountdown(room: HoldemRoom, seconds: number, onComplete: () => void): void {
    this.clearRoomTimers(room);
    room.countdownSeconds = seconds;
    this.broadcastRoomState(room);
    this.ctx.io.to(room.roomId).emit('room:event', {
      name: 'countdown_tick',
      data: { seconds },
    });

    room.countdownTimer = setInterval(() => {
      if (!this.rooms.has(room.roomId)) {
        this.clearRoomTimers(room);
        return;
      }
      const next = (room.countdownSeconds ?? 1) - 1;
      if (next <= 0) {
        if (room.countdownTimer) {
          clearInterval(room.countdownTimer);
          room.countdownTimer = undefined;
        }
        room.countdownSeconds = null;
        onComplete();
        return;
      }
      room.countdownSeconds = next;
      this.broadcastRoomState(room);
      this.ctx.io.to(room.roomId).emit('room:event', {
        name: 'countdown_tick',
        data: { seconds: next },
      });
    }, 1000);
  }

  private startFirstHand(room: HoldemRoom): void {
    room.processedActionIds.clear();
    const inputs: HoldemPlayerInput[] = room.members.slice(0, room.config.maxSeats).map((m) => ({
      playerId: m.playerId,
      username: m.username,
      displayName: m.displayName,
      avatar: m.avatar,
      isBot: m.isBot,
      botDifficulty: m.botDifficulty,
      stack: m.stack,
      isConnected: m.isConnected,
      isSittingOut: m.isSittingOut,
    }));

    const base = createHoldemState(inputs, room.config);
    const started = startHoldemHand(base);
    void this.afterEngineStep(room, started, started.lastResult ?? undefined);
  }

  private async dealNextHand(room: HoldemRoom): Promise<void> {
    if (room.dealingNext || room.settling) return;
    room.dealingNext = true;
    try {
      this.clearNextHandTimer(room);
      room.processedActionIds.clear();

      room.members = room.members.filter((m) => !(m.isBot && !m.autopilot && m.isSittingOut));

      await this.promoteWaitingPlayers(room);
      if (!this.rooms.has(room.roomId)) return;

      const botRefillStack = Math.min(room.config.maxBuyIn, room.config.bigBlind * 50);
      for (const m of room.members) {
        if (!m.originallyHuman) {
          if (m.stack < room.config.bigBlind) {
            m.stack = botRefillStack;
          }
        } else {
          const fresh = await this.ctx.db.getUserById(m.playerId);
          if (fresh) {
            m.stack = Math.min(m.stack, fresh.chips, room.config.maxBuyIn);
            m.displayName = fresh.displayName;
            m.avatar = fresh.avatar;
            m.username = fresh.username;
          }
          if (m.stack <= 0) {
            m.isSittingOut = true;
          }
        }
      }
      if (!this.rooms.has(room.roomId)) return;

      const playableCount = room.members.filter((m) => !m.isSittingOut && m.stack > 0).length;
      if (playableCount < 2) {
        if (room.engine) {
          room.engine = {
            ...room.engine,
            phase: 'WAITING',
            currentTurnSeat: null,
            communityCards: [],
            pots: [],
          };
        }
        this.broadcastRoomState(room);
        return;
      }

      const prevHandNo = room.engine?.handNumber ?? 0;
      const prevDealer = room.engine?.dealerSeat ?? 0;
      const prevHistory = room.engine?.handHistory ?? [];
      const prevVersion = room.engine?.version ?? 0;
      const prevTimeBanks = new Map(
        (room.engine?.seats ?? []).map((s) => [s.playerId, s.timeBankRemainingMs]),
      );

      const inputs: HoldemPlayerInput[] = room.members.slice(0, room.config.maxSeats).map((m) => ({
        playerId: m.playerId,
        username: m.username,
        displayName: m.displayName,
        avatar: m.avatar,
        isBot: m.isBot,
        botDifficulty: m.botDifficulty,
        stack: m.stack,
        isConnected: m.isConnected,
        isSittingOut: m.isSittingOut,
      }));

      const rebuilt = createHoldemState(inputs, room.config);
      for (const s of rebuilt.seats) {
        const savedTb = prevTimeBanks.get(s.playerId);
        if (typeof savedTb === 'number') {
          s.timeBankRemainingMs = Math.min(room.config.timeBankMs, savedTb + 2_000);
        }
      }
      const carry: HoldemEngineState = {
        ...rebuilt,
        version: prevVersion,
        handNumber: prevHandNo,
        dealerSeat: prevDealer % rebuilt.seats.length,
        handHistory: prevHistory,
      };

      const started = startHoldemHand(carry);
      void this.afterEngineStep(room, started, started.lastResult ?? undefined);
    } finally {
      room.dealingNext = false;
    }
  }

  private async promoteWaitingPlayers(room: HoldemRoom): Promise<void> {
    if (room.waitingQueue.length === 0) return;
    const remaining: HoldemMember[] = [];

    for (const waiter of room.waitingQueue) {
      const fresh = await this.ctx.db.getUserById(waiter.playerId);
      if (fresh) {
        waiter.displayName = fresh.displayName;
        waiter.avatar = fresh.avatar;
        waiter.username = fresh.username;
        if (fresh.chips < room.config.minBuyIn) {
          if (waiter.socketId) {
            this.ctx.io.to(waiter.socketId).emit('error:notice', {
              message: `Not enough chips to take a seat (min buy-in ${room.config.minBuyIn.toLocaleString()}).`,
            });
          }
          remaining.push(waiter);
          continue;
        }
        waiter.stack = Math.min(waiter.stack, fresh.chips, room.config.maxBuyIn);
      }

      if (room.members.length < room.config.maxSeats) {
        room.members.push(waiter);
      } else {
        const botIdx = room.members.findIndex((m) => m.isBot && !m.autopilot);
        if (botIdx >= 0) {
          room.members[botIdx] = waiter;
        } else {
          remaining.push(waiter);
        }
      }
    }

    room.waitingQueue = remaining;
  }

  private async afterEngineStep(
    room: HoldemRoom,
    nextState: HoldemEngineState,
    handResult?: HoldemHandResult,
  ): Promise<void> {
    const prevPhase = room.engine?.phase;
    const prevBoardCount = room.engine?.communityCards.length ?? 0;
    this.clearTurnTimers(room);
    room.engine = nextState;

    for (const seat of nextState.seats) {
      const m = room.members.find((x) => x.playerId === seat.playerId);
      if (m) m.stack = seat.stack;
    }

    if (handResult) {
      // Snapshot human-owned seats before any await so mid-settlement leaves cannot skip DB writes.
      const humanMemberIds = new Set(
        room.members.filter((m) => m.originallyHuman).map((m) => m.playerId),
      );
      const activeDealtHumans = nextState.seats.filter(
        (s) => s.inHand && humanMemberIds.has(s.playerId),
      ).length;
      const isMultiplayer = activeDealtHumans >= 2 && room.mode !== 'bot';
      const winnerSet = new Set<number>(handResult.pots.flatMap((p) => p.winnerSeats));

      room.settling = true;
      try {
        for (const s of handResult.settlements) {
          const seat = nextState.seats[s.seatIndex];
          if (!seat || !humanMemberIds.has(seat.playerId)) continue;
          const member = room.members.find((m) => m.playerId === seat.playerId);
          try {
            const rec = await this.ctx.db.recordHoldemHand(seat.playerId, {
              isMultiplayer,
              won: winnerSet.has(s.seatIndex),
              reachedShowdown: !handResult.wonByFold,
              chipDelta: s.netDelta,
            });
            if (rec) {
              if (member) {
                member.stack = Math.min(member.stack, rec.user.chips);
              }
              const sids = this.ctx.userSockets.get(seat.playerId);
              if (sids) {
                for (const sid of sids) {
                  this.ctx.io.to(sid).emit('wallet:updated', {
                    chips: rec.user.chips,
                    xp: rec.user.xp,
                    level: rec.user.level,
                    xpDelta: rec.xpEarned,
                    leveledUp: rec.leveledUp,
                    notice: rec.leveledUp
                      ? `LEVEL UP! You reached Lv.${rec.user.level} (+${rec.xpEarned} EXP)`
                      : undefined,
                  });
                }
              }
            }
          } catch (err) {
            console.error('[HoldemController] recordHoldemHand error:', err);
          }
        }
      } finally {
        room.settling = false;
      }

      if (!this.rooms.has(room.roomId)) return;
      this.broadcastRoomState(room);
      this.ctx.io.to(room.roomId).emit('room:event', {
        name: 'hand_result',
        data: handResult,
      });

      this.scheduleIdleCleanupIfAbandoned(room);
      if (!this.hasNoHumansLeft(room)) {
        this.clearNextHandTimer(room);
        room.nextHandTimer = setTimeout(() => {
          room.nextHandTimer = undefined;
          if (!this.rooms.has(room.roomId)) return;
          if (room.engine?.phase !== 'SHOWDOWN') return;
          void this.dealNextHand(room);
        }, AUTO_NEXT_HAND_MS);
      }
      return;
    }

    const extraBotDelayMs =
      nextState.phase === 'PREFLOP' && !nextState.lastActorAction
        ? 1250
        : nextState.communityCards.length > prevBoardCount
          ? nextState.communityCards.length === 3 && prevBoardCount === 0
            ? 1050
            : 750
          : prevPhase === 'WAITING'
            ? 900
            : 0;

    this.scheduleNextAction(room, extraBotDelayMs);
    this.broadcastRoomState(room);
  }

  private scheduleNextAction(room: HoldemRoom, extraBotDelayMs = 0): void {
    this.clearTurnTimers(room);
    const engine = room.engine;
    if (!engine || engine.phase === 'WAITING' || engine.phase === 'SHOWDOWN') return;
    if (engine.currentTurnSeat === null) return;

    const activeSeat = engine.seats[engine.currentTurnSeat];
    if (!activeSeat) return;

    // Always auto-check or auto-fold any sitting-out or departed seat before bot AI runs.
    if (activeSeat.isSittingOut) {
      room.botTimer = setTimeout(() => {
        if (!room.engine || room.engine.currentTurnSeat !== activeSeat.seatIndex) return;
        const legal = getHoldemLegalActions(room.engine, activeSeat.playerId);
        const action: HoldemActionType = legal?.canCheck ? 'check' : 'fold';
        const res = applyHoldemAction(room.engine, activeSeat.playerId, action);
        if (res.ok) void this.afterEngineStep(room, res.state, res.handResult);
      }, 650 + extraBotDelayMs);
      return;
    }

    if (activeSeat.isBot) {
      const delayMs = extraBotDelayMs + 850 + crypto.randomInt(0, 950);
      room.botTimer = setTimeout(() => {
        if (!room.engine || room.engine.currentTurnSeat !== activeSeat.seatIndex) return;
        const seatNow = room.engine.seats[room.engine.currentTurnSeat];
        if (!seatNow || seatNow.playerId !== activeSeat.playerId) return;

        // Fairness: bot ONLY sees its filtered client view
        const botView = toHoldemClientState(room.engine, seatNow.playerId);
        const decision = decideHoldemBotMove(botView, seatNow.botDifficulty ?? 'medium');
        const res = applyHoldemAction(
          room.engine,
          seatNow.playerId,
          decision.action,
          decision.amount,
        );
        if (res.ok) {
          void this.afterEngineStep(room, res.state, res.handResult);
        }
      }, delayMs);
    } else {
      this.armHumanTurnTimer(room, activeSeat.playerId, room.config.turnTimeoutMs, true);
    }
  }

  private armHumanTurnTimer(
    room: HoldemRoom,
    playerId: string,
    durationMs: number,
    allowAutoTimeBank: boolean,
  ): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
    }
    room.turnDeadline = Date.now() + durationMs;
    room.turnTimer = setTimeout(() => {
      if (!room.engine || room.engine.currentTurnSeat === null) return;
      const seatNow = room.engine.seats[room.engine.currentTurnSeat];
      if (!seatNow || seatNow.playerId !== playerId) return;

      if (allowAutoTimeBank && seatNow.isConnected && seatNow.timeBankRemainingMs > 0) {
        const extraMs = Math.min(15_000, seatNow.timeBankRemainingMs);
        seatNow.timeBankRemainingMs = Math.max(0, seatNow.timeBankRemainingMs - extraMs);
        room.timeBankActiveForSeat = seatNow.seatIndex;
        this.armHumanTurnTimer(room, playerId, extraMs, false);
        this.broadcastRoomState(room);
        return;
      }

      const legal = getHoldemLegalActions(room.engine, seatNow.playerId);
      const fallbackAction: HoldemActionType = legal?.canCheck ? 'check' : 'fold';
      const res = applyHoldemAction(room.engine, seatNow.playerId, fallbackAction);
      if (res.ok) {
        void this.afterEngineStep(room, res.state, res.handResult);
      }
    }, durationMs);
  }

  private broadcastRoomState(room: HoldemRoom): void {
    const baseState: HoldemEngineState =
      room.engine ??
      ({
        version: 0,
        handNumber: 0,
        phase: 'WAITING',
        config: room.config,
        deck: [],
        communityCards: [],
        seats: room.members.map((m, idx) => ({
          seatIndex: idx,
          playerId: m.playerId,
          username: m.username,
          displayName: m.displayName,
          avatar: m.avatar,
          isBot: m.isBot,
          botDifficulty: m.botDifficulty,
          isConnected: m.isConnected,
          stack: m.stack,
          holeCards: [],
          currentBet: 0,
          totalCommitted: 0,
          hasFolded: false,
          isAllIn: false,
          isSittingOut: m.isSittingOut,
          hasActedThisStreet: false,
          inHand: false,
          timeBankRemainingMs: room.config.timeBankMs,
        })),
        dealerSeat: 0,
        smallBlindSeat: 0,
        bigBlindSeat: Math.min(1, Math.max(0, room.members.length - 1)),
        currentTurnSeat: null,
        currentBet: 0,
        minRaiseIncrement: room.config.bigBlind,
        pots: [],
        lastActorAction: null,
        lastResult: null,
        handHistory: [],
      } satisfies HoldemEngineState);

    const waitingPlayers: WaitingPlayerSummary[] = room.waitingQueue.map((w) => ({
      playerId: w.playerId,
      username: w.username,
      displayName: w.displayName,
      avatar: w.avatar,
      chips: w.stack,
    }));

    for (const member of room.members) {
      if ((member.isBot && !member.autopilot) || !member.socketId) continue;
      const clientState = toHoldemClientState(baseState, member.playerId, room.turnDeadline);
      this.ctx.io.to(member.socketId).emit('holdem:state', {
        roomId: room.roomId,
        gameType: 'holdem',
        inviteCode: room.inviteCode,
        mode: room.mode,
        name: room.name,
        hostId: room.hostId,
        countdownSeconds: room.countdownSeconds,
        isWaiting: false,
        waitingPlayers,
        state: clientState,
      });
    }

    for (const waiter of room.waitingQueue) {
      if (!waiter.socketId) continue;
      const clientState = toHoldemClientState(baseState, waiter.playerId, room.turnDeadline);
      this.ctx.io.to(waiter.socketId).emit('holdem:state', {
        roomId: room.roomId,
        gameType: 'holdem',
        inviteCode: room.inviteCode,
        mode: room.mode,
        name: room.name,
        hostId: room.hostId,
        countdownSeconds: room.countdownSeconds,
        isWaiting: true,
        waitingPlayers,
        state: clientState,
      });
    }
  }

  private hasNoHumansLeft(room: HoldemRoom): boolean {
    const seatedHumans = room.members.filter((m) => !m.isBot || m.autopilot);
    return seatedHumans.length === 0 && room.waitingQueue.length === 0;
  }

  private scheduleIdleCleanupIfAbandoned(room: HoldemRoom): void {
    const anyHumanConnected =
      room.members.some((m) => (!m.isBot || m.autopilot) && m.isConnected) ||
      room.waitingQueue.some((w) => w.isConnected);
    if (anyHumanConnected) {
      if (room.idleCleanupTimer) {
        clearTimeout(room.idleCleanupTimer);
        room.idleCleanupTimer = undefined;
      }
      return;
    }
    if (room.idleCleanupTimer) return;
    room.idleCleanupTimer = setTimeout(() => {
      room.idleCleanupTimer = undefined;
      const live = this.rooms.get(room.roomId);
      if (!live) return;
      const stillAny =
        live.members.some((m) => (!m.isBot || m.autopilot) && m.isConnected) ||
        live.waitingQueue.some((w) => w.isConnected);
      if (!stillAny) {
        this.destroyRoom(live);
      }
    }, 3 * 60_000);
  }

  private destroyRoom(room: HoldemRoom): void {
    for (const m of room.members) {
      if (m.disconnectTimer) clearTimeout(m.disconnectTimer);
      if (this.ctx.userRoomMap.get(m.playerId) === room.roomId) {
        this.ctx.userRoomMap.delete(m.playerId);
      }
    }
    for (const w of room.waitingQueue) {
      if (w.disconnectTimer) clearTimeout(w.disconnectTimer);
      if (this.ctx.userRoomMap.get(w.playerId) === room.roomId) {
        this.ctx.userRoomMap.delete(w.playerId);
      }
    }
    this.clearRoomTimers(room);
    if (room.inviteCode) this.ctx.inviteIndex.delete(room.inviteCode);
    this.rooms.delete(room.roomId);
  }

  private clearQuickMatchTimer(room: HoldemRoom): void {
    if (room.quickMatchTimer) {
      clearTimeout(room.quickMatchTimer);
      room.quickMatchTimer = undefined;
    }
  }

  private clearNextHandTimer(room: HoldemRoom): void {
    if (room.nextHandTimer) {
      clearTimeout(room.nextHandTimer);
      room.nextHandTimer = undefined;
    }
  }

  private clearTurnTimers(room: HoldemRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = undefined;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
    }
    room.turnDeadline = null;
    room.timeBankActiveForSeat = null;
  }

  private clearRoomTimers(room: HoldemRoom): void {
    this.clearQuickMatchTimer(room);
    this.clearNextHandTimer(room);
    this.clearTurnTimers(room);
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = undefined;
    }
    if (room.countdownTimer) {
      clearInterval(room.countdownTimer);
      room.countdownTimer = undefined;
    }
    room.countdownSeconds = null;
  }
}

function formatBlind(n: number): string {
  if (n >= 1_000_000) return `${n / 1_000_000}M`;
  if (n >= 1_000) return `${n / 1_000}K`;
  return String(n);
}
