// coded by : arxenovasocial.com
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  applyCapsaPass,
  applyCapsaPlay,
  BotDifficulty,
  CapsaConfig,
  CapsaEngineState,
  CapsaPlayerInput,
  CardId,
  CardsShownEventData,
  ChatMessage,
  ClientToServerEvents,
  createCapsaState,
  decideCapsaBotMove,
  DEFAULT_CAPSA_CONFIG,
  detectShowableHighlights,
  finalizePrePlayShow,
  findLegalPlays,
  getMinChipsForStake,
  InviteCandidate,
  PlayerRoomPresence,
  RoomInvitePayload,
  RoomMode,
  RoomSummary,
  ServerToClientEvents,
  SocialNotice,
  startCapsaRound,
  submitPrePlayShowDecision,
  TableThrowEvent,
  ThrowableItemId,
  toCapsaClientState,
  WaitingPlayerSummary,
} from '@arxenova/engine';
import { BANKRUPTCY_CLAIM_AMOUNT, Database, StoredUser } from '../store/database.js';
import { HoldemController } from './holdemController.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const QUICK_MATCH_BOT_FILL_MS = 15_000;

const BOT_PROFILES = [
  { name: 'Raka [BOT]', avatar: 'RK' },
  { name: 'Sinta [BOT]', avatar: 'SN' },
  { name: 'Bima [BOT]', avatar: 'BM' },
  { name: 'Nadia [BOT]', avatar: 'ND' },
  { name: 'Tegar [BOT]', avatar: 'TG' },
];

const BLOCKED_WORDS = ['anjing', 'bangsat', 'kontol', 'memek', 'tolol', 'goblok', 'fuck', 'shit'];
const VALID_THROW_ITEMS = new Set<ThrowableItemId>([
  'tomato',
  'egg',
  'rose',
  'coffee',
  'confetti',
  'prank',
]);
const THROW_COOLDOWN_MS = 1_100;
const CHAT_COOLDOWN_MS = 350;
const INVITE_TTL_MS = 10 * 60 * 1000;

const ALLOWED_CAPSA_STAKES = new Set<number>([
  1_000, 3_000, 5_000, 20_000, 50_000, 100_000, 250_000, 1_000_000, 5_000_000,
]);

function resolveAllowedCapsaConfig(requested?: Partial<CapsaConfig>): CapsaConfig | null {
  const stake = requested?.baseStake ?? DEFAULT_CAPSA_CONFIG.baseStake;
  if (typeof stake !== 'number' || !Number.isSafeInteger(stake) || !ALLOWED_CAPSA_STAKES.has(stake)) {
    return null;
  }
  return {
    ...DEFAULT_CAPSA_CONFIG,
    baseStake: stake,
    instantWinEnabled:
      typeof requested?.instantWinEnabled === 'boolean'
        ? requested.instantWinEnabled
        : DEFAULT_CAPSA_CONFIG.instantWinEnabled,
    jokerEnabled:
      typeof requested?.jokerEnabled === 'boolean'
        ? requested.jokerEnabled
        : DEFAULT_CAPSA_CONFIG.jokerEnabled,
  };
}

function safeAck<T>(ack: ((res: T) => void) | undefined, payload: T): void {
  if (typeof ack === 'function') {
    ack(payload);
  }
}

interface RoomMember {
  playerId: string;
  username?: string;
  displayName: string;
  avatar: string;
  originallyHuman: boolean;
  isBot: boolean;
  autopilot?: boolean;
  botDifficulty?: BotDifficulty;
  chips: number;
  socketId: string | null;
  isConnected: boolean;
  disconnectTimer?: ReturnType<typeof setTimeout>;
}

interface CapsaRoom {
  roomId: string;
  inviteCode?: string;
  mode: RoomMode;
  name: string;
  hostId: string;
  config: CapsaConfig;
  members: RoomMember[];
  waitingQueue: RoomMember[];
  invitedUsers: Map<string, number>;
  engine: CapsaEngineState | null;
  processedActionIds: Set<string>;
  shownThisRound: Set<string>;
  settling: boolean;
  transitioningRound: boolean;
  countdownSeconds: number | null;
  countdownTimer?: ReturnType<typeof setInterval>;
  quickMatchTimer?: ReturnType<typeof setTimeout>;
  idleCleanupTimer?: ReturnType<typeof setTimeout>;
  prePlayShowDeadline: number | null;
  prePlayShowTimer?: ReturnType<typeof setTimeout>;
  botShowTimers: ReturnType<typeof setTimeout>[];
  botTimer?: ReturnType<typeof setTimeout>;
  turnTimer?: ReturnType<typeof setTimeout>;
  turnDeadline: number | null;
}

export class RoomManager {
  private rooms = new Map<string, CapsaRoom>();
  private inviteIndex = new Map<string, string>();
  private userRoomMap = new Map<string, string>();
  private userSockets = new Map<string, Set<string>>();
  private roomTransitionLocks = new Set<string>();
  private lastThrowAt = new Map<string, number>();
  private lastChatAt = new Map<string, number>();
  private holdem: HoldemController;

  constructor(
    private readonly io: TypedIO,
    private readonly db: Database,
  ) {
    this.holdem = new HoldemController({
      io: this.io,
      db: this.db,
      inviteIndex: this.inviteIndex,
      userRoomMap: this.userRoomMap,
      userSockets: this.userSockets,
      generateInviteCode: () => this.generateInviteCode(),
      leaveAnyRoom: (socket, userId) => this.leaveCurrentRoom(socket, userId),
      getPlayerRoomPresence: (userId) => this.getPlayerRoomPresence(userId),
      notifyWalletUpdated: (userId, chips, notice) =>
        this.notifyWalletUpdated(userId, chips, notice),
    });
  }

  listPublicRooms(): RoomSummary[] {
    const result: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.mode !== 'public') continue;
      result.push(this.toSummary(room));
    }
    result.push(...this.holdem.listPublicRooms());
    return result;
  }

  notifyWalletUpdated(
    userId: string,
    chips: number,
    notice?: string,
    extra?: {
      xp?: number;
      level?: number;
      xpDelta?: number;
      leveledUp?: boolean;
      bankruptcyClaimAmount?: number;
    },
  ): void {
    const room = this.getUserRoom(userId);
    if (room) {
      const member =
        room.members.find((m) => m.playerId === userId) ??
        room.waitingQueue.find((m) => m.playerId === userId);
      if (member) {
        member.chips = chips;
      }
      if (room.engine && (room.engine.phase === 'WAITING' || room.engine.phase === 'ROUND_END')) {
        const seat = room.engine.seats.find((s) => s.playerId === userId);
        if (seat) {
          seat.chips = chips;
          this.broadcastRoomState(room);
        }
      } else if (!room.engine) {
        this.broadcastRoomState(room);
      }
    } else {
      this.holdem.syncWalletUpdate(userId, chips);
    }

    const sockets = this.userSockets.get(userId);
    if (sockets) {
      for (const sid of sockets) {
        this.io.to(sid).emit('wallet:updated', { chips, notice, ...extra });
      }
    }
  }

  getOnlineUserIds(): Set<string> {
    return new Set(this.userSockets.keys());
  }

  forceKickUser(userId: string, notice: string): void {
    const roomId = this.userRoomMap.get(userId);
    if (roomId) {
      if (this.holdem.hasRoom(roomId)) {
        this.holdem.forceRemoveUser(userId);
      } else {
        const room = this.rooms.get(roomId);
        const sids = this.userSockets.get(userId);
        if (sids) {
          for (const sid of sids) {
            this.io.sockets.sockets.get(sid)?.leave(roomId);
          }
        }
        if (room) {
          this.removeMemberFromRoom(room, userId);
        } else {
          this.userRoomMap.delete(userId);
        }
      }
    }

    this.lastThrowAt.delete(userId);
    this.lastChatAt.delete(userId);
    const socketIds = this.userSockets.get(userId);
    if (socketIds) {
      for (const sid of [...socketIds]) {
        const sock = this.io.sockets.sockets.get(sid);
        if (sock) {
          sock.emit('error:notice', { message: notice });
          sock.disconnect(true);
        }
      }
      this.userSockets.delete(userId);
    }
  }

  getPlayerRoomPresence(userId: string): PlayerRoomPresence | undefined {
    const room = this.getUserRoom(userId);
    if (!room) return this.holdem.getPlayerRoomPresence(userId);
    if (room.mode !== 'public') return undefined;
    const isGameRunning =
      room.countdownSeconds !== null ||
      (room.engine !== null && room.engine.phase !== 'WAITING');
    return {
      roomId: room.roomId,
      gameType: 'capsa',
      roomName: room.name,
      baseStake: room.config.baseStake,
      minChips: getMinChipsForStake(room.config.baseStake),
      playerCount: room.members.length,
      maxPlayers: 4,
      status: isGameRunning ? 'playing' : 'waiting',
      canJoin: room.waitingQueue.length < 4,
    };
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
    if (this.holdem.hasRoom(roomId)) {
      return this.holdem.getRoomInviteCandidates(roomId, requesterId);
    }
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'Room not found.' };
    const inRoom =
      room.members.some((m) => m.playerId === requesterId) ||
      room.waitingQueue.some((m) => m.playerId === requesterId);
    if (!inRoom) return { ok: false, error: 'You are not in this room.' };

    const minChips = getMinChipsForStake(room.config.baseStake);
    const onlineIds = this.getOnlineUserIds();
    const roomMemberIds = new Set<string>([
      ...room.members.map((m) => m.playerId),
      ...room.waitingQueue.map((m) => m.playerId),
    ]);
    const blockedIds = new Set(await this.db.getBlockedIds(requesterId));

    const allFriends = await this.db.listFriends(requesterId, onlineIds, (uid) =>
      this.getPlayerRoomPresence(uid),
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
      inLobby: f.isOnline && !this.userRoomMap.has(f.userId),
      isFriend: true,
      canAfford: f.chips >= minChips,
      alreadyInRoom: roomMemberIds.has(f.userId),
    }));

    const lobbyUserIds = [...onlineIds].filter(
      (uid) =>
        uid !== requesterId &&
        !this.userRoomMap.has(uid) &&
        !blockedIds.has(uid) &&
        !roomMemberIds.has(uid),
    );
    const lobbyUsers = await this.db.getUsersByIds(lobbyUserIds);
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
      baseStake: room.config.baseStake,
      friends,
      lobbyPlayers,
    };
  }

  notifySocialEvent(userId: string, notice: SocialNotice): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    for (const sid of sockets) {
      this.io.to(sid).emit('social:notice', notice);
    }
  }

  notifyProfileUpdated(
    userId: string,
    displayName: string,
    avatar: string,
    username?: string,
  ): void {
    this.holdem.notifyProfileUpdated(userId, displayName, avatar, username);
    const room = this.getUserRoom(userId);
    if (!room) return;
    const member =
      room.members.find((m) => m.playerId === userId) ??
      room.waitingQueue.find((m) => m.playerId === userId);
    if (member) {
      member.displayName = displayName;
      member.avatar = avatar;
      if (username !== undefined) member.username = username;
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

  private toSummary(room: CapsaRoom): RoomSummary {
    return {
      roomId: room.roomId,
      inviteCode: room.inviteCode,
      gameType: 'capsa',
      mode: room.mode,
      name: room.name,
      baseStake: room.config.baseStake,
      playerCount: room.members.length,
      maxPlayers: 4,
      botCount: room.members.filter((m) => m.isBot).length,
      status: room.engine && room.engine.phase === 'PLAYING' ? 'playing' : 'waiting',
      instantWinEnabled: room.config.instantWinEnabled,
      jokerEnabled: room.config.jokerEnabled,
    };
  }

  handleConnection(socket: TypedSocket, user: StoredUser): void {
    let socketSet = this.userSockets.get(user.id);
    if (!socketSet) {
      socketSet = new Set();
      this.userSockets.set(user.id, socketSet);
    }
    socketSet.add(socket.id);

    const existingRoomId = this.userRoomMap.get(user.id);
    if (existingRoomId) {
      const room = this.rooms.get(existingRoomId);
      if (room) {
        const member =
          room.members.find((m) => m.playerId === user.id) ??
          room.waitingQueue.find((m) => m.playerId === user.id);
        if (member) {
          this.restoreMemberConnection(room, member, socket);
        }
      } else {
        this.holdem.handleReconnect(socket, user);
      }
    }

    socket.on('room:create', async (payload, ack) => {
      if (this.roomTransitionLocks.has(user.id)) {
        safeAck(ack, { ok: false, error: 'Sedang memproses perpindahan meja, tunggu sebentar.' });
        return;
      }
      this.roomTransitionLocks.add(user.id);
      try {
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Permintaan tidak valid.' });
          return;
        }
        if (payload.mode !== 'public' && payload.mode !== 'private' && payload.mode !== 'bot') {
          safeAck(ack, { ok: false, error: 'Mode meja tidak valid.' });
          return;
        }
        if (payload.gameType === 'holdem') {
          await this.holdem.createRoom(socket, user, payload, (res) => safeAck(ack, res));
          return;
        }
        if (payload.gameType !== 'capsa') {
          safeAck(ack, { ok: false, error: 'Unsupported game type.' });
          return;
        }
        const config = resolveAllowedCapsaConfig(payload.config);
        if (!config) {
          safeAck(ack, { ok: false, error: 'Nominal taruhan meja tidak valid.' });
          return;
        }
        const freshUser = await this.db.getUserById(user.id);
        if (!freshUser) {
          safeAck(ack, { ok: false, error: 'Akun tidak ditemukan.' });
          return;
        }
        const minChips = getMinChipsForStake(config.baseStake);
        if (freshUser.chips < minChips) {
          safeAck(ack, {
            ok: false,
            error: `Not enough chips for this table (minimum ${minChips.toLocaleString()} chips required).`,
          });
          return;
        }

        this.leaveCurrentRoom(socket, user.id);

        const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
        const inviteCode = payload.mode !== 'bot' ? this.generateInviteCode() : undefined;

        const room: CapsaRoom = {
          roomId,
          inviteCode,
          mode: payload.mode,
          name:
            typeof payload.name === 'string' && payload.name.trim()
              ? payload.name.trim().slice(0, 32)
              : payload.mode === 'bot'
                ? 'Practice vs Bots'
                : payload.mode === 'private'
                  ? `${freshUser.displayName}'s Private Room`
                  : `${freshUser.displayName}'s Public Table`,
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
              chips: freshUser.chips,
              socketId: socket.id,
              isConnected: true,
            },
          ],
          waitingQueue: [],
          invitedUsers: new Map(),
          engine: null,
          processedActionIds: new Set(),
          shownThisRound: new Set(),
          settling: false,
          transitioningRound: false,
          countdownSeconds: null,
          prePlayShowDeadline: null,
          botShowTimers: [],
          turnDeadline: null,
        };

        this.rooms.set(roomId, room);
        if (inviteCode) this.inviteIndex.set(inviteCode, roomId);
        this.userRoomMap.set(freshUser.id, roomId);
        socket.join(roomId);

        if (payload.mode === 'bot') {
          const diff = payload.botDifficulty ?? 'medium';
          this.fillRemainingSeatsWithBots(room, diff);
          this.beginRoomCountdown(room, () => this.startRoomGame(room));
        } else {
          this.broadcastRoomState(room);
        }

        safeAck(ack, { ok: true, roomId, inviteCode });
      } catch (err) {
        console.error('[RoomManager] room:create error:', err);
        safeAck(ack, { ok: false, error: 'Gagal membuat room.' });
      } finally {
        this.roomTransitionLocks.delete(user.id);
      }
    });

    socket.on('room:join', async (payload, ack) => {
      if (this.roomTransitionLocks.has(user.id)) {
        safeAck(ack, { ok: false, error: 'Sedang memproses perpindahan meja, tunggu sebentar.' });
        return;
      }
      this.roomTransitionLocks.add(user.id);
      try {
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Permintaan tidak valid.' });
          return;
        }
        const rawCode =
          typeof payload.inviteCode === 'string' && payload.inviteCode.trim()
            ? payload.inviteCode.trim().toUpperCase()
            : undefined;
        const codeRoomId = rawCode ? this.inviteIndex.get(rawCode) : undefined;
        const viaInviteCode = Boolean(codeRoomId);
        const targetId =
          typeof payload.roomId === 'string' && payload.roomId.trim()
            ? payload.roomId.trim()
            : codeRoomId;

        if (!targetId) {
          safeAck(ack, { ok: false, error: 'Kode room tidak ditemukan.' });
          return;
        }

        const matchedCode = Boolean(
          viaInviteCode && codeRoomId === targetId,
        );

        if (this.holdem.hasRoom(targetId)) {
          await this.holdem.joinRoom(
            socket,
            user,
            targetId,
            payload.buyIn,
            (res) => safeAck(ack, res),
            matchedCode,
          );
          return;
        }

        const initialRoom = this.rooms.get(targetId);
        if (!initialRoom) {
          safeAck(ack, { ok: false, error: 'Room sudah ditutup.' });
          return;
        }

        const existingInitial =
          initialRoom.members.find((m) => m.playerId === user.id && (!m.isBot || m.autopilot)) ??
          initialRoom.waitingQueue.find((m) => m.playerId === user.id);
        if (existingInitial) {
          this.restoreMemberConnection(initialRoom, existingInitial, socket);
          safeAck(ack, { ok: true, roomId: initialRoom.roomId });
          return;
        }

        if (initialRoom.mode === 'bot' && initialRoom.hostId !== user.id) {
          safeAck(ack, { ok: false, error: 'Tidak dapat masuk ke meja latihan bot pemain lain.' });
          return;
        }
        if (initialRoom.mode === 'private' && !matchedCode && initialRoom.hostId !== user.id) {
          const inviteExpiry = initialRoom.invitedUsers.get(user.id) ?? 0;
          if (Date.now() > inviteExpiry) {
            safeAck(ack, { ok: false, error: 'Room privat membutuhkan kode undangan yang valid.' });
            return;
          }
        }

        const [freshUser, isBlockedByHost] = await Promise.all([
          this.db.getUserById(user.id),
          this.db.isBlockedBetween(initialRoom.hostId, user.id),
        ]);
        if (!freshUser) {
          safeAck(ack, { ok: false, error: 'Akun tidak ditemukan.' });
          return;
        }
        if (isBlockedByHost) {
          safeAck(ack, { ok: false, error: 'Tidak dapat bergabung ke meja ini.' });
          return;
        }

        const room = this.rooms.get(targetId);
        if (!room) {
          safeAck(ack, { ok: false, error: 'Room sudah ditutup.' });
          return;
        }
        if (room.members.some((m) => m.playerId === user.id)) {
          safeAck(ack, { ok: false, error: 'Tunggu ronde selesai sebelum masuk kembali.' });
          return;
        }

        const minChips = getMinChipsForStake(room.config.baseStake);
        if (freshUser.chips < minChips) {
          safeAck(ack, {
            ok: false,
            error: `Not enough chips to join this table (minimum ${minChips.toLocaleString()} chips required).`,
          });
          return;
        }

        const isGameRunning =
          room.countdownSeconds !== null ||
          (room.engine !== null && room.engine.phase !== 'WAITING');

        const newMember: RoomMember = {
          playerId: freshUser.id,
          username: freshUser.username,
          displayName: freshUser.displayName,
          avatar: freshUser.avatar,
          originallyHuman: true,
          isBot: false,
          chips: freshUser.chips,
          socketId: socket.id,
          isConnected: true,
        };

        if (isGameRunning) {
          if (room.waitingQueue.length >= 4) {
            safeAck(ack, { ok: false, error: 'Waiting queue for this table is full.' });
            return;
          }
          this.leaveCurrentRoom(socket, user.id);
          room.waitingQueue.push(newMember);
          this.userRoomMap.set(freshUser.id, room.roomId);
          socket.join(room.roomId);
          this.io.to(room.roomId).emit('room:event', {
            name: 'player_joined',
            data: { playerId: freshUser.id, displayName: freshUser.displayName, isWaiting: true },
          });
          this.broadcastRoomState(room);
          safeAck(ack, { ok: true, roomId: room.roomId });
          return;
        }

        if (room.members.length < 4) {
          this.leaveCurrentRoom(socket, user.id);
          room.members.push(newMember);
        } else {
          const botIdx = room.members.findIndex((m) => m.isBot && !m.autopilot);
          if (botIdx >= 0) {
            this.leaveCurrentRoom(socket, user.id);
            room.members[botIdx] = newMember;
          } else if (room.waitingQueue.length < 4) {
            this.leaveCurrentRoom(socket, user.id);
            room.waitingQueue.push(newMember);
            this.userRoomMap.set(freshUser.id, room.roomId);
            socket.join(room.roomId);
            this.broadcastRoomState(room);
            safeAck(ack, { ok: true, roomId: room.roomId });
            return;
          } else {
            safeAck(ack, { ok: false, error: 'Table is full (4/4 players).' });
            return;
          }
        }

        this.userRoomMap.set(freshUser.id, room.roomId);
        socket.join(room.roomId);

        this.io.to(room.roomId).emit('room:event', {
          name: 'player_joined',
          data: { playerId: freshUser.id, displayName: freshUser.displayName },
        });

        if (room.mode === 'public' && room.members.length === 4) {
          this.clearQuickMatchTimer(room);
          this.beginRoomCountdown(room, () => this.startRoomGame(room));
        } else {
          this.broadcastRoomState(room);
        }

        safeAck(ack, { ok: true, roomId: room.roomId });
      } catch (err) {
        console.error('[RoomManager] room:join error:', err);
        safeAck(ack, { ok: false, error: 'Gagal bergabung ke room.' });
      } finally {
        this.roomTransitionLocks.delete(user.id);
      }
    });

    socket.on('room:quick_match', async (payload, ack) => {
      if (this.roomTransitionLocks.has(user.id)) {
        safeAck(ack, { ok: false, error: 'Sedang memproses perpindahan meja, tunggu sebentar.' });
        return;
      }
      this.roomTransitionLocks.add(user.id);
      try {
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Permintaan tidak valid.' });
          return;
        }
        if (payload.gameType === 'holdem') {
          await this.holdem.quickMatch(socket, user, payload, (res) => safeAck(ack, res));
          return;
        }
        if (payload.gameType !== 'capsa') {
          safeAck(ack, { ok: false, error: 'Unsupported game type.' });
          return;
        }

        const config = resolveAllowedCapsaConfig({ baseStake: payload.baseStake });
        if (!config) {
          safeAck(ack, { ok: false, error: 'Nominal taruhan meja tidak valid.' });
          return;
        }

        const freshUser = await this.db.getUserById(user.id);
        if (!freshUser) {
          safeAck(ack, { ok: false, error: 'Akun tidak ditemukan.' });
          return;
        }
        const minChipsReq = getMinChipsForStake(config.baseStake);
        if (freshUser.chips < minChipsReq) {
          safeAck(ack, {
            ok: false,
            error: `Not enough chips for this stake (minimum ${minChipsReq.toLocaleString()} chips required).`,
          });
          return;
        }

        // All awaits finished above; room search and mutation below run synchronously.
        const openRoom =
          [...this.rooms.values()].find(
            (r) =>
              r.mode === 'public' &&
              (!r.engine || r.engine.phase === 'WAITING') &&
              r.countdownSeconds === null &&
              r.members.length < 4 &&
              !r.members.some((m) => m.playerId === user.id) &&
              r.config.baseStake === config.baseStake &&
              freshUser.chips >= getMinChipsForStake(r.config.baseStake),
          ) ??
          [...this.rooms.values()].find(
            (r) =>
              r.mode === 'public' &&
              (!r.engine || r.engine.phase === 'WAITING') &&
              r.countdownSeconds === null &&
              r.members.length < 4 &&
              !r.members.some((m) => m.playerId === user.id) &&
              freshUser.chips >= getMinChipsForStake(r.config.baseStake),
          );

        if (openRoom) {
          this.leaveCurrentRoom(socket, user.id);
          openRoom.members.push({
            playerId: freshUser.id,
            username: freshUser.username,
            displayName: freshUser.displayName,
            avatar: freshUser.avatar,
            originallyHuman: true,
            isBot: false,
            chips: freshUser.chips,
            socketId: socket.id,
            isConnected: true,
          });
          this.userRoomMap.set(freshUser.id, openRoom.roomId);
          socket.join(openRoom.roomId);

          if (openRoom.members.length === 4) {
            this.clearQuickMatchTimer(openRoom);
            this.beginRoomCountdown(openRoom, () => this.startRoomGame(openRoom));
          } else {
            this.broadcastRoomState(openRoom);
          }
          safeAck(ack, { ok: true, roomId: openRoom.roomId });
          return;
        }

        this.leaveCurrentRoom(socket, user.id);
        const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
        const inviteCode = this.generateInviteCode();
        const room: CapsaRoom = {
          roomId,
          inviteCode,
          mode: 'public',
          name: `Quick Table #${crypto.randomInt(100, 999)}`,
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
              chips: freshUser.chips,
              socketId: socket.id,
              isConnected: true,
            },
          ],
          waitingQueue: [],
          invitedUsers: new Map(),
          engine: null,
          processedActionIds: new Set(),
          shownThisRound: new Set(),
          settling: false,
          transitioningRound: false,
          countdownSeconds: null,
          prePlayShowDeadline: null,
          botShowTimers: [],
          turnDeadline: null,
        };
        this.rooms.set(roomId, room);
        this.inviteIndex.set(inviteCode, roomId);
        this.userRoomMap.set(freshUser.id, roomId);
        socket.join(roomId);
        this.broadcastRoomState(room);

        room.quickMatchTimer = setTimeout(() => {
          room.quickMatchTimer = undefined;
          if (!this.rooms.has(room.roomId)) return;
          if (room.engine && room.engine.phase !== 'WAITING') return;
          if (room.countdownSeconds !== null) return;
          if (room.members.length < 4) {
            this.fillRemainingSeatsWithBots(room, 'medium');
          }
          this.beginRoomCountdown(room, () => this.startRoomGame(room));
        }, QUICK_MATCH_BOT_FILL_MS);

        safeAck(ack, { ok: true, roomId });
      } catch (err) {
        console.error('[RoomManager] room:quick_match error:', err);
        safeAck(ack, { ok: false, error: 'Gagal mencari meja cepat.' });
      } finally {
        this.roomTransitionLocks.delete(user.id);
      }
    });

    socket.on('room:fill_bots', (payload, ack) => {
      try {
        const diff: BotDifficulty =
          payload?.botDifficulty === 'easy' || payload?.botDifficulty === 'hard'
            ? payload.botDifficulty
            : 'medium';
        if (this.holdem.getUserRoom(user.id)) {
          this.holdem.fillBots(user.id, diff, (res) => safeAck(ack, res));
          return;
        }
        const room = this.getUserRoom(user.id);
        if (!room) {
          safeAck(ack, { ok: false, error: 'Kamu tidak berada di dalam room.' });
          return;
        }
        if (room.hostId !== user.id) {
          safeAck(ack, { ok: false, error: 'Hanya host yang bisa mengisi kursi dengan bot.' });
          return;
        }
        if ((room.engine && room.engine.phase !== 'WAITING') || room.countdownSeconds !== null) {
          safeAck(ack, { ok: false, error: 'Tidak bisa menambah bot saat permainan berjalan.' });
          return;
        }
        this.fillRemainingSeatsWithBots(room, diff);
        this.broadcastRoomState(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] room:fill_bots error:', err);
        safeAck(ack, { ok: false, error: 'Gagal menambah bot.' });
      }
    });

    socket.on('room:start', (ack) => {
      try {
        if (this.holdem.getUserRoom(user.id)) {
          this.holdem.startRoom(user.id, (res) => safeAck(ack, res));
          return;
        }
        const room = this.getUserRoom(user.id);
        if (!room) {
          safeAck(ack, { ok: false, error: 'Kamu tidak berada di dalam room.' });
          return;
        }
        if (room.hostId !== user.id) {
          safeAck(ack, { ok: false, error: 'Hanya host yang bisa memulai permainan.' });
          return;
        }
        if (room.engine && room.engine.phase !== 'WAITING') {
          safeAck(ack, { ok: false, error: 'Permainan sudah berlangsung.' });
          return;
        }
        if (room.countdownSeconds !== null || room.settling) {
          safeAck(ack, { ok: true });
          return;
        }
        this.clearQuickMatchTimer(room);
        if (room.members.length < 4) {
          this.fillRemainingSeatsWithBots(room, 'medium');
        }
        this.beginRoomCountdown(room, () => this.startRoomGame(room));
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] room:start error:', err);
        safeAck(ack, { ok: false, error: 'Gagal memulai permainan.' });
      }
    });

    socket.on('room:invite', async (payload, ack) => {
      try {
        if (this.holdem.getUserRoom(user.id)) {
          const targetId = typeof payload?.targetUserId === 'string' ? payload.targetUserId.trim() : '';
          await this.holdem.handleInvitePlayer(user, targetId, ack);
          return;
        }
        const room = this.getUserRoom(user.id);
        if (!room) {
          ack?.({ ok: false, error: 'You are not in a room.' });
          return;
        }
        const targetId = typeof payload?.targetUserId === 'string' ? payload.targetUserId.trim() : '';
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

        const targetSockets = this.userSockets.get(targetId);
        if (!targetSockets || targetSockets.size === 0) {
          ack?.({ ok: false, error: 'Player is currently offline.' });
          return;
        }

        const [senderFresh, targetUser, targetBlockedIds] = await Promise.all([
          this.db.getUserById(user.id),
          this.db.getUserById(targetId),
          this.db.getBlockedIds(targetId),
        ]);
        if (!targetUser) {
          ack?.({ ok: false, error: 'Player not found.' });
          return;
        }
        if (targetBlockedIds.includes(user.id)) {
          ack?.({ ok: false, error: 'Cannot invite this player.' });
          return;
        }

        const minChips = getMinChipsForStake(room.config.baseStake);
        if (targetUser.chips < minChips) {
          ack?.({
            ok: false,
            error: `${targetUser.displayName} does not have enough chips (minimum ${minChips.toLocaleString()} required).`,
          });
          return;
        }

        const isGameInProgress =
          room.countdownSeconds !== null ||
          (room.engine !== null && room.engine.phase !== 'WAITING');

        const invitePayload: RoomInvitePayload = {
          inviteId: crypto.randomUUID(),
          roomId: room.roomId,
          roomName: room.name,
          inviteCode: room.inviteCode,
          baseStake: room.config.baseStake,
          minChips,
          playerCount: room.members.length,
          maxPlayers: 4,
          isGameInProgress,
          fromUserId: user.id,
          fromDisplayName: senderFresh?.displayName ?? user.displayName,
          fromUsername: senderFresh?.username ?? user.username,
          fromAvatar: senderFresh?.avatar ?? user.avatar,
          timestamp: Date.now(),
        };

        room.invitedUsers.set(targetId, Date.now() + INVITE_TTL_MS);
        for (const sid of targetSockets) {
          this.io.to(sid).emit('room:invited', invitePayload);
        }
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] room:invite error:', err);
        safeAck(ack, { ok: false, error: 'Failed to send invite.' });
      }
    });

    socket.on('capsa:play', (payload, ack) => {
      try {
        const room = this.getUserRoom(user.id);
        if (!room || !room.engine || room.settling) {
          safeAck(ack, { ok: false, error: 'Permainan belum aktif.' });
          return;
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          typeof payload.actionId !== 'string' ||
          !payload.actionId.trim() ||
          payload.actionId.length > 64 ||
          !Array.isArray(payload.cards)
        ) {
          safeAck(ack, { ok: false, error: 'Payload kartu tidak valid.' });
          return;
        }
        const actionKey = `${user.id}:${payload.actionId}`;
        if (room.processedActionIds.has(actionKey)) {
          safeAck(ack, { ok: true });
          return;
        }
        if (payload.version !== room.engine.version) {
          safeAck(ack, { ok: false, error: 'State sudah berubah, silakan coba lagi.' });
          return;
        }

        const res = applyCapsaPlay(room.engine, user.id, payload.cards as CardId[]);
        if (!res.ok) {
          safeAck(ack, { ok: false, error: res.error });
          return;
        }

        room.processedActionIds.add(actionKey);
        void this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] capsa:play error:', err);
        safeAck(ack, { ok: false, error: 'Gagal memproses kartu.' });
      }
    });

    socket.on('capsa:pass', (payload, ack) => {
      try {
        const room = this.getUserRoom(user.id);
        if (!room || !room.engine || room.settling) {
          safeAck(ack, { ok: false, error: 'Permainan belum aktif.' });
          return;
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          typeof payload.actionId !== 'string' ||
          !payload.actionId.trim() ||
          payload.actionId.length > 64
        ) {
          safeAck(ack, { ok: false, error: 'Payload tidak valid.' });
          return;
        }
        const actionKey = `${user.id}:${payload.actionId}`;
        if (room.processedActionIds.has(actionKey)) {
          safeAck(ack, { ok: true });
          return;
        }
        if (payload.version !== room.engine.version) {
          safeAck(ack, { ok: false, error: 'State sudah berubah, silakan coba lagi.' });
          return;
        }

        const res = applyCapsaPass(room.engine, user.id);
        if (!res.ok) {
          safeAck(ack, { ok: false, error: res.error });
          return;
        }

        room.processedActionIds.add(actionKey);
        void this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] capsa:pass error:', err);
        safeAck(ack, { ok: false, error: 'Gagal memproses pass.' });
      }
    });

    socket.on('capsa:show_cards', (payload, ack) => {
      try {
        const room = this.getUserRoom(user.id);
        if (!room || !room.engine || room.engine.phase !== 'PLAYING' || room.settling) {
          safeAck(ack, { ok: false, error: 'Show kartu hanya bisa dilakukan saat ronde berlangsung.' });
          return;
        }
        if (!payload || typeof payload !== 'object' || typeof payload.category !== 'string') {
          safeAck(ack, { ok: false, error: 'Kategori show kartu tidak valid.' });
          return;
        }

        const seat = room.engine.seats.find((s) => s.playerId === user.id);
        if (!seat) {
          safeAck(ack, { ok: false, error: 'Kamu tidak duduk di meja ini.' });
          return;
        }

        const showKey = `${room.engine.roundNumber}:${user.id}:${payload.category}`;
        if (room.shownThisRound.has(showKey)) {
          safeAck(ack, { ok: false, error: 'Kartu spesial ini sudah pernah ditampilkan di ronde ini.' });
          return;
        }

        const highlights = detectShowableHighlights(seat.hand);
        const match = highlights.find((h) => h.category === payload.category);
        if (!match) {
          safeAck(ack, { ok: false, error: 'Kamu tidak memiliki kombinasi kartu spesial tersebut.' });
          return;
        }

        room.shownThisRound.add(showKey);
        const eventData: CardsShownEventData = {
          seatIndex: seat.seatIndex,
          playerId: seat.playerId,
          displayName: seat.displayName,
          category: match.category,
          cards: match.cards,
          multiplier: 1,
          timestamp: Date.now(),
        };

        this.io.to(room.roomId).emit('room:event', {
          name: 'cards_shown',
          data: eventData,
        });
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] capsa:show_cards error:', err);
        safeAck(ack, { ok: false, error: 'Gagal menampilkan kartu.' });
      }
    });

    socket.on('capsa:pre_play_decision', (payload, ack) => {
      try {
        const room = this.getUserRoom(user.id);
        if (!room || !room.engine || room.engine.phase !== 'PRE_PLAY_SHOW' || room.settling) {
          safeAck(ack, { ok: false, error: 'Fase pilihan Show Kartu tidak sedang aktif.' });
          return;
        }
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Payload tidak valid.' });
          return;
        }

        const res = submitPrePlayShowDecision(
          room.engine,
          user.id,
          Boolean(payload.show),
          payload.category,
        );
        if (!res.ok) {
          safeAck(ack, { ok: false, error: res.error });
          return;
        }

        room.engine = res.state;
        if (res.shownRecord) {
          this.io.to(room.roomId).emit('room:event', {
            name: 'cards_shown',
            data: {
              ...res.shownRecord,
              timestamp: Date.now(),
            } satisfies CardsShownEventData,
          });
        }

        if (res.transitionedToPlaying) {
          this.clearPrePlayTimers(room);
          this.scheduleNextAction(room);
        }

        this.broadcastRoomState(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] capsa:pre_play_decision error:', err);
        safeAck(ack, { ok: false, error: 'Gagal memproses pilihan Show Kartu.' });
      }
    });

    socket.on('capsa:next_round', async (ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine) {
        safeAck(ack, { ok: false, error: 'Room tidak ditemukan.' });
        return;
      }
      if (!room.members.some((m) => m.playerId === user.id && (!m.isBot || m.autopilot))) {
        safeAck(ack, { ok: false, error: 'Hanya pemain di meja yang bisa melanjutkan ronde.' });
        return;
      }
      if (room.engine.phase !== 'ROUND_END') {
        safeAck(ack, { ok: false, error: 'Ronde belum selesai.' });
        return;
      }
      if (room.settling || room.transitioningRound || room.countdownSeconds !== null) {
        safeAck(ack, { ok: true });
        return;
      }
      room.transitioningRound = true;
      try {
        // Drop abandoned human-converted bots before promoting waiters and syncing chips.
        room.members = room.members.filter((m) => !(m.originallyHuman && m.isBot && !m.autopilot));
        await this.promoteWaitingPlayers(room);
        if (!this.rooms.has(room.roomId)) return;

        const survivingMembers: RoomMember[] = [];
        for (const member of room.members) {
          if (!member.originallyHuman) {
            if (member.chips > 0) survivingMembers.push(member);
            continue;
          }
          const fresh = await this.db.getUserById(member.playerId);
          if (fresh) {
            member.username = fresh.username;
            member.chips = fresh.chips;
            member.displayName = fresh.displayName;
            member.avatar = fresh.avatar;
          }
          if (member.chips <= 0) {
            this.removeMemberFromRoom(room, member.playerId);
            continue;
          }
          survivingMembers.push(member);
        }
        if (!this.rooms.has(room.roomId)) return;
        room.members = survivingMembers;

        if (room.members.length < 4) {
          if (room.mode === 'bot' || room.mode === 'public') {
            const existingBotDiff =
              room.members.find((m) => m.isBot && m.botDifficulty)?.botDifficulty ?? 'medium';
            this.fillRemainingSeatsWithBots(room, existingBotDiff);
          } else {
            room.engine = null;
            this.broadcastRoomState(room);
            this.io.to(room.roomId).emit('error:notice', {
              message:
                'Pemain yang bangkrut telah keluar dari meja. Undang pemain baru atau klik Isi Bot untuk lanjut.',
            });
            safeAck(ack, { ok: true });
            return;
          }
        }

        const prevRoundNo = room.engine.roundNumber;
        const prevWinnerId = room.engine.lastResult?.winnerId ?? null;
        const prevResult = room.engine.lastResult;
        const nextPlayers: CapsaPlayerInput[] = room.members.slice(0, 4).map((m) => ({
          playerId: m.playerId,
          username: m.username,
          displayName: m.displayName,
          avatar: m.avatar,
          isBot: m.isBot,
          botDifficulty: m.botDifficulty,
          chips: m.chips,
          isConnected: m.isConnected,
        }));
        const rebuilt = createCapsaState(nextPlayers, room.config);
        const mappedWinnerSeat = prevWinnerId
          ? rebuilt.seats.findIndex((s) => s.playerId === prevWinnerId)
          : -1;
        room.engine = {
          ...rebuilt,
          roundNumber: prevRoundNo,
          previousWinnerSeat: mappedWinnerSeat >= 0 ? mappedWinnerSeat : null,
          phase: 'ROUND_END',
          lastResult: prevResult,
        };

        this.beginRoomCountdown(room, () => {
          if (!room.engine) return;
          room.processedActionIds.clear();
          const nextState = startCapsaRound(room.engine);
          room.shownThisRound.clear();
          void this.afterEngineStep(room, nextState, false, nextState.lastResult ?? undefined);
        });
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] capsa:next_round error:', err);
        safeAck(ack, { ok: false, error: 'Gagal memulai ronde berikutnya.' });
      } finally {
        room.transitioningRound = false;
      }
    });

    socket.on('holdem:action', (payload, ack) => {
      try {
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Invalid action payload.' });
          return;
        }
        this.holdem.handleAction(user.id, payload, (res) => safeAck(ack, res));
      } catch (err) {
        console.error('[RoomManager] holdem:action error:', err);
        safeAck(ack, { ok: false, error: 'Failed to process action.' });
      }
    });

    socket.on('holdem:next_hand', (ack) => {
      void this.holdem
        .handleNextHand(user.id, (res) => safeAck(ack, res))
        .catch((err) => {
          console.error('[RoomManager] holdem:next_hand error:', err);
          safeAck(ack, { ok: false, error: 'Failed to deal next hand.' });
        });
    });

    socket.on('holdem:sit_out', (payload, ack) => {
      try {
        this.holdem.handleSitOut(user.id, Boolean(payload?.sitOut), (res) => safeAck(ack, res));
      } catch (err) {
        console.error('[RoomManager] holdem:sit_out error:', err);
        safeAck(ack, { ok: false, error: 'Failed to update sit-out status.' });
      }
    });

    socket.on('holdem:top_up', (payload, ack) => {
      void this.holdem
        .handleTopUp(user.id, Number(payload?.amount ?? 0), (res) => safeAck(ack, res))
        .catch((err) => {
          console.error('[RoomManager] holdem:top_up error:', err);
          safeAck(ack, { ok: false, error: 'Failed to top up stack.' });
        });
    });

    socket.on('holdem:use_timebank', (ack) => {
      try {
        this.holdem.handleUseTimeBank(user.id, (res) => safeAck(ack, res));
      } catch (err) {
        console.error('[RoomManager] holdem:use_timebank error:', err);
        safeAck(ack, { ok: false, error: 'Failed to activate time bank.' });
      }
    });

    socket.on('chat:send', (payload, ack) => {
      try {
        const capsaRoom = this.getUserRoom(user.id);
        const holdemRoom = capsaRoom ? null : this.holdem.getUserRoom(user.id);
        const roomId = capsaRoom?.roomId ?? holdemRoom?.roomId;
        if (!roomId) {
          safeAck(ack, { ok: false, error: 'Tidak berada di meja.' });
          return;
        }
        if (!payload || typeof payload !== 'object' || typeof payload.text !== 'string') {
          safeAck(ack, { ok: false, error: 'Pesan tidak valid.' });
          return;
        }
        const now = Date.now();
        if (now - (this.lastChatAt.get(user.id) ?? 0) < CHAT_COOLDOWN_MS) {
          safeAck(ack, { ok: false, error: 'Terlalu cepat mengirim pesan.' });
          return;
        }
        this.lastChatAt.set(user.id, now);
        const cleaned = sanitizeChat(payload.text);
        if (!cleaned) {
          safeAck(ack, { ok: false, error: 'Pesan kosong.' });
          return;
        }

        const senderName =
          (capsaRoom
            ? (
                capsaRoom.members.find((m) => m.playerId === user.id) ??
                capsaRoom.waitingQueue.find((m) => m.playerId === user.id)
              )?.displayName
            : this.holdem.getChatSenderName(roomId, user.id)) ?? user.displayName;
        const msg: ChatMessage = {
          id: crypto.randomUUID(),
          roomId,
          senderId: user.id,
          senderName,
          text: cleaned,
          isReaction: Boolean(payload.isReaction),
          timestamp: now,
        };
        this.io.to(roomId).emit('chat:message', msg);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] chat:send error:', err);
        safeAck(ack, { ok: false, error: 'Gagal mengirim pesan.' });
      }
    });

    socket.on('table:throw', (payload, ack) => {
      try {
        const capsaRoom = this.getUserRoom(user.id);
        const holdemRoom = capsaRoom ? null : this.holdem.getUserRoom(user.id);
        const roomId = capsaRoom?.roomId ?? holdemRoom?.roomId;
        if (!roomId) {
          safeAck(ack, { ok: false, error: 'Tidak berada di meja.' });
          return;
        }
        if (!payload || typeof payload !== 'object') {
          safeAck(ack, { ok: false, error: 'Payload tidak valid.' });
          return;
        }

        const item = payload.item;
        if (!VALID_THROW_ITEMS.has(item)) {
          safeAck(ack, { ok: false, error: 'Item lemparan tidak valid.' });
          return;
        }

        const targetId = typeof payload.targetId === 'string' ? payload.targetId.trim() : '';
        if (!targetId || targetId === user.id) {
          safeAck(ack, { ok: false, error: 'Pilih pemain lain untuk dilempar.' });
          return;
        }

        const targetExists = capsaRoom
          ? capsaRoom.members.some((m) => m.playerId === targetId) ||
            (capsaRoom.engine?.seats.some((s) => s.playerId === targetId) ?? false)
          : holdemRoom
            ? holdemRoom.members.some((m) => m.playerId === targetId) ||
              (holdemRoom.engine?.seats.some((s) => s.playerId === targetId) ?? false)
            : false;

        if (!targetExists) {
          safeAck(ack, { ok: false, error: 'Pemain target tidak berada di meja ini.' });
          return;
        }

        const now = Date.now();
        const last = this.lastThrowAt.get(user.id) ?? 0;
        if (now - last < THROW_COOLDOWN_MS) {
          safeAck(ack, { ok: false, error: 'Tunggu sebentar sebelum melempar lagi.' });
          return;
        }
        this.lastThrowAt.set(user.id, now);

        const senderName =
          (capsaRoom
            ? (
                capsaRoom.members.find((m) => m.playerId === user.id) ??
                capsaRoom.waitingQueue.find((m) => m.playerId === user.id)
              )?.displayName
            : this.holdem.getChatSenderName(roomId, user.id)) ?? user.displayName;

        const ev: TableThrowEvent = {
          id: crypto.randomUUID(),
          roomId,
          senderId: user.id,
          senderName,
          targetId,
          item,
          timestamp: now,
        };
        this.io.to(roomId).emit('table:thrown', ev);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] table:throw error:', err);
        safeAck(ack, { ok: false, error: 'Gagal melempar item.' });
      }
    });

    socket.on('room:leave', (ack) => {
      try {
        this.leaveCurrentRoom(socket, user.id);
        safeAck(ack, { ok: true });
      } catch (err) {
        console.error('[RoomManager] room:leave error:', err);
        safeAck(ack, { ok: false, error: 'Gagal keluar meja.' });
      }
    });

    socket.on('disconnect', () => {
      const set = this.userSockets.get(user.id);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) this.userSockets.delete(user.id);
      }

      const room = this.getUserRoom(user.id);
      if (!room) {
        this.holdem.handleDisconnect(socket, user.id);
        return;
      }

      const waitingMember = room.waitingQueue.find((m) => m.playerId === user.id);
      if (waitingMember) {
        // Ignore stale disconnect from an older socket if user already reconnected on a newer socket
        if (waitingMember.socketId && waitingMember.socketId !== socket.id) return;
        waitingMember.isConnected = false;
        waitingMember.socketId = null;
        if (waitingMember.disconnectTimer) clearTimeout(waitingMember.disconnectTimer);
        waitingMember.disconnectTimer = setTimeout(() => {
          if (waitingMember.isConnected) return;
          const stillInRoom = this.rooms.get(room.roomId);
          if (stillInRoom) this.removeMemberFromRoom(stillInRoom, user.id);
        }, 60_000);
        return;
      }

      const member = room.members.find((m) => m.playerId === user.id);
      if (!member) return;
      // Ignore stale disconnect if user already reconnected on a new socket
      if (member.socketId && member.socketId !== socket.id) return;

      member.isConnected = false;
      member.socketId = null;
      if (room.engine) {
        const seat = room.engine.seats.find((s) => s.playerId === user.id);
        if (seat) seat.isConnected = false;
      }
      this.broadcastRoomState(room);

      if (member.disconnectTimer) clearTimeout(member.disconnectTimer);
      // 60-second grace period before removing from waiting room or converting to recoverable autopilot
      member.disconnectTimer = setTimeout(() => {
        if (member.isConnected) return;
        const stillInRoom = this.rooms.get(room.roomId);
        if (!stillInRoom) return;

        if (!stillInRoom.engine || stillInRoom.engine.phase === 'WAITING') {
          this.removeMemberFromRoom(stillInRoom, user.id);
        } else {
          member.autopilot = true;
          member.isBot = true;
          member.botDifficulty = 'medium';
          const seat = stillInRoom.engine.seats.find((s) => s.playerId === user.id);
          if (seat) {
            seat.isBot = true;
            seat.botDifficulty = 'medium';
            seat.isConnected = false;
          }
          this.broadcastRoomState(stillInRoom);
          if (
            stillInRoom.engine.phase === 'PLAYING' &&
            seat &&
            stillInRoom.engine.currentTurnSeat === seat.seatIndex
          ) {
            this.scheduleNextAction(stillInRoom);
          }
          this.scheduleIdleCleanupIfAbandoned(stillInRoom);
        }
      }, 60_000);
    });
  }

  private fillRemainingSeatsWithBots(room: CapsaRoom, difficulty: BotDifficulty): void {
    const usedNames = new Set(room.members.map((m) => m.displayName));
    let idx = 0;
    const botStartingChips = Math.max(100_000, room.config.baseStake * 40);
    while (room.members.length < 4) {
      let profile = BOT_PROFILES[idx % BOT_PROFILES.length]!;
      for (let attempt = 0; attempt < BOT_PROFILES.length; attempt++) {
        const candidate = BOT_PROFILES[(idx + attempt) % BOT_PROFILES.length]!;
        if (!usedNames.has(candidate.name)) {
          profile = candidate;
          idx = idx + attempt + 1;
          break;
        }
      }
      usedNames.add(profile.name);
      room.members.push({
        playerId: `bot_${crypto.randomUUID().slice(0, 6)}`,
        displayName: profile.name,
        avatar: profile.avatar,
        originallyHuman: false,
        isBot: true,
        botDifficulty: difficulty,
        chips: botStartingChips,
        socketId: null,
        isConnected: true,
      });
    }
  }

  private beginRoomCountdown(room: CapsaRoom, onComplete: () => void): void {
    this.clearRoomTimers(room);
    room.countdownSeconds = 5;
    this.broadcastRoomState(room);
    this.io.to(room.roomId).emit('room:event', {
      name: 'countdown_tick',
      data: { seconds: 5 },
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
      this.io.to(room.roomId).emit('room:event', {
        name: 'countdown_tick',
        data: { seconds: next },
      });
    }, 1000);
  }

  private startRoomGame(room: CapsaRoom): void {
    room.processedActionIds.clear();
    const players: CapsaPlayerInput[] = room.members.slice(0, 4).map((m) => ({
      playerId: m.playerId,
      username: m.username,
      displayName: m.displayName,
      avatar: m.avatar,
      isBot: m.isBot,
      botDifficulty: m.botDifficulty,
      chips: m.chips,
      isConnected: m.isConnected,
    }));

    const base = createCapsaState(players, room.config);
    const started = startCapsaRound(base);
    room.shownThisRound.clear();
    void this.afterEngineStep(room, started, false, started.lastResult ?? undefined);
  }

  private async afterEngineStep(
    room: CapsaRoom,
    nextState: CapsaEngineState,
    tableReset?: boolean,
    roundResult?: CapsaEngineState['lastResult'] | undefined,
  ): Promise<void> {
    this.clearRoomTimers(room);
    room.engine = nextState;

    for (const seat of nextState.seats) {
      const member = room.members.find((m) => m.playerId === seat.playerId);
      if (member) member.chips = seat.chips;
    }

    if (tableReset) {
      this.io.to(room.roomId).emit('room:event', { name: 'table_reset', data: {} });
    }

    if (roundResult) {
      // Snapshot human-owned seats before any await so mid-settlement leaves cannot dodge DB writes.
      const humanMemberIds = new Set(
        room.members.filter((m) => m.originallyHuman).map((m) => m.playerId),
      );
      const isMultiplayer = humanMemberIds.size >= 2 && room.mode !== 'bot';
      const bankruptRecords: Array<{
        playerId: string;
        displayName: string;
        isBot: boolean;
        claimAmount: number;
      }> = [];

      room.settling = true;
      try {
        for (const s of roundResult.settlements) {
          const seat = nextState.seats[s.seatIndex];
          if (!seat) continue;
          const member = room.members.find((m) => m.playerId === seat.playerId);
          const isHumanOwned = humanMemberIds.has(seat.playerId);

          if (isHumanOwned) {
            let finalChips = s.newChips;
            let claimAmount = 0;
            try {
              const rec = await this.db.recordCapsaRound(seat.playerId, {
                isMultiplayer,
                won: s.seatIndex === roundResult.winnerSeat,
                isInstantWin: Boolean(roundResult.instantWinType),
                chipDelta: s.chipDelta,
              });
              if (rec) {
                finalChips = rec.user.chips;
                claimAmount = rec.user.bankruptcyClaimAmount ?? 0;
                seat.chips = rec.user.chips;
                if (member) member.chips = rec.user.chips;
                const sids = this.userSockets.get(seat.playerId);
                if (sids) {
                  for (const sid of sids) {
                    this.io.to(sid).emit('wallet:updated', {
                      chips: rec.user.chips,
                      bankruptcyClaimAmount: claimAmount,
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
              console.error('[RoomManager] recordCapsaRound error:', err);
            }

            if (s.seatIndex !== roundResult.winnerSeat && finalChips <= 0) {
              bankruptRecords.push({
                playerId: seat.playerId,
                displayName: seat.displayName,
                isBot: false,
                claimAmount,
              });
            }
          } else if (s.isBankrupt || (s.seatIndex !== roundResult.winnerSeat && s.newChips <= 0)) {
            bankruptRecords.push({
              playerId: seat.playerId,
              displayName: seat.displayName,
              isBot: true,
              claimAmount: 0,
            });
          }
        }
      } finally {
        room.settling = false;
      }

      if (!this.rooms.has(room.roomId)) return;
      this.broadcastRoomState(room);
      this.io.to(room.roomId).emit('room:event', {
        name: 'round_result',
        data: roundResult,
      });

      if (bankruptRecords.length > 0) {
        this.io.to(room.roomId).emit('room:event', {
          name: 'player_bankrupt',
          data: {
            players: bankruptRecords,
            claimAmount: BANKRUPTCY_CLAIM_AMOUNT,
          },
        });
        this.evictBankruptPlayers(room, bankruptRecords);
      }

      if (this.rooms.has(room.roomId)) {
        this.scheduleIdleCleanupIfAbandoned(room);
      }
      return;
    }

    if (nextState.phase === 'PRE_PLAY_SHOW') {
      this.schedulePrePlayShowPhase(room);
      this.broadcastRoomState(room);
      return;
    }

    this.scheduleNextAction(room);
    this.broadcastRoomState(room);
  }

  private schedulePrePlayShowPhase(room: CapsaRoom): void {
    this.clearPrePlayTimers(room);
    const engine = room.engine;
    if (!engine || engine.phase !== 'PRE_PLAY_SHOW') return;

    const timeoutMs = room.config.prePlayShowTimeoutMs;
    room.prePlayShowDeadline = Date.now() + timeoutMs;

    for (const seatIdx of engine.pendingShowSeats) {
      const seat = engine.seats[seatIdx];
      if (!seat || !seat.isBot) continue;

      const delay = 900 + crypto.randomInt(0, 1100);
      const timer = setTimeout(() => {
        if (!room.engine || room.engine.phase !== 'PRE_PLAY_SHOW') return;
        if (!room.engine.pendingShowSeats.includes(seatIdx)) return;

        const seatNow = room.engine.seats[seatIdx];
        if (!seatNow) return;
        const highlights = detectShowableHighlights(seatNow.hand);
        const top = highlights[0];

        let showChance = 0.35;
        if (top && top.category !== 'TWO_SPADE') {
          showChance = 0.8;
        }
        const shouldShow = Boolean(top) && crypto.randomInt(0, 100) < showChance * 100;

        const res = submitPrePlayShowDecision(
          room.engine,
          seatNow.playerId,
          shouldShow,
          top?.category,
        );
        if (!res.ok) return;

        room.engine = res.state;
        if (res.shownRecord) {
          this.io.to(room.roomId).emit('room:event', {
            name: 'cards_shown',
            data: {
              ...res.shownRecord,
              timestamp: Date.now(),
            } satisfies CardsShownEventData,
          });
        }

        if (res.transitionedToPlaying) {
          this.clearPrePlayTimers(room);
          this.scheduleNextAction(room);
        }
        this.broadcastRoomState(room);
      }, delay);

      room.botShowTimers.push(timer);
    }

    room.prePlayShowTimer = setTimeout(() => {
      if (!room.engine || room.engine.phase !== 'PRE_PLAY_SHOW') return;
      room.engine = finalizePrePlayShow(room.engine);
      this.clearPrePlayTimers(room);
      this.scheduleNextAction(room);
      this.broadcastRoomState(room);
    }, timeoutMs);
  }

  private clearPrePlayTimers(room: CapsaRoom): void {
    if (room.prePlayShowTimer) {
      clearTimeout(room.prePlayShowTimer);
      room.prePlayShowTimer = undefined;
    }
    for (const t of room.botShowTimers) clearTimeout(t);
    room.botShowTimers = [];
    room.prePlayShowDeadline = null;
  }

  private clearQuickMatchTimer(room: CapsaRoom): void {
    if (room.quickMatchTimer) {
      clearTimeout(room.quickMatchTimer);
      room.quickMatchTimer = undefined;
    }
  }

  private scheduleNextAction(room: CapsaRoom): void {
    this.clearRoomTimers(room);
    const engine = room.engine;
    if (!engine || engine.phase !== 'PLAYING') {
      room.turnDeadline = null;
      return;
    }

    const activeSeat = engine.seats[engine.currentTurnSeat];
    if (!activeSeat) return;

    if (activeSeat.isBot) {
      room.turnDeadline = null;
      const initialDealBuffer = engine.playHistory.length === 0 ? 1500 : 0;
      const delayMs = initialDealBuffer + 1150 + crypto.randomInt(0, 1250);
      room.botTimer = setTimeout(() => {
        if (!room.engine || room.engine.phase !== 'PLAYING') return;
        const seatNow = room.engine.seats[room.engine.currentTurnSeat];
        if (!seatNow || seatNow.playerId !== activeSeat.playerId) return;

        // Fairness: bot ONLY sees its filtered client state
        const botView = toCapsaClientState(room.engine, seatNow.playerId);
        const decision = decideCapsaBotMove(botView, seatNow.botDifficulty ?? 'medium');

        const res =
          decision.action === 'play'
            ? applyCapsaPlay(room.engine, seatNow.playerId, decision.cards)
            : applyCapsaPass(room.engine, seatNow.playerId);

        if (res.ok) {
          void this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
        }
      }, delayMs);
    } else {
      const timeoutMs = room.config.turnTimeoutMs;
      room.turnDeadline = Date.now() + timeoutMs;
      room.turnTimer = setTimeout(() => {
        if (!room.engine || room.engine.phase !== 'PLAYING') return;
        const seatNow = room.engine.seats[room.engine.currentTurnSeat];
        if (!seatNow || seatNow.playerId !== activeSeat.playerId) return;

        if (room.engine.tablePlay !== null) {
          const res = applyCapsaPass(room.engine, seatNow.playerId);
          if (res.ok) {
            void this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
          }
        } else {
          const legal = findLegalPlays(seatNow.hand, null, room.engine.mustInclude3D);
          if (legal[0]) {
            const res = applyCapsaPlay(room.engine, seatNow.playerId, legal[0].cards);
            if (res.ok) {
              void this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
            }
          }
        }
      }, timeoutMs);
    }
  }

  private broadcastRoomState(room: CapsaRoom): void {
    const baseState: CapsaEngineState =
      room.engine ??
      ({
        version: 0,
        roundNumber: 0,
        phase: 'WAITING',
        config: room.config,
        seats: room.members.map((m, idx) => ({
          seatIndex: idx,
          playerId: m.playerId,
          username: m.username,
          displayName: m.displayName,
          avatar: m.avatar,
          isBot: m.isBot,
          botDifficulty: m.botDifficulty,
          isConnected: m.isConnected,
          chips: m.chips,
          hand: [],
          hasPassed: false,
          hasPlayedAnyCard: false,
        })),
        currentTurnSeat: 0,
        tableOwnerSeat: null,
        tablePlay: null,
        mustInclude3D: false,
        previousWinnerSeat: null,
        pendingShowSeats: [],
        showOffs: [],
        roundMission: null,
        playHistory: [],
        actionLog: [],
        lastResult: null,
      } satisfies CapsaEngineState);

    const waitingPlayers: WaitingPlayerSummary[] = room.waitingQueue.map((w) => ({
      playerId: w.playerId,
      username: w.username,
      displayName: w.displayName,
      avatar: w.avatar,
      chips: w.chips,
    }));

    for (const member of room.members) {
      if (member.isBot || !member.socketId) continue;
      const clientState = toCapsaClientState(
        baseState,
        member.playerId,
        room.turnDeadline,
        room.prePlayShowDeadline,
      );
      this.io.to(member.socketId).emit('room:state', {
        roomId: room.roomId,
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
      const clientState = toCapsaClientState(
        baseState,
        waiter.playerId,
        room.turnDeadline,
        room.prePlayShowDeadline,
      );
      this.io.to(waiter.socketId).emit('room:state', {
        roomId: room.roomId,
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

  private async promoteWaitingPlayers(room: CapsaRoom): Promise<void> {
    if (room.waitingQueue.length === 0) return;
    const minChips = getMinChipsForStake(room.config.baseStake);
    const remainingQueue: RoomMember[] = [];

    for (const waiter of room.waitingQueue) {
      const fresh = await this.db.getUserById(waiter.playerId);
      if (fresh) {
        waiter.chips = fresh.chips;
        waiter.displayName = fresh.displayName;
        waiter.avatar = fresh.avatar;
        waiter.username = fresh.username;
      }

      if (waiter.chips < minChips) {
        if (waiter.socketId) {
          this.io.to(waiter.socketId).emit('error:notice', {
            message: `Not enough chips to take a seat (minimum ${minChips.toLocaleString()} chips).`,
          });
        }
        remainingQueue.push(waiter);
        continue;
      }

      if (room.members.length < 4) {
        room.members.push(waiter);
        continue;
      }

      const botIdx = room.members.findIndex((m) => m.isBot && !m.autopilot);
      if (botIdx >= 0) {
        room.members[botIdx] = waiter;
        if (room.engine && room.engine.seats[botIdx]) {
          const prevSeat = room.engine.seats[botIdx]!;
          room.engine.seats[botIdx] = {
            ...prevSeat,
            playerId: waiter.playerId,
            username: waiter.username,
            displayName: waiter.displayName,
            avatar: waiter.avatar,
            isBot: false,
            botDifficulty: undefined,
            isConnected: waiter.isConnected,
            chips: waiter.chips,
          };
        }
      } else {
        remainingQueue.push(waiter);
      }
    }

    room.waitingQueue = remainingQueue;
  }

  private leaveCurrentRoom(socket: TypedSocket, userId: string): void {
    const roomId = this.userRoomMap.get(userId);
    if (!roomId) return;
    if (this.holdem.hasRoom(roomId)) {
      this.holdem.leaveRoom(socket, userId);
      return;
    }
    socket.leave(roomId);
    const sids = this.userSockets.get(userId);
    if (sids) {
      for (const sid of sids) {
        this.io.sockets.sockets.get(sid)?.leave(roomId);
      }
    }
    const room = this.rooms.get(roomId);
    if (!room) {
      this.userRoomMap.delete(userId);
      return;
    }
    this.removeMemberFromRoom(room, userId);
  }

  private evictBankruptPlayers(
    room: CapsaRoom,
    bankruptRecords: Array<{
      playerId: string;
      displayName: string;
      isBot: boolean;
      claimAmount: number;
    }>,
  ): void {
    const bankruptIds = new Set(bankruptRecords.map((b) => b.playerId));

    for (const b of bankruptRecords) {
      const member = room.members.find((m) => m.playerId === b.playerId);
      if (member?.disconnectTimer) {
        clearTimeout(member.disconnectTimer);
        member.disconnectTimer = undefined;
      }

      if (!b.isBot) {
        if (this.userRoomMap.get(b.playerId) === room.roomId) {
          this.userRoomMap.delete(b.playerId);
        }
        const socketIds = new Set<string>();
        if (member?.socketId) socketIds.add(member.socketId);
        const userSids = this.userSockets.get(b.playerId);
        if (userSids) {
          for (const sid of userSids) socketIds.add(sid);
        }
        for (const sid of socketIds) {
          const sock = this.io.sockets.sockets.get(sid);
          if (sock) sock.leave(room.roomId);
        }
      }
    }

    room.members = room.members.filter((m) => !bankruptIds.has(m.playerId));

    const remainingHumans = room.members.filter((m) => !m.isBot || m.autopilot);
    if (remainingHumans.length === 0 && room.waitingQueue.length === 0) {
      this.clearRoomTimers(room);
      if (room.inviteCode) this.inviteIndex.delete(room.inviteCode);
      this.rooms.delete(room.roomId);
      return;
    }

    if (bankruptIds.has(room.hostId)) {
      const nextHostId = remainingHumans[0]?.playerId ?? room.waitingQueue[0]?.playerId;
      if (nextHostId) room.hostId = nextHostId;
    }

    for (const b of bankruptRecords) {
      this.io.to(room.roomId).emit('room:event', {
        name: 'player_left',
        data: { playerId: b.playerId, reason: 'bankrupt' },
      });
    }
  }

  private removeMemberFromRoom(room: CapsaRoom, userId: string): void {
    this.userRoomMap.delete(userId);

    const waitingIdx = room.waitingQueue.findIndex((w) => w.playerId === userId);
    if (waitingIdx >= 0) {
      const removed = room.waitingQueue[waitingIdx];
      if (removed?.disconnectTimer) clearTimeout(removed.disconnectTimer);
      room.waitingQueue.splice(waitingIdx, 1);

      const seatedHumans = room.members.filter((m) => !m.isBot || m.autopilot);
      if (seatedHumans.length === 0 && room.waitingQueue.length === 0) {
        this.clearRoomTimers(room);
        if (room.inviteCode) this.inviteIndex.delete(room.inviteCode);
        this.rooms.delete(room.roomId);
        return;
      }
      this.broadcastRoomState(room);
      return;
    }

    const member = room.members.find((m) => m.playerId === userId);
    if (member?.disconnectTimer) clearTimeout(member.disconnectTimer);

    const remainingSeatedHumans = room.members.filter(
      (m) => (!m.isBot || m.autopilot) && m.playerId !== userId,
    );

    if (remainingSeatedHumans.length === 0 && room.waitingQueue.length === 0) {
      // Settle abandonment penalty if leaving an active Capsa round against bots.
      if (
        member?.originallyHuman &&
        room.engine &&
        (room.engine.phase === 'PLAYING' || room.engine.phase === 'PRE_PLAY_SHOW')
      ) {
        const seat = room.engine.seats.find((s) => s.playerId === userId);
        if (seat && seat.hand.length > 0) {
          const remaining = seat.hand.length;
          const cardMult = remaining === 13 ? 3 : remaining >= 10 ? 2 : 1;
          const showedOff = room.engine.showOffs.some((so) => so.seatIndex === seat.seatIndex);
          const showMult = showedOff ? 2 : 1;
          const forfeit = Math.min(
            Math.max(0, seat.chips),
            remaining * room.config.baseStake * cardMult * showMult,
          );
          if (forfeit > 0) {
            void this.db
              .recordCapsaRound(userId, {
                isMultiplayer: false,
                won: false,
                chipDelta: -forfeit,
              })
              .then((rec) => {
                if (rec) {
                  this.notifyWalletUpdated(
                    userId,
                    rec.user.chips,
                    `Keluar saat ronde aktif: penalti -${forfeit.toLocaleString()} chip.`,
                  );
                }
              })
              .catch((err) => console.error('[RoomManager] capsa abandon forfeit error:', err));
          }
        }
      }
      this.clearRoomTimers(room);
      if (room.inviteCode) this.inviteIndex.delete(room.inviteCode);
      this.rooms.delete(room.roomId);
      return;
    }

    const nextHostId = remainingSeatedHumans[0]?.playerId ?? room.waitingQueue[0]?.playerId;

    if (!room.engine || room.engine.phase === 'WAITING' || room.engine.phase === 'ROUND_END') {
      room.members = room.members.filter((m) => m.playerId !== userId);
      if (room.waitingQueue.length > 0 && room.members.length < 4) {
        const promoted = room.waitingQueue.shift()!;
        room.members.push(promoted);
      }
      if (room.hostId === userId && nextHostId) {
        room.hostId = nextHostId;
      }
      this.broadcastRoomState(room);
    } else if (member) {
      member.autopilot = false;
      member.isBot = true;
      member.botDifficulty = 'medium';
      member.socketId = null;
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) {
        seat.isBot = true;
        seat.botDifficulty = 'medium';
        seat.displayName = `${seat.displayName} [BOT]`;
      }
      if (room.hostId === userId && nextHostId) {
        room.hostId = nextHostId;
      }

      if (room.engine.phase === 'PRE_PLAY_SHOW') {
        const skipRes = submitPrePlayShowDecision(room.engine, userId, false);
        if (skipRes.ok) {
          room.engine = skipRes.state;
          if (skipRes.transitionedToPlaying) {
            this.clearPrePlayTimers(room);
            this.scheduleNextAction(room);
          }
        }
      } else if (seat && room.engine.currentTurnSeat === seat.seatIndex) {
        this.scheduleNextAction(room);
      }
      this.broadcastRoomState(room);
    }

    this.io.to(room.roomId).emit('room:event', {
      name: 'player_left',
      data: { playerId: userId },
    });
  }

  private restoreMemberConnection(room: CapsaRoom, member: RoomMember, socket: TypedSocket): void {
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
          if (room.engine.phase === 'PLAYING' && room.engine.currentTurnSeat === seat.seatIndex) {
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
    this.io.to(room.roomId).emit('room:event', {
      name: 'player_reconnected',
      data: {
        playerId: member.playerId,
        displayName: member.displayName,
        wasAutopilot,
      },
    });
  }

  private scheduleIdleCleanupIfAbandoned(room: CapsaRoom): void {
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
      const liveRoom = this.rooms.get(room.roomId);
      if (!liveRoom) return;
      const stillAnyHuman =
        liveRoom.members.some((m) => (!m.isBot || m.autopilot) && m.isConnected) ||
        liveRoom.waitingQueue.some((w) => w.isConnected);
      if (stillAnyHuman) return;

      for (const m of liveRoom.members) {
        if (m.disconnectTimer) clearTimeout(m.disconnectTimer);
        if (this.userRoomMap.get(m.playerId) === liveRoom.roomId) {
          this.userRoomMap.delete(m.playerId);
        }
      }
      for (const w of liveRoom.waitingQueue) {
        if (w.disconnectTimer) clearTimeout(w.disconnectTimer);
        if (this.userRoomMap.get(w.playerId) === liveRoom.roomId) {
          this.userRoomMap.delete(w.playerId);
        }
      }
      this.clearRoomTimers(liveRoom);
      if (liveRoom.inviteCode) this.inviteIndex.delete(liveRoom.inviteCode);
      this.rooms.delete(liveRoom.roomId);
    }, 3 * 60_000);
  }

  private clearRoomTimers(room: CapsaRoom): void {
    this.clearPrePlayTimers(room);
    this.clearQuickMatchTimer(room);
    if (room.idleCleanupTimer) {
      clearTimeout(room.idleCleanupTimer);
      room.idleCleanupTimer = undefined;
    }
    if (room.countdownTimer) {
      clearInterval(room.countdownTimer);
      room.countdownTimer = undefined;
    }
    room.countdownSeconds = null;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = undefined;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = undefined;
    }
  }

  private getUserRoom(userId: string): CapsaRoom | null {
    const roomId = this.userRoomMap.get(userId);
    return roomId ? this.rooms.get(roomId) ?? null : null;
  }

  private generateInviteCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    return this.inviteIndex.has(code) ? this.generateInviteCode() : code;
  }
}

function sanitizeChat(text: string): string {
  let clean = text.trim().slice(0, 140);
  if (!clean) return '';
  for (const word of BLOCKED_WORDS) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    clean = clean.replace(regex, '***');
  }
  return clean;
}
