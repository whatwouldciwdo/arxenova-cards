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
  RoomMode,
  RoomSummary,
  ServerToClientEvents,
  startCapsaRound,
  submitPrePlayShowDecision,
  toCapsaClientState,
} from '@arxenova/engine';
import { Database, StoredUser } from '../store/database.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const BOT_PROFILES = [
  { name: 'Raka [BOT]', avatar: 'RK' },
  { name: 'Sinta [BOT]', avatar: 'SN' },
  { name: 'Bima [BOT]', avatar: 'BM' },
  { name: 'Nadia [BOT]', avatar: 'ND' },
  { name: 'Tegar [BOT]', avatar: 'TG' },
];

const BLOCKED_WORDS = ['anjing', 'bangsat', 'kontol', 'memek', 'tolol', 'goblok', 'fuck', 'shit'];

interface RoomMember {
  playerId: string;
  displayName: string;
  avatar: string;
  isBot: boolean;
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
  engine: CapsaEngineState | null;
  processedActionIds: Set<string>;
  shownThisRound: Set<string>;
  countdownSeconds: number | null;
  countdownTimer?: ReturnType<typeof setInterval>;
  prePlayShowDeadline: number | null;
  prePlayShowTimer?: ReturnType<typeof setTimeout>;
  botShowTimers: ReturnType<typeof setTimeout>[];
  botTimer?: ReturnType<typeof setTimeout>;
  turnTimer?: ReturnType<typeof setTimeout>;
  turnDeadline: number | null;
}

export class RoomManager {
  private rooms = new Map<string, CapsaRoom>();
  private inviteIndex = new Map<string, string>(); // inviteCode -> roomId
  private userRoomMap = new Map<string, string>(); // userId -> roomId

  constructor(
    private readonly io: TypedIO,
    private readonly db: Database,
  ) {}

  listPublicRooms(): RoomSummary[] {
    const result: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.mode !== 'public') continue;
      result.push(this.toSummary(room));
    }
    return result;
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
    // Reconnect check: if user already belongs to an active room, restore them!
    const existingRoomId = this.userRoomMap.get(user.id);
    if (existingRoomId) {
      const room = this.rooms.get(existingRoomId);
      if (room) {
        const member = room.members.find((m) => m.playerId === user.id);
        if (member) {
          if (member.disconnectTimer) {
            clearTimeout(member.disconnectTimer);
            member.disconnectTimer = undefined;
          }
          member.socketId = socket.id;
          member.isConnected = true;
          if (room.engine) {
            const seat = room.engine.seats.find((s) => s.playerId === user.id);
            if (seat) seat.isConnected = true;
          }
          socket.join(room.roomId);
          this.broadcastRoomState(room);
          this.io.to(room.roomId).emit('room:event', {
            name: 'player_reconnected',
            data: { playerId: user.id, displayName: user.displayName },
          });
        }
      }
    }

    socket.on('room:create', (payload, ack) => {
      if (payload.gameType !== 'capsa') {
        ack({ ok: false, error: 'Texas Hold\'em sedang dalam tahap pengembangan berikutnya. Pilih Capsa Banting.' });
        return;
      }
      this.leaveCurrentRoom(socket, user.id);

      const freshUser = this.db.getUserById(user.id) ?? user;
      const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
      const inviteCode = payload.mode === 'private' ? this.generateInviteCode() : undefined;

      const config: CapsaConfig = {
        ...DEFAULT_CAPSA_CONFIG,
        ...payload.config,
      };

      const room: CapsaRoom = {
        roomId,
        inviteCode,
        mode: payload.mode,
        name:
          payload.name?.trim().slice(0, 32) ||
          (payload.mode === 'bot'
            ? 'Meja Latihan vs Bot'
            : payload.mode === 'private'
              ? `Room Privat ${freshUser.displayName}`
              : `Meja Publik ${freshUser.displayName}`),
        hostId: freshUser.id,
        config,
        members: [
          {
            playerId: freshUser.id,
            displayName: freshUser.displayName,
            avatar: freshUser.avatar,
            isBot: false,
            chips: freshUser.chips,
            socketId: socket.id,
            isConnected: true,
          },
        ],
        engine: null,
        processedActionIds: new Set(),
        shownThisRound: new Set(),
        countdownSeconds: null,
        prePlayShowDeadline: null,
        botShowTimers: [],
        turnDeadline: null,
      };

      this.rooms.set(roomId, room);
      if (inviteCode) this.inviteIndex.set(inviteCode, roomId);
      this.userRoomMap.set(freshUser.id, roomId);
      socket.join(roomId);

      // If vs Bot mode, auto-fill 3 bots and run 5-4-3-2-1 countdown before dealing
      if (payload.mode === 'bot') {
        const diff = payload.botDifficulty ?? 'medium';
        this.fillRemainingSeatsWithBots(room, diff);
        this.beginRoomCountdown(room, () => this.startRoomGame(room));
      } else {
        this.broadcastRoomState(room);
      }

      ack({ ok: true, roomId, inviteCode });
    });

    socket.on('room:join', (payload, ack) => {
      const targetId =
        payload.roomId ??
        (payload.inviteCode ? this.inviteIndex.get(payload.inviteCode.trim().toUpperCase()) : undefined);

      if (!targetId) {
        ack({ ok: false, error: 'Kode room tidak ditemukan.' });
        return;
      }

      const room = this.rooms.get(targetId);
      if (!room) {
        ack({ ok: false, error: 'Room sudah ditutup.' });
        return;
      }

      // Already in this room?
      const existing = room.members.find((m) => m.playerId === user.id);
      if (existing) {
        existing.socketId = socket.id;
        existing.isConnected = true;
        socket.join(room.roomId);
        this.broadcastRoomState(room);
        ack({ ok: true, roomId: room.roomId });
        return;
      }

      if (room.members.length >= 4) {
        ack({ ok: false, error: 'Meja sudah penuh (4/4 pemain).' });
        return;
      }

      if (room.engine && room.engine.phase === 'PLAYING') {
        ack({ ok: false, error: 'Permainan di meja ini sedang berlangsung.' });
        return;
      }

      this.leaveCurrentRoom(socket, user.id);

      const freshUser = this.db.getUserById(user.id) ?? user;
      room.members.push({
        playerId: freshUser.id,
        displayName: freshUser.displayName,
        avatar: freshUser.avatar,
        isBot: false,
        chips: freshUser.chips,
        socketId: socket.id,
        isConnected: true,
      });

      this.userRoomMap.set(freshUser.id, room.roomId);
      socket.join(room.roomId);

      this.io.to(room.roomId).emit('room:event', {
        name: 'player_joined',
        data: { playerId: freshUser.id, displayName: freshUser.displayName },
      });

      // Auto-start with 5-4-3-2-1 countdown if 4 players reached in public room
      if (room.mode === 'public' && room.members.length === 4) {
        this.beginRoomCountdown(room, () => this.startRoomGame(room));
      } else {
        this.broadcastRoomState(room);
      }

      ack({ ok: true, roomId: room.roomId });
    });

    socket.on('room:quick_match', (payload, ack) => {
      if (payload.gameType !== 'capsa') {
        ack({ ok: false, error: 'Quick Match saat ini tersedia untuk Capsa Banting.' });
        return;
      }

      // Find an open waiting public room
      const openRoom = [...this.rooms.values()].find(
        (r) =>
          r.mode === 'public' &&
          (!r.engine || r.engine.phase === 'WAITING') &&
          r.members.length < 4 &&
          !r.members.some((m) => m.playerId === user.id),
      );

      if (openRoom) {
        this.leaveCurrentRoom(socket, user.id);
        const freshUser = this.db.getUserById(user.id) ?? user;
        openRoom.members.push({
          playerId: freshUser.id,
          displayName: freshUser.displayName,
          avatar: freshUser.avatar,
          isBot: false,
          chips: freshUser.chips,
          socketId: socket.id,
          isConnected: true,
        });
        this.userRoomMap.set(freshUser.id, openRoom.roomId);
        socket.join(openRoom.roomId);

        if (openRoom.members.length === 4) {
          this.beginRoomCountdown(openRoom, () => this.startRoomGame(openRoom));
        } else {
          this.broadcastRoomState(openRoom);
        }
        ack({ ok: true, roomId: openRoom.roomId });
        return;
      }

      // Otherwise create a new public room
      this.leaveCurrentRoom(socket, user.id);
      const freshUser = this.db.getUserById(user.id) ?? user;
      const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
      const room: CapsaRoom = {
        roomId,
        mode: 'public',
        name: `Meja Cepat #${crypto.randomInt(100, 999)}`,
        hostId: freshUser.id,
        config: {
          ...DEFAULT_CAPSA_CONFIG,
          baseStake: payload.baseStake ?? DEFAULT_CAPSA_CONFIG.baseStake,
        },
        members: [
          {
            playerId: freshUser.id,
            displayName: freshUser.displayName,
            avatar: freshUser.avatar,
            isBot: false,
            chips: freshUser.chips,
            socketId: socket.id,
            isConnected: true,
          },
        ],
        engine: null,
        processedActionIds: new Set(),
        shownThisRound: new Set(),
        countdownSeconds: null,
        prePlayShowDeadline: null,
        botShowTimers: [],
        turnDeadline: null,
      };
      this.rooms.set(roomId, room);
      this.userRoomMap.set(freshUser.id, roomId);
      socket.join(roomId);
      this.broadcastRoomState(room);
      ack({ ok: true, roomId });
    });

    socket.on('room:fill_bots', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room) {
        ack?.({ ok: false, error: 'Kamu tidak berada di dalam room.' });
        return;
      }
      if (room.hostId !== user.id) {
        ack?.({ ok: false, error: 'Hanya host yang bisa mengisi kursi dengan bot.' });
        return;
      }
      this.fillRemainingSeatsWithBots(room, payload.botDifficulty ?? 'medium');
      this.broadcastRoomState(room);
      ack?.({ ok: true });
    });

    socket.on('room:start', (ack) => {
      const room = this.getUserRoom(user.id);
      if (!room) {
        ack?.({ ok: false, error: 'Kamu tidak berada di dalam room.' });
        return;
      }
      if (room.hostId !== user.id) {
        ack?.({ ok: false, error: 'Hanya host yang bisa memulai permainan.' });
        return;
      }
      if (room.countdownSeconds !== null) {
        ack?.({ ok: true });
        return;
      }
      if (room.members.length < 4) {
        this.fillRemainingSeatsWithBots(room, 'medium');
      }
      this.beginRoomCountdown(room, () => this.startRoomGame(room));
      ack?.({ ok: true });
    });

    socket.on('capsa:play', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine) {
        ack?.({ ok: false, error: 'Permainan belum aktif.' });
        return;
      }
      if (room.processedActionIds.has(payload.actionId)) {
        ack?.({ ok: true });
        return;
      }
      if (payload.version !== room.engine.version) {
        ack?.({ ok: false, error: 'State sudah berubah, silakan coba lagi.' });
        return;
      }

      const res = applyCapsaPlay(room.engine, user.id, payload.cards as CardId[]);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }

      room.processedActionIds.add(payload.actionId);
      this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
      ack?.({ ok: true });
    });

    socket.on('capsa:pass', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine) {
        ack?.({ ok: false, error: 'Permainan belum aktif.' });
        return;
      }
      if (room.processedActionIds.has(payload.actionId)) {
        ack?.({ ok: true });
        return;
      }
      if (payload.version !== room.engine.version) {
        ack?.({ ok: false, error: 'State sudah berubah, silakan coba lagi.' });
        return;
      }

      const res = applyCapsaPass(room.engine, user.id);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }

      room.processedActionIds.add(payload.actionId);
      this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
      ack?.({ ok: true });
    });

    socket.on('capsa:show_cards', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine || room.engine.phase !== 'PLAYING') {
        ack?.({ ok: false, error: 'Show kartu hanya bisa dilakukan saat ronde berlangsung.' });
        return;
      }

      const seat = room.engine.seats.find((s) => s.playerId === user.id);
      if (!seat) {
        ack?.({ ok: false, error: 'Kamu tidak duduk di meja ini.' });
        return;
      }

      const showKey = `${room.engine.roundNumber}:${user.id}:${payload.category}`;
      if (room.shownThisRound.has(showKey)) {
        ack?.({ ok: false, error: 'Kartu spesial ini sudah pernah ditampilkan di ronde ini.' });
        return;
      }

      const highlights = detectShowableHighlights(seat.hand);
      const match = highlights.find((h) => h.category === payload.category);
      if (!match) {
        ack?.({ ok: false, error: 'Kamu tidak memiliki kombinasi kartu spesial tersebut.' });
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
      ack?.({ ok: true });
    });

    socket.on('capsa:pre_play_decision', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine || room.engine.phase !== 'PRE_PLAY_SHOW') {
        ack?.({ ok: false, error: 'Fase pilihan Show Kartu tidak sedang aktif.' });
        return;
      }

      const res = submitPrePlayShowDecision(
        room.engine,
        user.id,
        Boolean(payload.show),
        payload.category,
      );
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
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
      ack?.({ ok: true });
    });

    socket.on('capsa:next_round', (ack) => {
      const room = this.getUserRoom(user.id);
      if (!room || !room.engine) {
        ack?.({ ok: false, error: 'Room tidak ditemukan.' });
        return;
      }
      if (room.engine.phase !== 'ROUND_END') {
        ack?.({ ok: false, error: 'Ronde belum selesai.' });
        return;
      }
      if (room.countdownSeconds !== null) {
        ack?.({ ok: true });
        return;
      }

      // Sync latest user chips before dealing next round
      const syncedSeats = room.engine.seats.map((seat) => {
        if (seat.isBot) return seat;
        const fresh = this.db.getUserById(seat.playerId);
        return fresh ? { ...seat, chips: fresh.chips } : seat;
      });
      room.engine = { ...room.engine, seats: syncedSeats };

      this.beginRoomCountdown(room, () => {
        if (!room.engine) return;
        const nextState = startCapsaRound(room.engine);
        room.shownThisRound.clear();
        this.afterEngineStep(room, nextState, false, nextState.lastResult ?? undefined);
      });
      ack?.({ ok: true });
    });

    socket.on('chat:send', (payload, ack) => {
      const room = this.getUserRoom(user.id);
      if (!room) {
        ack?.({ ok: false, error: 'Tidak berada di meja.' });
        return;
      }
      const cleaned = sanitizeChat(payload.text);
      if (!cleaned) {
        ack?.({ ok: false, error: 'Pesan kosong.' });
        return;
      }

      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        roomId: room.roomId,
        senderId: user.id,
        senderName: user.displayName,
        text: cleaned,
        isReaction: Boolean(payload.isReaction),
        timestamp: Date.now(),
      };
      this.io.to(room.roomId).emit('chat:message', msg);
      ack?.({ ok: true });
    });

    socket.on('room:leave', (ack) => {
      this.leaveCurrentRoom(socket, user.id);
      ack?.({ ok: true });
    });

    socket.on('disconnect', () => {
      const room = this.getUserRoom(user.id);
      if (!room) return;
      const member = room.members.find((m) => m.playerId === user.id);
      if (!member) return;

      member.isConnected = false;
      member.socketId = null;
      if (room.engine) {
        const seat = room.engine.seats.find((s) => s.playerId === user.id);
        if (seat) seat.isConnected = false;
      }
      this.broadcastRoomState(room);

      // 60-second grace period before removing from waiting room or converting to autopilot
      member.disconnectTimer = setTimeout(() => {
        if (member.isConnected) return;
        const stillInRoom = this.rooms.get(room.roomId);
        if (!stillInRoom) return;

        if (!stillInRoom.engine || stillInRoom.engine.phase === 'WAITING') {
          this.removeMemberFromRoom(stillInRoom, user.id);
        } else {
          // Convert seat to temporary bot autopilot so the table never stalls
          member.isBot = true;
          member.botDifficulty = 'medium';
          const seat = stillInRoom.engine.seats.find((s) => s.playerId === user.id);
          if (seat) {
            seat.isBot = true;
            seat.botDifficulty = 'medium';
          }
          this.scheduleNextAction(stillInRoom);
        }
      }, 60_000);
    });
  }

  private fillRemainingSeatsWithBots(room: CapsaRoom, difficulty: BotDifficulty): void {
    let idx = 0;
    const botStartingChips = Math.max(100_000, room.config.baseStake * 40);
    while (room.members.length < 4) {
      const profile = BOT_PROFILES[idx % BOT_PROFILES.length]!;
      idx++;
      room.members.push({
        playerId: `bot_${crypto.randomUUID().slice(0, 6)}`,
        displayName: profile.name,
        avatar: profile.avatar,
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
    const players: CapsaPlayerInput[] = room.members.slice(0, 4).map((m) => ({
      playerId: m.playerId,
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
    this.afterEngineStep(room, started, false, started.lastResult ?? undefined);
  }

  private afterEngineStep(
    room: CapsaRoom,
    nextState: CapsaEngineState,
    tableReset?: boolean,
    roundResult?: CapsaEngineState['lastResult'] | undefined,
  ): void {
    this.clearRoomTimers(room);
    room.engine = nextState;

    // Sync member chip counts
    for (const seat of nextState.seats) {
      const member = room.members.find((m) => m.playerId === seat.playerId);
      if (member) member.chips = seat.chips;
    }

    if (tableReset) {
      this.io.to(room.roomId).emit('room:event', { name: 'table_reset', data: {} });
    }

    if (roundResult) {
      const humanCount = room.members.filter((m) => !m.isBot).length;
      const isMultiplayer = room.mode !== 'bot' && humanCount >= 2;

      for (const s of roundResult.settlements) {
        const seat = nextState.seats[s.seatIndex];
        if (!seat || seat.isBot) continue;
        const updated = this.db.recordCapsaRound(seat.playerId, {
          isMultiplayer,
          won: s.seatIndex === roundResult.winnerSeat,
          chipDelta: s.chipDelta,
          newChips: s.newChips,
        });
        const member = room.members.find((m) => m.playerId === seat.playerId);
        if (updated && member?.socketId) {
          this.io.to(member.socketId).emit('wallet:updated', { chips: updated.chips });
        }
      }

      this.broadcastRoomState(room);
      this.io.to(room.roomId).emit('room:event', {
        name: 'round_result',
        data: roundResult,
      });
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

    // Schedule bot Show Off decisions naturally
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

        // Bots strongly show off for rare monsters (Joker, Royal/Straight Flush, 4oK),
        // and moderately show off for 2♠ to create fun high-stakes rounds.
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

    // Hard deadline so undecided humans automatically skip and the match begins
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
      const delayMs = 800 + crypto.randomInt(0, 1400);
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
          this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
        }
      }, delayMs);
    } else {
      const timeoutMs = room.config.turnTimeoutMs;
      room.turnDeadline = Date.now() + timeoutMs;
      room.turnTimer = setTimeout(() => {
        if (!room.engine || room.engine.phase !== 'PLAYING') return;
        const seatNow = room.engine.seats[room.engine.currentTurnSeat];
        if (!seatNow || seatNow.playerId !== activeSeat.playerId) return;

        // Auto-pass if possible; otherwise auto-play lowest legal combo
        if (room.engine.tablePlay !== null) {
          const res = applyCapsaPass(room.engine, seatNow.playerId);
          if (res.ok) {
            this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
          }
        } else {
          const legal = findLegalPlays(seatNow.hand, null, room.engine.mustInclude3D);
          if (legal[0]) {
            const res = applyCapsaPlay(room.engine, seatNow.playerId, legal[0].cards);
            if (res.ok) {
              this.afterEngineStep(room, res.state, res.tableReset, res.roundResult);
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
        playHistory: [],
        actionLog: [],
        lastResult: null,
      } satisfies CapsaEngineState);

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
        state: clientState,
      });
    }
  }

  private leaveCurrentRoom(socket: TypedSocket, userId: string): void {
    const roomId = this.userRoomMap.get(userId);
    if (!roomId) return;
    socket.leave(roomId);
    const room = this.rooms.get(roomId);
    if (!room) {
      this.userRoomMap.delete(userId);
      return;
    }
    this.removeMemberFromRoom(room, userId);
  }

  private removeMemberFromRoom(room: CapsaRoom, userId: string): void {
    this.userRoomMap.delete(userId);
    const member = room.members.find((m) => m.playerId === userId);
    if (member?.disconnectTimer) clearTimeout(member.disconnectTimer);

    const remainingHumans = room.members.filter((m) => !m.isBot && m.playerId !== userId);

    // Destroy room if no humans remain
    if (remainingHumans.length === 0) {
      this.clearRoomTimers(room);
      if (room.inviteCode) this.inviteIndex.delete(room.inviteCode);
      this.rooms.delete(room.roomId);
      return;
    }

    if (!room.engine || room.engine.phase === 'WAITING') {
      room.members = room.members.filter((m) => m.playerId !== userId);
      if (room.hostId === userId) {
        room.hostId = remainingHumans[0]!.playerId;
      }
      this.broadcastRoomState(room);
    } else if (member) {
      // Mid-game leave: turn seat into bot so remaining humans can finish
      member.isBot = true;
      member.botDifficulty = 'medium';
      member.socketId = null;
      const seat = room.engine.seats.find((s) => s.playerId === userId);
      if (seat) {
        seat.isBot = true;
        seat.botDifficulty = 'medium';
        seat.displayName = `${seat.displayName} [BOT]`;
      }
      if (room.hostId === userId) {
        room.hostId = remainingHumans[0]!.playerId;
      }
      this.scheduleNextAction(room);
      this.broadcastRoomState(room);
    }

    this.io.to(room.roomId).emit('room:event', {
      name: 'player_left',
      data: { playerId: userId },
    });
  }

  private clearRoomTimers(room: CapsaRoom): void {
    this.clearPrePlayTimers(room);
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
