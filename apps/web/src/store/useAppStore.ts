import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import { findLegalPlays } from '@arxenova/engine';
import type {
  BotDifficulty,
  CapsaClientState,
  CapsaConfig,
  CardId,
  CardsShownEventData,
  ChatMessage,
  ClientToServerEvents,
  FriendEntry,
  HoldemActionType,
  HoldemClientState,
  HoldemConfig,
  RoomInvitePayload,
  RoomMode,
  ServerToClientEvents,
  ShowCardCategory,
  TableThrowEvent,
  ThrowableItemId,
  UserProfile,
  WaitingPlayerSummary,
} from '@arxenova/engine';
import { api } from '../lib/api';
import { Lang } from '../lib/i18n';
import { clearPendingJoinStorage, readInitialPendingJoin } from '../lib/roomLink';
import { sound } from '../lib/sound';

type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface ActiveRoom {
  roomId: string;
  inviteCode?: string;
  mode: RoomMode;
  name: string;
  hostId: string;
  countdownSeconds?: number | null;
  isWaiting?: boolean;
  waitingPlayers?: WaitingPlayerSummary[];
  state: CapsaClientState;
}

export interface ActiveHoldemRoom {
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
}

export interface XpGainNotice {
  delta: number;
  leveledUp: boolean;
  level: number;
  ts: number;
}

export interface AvatarBubbleNotice {
  id: string;
  text: string;
  isReaction?: boolean;
  timestamp: number;
}

interface AppState {
  token: string | null;
  user: UserProfile | null;
  authLoading: boolean;
  socket: TypedClientSocket | null;
  socketConnected: boolean;
  reconnecting: boolean;
  activeRoom: ActiveRoom | null;
  activeHoldemRoom: ActiveHoldemRoom | null;
  pendingJoinCode: string | null;
  friends: FriendEntry[];
  incomingInvite: RoomInvitePayload | null;
  lastXpGain: XpGainNotice | null;
  chatMessages: ChatMessage[];
  avatarBubbles: Record<string, AvatarBubbleNotice>;
  tableThrows: TableThrowEvent[];
  shownCardsEvent: CardsShownEventData | null;
  shownCategoriesThisRound: ShowCardCategory[];
  toast: string | null;
  lang: Lang;
  soundEnabled: boolean;
  fourColorDeck: boolean;
  tableTheme: 'slate' | 'emerald';
  cardStyle: 'modern' | 'classic';

  setLang: (lang: Lang) => void;
  toggleSound: () => void;
  toggleFourColorDeck: () => void;
  toggleTableTheme: () => void;
  toggleCardStyle: () => void;
  clearPendingJoinCode: () => void;
  showToast: (msg: string) => void;
  clearToast: () => void;
  dismissShownCards: () => void;
  dismissIncomingInvite: () => void;

  hydrateAuth: () => Promise<void>;
  setSession: (token: string, user: UserProfile) => void;
  setUserProfile: (user: UserProfile) => void;
  setBlockedUserIds: (blockedUserIds: string[]) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
  refreshFriends: () => Promise<void>;

  connectSocket: (token: string) => void;
  createRoom: (opts: {
    mode: RoomMode;
    name?: string;
    botDifficulty?: BotDifficulty;
    config?: Partial<CapsaConfig>;
  }) => Promise<void>;
  createHoldemRoom: (opts: {
    mode: RoomMode;
    name?: string;
    botDifficulty?: BotDifficulty;
    botCount?: number;
    holdemConfig?: Partial<HoldemConfig>;
    buyIn?: number;
  }) => Promise<void>;
  joinRoom: (opts: { roomId?: string; inviteCode?: string; buyIn?: number }) => Promise<void>;
  quickMatch: (baseStake?: number) => Promise<void>;
  quickMatchHoldem: (opts?: {
    smallBlind?: number;
    bigBlind?: number;
    maxSeats?: 6 | 9;
    buyIn?: number;
  }) => Promise<void>;
  fillBots: (difficulty?: BotDifficulty) => Promise<void>;
  startRoom: () => Promise<void>;
  invitePlayerToRoom: (targetUserId: string) => Promise<{ ok: boolean; error?: string }>;
  leaveRoom: () => Promise<void>;
  exitBankruptRoom: () => void;
  playCards: (cards: CardId[]) => Promise<{ ok: boolean; error?: string }>;
  passTurn: () => Promise<{ ok: boolean; error?: string }>;
  showSpecialCards: (category: ShowCardCategory) => Promise<{ ok: boolean; error?: string }>;
  submitPrePlayDecision: (
    show: boolean,
    category?: ShowCardCategory,
  ) => Promise<{ ok: boolean; error?: string }>;
  nextRound: () => Promise<void>;
  holdemAction: (
    action: HoldemActionType,
    amount?: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  holdemNextHand: () => Promise<void>;
  holdemSitOut: (sitOut: boolean) => Promise<{ ok: boolean; error?: string }>;
  holdemTopUp: (amount: number) => Promise<{ ok: boolean; error?: string }>;
  holdemUseTimeBank: () => Promise<{ ok: boolean; error?: string }>;
  sendChat: (text: string, isReaction?: boolean) => Promise<void>;
  throwItem: (targetId: string, item: ThrowableItemId) => Promise<{ ok: boolean; error?: string }>;
}

const TOKEN_KEY = 'arxenova_token';

export const useAppStore = create<AppState>((set, get) => ({
  token: localStorage.getItem(TOKEN_KEY),
  user: null,
  authLoading: true,
  socket: null,
  socketConnected: false,
  reconnecting: false,
  activeRoom: null,
  activeHoldemRoom: null,
  pendingJoinCode: readInitialPendingJoin(),
  friends: [],
  incomingInvite: null,
  lastXpGain: null,
  chatMessages: [],
  avatarBubbles: {},
  tableThrows: [],
  shownCardsEvent: null,
  shownCategoriesThisRound: [],
  toast: null,
  lang: 'en',
  soundEnabled: true,
  fourColorDeck: true,
  tableTheme: 'slate',
  cardStyle: 'modern',

  setLang: (lang) => {
    document.documentElement.lang = lang;
    set({ lang });
  },

  toggleSound: () => {
    const next = !get().soundEnabled;
    sound.enabled = next;
    set({ soundEnabled: next });
  },

  toggleFourColorDeck: () => set({ fourColorDeck: !get().fourColorDeck }),

  clearPendingJoinCode: () => {
    clearPendingJoinStorage();
    set({ pendingJoinCode: null });
  },

  toggleTableTheme: () =>
    set((s) => ({ tableTheme: s.tableTheme === 'slate' ? 'emerald' : 'slate' })),

  toggleCardStyle: () =>
    set((s) => ({ cardStyle: s.cardStyle === 'modern' ? 'classic' : 'modern' })),

  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3500);
  },

  clearToast: () => set({ toast: null }),

  dismissShownCards: () => set({ shownCardsEvent: null }),

  dismissIncomingInvite: () => set({ incomingInvite: null }),

  hydrateAuth: async () => {
    const token = get().token;
    if (!token) {
      set({ authLoading: false });
      return;
    }
    try {
      const { user } = await api.getMe(token);
      set({ user, authLoading: false });
      get().connectSocket(token);
      void get().refreshFriends();
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      set({ token: null, user: null, friends: [], authLoading: false });
    }
  },

  setSession: (token, user) => {
    localStorage.setItem(TOKEN_KEY, token);
    set({ token, user, authLoading: false });
    get().connectSocket(token);
    void get().refreshFriends();
  },

  setUserProfile: (user) => {
    set({ user });
  },

  setBlockedUserIds: (blockedUserIds) => {
    set((s) => (s.user ? { user: { ...s.user, blockedUserIds } } : s));
  },

  logout: () => {
    get().socket?.disconnect();
    localStorage.removeItem(TOKEN_KEY);
    set({
      token: null,
      user: null,
      socket: null,
      socketConnected: false,
      activeRoom: null,
      activeHoldemRoom: null,
      friends: [],
      incomingInvite: null,
      lastXpGain: null,
      chatMessages: [],
      avatarBubbles: {},
      tableThrows: [],
      shownCardsEvent: null,
      shownCategoriesThisRound: [],
    });
  },

  refreshUser: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const { user } = await api.getMe(token);
      set({ user });
    } catch {
      // ignore transient error
    }
  },

  refreshFriends: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const { friends } = await api.listFriends(token);
      set({ friends });
    } catch {
      // ignore transient error
    }
  },

  connectSocket: (token) => {
    const existing = get().socket;
    if (existing) {
      existing.disconnect();
    }

    const socketUrl = import.meta.env.VITE_SOCKET_URL || undefined;
    const socket: TypedClientSocket = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    socket.on('connect', () => set({ socketConnected: true, reconnecting: false }));
    socket.on('connect_error', (err) => {
      if (err?.message === 'UNAUTHORIZED') {
        get().logout();
        get().showToast('Sesi berakhir atau akun sudah tidak tersedia.');
      }
    });
    socket.on('disconnect', () =>
      set((s) => ({
        socketConnected: false,
        reconnecting: Boolean(s.activeRoom || s.activeHoldemRoom),
      })),
    );

    socket.on('room:state', (payload) => {
      const prevRoom = get().activeRoom;
      const prevVersion = prevRoom?.state.version ?? -1;
      const prevRound = prevRoom?.state.roundNumber ?? 0;
      const prevPhase = prevRoom?.state.phase;
      const prevTurnSeat = prevRoom?.state.currentTurnSeat ?? null;
      const prevPlayKey = prevRoom?.state.tablePlay
        ? `${prevRoom.state.tablePlay.seatIndex}:${prevRoom.state.tablePlay.combo.cards.join(',')}`
        : null;

      const nextVersion = payload.state.version;
      const nextPhase = payload.state.phase;
      const nextTurnSeat = payload.state.currentTurnSeat;
      const mySeatIdx = payload.state.mySeatIndex;
      const isSpectator = Boolean(payload.isWaiting || mySeatIdx === null);
      const nextPlayKey = payload.state.tablePlay
        ? `${payload.state.tablePlay.seatIndex}:${payload.state.tablePlay.combo.cards.join(',')}`
        : null;

      const isNewRound =
        payload.state.roundNumber > prevRound &&
        (nextPhase === 'PRE_PLAY_SHOW' || nextPhase === 'PLAYING');

      // Detect if any seat (human or bot) just passed
      const someoneJustPassed =
        prevRoom &&
        nextVersion > prevVersion &&
        payload.state.seats.some((seat, idx) => {
          const prevSeat = prevRoom.state.seats[idx];
          return prevSeat && !prevSeat.hasPassed && seat.hasPassed;
        });

      const playedNewCombo =
        !isNewRound &&
        nextVersion > prevVersion &&
        Boolean(payload.state.tablePlay) &&
        nextPlayKey !== prevPlayKey;

      const scheduleCapsaTurnCue = (delayMs: number) => {
        setTimeout(() => {
          const latest = get().activeRoom;
          if (!latest || latest.state.version !== nextVersion || latest.state.phase !== 'PLAYING') {
            return;
          }
          const latestSpectator = Boolean(latest.isWaiting || latest.state.mySeatIndex === null);
          const isMine =
            !latestSpectator && latest.state.currentTurnSeat === latest.state.mySeatIndex;

          if (isMine) {
            // Avoid a false-alarm "Your Turn!" chime if zero legal plays will immediately auto-pass
            const canAct =
              latest.state.tablePlay === null ||
              findLegalPlays(
                latest.state.myHand,
                latest.state.tablePlay.combo,
                latest.state.mustInclude3D,
              ).length > 0;
            sound.play(canAct ? 'capsa_your_turn' : 'capsa_other_turn');
          } else {
            sound.play('capsa_other_turn');
          }
        }, delayMs);
      };

      if (isNewRound) {
        if (prevRoom?.countdownSeconds) {
          sound.play('countdown_go');
        }
        sound.play('deal');
        set({ shownCategoriesThisRound: [], shownCardsEvent: null });

        if (nextPhase === 'PLAYING') {
          scheduleCapsaTurnCue(900);
        }
      } else if (playedNewCombo && payload.state.tablePlay) {
        sound.playCombo(payload.state.tablePlay.combo.type);
      } else if (someoneJustPassed) {
        sound.playPass();
      }

      // Play clear turn cue whenever Capsa transitions into PLAYING or advances turns
      if (!isNewRound && nextPhase === 'PLAYING') {
        const enteredPlayingFromShow = prevPhase === 'PRE_PLAY_SHOW';
        const sameRoundStep =
          prevRoom !== null &&
          payload.state.roundNumber === prevRound &&
          nextVersion > prevVersion;
        const tableCleared =
          prevRoom !== null && prevRoom.state.tablePlay !== null && payload.state.tablePlay === null;
        const turnAdvanced =
          sameRoundStep && (nextTurnSeat !== prevTurnSeat || tableCleared);

        if (enteredPlayingFromShow) {
          scheduleCapsaTurnCue(150);
        } else if (turnAdvanced) {
          scheduleCapsaTurnCue(playedNewCombo ? 260 : someoneJustPassed ? 180 : 140);
        }
      }

      // Suppress unused warning when isSpectator is only needed for readability
      void isSpectator;

      set({ activeRoom: payload, activeHoldemRoom: null });
    });

    socket.on('holdem:state', (payload) => {
      const prev = get().activeHoldemRoom;
      const prevHand = prev?.state.handNumber ?? 0;
      const prevPhase = prev?.state.phase;
      const prevBoardLen = prev?.state.communityCards.length ?? 0;
      const prevVersion = prev?.state.version ?? -1;
      const prevTurnSeat = prev?.state.currentTurnSeat ?? null;

      const nextHand = payload.state.handNumber;
      const nextPhase = payload.state.phase;
      const nextBoardLen = payload.state.communityCards.length;
      const nextVersion = payload.state.version;
      const nextTurnSeat = payload.state.currentTurnSeat;
      const mySeatIdx = payload.state.mySeatIndex;

      const isNewHand = nextHand > prevHand && nextPhase === 'PREFLOP';
      const sameHandStep =
        prev !== null && nextHand === prevHand && nextVersion > prevVersion;
      const boardExpanded = sameHandStep && nextBoardLen > prevBoardLen;

      if (isNewHand) {
        if (prev?.countdownSeconds) sound.play('countdown_go');
        const activeCount = payload.state.seats.filter((s) => s.inHand).length;
        sound.playPokerDeal(activeCount);

        // Play first-turn alert right after hole cards finish dealing
        if (nextTurnSeat !== null) {
          setTimeout(() => {
            const latest = get().activeHoldemRoom;
            if (!latest || latest.state.version !== nextVersion) return;
            if (latest.state.currentTurnSeat === latest.state.mySeatIndex) {
              sound.play('poker_your_turn');
            } else if (latest.state.currentTurnSeat !== null) {
              sound.play('poker_other_turn');
            }
          }, 880);
        }
      } else if (sameHandStep) {
        // 1. Always play the exact Poker action sound (Check, Call, Bet, Raise, All-In, Fold)
        if (payload.state.lastActorAction) {
          sound.playPokerAction(payload.state.lastActorAction.type);
        }

        // 2. If Flop / Turn / River just opened, play silky staggered card flip sound right after the closing action
        if (boardExpanded) {
          const prevC = prevBoardLen;
          const nextC = nextBoardLen;
          setTimeout(() => {
            sound.playPokerBoardReveal(prevC, nextC);
          }, 150);
        }

        // 3. Play clear turn cue (Your Turn bell chime vs Opponent soft turn tick)
        const turnAdvanced =
          nextPhase !== 'WAITING' &&
          nextPhase !== 'SHOWDOWN' &&
          nextTurnSeat !== null &&
          (nextTurnSeat !== prevTurnSeat || nextPhase !== prevPhase);

        if (turnAdvanced) {
          const delayMs =
            boardExpanded && prevBoardLen === 0 && nextBoardLen >= 3
              ? 680 // After 3-card Flop finishes flipping
              : boardExpanded
                ? 420 // After Turn / River card flips
                : 170; // Right after previous player's Check/Call/Raise sound
          setTimeout(() => {
            const latest = get().activeHoldemRoom;
            if (!latest || latest.state.version !== nextVersion) return;
            if (latest.state.currentTurnSeat === mySeatIdx) {
              sound.play('poker_your_turn');
            } else if (latest.state.currentTurnSeat !== null) {
              sound.play('poker_other_turn');
            }
          }, delayMs);
        }
      }

      set({ activeHoldemRoom: payload, activeRoom: null });
    });

    socket.on('room:event', (ev) => {
      if (ev.name === 'round_result') {
        sound.playWin();
        void get().refreshUser();
      } else if (ev.name === 'hand_result') {
        setTimeout(() => sound.play('poker_pot_win'), 220);
        void get().refreshUser();
      } else if (ev.name === 'table_reset') {
        sound.play('table_reset');
        get().showToast(
          get().lang === 'id' ? 'Meja bersih! Kontrol bebas.' : 'Table cleared! Free lead.',
        );
      } else if (ev.name === 'countdown_tick') {
        const data = ev.data as { seconds?: number };
        if (typeof data.seconds === 'number') {
          sound.playCountdown(data.seconds);
        }
      } else if (ev.name === 'player_reconnected') {
        const data = ev.data as { playerId?: string; displayName?: string; wasAutopilot?: boolean };
        const me = get().user;
        if (data.playerId && me && data.playerId === me.id) {
          get().showToast(
            get().lang === 'id'
              ? data.wasAutopilot
                ? 'Terhubung kembali! Kamu mengambil alih kursi dari autopilot.'
                : 'Terhubung kembali! Melanjutkan permainan yang sama.'
              : data.wasAutopilot
                ? 'Reconnected! You took back control from autopilot.'
                : 'Reconnected! Resumed your active match.',
          );
        } else if (data.displayName) {
          get().showToast(
            get().lang === 'id'
              ? `${data.displayName} kembali terhubung ke meja.`
              : `${data.displayName} reconnected to the table.`,
          );
        }
      } else if (ev.name === 'player_bankrupt') {
        const data = ev.data as {
          players?: Array<{
            playerId: string;
            displayName: string;
            isBot?: boolean;
            claimAmount?: number;
          }>;
          claimAmount?: number;
        };
        const bankruptList = data.players ?? [];
        const me = get().user;
        const myEntry = me ? bankruptList.find((p) => p.playerId === me.id) : undefined;
        const others = bankruptList.filter((p) => !me || p.playerId !== me.id);

        if (myEntry) {
          const claimAmt = myEntry.claimAmount ?? data.claimAmount ?? 100_000;
          set((s) => ({
            user: s.user
              ? {
                  ...s.user,
                  chips: 0,
                  bankruptcyClaimAmount: Math.max(s.user.bankruptcyClaimAmount ?? 0, claimAmt),
                }
              : s.user,
          }));
          void get().refreshUser();
          get().showToast(
            get().lang === 'id'
              ? `BANGKRUT! Chip habis — keluar dari meja & klaim +${claimAmt.toLocaleString()} chip di Lobi.`
              : `BANKRUPT! Chips hit 0 — exiting table to claim +${claimAmt.toLocaleString()} chips in Lobby.`,
          );
        } else if (others.length > 0) {
          const names = others.map((o) => o.displayName).join(', ');
          get().showToast(
            get().lang === 'id'
              ? `${names} dinyatakan BANGKRUT (0 chip) dan keluar dari meja!`
              : `${names} went BANKRUPT (0 chips) and left the table!`,
          );
        }
      } else if (ev.name === 'cards_shown') {
        const data = ev.data as CardsShownEventData;
        sound.play('show_card');
        set({ shownCardsEvent: data });
        setTimeout(() => {
          if (get().shownCardsEvent?.timestamp === data.timestamp) {
            set({ shownCardsEvent: null });
          }
        }, 2200);
      }
    });

    socket.on('chat:message', (msg) => {
      const blocked = new Set(get().user?.blockedUserIds ?? []);
      set((s) => ({ chatMessages: [...s.chatMessages.slice(-49), msg] }));

      if (!blocked.has(msg.senderId)) {
        const bubbleText = msg.text.length > 44 ? `${msg.text.slice(0, 42)}...` : msg.text;
        set((s) => ({
          avatarBubbles: {
            ...s.avatarBubbles,
            [msg.senderId]: {
              id: msg.id,
              text: bubbleText,
              isReaction: msg.isReaction,
              timestamp: msg.timestamp,
            },
          },
        }));
        if (msg.isReaction) {
          sound.playEmoteBubble();
        }
        setTimeout(() => {
          const curr = get().avatarBubbles[msg.senderId];
          if (curr?.id === msg.id) {
            set((s) => {
              const next = { ...s.avatarBubbles };
              delete next[msg.senderId];
              return { avatarBubbles: next };
            });
          }
        }, 3000);
      }
    });

    socket.on('table:thrown', (ev) => {
      const blocked = new Set(get().user?.blockedUserIds ?? []);
      if (blocked.has(ev.senderId)) return;

      set((s) => ({ tableThrows: [...s.tableThrows.slice(-11), ev] }));
      sound.playThrowLaunch();

      setTimeout(() => {
        sound.playThrowImpact(ev.item);
      }, 520);

      setTimeout(() => {
        set((s) => ({ tableThrows: s.tableThrows.filter((t) => t.id !== ev.id) }));
      }, 1700);
    });

    socket.on(
      'wallet:updated',
      ({ chips, bankruptcyClaimAmount, xp, level, xpDelta, leveledUp, notice }) => {
        set((s) => ({
          user: s.user
            ? {
                ...s.user,
                chips,
                bankruptcyClaimAmount:
                  typeof bankruptcyClaimAmount === 'number'
                    ? bankruptcyClaimAmount
                    : s.user.bankruptcyClaimAmount,
                xp: typeof xp === 'number' ? xp : s.user.xp,
                level: typeof level === 'number' ? level : s.user.level,
              }
            : s.user,
          lastXpGain:
            typeof xpDelta === 'number' && xpDelta > 0
              ? {
                  delta: xpDelta,
                  leveledUp: Boolean(leveledUp),
                  level: typeof level === 'number' ? level : (s.user?.level ?? 1),
                  ts: Date.now(),
                }
              : s.lastXpGain,
        }));
        if (notice) {
          sound.play('win');
          get().showToast(notice);
        }
      },
    );

    socket.on('room:invited', (invite) => {
      sound.play('countdown_go');
      set({ incomingInvite: invite });
      setTimeout(() => {
        if (get().incomingInvite?.inviteId === invite.inviteId) {
          set({ incomingInvite: null });
        }
      }, 30_000);
    });

    socket.on('social:notice', (notice) => {
      void get().refreshFriends();
      if (notice.type === 'friend_request') {
        get().showToast(
          get().lang === 'id'
            ? `${notice.fromDisplayName} (@${notice.fromUsername}) mengirim permintaan pertemanan!`
            : `${notice.fromDisplayName} (@${notice.fromUsername}) sent you a friend request!`,
        );
      } else if (notice.type === 'friend_accepted') {
        get().showToast(
          get().lang === 'id'
            ? `${notice.fromDisplayName} (@${notice.fromUsername}) menerima permintaan pertemananmu!`
            : `${notice.fromDisplayName} (@${notice.fromUsername}) accepted your friend request!`,
        );
      }
    });

    socket.on('error:notice', ({ message }) => {
      get().showToast(message);
    });

    set({ socket });
  },

  createRoom: async (opts) => {
    const socket = get().socket;
    if (!socket) throw new Error('Koneksi server belum siap.');
    await new Promise<void>((resolve, reject) => {
      socket.emit(
        'room:create',
        {
          gameType: 'capsa',
          mode: opts.mode,
          name: opts.name,
          botDifficulty: opts.botDifficulty,
          config: opts.config,
        },
        (res) => {
          if (res.ok) {
            set({ chatMessages: [], avatarBubbles: {}, tableThrows: [], shownCardsEvent: null, shownCategoriesThisRound: [] });
            resolve();
          } else {
            reject(new Error(res.error));
          }
        },
      );
    });
  },

  createHoldemRoom: async (opts) => {
    const socket = get().socket;
    if (!socket) throw new Error('Server connection is not ready.');
    await new Promise<void>((resolve, reject) => {
      socket.emit(
        'room:create',
        {
          gameType: 'holdem',
          mode: opts.mode,
          name: opts.name,
          botDifficulty: opts.botDifficulty,
          botCount: opts.botCount,
          holdemConfig: opts.holdemConfig,
          buyIn: opts.buyIn,
        },
        (res) => {
          if (res.ok) {
            set({ chatMessages: [], avatarBubbles: {}, tableThrows: [], shownCardsEvent: null, shownCategoriesThisRound: [] });
            resolve();
          } else {
            reject(new Error(res.error));
          }
        },
      );
    });
  },

  joinRoom: async (opts) => {
    const socket = get().socket;
    if (!socket) throw new Error('Koneksi server belum siap.');
    await new Promise<void>((resolve, reject) => {
      socket.emit('room:join', opts, (res) => {
        if (res.ok) {
          set({ chatMessages: [], avatarBubbles: {}, tableThrows: [], shownCardsEvent: null, shownCategoriesThisRound: [] });
          resolve();
        } else {
          reject(new Error(res.error));
        }
      });
    });
  },

  quickMatch: async (baseStake) => {
    const socket = get().socket;
    if (!socket) throw new Error('Koneksi server belum siap.');
    await new Promise<void>((resolve, reject) => {
      socket.emit('room:quick_match', { gameType: 'capsa', baseStake }, (res) => {
        if (res.ok) {
          set({ chatMessages: [], avatarBubbles: {}, tableThrows: [], shownCardsEvent: null, shownCategoriesThisRound: [] });
          resolve();
        } else {
          reject(new Error(res.error));
        }
      });
    });
  },

  quickMatchHoldem: async (opts) => {
    const socket = get().socket;
    if (!socket) throw new Error('Server connection is not ready.');
    await new Promise<void>((resolve, reject) => {
      socket.emit(
        'room:quick_match',
        {
          gameType: 'holdem',
          smallBlind: opts?.smallBlind,
          bigBlind: opts?.bigBlind,
          maxSeats: opts?.maxSeats,
          buyIn: opts?.buyIn,
        },
        (res) => {
          if (res.ok) {
            set({ chatMessages: [], avatarBubbles: {}, tableThrows: [], shownCardsEvent: null, shownCategoriesThisRound: [] });
            resolve();
          } else {
            reject(new Error(res.error));
          }
        },
      );
    });
  },

  fillBots: async (difficulty = 'medium') => {
    const socket = get().socket;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      socket.emit('room:fill_bots', { botDifficulty: difficulty }, () => resolve());
    });
  },

  startRoom: async () => {
    const socket = get().socket;
    if (!socket) return;
    await new Promise<void>((resolve, reject) => {
      socket.emit('room:start', (res) => {
        if (res.ok) resolve();
        else reject(new Error(res.error || 'Failed to start match.'));
      });
    });
  },

  invitePlayerToRoom: async (targetUserId) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Not connected to server.' };
    return new Promise((resolve) => {
      socket.emit('room:invite', { targetUserId }, (res) => {
        resolve(res);
      });
    });
  },

  leaveRoom: async () => {
    const socket = get().socket;
    if (socket) {
      await new Promise<void>((resolve) => {
        socket.emit('room:leave', () => resolve());
      });
    }
    set({
      activeRoom: null,
      activeHoldemRoom: null,
      reconnecting: false,
      incomingInvite: null,
      lastXpGain: null,
      chatMessages: [],
      avatarBubbles: {},
      tableThrows: [],
      shownCardsEvent: null,
      shownCategoriesThisRound: [],
    });
    void get().refreshUser();
    void get().refreshFriends();
  },

  exitBankruptRoom: () => {
    set({
      activeRoom: null,
      reconnecting: false,
      chatMessages: [],
      shownCardsEvent: null,
      shownCategoriesThisRound: [],
    });
    void get().refreshUser();
    void get().refreshFriends();
  },

  playCards: async (cards) => {
    const socket = get().socket;
    const room = get().activeRoom;
    if (!socket || !room) return { ok: false, error: 'Tidak terhubung ke meja.' };
    return new Promise((resolve) => {
      socket.emit(
        'capsa:play',
        {
          actionId: crypto.randomUUID(),
          version: room.state.version,
          cards,
        },
        (res) => {
          if (!res.ok && res.error) get().showToast(res.error);
          resolve(res);
        },
      );
    });
  },

  passTurn: async () => {
    const socket = get().socket;
    const room = get().activeRoom;
    if (!socket || !room) return { ok: false, error: 'Tidak terhubung ke meja.' };
    return new Promise((resolve) => {
      socket.emit(
        'capsa:pass',
        {
          actionId: crypto.randomUUID(),
          version: room.state.version,
        },
        (res) => {
          if (!res.ok && res.error) get().showToast(res.error);
          resolve(res);
        },
      );
    });
  },

  showSpecialCards: async (category) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Tidak terhubung ke server.' };
    return new Promise((resolve) => {
      socket.emit('capsa:show_cards', { category }, (res) => {
        if (res.ok) {
          set((s) => ({
            shownCategoriesThisRound: [...s.shownCategoriesThisRound, category],
          }));
        } else if (res.error) {
          get().showToast(res.error);
        }
        resolve(res);
      });
    });
  },

  submitPrePlayDecision: async (show, category) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Tidak terhubung ke server.' };
    return new Promise((resolve) => {
      socket.emit('capsa:pre_play_decision', { show, category }, (res) => {
        if (!res.ok && res.error) get().showToast(res.error);
        resolve(res);
      });
    });
  },

  nextRound: async () => {
    const socket = get().socket;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      socket.emit('capsa:next_round', () => resolve());
    });
  },

  holdemAction: async (action, amount) => {
    const socket = get().socket;
    const room = get().activeHoldemRoom;
    if (!socket || !room) return { ok: false, error: 'Not connected to poker table.' };
    return new Promise((resolve) => {
      socket.emit(
        'holdem:action',
        {
          actionId: crypto.randomUUID(),
          version: room.state.version,
          action,
          amount,
        },
        (res) => {
          if (!res.ok && res.error) get().showToast(res.error);
          resolve(res);
        },
      );
    });
  },

  holdemNextHand: async () => {
    const socket = get().socket;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      socket.emit('holdem:next_hand', () => resolve());
    });
  },

  holdemSitOut: async (sitOut) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('holdem:sit_out', { sitOut }, (res) => {
        if (!res.ok && res.error) get().showToast(res.error);
        resolve(res);
      });
    });
  },

  holdemTopUp: async (amount) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('holdem:top_up', { amount }, (res) => {
        if (!res.ok && res.error) get().showToast(res.error);
        resolve(res);
      });
    });
  },

  holdemUseTimeBank: async () => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('holdem:use_timebank', (res) => {
        if (!res.ok && res.error) get().showToast(res.error);
        resolve(res);
      });
    });
  },

  sendChat: async (text, isReaction = false) => {
    const socket = get().socket;
    if (!socket) return;
    await new Promise<void>((resolve) => {
      socket.emit('chat:send', { text, isReaction }, () => resolve());
    });
  },

  throwItem: async (targetId, item) => {
    const socket = get().socket;
    if (!socket) return { ok: false, error: 'Tidak terhubung ke server.' };
    return new Promise((resolve) => {
      socket.emit('table:throw', { targetId, item }, (res) => {
        if (!res.ok && res.error) get().showToast(res.error);
        resolve(res);
      });
    });
  },
}));
