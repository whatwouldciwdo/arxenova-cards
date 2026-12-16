import { CSSProperties, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  HoldemActionType,
  HoldemClientSeat,
  HoldemHandResult,
  ReportReason,
  StandardCardId,
} from '@arxenova/engine';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { buildRoomInviteUrl, copyTextToClipboard } from '../lib/roomLink';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { InvitePlayerModal } from './InvitePlayerModal';
import { PlayingCard } from './PlayingCard';
import { PlayerProfileModal, PlayerProfileTarget } from './PlayerProfileModal';
import { ProfileModal } from './ProfileModal';
import {
  AvatarSpeechBubble,
  HOLDEM_QUICK_EMOTES,
  QuickEmotePicker,
  TableThrowOverlay,
} from './TableReactions';
import { TurnGauge } from './TurnGauge';

const QUICK_REACTIONS = ['Nice hand!', 'All-in!', 'Whoa!', 'GG!'];

const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'abusive_chat', label: 'Abusive Chat' },
  { id: 'cheating_collusion', label: 'Collusion / Cheating' },
  { id: 'stalling', label: 'Stalling' },
  { id: 'inappropriate_name', label: 'Inappropriate Name' },
];

const POKER_RANKINGS = [
  { name: 'Royal Flush', sample: 'A♠ K♠ Q♠ J♠ 10♠' },
  { name: 'Straight Flush', sample: '9♥ 8♥ 7♥ 6♥ 5♥' },
  { name: 'Four of a Kind', sample: 'K♠ K♥ K♦ K♣ 9♠' },
  { name: 'Full House', sample: 'Q♠ Q♥ Q♦ 7♣ 7♦' },
  { name: 'Flush', sample: 'A♦ J♦ 9♦ 6♦ 2♦' },
  { name: 'Straight', sample: '10♠ 9♦ 8♣ 7♥ 6♠' },
  { name: 'Three of a Kind', sample: '8♠ 8♥ 8♦ A♣ 4♠' },
  { name: 'Two Pair', sample: 'J♠ J♦ 5♥ 5♣ K♠' },
  { name: 'One Pair', sample: 'A♠ A♣ K♦ 9♥ 4♣' },
  { name: 'High Card', sample: 'A♠ Q♦ 9♣ 6♥ 2♠' },
];

export function HoldemTable() {
  const {
    user,
    token,
    socketConnected,
    reconnecting,
    activeHoldemRoom,
    lastXpGain,
    chatMessages,
    avatarBubbles,
    tableThrows,
    lang,
    soundEnabled,
    fourColorDeck,
    tableTheme,
    cardStyle,
    toggleSound,
    toggleFourColorDeck,
    toggleTableTheme,
    toggleCardStyle,
    holdemAction,
    holdemNextHand,
    holdemSitOut,
    holdemTopUp,
    holdemUseTimeBank,
    fillBots,
    startRoom,
    leaveRoom,
    sendChat,
    showToast,
  } = useAppStore();

  const viewport = useViewportMode();
  const compact = viewport.isCompactLandscape;
  const isSlate = tableTheme === 'slate';
  const t = copy[lang];

  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rankingsOpen, setRankingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [betAmount, setBetAmount] = useState(0);

  const [profileTarget, setProfileTarget] = useState<PlayerProfileTarget | null>(null);
  const [showMyProfile, setShowMyProfile] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ playerId: string; displayName: string } | null>(
    null,
  );
  const [reportReason, setReportReason] = useState<ReportReason>('abusive_chat');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  // Dealing animation, street callout banner, and Showdown chip-flight animation
  const [isDealing, setIsDealing] = useState(false);
  const lastDealtHandRef = useRef<number>(0);
  const dealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [streetBanner, setStreetBanner] = useState<{ key: string; label: string } | null>(null);
  const lastStreetKeyRef = useRef<string>('');
  const streetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [potFlightResult, setPotFlightResult] = useState<HoldemHandResult | null>(null);
  const lastPotFlightHandRef = useRef<number>(0);
  const potFlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const state = activeHoldemRoom?.state;
  const legal = state?.legalActions ?? null;

  useEffect(() => {
    return () => {
      if (dealTimerRef.current) clearTimeout(dealTimerRef.current);
      if (streetTimerRef.current) clearTimeout(streetTimerRef.current);
      if (potFlightTimerRef.current) clearTimeout(potFlightTimerRef.current);
      lastDealtHandRef.current = 0;
      lastStreetKeyRef.current = '';
      lastPotFlightHandRef.current = 0;
    };
  }, []);

  useEffect(() => {
    lastDealtHandRef.current = 0;
    lastStreetKeyRef.current = '';
    lastPotFlightHandRef.current = 0;
    if (dealTimerRef.current) {
      clearTimeout(dealTimerRef.current);
      dealTimerRef.current = null;
    }
    setIsDealing(false);
    setStreetBanner(null);
    setPotFlightResult(null);
  }, [activeHoldemRoom?.roomId]);

  useEffect(() => {
    if (!state) return;
    if (state.phase === 'PREFLOP' && state.handNumber > lastDealtHandRef.current) {
      lastDealtHandRef.current = state.handNumber;
      if (dealTimerRef.current) clearTimeout(dealTimerRef.current);
      if (state.communityCards.length > 0) {
        setIsDealing(false);
        dealTimerRef.current = null;
      } else {
        setIsDealing(true);
        const activeCount = Math.max(2, state.seats.filter((s) => s.inHand).length);
        const dealMs = Math.max(1050, Math.min(1500, activeCount * 2 * 68 + 420));
        dealTimerRef.current = setTimeout(() => {
          dealTimerRef.current = null;
          setIsDealing(false);
        }, dealMs);
      }
      return;
    }
    if (state.phase === 'WAITING' || state.communityCards.length > 0) {
      if (dealTimerRef.current) {
        clearTimeout(dealTimerRef.current);
        dealTimerRef.current = null;
      }
      setIsDealing(false);
    }
  }, [state?.phase, state?.handNumber, state?.communityCards.length]);

  useEffect(() => {
    if (!state || state.handNumber === 0) return;
    if (state.phase === 'FLOP' || state.phase === 'TURN' || state.phase === 'RIVER') {
      const key = `${state.handNumber}:${state.phase}`;
      if (key === lastStreetKeyRef.current) return;
      lastStreetKeyRef.current = key;
      setStreetBanner({ key, label: state.phase });
      if (streetTimerRef.current) clearTimeout(streetTimerRef.current);
      streetTimerRef.current = setTimeout(() => {
        streetTimerRef.current = null;
        setStreetBanner((curr) => (curr?.key === key ? null : curr));
      }, 1250);
    } else if (state.phase === 'WAITING' || state.phase === 'PREFLOP') {
      setStreetBanner(null);
    }
  }, [state?.phase, state?.handNumber]);

  useEffect(() => {
    if (!state) return;
    if (state.phase === 'SHOWDOWN' && state.lastResult) {
      const handNo = state.lastResult.handNumber;
      if (handNo !== lastPotFlightHandRef.current) {
        lastPotFlightHandRef.current = handNo;
        setPotFlightResult(state.lastResult);
        if (potFlightTimerRef.current) clearTimeout(potFlightTimerRef.current);
        potFlightTimerRef.current = setTimeout(() => {
          potFlightTimerRef.current = null;
          setPotFlightResult(null);
        }, 1350);
      }
    } else {
      setPotFlightResult(null);
    }
  }, [state?.phase, state?.lastResult]);

  // Keep bet slider aligned to legal min..max
  useEffect(() => {
    if (!legal) return;
    if (legal.canBet || legal.canRaise) {
      setBetAmount((prev) => {
        if (prev >= legal.minBetOrRaiseTo && prev <= legal.maxBetOrRaiseTo) return prev;
        return legal.minBetOrRaiseTo;
      });
    } else if (legal.canAllIn) {
      setBetAmount(legal.allInTo);
    }
  }, [
    legal?.minBetOrRaiseTo,
    legal?.maxBetOrRaiseTo,
    legal?.canBet,
    legal?.canRaise,
    legal?.canAllIn,
    legal?.allInTo,
    state?.version,
  ]);

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const winningCardSet = useMemo(() => {
    const set = new Set<string>();
    if (!state || state.phase !== 'SHOWDOWN' || !state.lastResult || state.lastResult.wonByFold) {
      return set;
    }
    const winnerSeats = new Set(state.lastResult.pots.flatMap((p) => p.winnerSeats));
    for (const rh of state.lastResult.revealedHands) {
      if (winnerSeats.has(rh.seatIndex)) {
        for (const c of rh.evaluation.bestCards) set.add(c);
      }
    }
    return set;
  }, [state?.phase, state?.lastResult]);

  const winnerSeatSet = useMemo(() => {
    if (!state || state.phase !== 'SHOWDOWN' || !state.lastResult) return new Set<number>();
    return new Set(state.lastResult.pots.flatMap((p) => p.winnerSeats));
  }, [state?.phase, state?.lastResult]);

  const settlementBySeat = useMemo(() => {
    const map = new Map<number, { totalWon: number; netDelta: number }>();
    if (!state?.lastResult) return map;
    for (const s of state.lastResult.settlements) {
      map.set(s.seatIndex, { totalWon: s.totalWon, netDelta: s.netDelta });
    }
    return map;
  }, [state?.lastResult]);

  if (!activeHoldemRoom || !state || !user) return null;

  const isWaitingSpectator = Boolean(activeHoldemRoom.isWaiting || state.mySeatIndex === null);
  const waitingPlayers = activeHoldemRoom.waitingPlayers ?? [];
  const mySeatIdx = state.mySeatIndex;
  const mySeat = mySeatIdx !== null ? state.seats[mySeatIdx] ?? null : null;
  const countdownSeconds = activeHoldemRoom.countdownSeconds ?? null;
  const isCountingDown = countdownSeconds !== null && countdownSeconds > 0;
  const isMyTurn =
    !isWaitingSpectator &&
    state.phase !== 'WAITING' &&
    state.phase !== 'SHOWDOWN' &&
    state.currentTurnSeat === mySeatIdx &&
    Boolean(legal);
  const isHost = activeHoldemRoom.hostId === user.id;

  const opponentSeats: HoldemClientSeat[] = [];
  const totalSeats = state.seats.length;
  if (mySeatIdx !== null) {
    for (let step = 1; step < totalSeats; step++) {
      const s = state.seats[(mySeatIdx + step) % totalSeats];
      if (s) opponentSeats.push(s);
    }
  } else {
    for (const s of state.seats) opponentSeats.push(s);
  }

  // Responsive density tiers so 2–9 players fit cleanly from 667×375 phones up to 1920×1080 desktops
  const isDenseTable = opponentSeats.length >= 6;
  const ultraCompact = compact && (viewport.height <= 430 || viewport.width < 820);
  const boardCardSize: 'xs' | 'sm' | 'md' = ultraCompact ? 'xs' : compact ? 'sm' : 'md';
  const myHoleCardSize: 'xs' | 'sm' | 'md' = ultraCompact ? 'xs' : compact ? 'sm' : 'md';
  const emptyBoardSlotClass =
    boardCardSize === 'xs'
      ? 'w-10 h-[3.4rem] rounded-lg'
      : boardCardSize === 'sm'
        ? 'w-11 h-[4.1rem] rounded-lg'
        : 'w-[3.4rem] h-[4.9rem] sm:w-[4.4rem] sm:h-[6.3rem] rounded-xl';

  const maxAllowedTopUp = mySeat
    ? Math.max(0, Math.min(state.config.maxBuyIn, user.chips) - mySeat.stack)
    : 0;
  const canTopUpNow =
    Boolean(mySeat) &&
    maxAllowedTopUp > 0 &&
    (state.phase === 'WAITING' ||
      state.phase === 'SHOWDOWN' ||
      Boolean(mySeat?.isSittingOut) ||
      Boolean(mySeat?.hasFolded));

  async function doAction(action: HoldemActionType, amount?: number) {
    if (!isMyTurn || submitting) return;
    setSubmitting(true);
    try {
      await holdemAction(action, amount);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyInviteLink() {
    if (!activeHoldemRoom) return;
    const url = buildRoomInviteUrl(activeHoldemRoom.inviteCode, activeHoldemRoom.roomId);
    const ok = await copyTextToClipboard(url);
    showToast(
      ok
        ? lang === 'id'
          ? `Link meja Poker disalin!${activeHoldemRoom.inviteCode ? ` (${activeHoldemRoom.inviteCode})` : ''}`
          : `Poker table link copied!${activeHoldemRoom.inviteCode ? ` (${activeHoldemRoom.inviteCode})` : ''}`
        : url,
    );
  }

  function applyQuickBet(target: number) {
    if (!legal) return;
    const clamped = Math.max(
      legal.minBetOrRaiseTo,
      Math.min(legal.maxBetOrRaiseTo, Math.floor(target)),
    );
    setBetAmount(clamped);
  }

  function openTopUpModal() {
    if (!canTopUpNow) {
      showToast(
        lang === 'id'
          ? 'Top-up tersedia di antara hand atau setelah Fold.'
          : 'Top-up is available between hands or after folding.',
      );
      return;
    }
    setTopUpAmount(maxAllowedTopUp);
    setTopUpOpen(true);
  }

  async function submitTopUp(e: FormEvent) {
    e.preventDefault();
    if (topUpAmount <= 0) return;
    const res = await holdemTopUp(topUpAmount);
    if (res.ok) {
      setTopUpOpen(false);
      showToast(
        lang === 'id'
          ? `Stack ditambah +${topUpAmount.toLocaleString()} chips!`
          : `Added +${topUpAmount.toLocaleString()} chips to your stack!`,
      );
    }
  }

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    await sendChat(chatInput.trim(), false);
    setChatInput('');
  }

  async function handleSubmitReport(e: FormEvent) {
    e.preventDefault();
    if (!token || !reportTarget || reportBusy) return;
    setReportBusy(true);
    try {
      await api.createReport(token, {
        targetId: reportTarget.playerId,
        targetName: reportTarget.displayName,
        roomId: activeHoldemRoom?.roomId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      showToast(`Report submitted for ${reportTarget.displayName}.`);
      setReportTarget(null);
      setReportDetails('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setReportBusy(false);
    }
  }

  // Desktop keyboard shortcuts
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (
      el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable)
    ) {
      if (e.key === 'Escape') el.blur();
      return;
    }

    if (e.key === 'Escape') {
      setMenuOpen(false);
      setChatOpen(false);
      setHistoryOpen(false);
      setRankingsOpen(false);
      setShortcutsOpen(false);
      setTopUpOpen(false);
      setProfileTarget(null);
      setShowMyProfile(false);
      setShowInviteModal(false);
      setReportTarget(null);
      return;
    }

    const modalOpen =
      historyOpen ||
      rankingsOpen ||
      topUpOpen ||
      Boolean(profileTarget) ||
      showMyProfile ||
      showInviteModal ||
      Boolean(reportTarget);

    if (e.key === '?' && !modalOpen) {
      e.preventDefault();
      setShortcutsOpen((o) => !o);
      return;
    }
    if (modalOpen || shortcutsOpen || !isMyTurn || !legal || submitting) return;

    const lower = e.key.toLowerCase();
    if (lower === 'f' && legal.canFold) {
      e.preventDefault();
      void doAction('fold');
    } else if (lower === 'c' || e.key === ' ') {
      e.preventDefault();
      if (legal.canCheck) void doAction('check');
      else if (legal.canCall) void doAction('call');
    } else if (lower === 'r' || e.key === 'Enter') {
      e.preventDefault();
      if (betAmount >= legal.maxBetOrRaiseTo && legal.canAllIn) {
        void doAction('all_in');
      } else if (legal.canBet) {
        void doAction('bet', betAmount);
      } else if (legal.canRaise) {
        void doAction('raise', betAmount);
      } else if (legal.canAllIn) {
        void doAction('all_in');
      }
    } else if (lower === 'a' && legal.canAllIn) {
      e.preventDefault();
      setBetAmount(legal.maxBetOrRaiseTo);
    } else if (lower === 't' && mySeat && mySeat.timeBankRemainingMs > 0) {
      e.preventDefault();
      void holdemUseTimeBank();
    }
  };

  const blockedSet = new Set(user.blockedUserIds ?? []);
  const visibleChatMessages = chatMessages.filter((m) => !blockedSet.has(m.senderId));

  const potHalf = Math.max(
    legal?.minBetOrRaiseTo ?? 0,
    state.currentBet + Math.floor(Math.max(state.config.bigBlind, state.totalPot) * 0.5),
  );
  const potFull = Math.max(
    legal?.minBetOrRaiseTo ?? 0,
    state.currentBet + Math.max(state.config.bigBlind, state.totalPot),
  );

  const canBetOrRaise = Boolean(isMyTurn && legal && (legal.canBet || legal.canRaise));
  const canConfirmAgg = Boolean(
    isMyTurn && legal && (legal.canBet || legal.canRaise || legal.canAllIn),
  );
  const sliderMin = legal?.minBetOrRaiseTo ?? state.config.bigBlind;
  const sliderMax = Math.max(sliderMin + 1, legal?.maxBetOrRaiseTo ?? state.config.maxBuyIn);
  const displayBetAmount = canBetOrRaise
    ? betAmount
    : isMyTurn && legal?.canAllIn
      ? legal.allInTo
      : state.currentBet > 0
        ? state.currentBet
        : state.config.bigBlind;
  const sliderPct =
    sliderMax > sliderMin
      ? Math.max(0, Math.min(100, ((displayBetAmount - sliderMin) / (sliderMax - sliderMin)) * 100))
      : 100;

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] w-full overflow-hidden relative select-none text-[#f1f5ff] ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* TOP-LEFT SCULPTED PETAL CLUSTER (Reference UI: Menu, Home, High Hand / Rankings, History) */}
      <div
        className={`fixed z-30 flex flex-col items-start ${
          compact ? 'top-2 left-2 gap-1' : 'top-3.5 left-3.5 gap-1.5'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Table Settings"
            className={`poker-console-key rounded-2xl flex items-center justify-center text-[#eef3ff] ${
              compact ? 'w-9 h-9' : 'w-11 h-11'
            }`}
          >
            <svg
              width={compact ? 16 : 19}
              height={compact ? 16 : 19}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="4" y1="7" x2="20" y2="7" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="17" x2="14" y2="17" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setHistoryOpen((o) => !o)}
            title={lang === 'id' ? 'Riwayat Hand' : 'Hand History'}
            className={`poker-console-key relative rounded-2xl flex items-center justify-center text-[#eef3ff] ${
              compact ? 'w-9 h-9 text-[10px]' : 'w-11 h-11 text-xs'
            } ${historyOpen ? 'ring-2 ring-[#63e6be]/80' : ''}`}
          >
            <svg
              width={compact ? 15 : 18}
              height={compact ? 15 : 18}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15 14" />
            </svg>
            {state.handHistory.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#6cbcf2] text-[#0f2033] text-[8px] font-black flex items-center justify-center">
                {state.handHistory.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setRankingsOpen(true)}
          title={lang === 'id' ? 'Urutan Tangan Poker' : 'High Hand / Poker Rankings'}
          className="flex flex-col items-center gap-0.5 group"
        >
          <span
            className={`poker-console-key rounded-2xl flex items-center justify-center text-[#eef3ff] font-black group-hover:text-[#ffe6a3] ${
              compact ? 'w-9 h-9 text-sm' : 'w-11 h-11 text-base'
            }`}
          >
            ♠
          </span>
          {!compact && (
            <span className="text-[10px] font-semibold text-white/75 tracking-wide">
              High Hand
            </span>
          )}
        </button>
      </div>

      {/* SETTINGS POPOVER */}
      {menuOpen && (
        <div
          role="dialog"
          aria-label="Poker Settings"
          className={`fixed z-40 glass-panel rounded-2xl p-3 space-y-2 w-60 max-h-[84dvh] overflow-y-auto no-scrollbar ${
            compact ? 'top-12 left-2.5' : 'top-16 left-4'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-[#dbe6ff] pb-1 border-b border-white/15">
            <span>{lang === 'id' ? 'Pengaturan Meja Poker' : 'Poker Settings'}</span>
            <button type="button" onClick={() => setMenuOpen(false)} className="px-1 text-white/70">
              ✕
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTableTheme}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>{lang === 'id' ? 'Tema Meja' : 'Table Theme'}</span>
            <span className="text-[#74c0fc] font-bold">{isSlate ? 'Slate' : 'Emerald'}</span>
          </button>
          <button
            type="button"
            onClick={toggleCardStyle}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>{lang === 'id' ? 'Gaya Kartu' : 'Card Style'}</span>
            <span className="text-[#63e6be] font-bold">
              {cardStyle === 'modern' ? 'Dark 4-Color' : 'Classic White'}
            </span>
          </button>
          {cardStyle === 'classic' && (
            <button
              type="button"
              onClick={toggleFourColorDeck}
              className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
            >
              <span>4-Color Deck</span>
              <span className="font-bold">{fourColorDeck ? 'ON' : 'OFF'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleSound}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>Sound (SFX)</span>
            <span className="font-bold text-[#ffe399]">{soundEnabled ? 'ON' : 'OFF'}</span>
          </button>
          {!isWaitingSpectator && mySeat && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void holdemSitOut(!mySeat.isSittingOut);
                }}
                className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
              >
                <span>{lang === 'id' ? 'Status Kursi' : 'Seat Status'}</span>
                <span className="font-bold text-[#ffe6a3]">
                  {mySeat.isSittingOut
                    ? lang === 'id'
                      ? 'Ikut Main'
                      : 'Sit Back In'
                    : 'Sit Out'}
                </span>
              </button>
              <button
                type="button"
                disabled={!canTopUpNow}
                onClick={() => {
                  setMenuOpen(false);
                  openTopUpModal();
                }}
                className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between disabled:opacity-40"
              >
                <span>{lang === 'id' ? 'Top Up Stack' : 'Top Up / Rebuy'}</span>
                <span className="font-bold text-[#98f0e0]">
                  +{formatShortChips(maxAllowedTopUp)}
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setRankingsOpen(true);
            }}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>{lang === 'id' ? 'Urutan Kombinasi' : 'Hand Rankings'}</span>
            <span className="text-[#ffe6a3] font-bold">♠</span>
          </button>
          {!compact && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setShortcutsOpen(true);
              }}
              className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
            >
              <span>{lang === 'id' ? 'Pintasan Keyboard' : 'Keyboard Shortcuts'}</span>
              <kbd className="px-1.5 rounded bg-white/15 font-mono text-[10px] font-bold">?</kbd>
            </button>
          )}
          {activeHoldemRoom.mode !== 'bot' && (
            <button
              type="button"
              onClick={() => void handleCopyInviteLink()}
              className="w-full min-h-[34px] px-3 rounded-xl bg-[#63e6be]/20 border border-[#63e6be]/50 text-xs font-bold text-[#a9f5dc]"
            >
              {lang === 'id' ? 'Salin Link Meja' : 'Copy Invite Link'}
              {activeHoldemRoom.inviteCode ? ` (${activeHoldemRoom.inviteCode})` : ''}
            </button>
          )}
        </div>
      )}

      {/* RECONNECTING BANNER */}
      {(reconnecting || !socketConnected) && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed top-2.5 left-1/2 -translate-x-1/2 z-50 glass-panel rounded-full px-3.5 py-1.5 border border-[#ffe399]/60 flex items-center gap-2 text-[11px] font-bold text-[#ffe6a3] shadow-lg"
        >
          <span className="w-2 h-2 rounded-full bg-[#ffe399] animate-ping shrink-0" />
          <span>
            {lang === 'id'
              ? 'Koneksi terputus — Menyambung ulang ke meja Poker...'
              : 'Connection lost — Reconnecting to your seat...'}
          </span>
        </div>
      )}

      {/* TOP-RIGHT CLUSTER (Compact Invite / Code / Blinds + Reference Exit Door Orb) */}
      <div
        className={`fixed z-30 flex items-center gap-1.5 ${
          compact ? 'top-2 right-2' : 'top-3.5 right-3.5 gap-2'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowInviteModal(true)}
          className={`ref-cta-btn-sm rounded-full font-extrabold flex items-center gap-1 ${
            compact ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1.5 text-[11px]'
          }`}
        >
          + {lang === 'id' ? 'Undang' : 'Invite'}
        </button>

        {waitingPlayers.length > 0 && (
          <span
            className={`rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 font-bold text-[#ffe6a3] ${
              compact ? 'px-2 py-1 text-[9px]' : 'px-2.5 py-1 text-[11px]'
            }`}
          >
            {waitingPlayers.length} Wait
          </span>
        )}

        {activeHoldemRoom.inviteCode && (
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            title="Copy shareable invite link"
            className={`poker-console-key rounded-full font-mono font-bold text-[#8fd4ff] ${
              compact ? 'px-2 py-1 text-[9px]' : 'px-3 py-1.5 text-[11px]'
            }`}
          >
            {activeHoldemRoom.inviteCode}
          </button>
        )}

        <div
          className={`hidden sm:flex items-center rounded-full bg-[#242d40]/65 border border-white/12 font-bold text-[#dbe6ff] ${
            compact ? 'px-2 py-1 text-[9px]' : 'px-3 py-1.5 text-[11px]'
          }`}
        >
          <span>{state.handNumber > 0 ? `#${state.handNumber}` : 'Lobby'}</span>
          <span className="mx-1.5 opacity-45">•</span>
          <span className="text-[#98f0e0]">
            {formatShortChips(state.config.smallBlind)}/{formatShortChips(state.config.bigBlind)}
          </span>
        </div>

        {/* Reference Top-Right Sculpted Door Exit Button */}
        <button
          type="button"
          onClick={() => void leaveRoom()}
          aria-label={t.leaveTable}
          title={t.leaveTable}
          className={`poker-console-key rounded-2xl flex items-center justify-center text-[#eef3ff] ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          }`}
        >
          <svg
            width={compact ? 16 : 19}
            height={compact ? 16 : 19}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      </div>

      {/* MAIN OVAL POKER TABLE STAGE (Dedicated clean lane away from left cluster & right bet console!) */}
      <main
        className={`h-full w-full flex items-center justify-center safe-area-x ${
          compact
            ? isDenseTable
              ? 'pt-9 pb-11 pl-[54px] pr-[184px]'
              : 'pt-8 pb-11 pl-[56px] pr-[184px]'
            : isDenseTable
              ? 'pt-14 pb-16 pl-[96px] pr-[264px]'
              : 'pt-12 pb-16 pl-[88px] pr-[256px]'
        }`}
      >
        <div
          className={`relative w-full h-full flex items-center justify-center ${
            isSlate ? 'slate-table-rail' : 'emerald-table-rail'
          } ${
            compact
              ? 'max-w-[780px] max-h-[340px] rounded-[110px] p-2.5'
              : 'max-w-[980px] max-h-[540px] rounded-[235px] p-5 sm:p-6'
          }`}
        >
          {/* INNER MATTE FELT */}
          <div
            className={`relative w-full h-full flex flex-col items-center justify-center text-center ${
              isSlate ? 'slate-table-felt' : 'emerald-table-felt'
            } ${compact ? 'rounded-[98px] px-4 py-1.5 gap-1' : 'rounded-[214px] px-10 py-4 gap-2'}`}
          >
            {/* Smooth FLOP / TURN / RIVER Callout */}
            {streetBanner && !isCountingDown && (
              <div
                key={streetBanner.key}
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 animate-combo-burst ${
                  compact ? 'top-2' : 'top-5'
                }`}
              >
                <span className="inline-block px-3 py-0.5 rounded-full bg-[#243047]/90 border border-[#98f0e0]/60 text-[#98f0e0] text-[10px] sm:text-xs font-black tracking-[0.2em] shadow-lg">
                  {streetBanner.label}
                </span>
              </div>
            )}

            {/* Countdown Overlay */}
            {isCountingDown && (
              <div className="absolute inset-0 z-30 glass-panel rounded-[inherit] flex flex-col items-center justify-center gap-1">
                <span className="text-xs font-extrabold uppercase tracking-widest text-[#74c0fc]">
                  {lang === 'id' ? 'Bersiap' : 'Dealing In'}
                </span>
                <span className="text-5xl font-black text-white tabular-nums animate-countdown-pop">
                  {countdownSeconds}
                </span>
              </div>
            )}

            {/* WAITING LOBBY CONTROLS */}
            {state.phase === 'WAITING' ? (
              <div className={compact ? 'space-y-1.5' : 'space-y-3'}>
                <p className={`font-extrabold text-[#f1f5ff] ${compact ? 'text-xs' : 'text-base'}`}>
                  {t.waitingPlayers} ({state.seats.length}/{state.config.maxSeats})
                </p>
                {isHost ? (
                  <div className="flex items-center justify-center flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowInviteModal(true)}
                      className={`sculpt-btn rounded-full font-bold text-[#98f0e0] ${
                        compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[36px] px-4 text-xs'
                      }`}
                    >
                      + {lang === 'id' ? 'Undang' : 'Invite'}
                    </button>
                    {activeHoldemRoom.mode !== 'bot' && (
                      <button
                        type="button"
                        onClick={() => void handleCopyInviteLink()}
                        className={`sculpt-btn rounded-full font-bold text-[#74c0fc] ${
                          compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[36px] px-4 text-xs'
                        }`}
                      >
                        {lang === 'id' ? 'Salin Link' : 'Copy Link'}
                      </button>
                    )}
                    {state.seats.length < state.config.maxSeats && (
                      <button
                        type="button"
                        disabled={isCountingDown}
                        onClick={() => void fillBots('medium')}
                        className={`sculpt-btn rounded-full font-bold text-white disabled:opacity-40 ${
                          compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[36px] px-4 text-xs'
                        }`}
                      >
                        {t.fillBots}
                      </button>
                    )}
                    <button
                      type="button"
                      data-sfx="enter_game"
                      disabled={isCountingDown}
                      onClick={() => void startRoom()}
                      className={`ref-cta-btn rounded-full font-extrabold uppercase disabled:opacity-40 ${
                        compact ? 'min-h-[26px] px-3.5 text-[10px]' : 'min-h-[36px] px-5 text-xs'
                      }`}
                    >
                      {t.startGame}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-white/70">
                    {lang === 'id'
                      ? 'Menunggu host memulai atau pemain lain siap...'
                      : 'Waiting for host to start or players to sit in...'}
                  </p>
                )}
              </div>
            ) : (
              /* ACTIVE POKER FELT: Minimalist TOTAL POT + 5 Community Cards + My Hole Cards INSIDE Bottom Felt */
              <div
                className={`flex flex-col items-center justify-center ${
                  compact ? '-mt-5 gap-1' : '-mt-7 gap-2'
                }`}
              >
                {/* Reference-style Clean TOTAL POT Label */}
                <div className="flex flex-col items-center gap-0.5">
                  <p
                    className={`font-bold uppercase tracking-[0.14em] text-[#c7d6f2]/80 ${
                      compact ? 'text-[9px]' : 'text-xs'
                    }`}
                  >
                    TOTAL POT :{' '}
                    <span className="text-[#8be8e5] font-black tabular-nums">
                      {state.totalPot.toLocaleString()}
                    </span>
                  </p>
                  {state.pots.length > 1 && (
                    <div className="flex items-center justify-center flex-wrap gap-1">
                      {state.pots.map((p, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-[2px] rounded-full bg-black/25 border border-white/12 text-[8px] font-bold text-[#cfe0ff] tabular-nums"
                        >
                          {idx === 0 ? 'Main' : `Side ${idx}`}: {formatShortChips(p.amount)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 5 COMMUNITY CARDS (3D Flop / Turn / River Flip!) */}
                <div
                  className={`poker-perspective flex items-center justify-center ${
                    ultraCompact ? 'gap-1' : compact ? 'gap-1.5' : 'gap-2.5'
                  }`}
                >
                  {[0, 1, 2, 3, 4].map((slotIdx) => {
                    const cardId = state.communityCards[slotIdx];
                    if (!cardId) {
                      return (
                        <div
                          key={`slot-${slotIdx}`}
                          className={`border border-dashed border-white/14 bg-[#2c374c]/40 ${emptyBoardSlotClass}`}
                        />
                      );
                    }
                    const highlightWin = winningCardSet.has(cardId);
                    const isFlopSlot = slotIdx < 3;
                    const animClass = isFlopSlot
                      ? 'animate-poker-flop-card'
                      : 'animate-poker-street-card';
                    const animDelayMs = isFlopSlot ? slotIdx * 155 : 90;
                    return (
                      <div
                        key={`${state.handNumber}-board-${slotIdx}-${cardId}`}
                        style={{ animationDelay: `${animDelayMs}ms` }}
                        className={`${animClass} rounded-xl transition-transform ${
                          highlightWin ? 'ring-2 ring-[#63e6be] -translate-y-1' : ''
                        }`}
                      >
                        <PlayingCard
                          cardId={cardId}
                          size={boardCardSize}
                          cardStyle={cardStyle}
                          fourColor={fourColorDeck}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SHOWDOWN RESULT STRIP (Floating cleanly above the board so community & hole cards never shift or collide) */}
            {state.phase === 'SHOWDOWN' && state.lastResult && !isCountingDown && (
              <div
                className={`absolute left-1/2 -translate-x-1/2 glass-panel rounded-2xl border border-[#63e6be]/55 flex items-center justify-between gap-2 animate-show-reveal z-30 shadow-xl ${
                  compact ? 'top-1.5 px-2.5 py-1 max-w-[300px]' : 'top-4 px-3.5 py-1.5 max-w-md'
                }`}
              >
                <div className="text-left min-w-0">
                  <p className={`font-black text-[#98f0e0] truncate ${compact ? 'text-[10px]' : 'text-xs'}`}>
                    {state.lastResult.pots
                      .map((p) => {
                        const names = p.winnerSeats
                          .map((si) => state.seats[si]?.displayName ?? '')
                          .join(' & ');
                        return `${names} +${p.amount.toLocaleString()}`;
                      })
                      .join(' • ')}
                  </p>
                  <p className="text-[9px] text-[#dce6fa] truncate">
                    {state.lastResult.wonByFold
                      ? lang === 'id'
                        ? 'Semua lawan Fold'
                        : 'Everyone else folded'
                      : state.lastResult.pots[0]?.handLabel ?? 'Showdown'}
                    {lastXpGain && Date.now() - lastXpGain.ts < 15_000 && !isWaitingSpectator
                      ? ` • +${lastXpGain.delta} EXP`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  data-sfx="enter_game"
                  onClick={() => void holdemNextHand()}
                  className="ref-cta-btn-sm min-h-[26px] px-2.5 rounded-full text-[9px] font-extrabold uppercase shrink-0"
                >
                  {lang === 'id' ? 'Lanjut' : 'Next'}
                </button>
              </div>
            )}

            {/* PLAYER'S OWN 2 HOLE CARDS + DEALER COIN + STREET BET CHIP INSIDE BOTTOM FELT (Reference Seat 1!) */}
            {!isWaitingSpectator && mySeat && state.phase !== 'WAITING' && (
              <div
                className={`absolute left-1/2 -translate-x-1/2 flex items-end justify-center gap-2 z-20 ${
                  compact ? 'bottom-3' : 'bottom-6 gap-3'
                }`}
              >
                {/* Left of My Cards: Warm Peach Dealer Coin 'D' / Blind Pill */}
                <div className="flex flex-col items-center gap-1 pb-1">
                  {mySeatIdx !== null && state.dealerSeat === mySeatIdx && state.handNumber > 0 && (
                    <span
                      title="Dealer Button"
                      className={`poker-dealer-coin rounded-full font-black flex items-center justify-center ${
                        compact ? 'w-5 h-5 text-[9px]' : 'w-7 h-7 text-xs'
                      }`}
                    >
                      D
                    </span>
                  )}
                  {mySeatIdx !== null &&
                    (state.smallBlindSeat === mySeatIdx || state.bigBlindSeat === mySeatIdx) &&
                    state.handNumber > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#7c6ef0]/80 border border-white/25 text-white text-[8px] font-black shadow">
                        {state.smallBlindSeat === mySeatIdx ? 'SB' : 'BB'}
                      </span>
                    )}
                </div>

                {/* My 2 Hole Cards with 3D Flip Deal Animation */}
                {state.myHoleCards.length === 2 && (
                  <div className="poker-perspective flex flex-col items-center gap-0.5">
                    {state.myBestHand && !mySeat.hasFolded && (
                      <span
                        title={state.myBestHand.label}
                        className={`rounded-full bg-[#242e42]/90 border border-[#63e6be]/50 font-bold text-[#98f0e0] truncate shadow ${
                          compact
                            ? 'px-2 py-[2px] text-[8px] max-w-[100px]'
                            : 'px-2.5 py-0.5 text-[10px] max-w-[180px]'
                        }`}
                      >
                        {compact ? state.myBestHand.label.split(' (')[0] : state.myBestHand.label}
                      </span>
                    )}
                    <div
                      className={`flex items-end ${compact ? 'gap-1' : 'gap-1.5'} ${
                        mySeat.hasFolded ? 'opacity-45 grayscale-[45%]' : ''
                      }`}
                    >
                      {state.myHoleCards.map((cid, idx) => (
                        <div
                          key={`${state.handNumber}-hole-${idx}-${cid}`}
                          style={{ animationDelay: `${220 + idx * 170}ms` }}
                          className={`animate-poker-hole-deal rounded-xl ${
                            winningCardSet.has(cid) ? 'ring-2 ring-[#63e6be] -translate-y-1' : ''
                          }`}
                        >
                          <PlayingCard
                            cardId={cid}
                            size={myHoleCardSize}
                            cardStyle={cardStyle}
                            fourColor={fourColorDeck}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Right of My Cards: My Street Bet Chip Stack (Reference: "350 [chip]") */}
                {mySeat.currentBet > 0 && (
                  <div className="pb-1">
                    <BetChipBadge amount={mySeat.currentBet} compact={compact} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Smooth Hole-Card Dealing Animation from Center Deck to Every Active Seat */}
          {isDealing && !isCountingDown && (
            <HoldemDealingOverlay
              targets={[
                ...(mySeatIdx !== null ? [{ x: 50, y: 98 }] : []),
                ...opponentSeats.map((_, idx) => getOpponentSeatPosition(opponentSeats.length, idx)),
              ]}
            />
          )}

          {/* Golden Winning Pot Chips Flying from Center Pot to Winner Seat(s) */}
          {potFlightResult && !isCountingDown && (
            <HoldemChipFlightOverlay
              result={potFlightResult}
              mySeatIdx={mySeatIdx}
              opponentSeats={opponentSeats}
              compact={compact}
            />
          )}

          {/* Real-time Throwable Props Flight + Impact Overlay */}
          <TableThrowOverlay
            throws={tableThrows}
            compact={compact}
            resolveCoords={(playerId) => {
              if (mySeat && mySeat.playerId === playerId) return { x: 50, y: 98 };
              const oppIdx = opponentSeats.findIndex((s) => s.playerId === playerId);
              if (oppIdx >= 0) return getOpponentSeatPosition(opponentSeats.length, oppIdx);
              return null;
            }}
          />

          {/* MY AVATAR ORB PERCHED ON BOTTOM CENTER OF THE OVAL RAIL (Reference Seat 1!) */}
          {!isWaitingSpectator && mySeat && (
            <div className="absolute left-1/2 -translate-x-1/2 top-[99%] -translate-y-1/2 z-30 flex flex-col items-center">
              {avatarBubbles[user.id] && (
                <AvatarSpeechBubble
                  text={avatarBubbles[user.id]!.text}
                  compact={compact}
                  position="bottom"
                />
              )}
              <button
                type="button"
                onClick={() => setShowMyProfile(true)}
                title={lang === 'id' ? 'Lihat Profil Saya' : 'View My Profile'}
                className={`relative rounded-full bg-[#2a354b] border-2 flex items-center justify-center font-black text-white shadow-xl transition-transform hover:scale-105 ${
                  compact ? 'w-10 h-10 text-xs' : 'w-14 h-14 text-sm'
                } ${
                  mySeatIdx !== null && winnerSeatSet.has(mySeatIdx)
                    ? 'border-[#63e6be] ring-2 ring-[#63e6be]'
                    : isMyTurn
                      ? 'border-[#8cf0e4] ring-2 ring-[#6cbcf2]'
                      : mySeat.hasFolded
                        ? 'border-white/25 opacity-60'
                        : 'border-white/80'
                }`}
              >
                <span>{mySeat.avatar}</span>
                {mySeat.hasFolded ? (
                  <span className="poker-ribbon-blue absolute -bottom-2 px-2 py-[2px] rounded-full text-[8px] font-black tracking-wider">
                    FOLD
                  </span>
                ) : mySeat.isSittingOut ? (
                  <span className="poker-ribbon-gold absolute -bottom-2 px-2 py-[2px] rounded-full text-[7px] font-black tracking-wider whitespace-nowrap">
                    SIT OUT
                  </span>
                ) : mySeat.isAllIn ? (
                  <span className="poker-ribbon-pink absolute -bottom-2 px-2 py-[2px] rounded-full text-[8px] font-black tracking-wider whitespace-nowrap">
                    ALL-IN
                  </span>
                ) : null}
              </button>
              <span className="mt-2 text-[9px] font-bold text-white/75 whitespace-nowrap">
                {mySeat.displayName}
              </span>
            </div>
          )}

          {/* CIRCULAR GRADIENT COUNTDOWN TIMER RING BESIDE SEAT 1 (Reference "00" ring!) */}
          {!isWaitingSpectator && mySeat && (
            <div
              className={`absolute z-30 flex items-center gap-1.5 ${
                compact ? 'left-[22%] bottom-[-24px]' : 'left-[26%] bottom-[-32px]'
              }`}
            >
              {isMyTurn && state.turnDeadline ? (
                <div className="rounded-full bg-[#242e42]/80 p-0.5 shadow-lg">
                  <TurnGauge
                    deadline={state.turnDeadline}
                    totalMs={state.config.turnTimeoutMs}
                    variant="ring"
                    size={compact ? 38 : 50}
                  />
                </div>
              ) : (
                <div
                  className={`rounded-full bg-[#2c374e]/75 border border-white/15 flex items-center justify-center font-extrabold text-white/45 tabular-nums ${
                    compact ? 'w-9 h-9 text-[10px]' : 'w-12 h-12 text-xs'
                  }`}
                >
                  00
                </div>
              )}

              {isMyTurn && mySeat.timeBankRemainingMs > 0 && (
                <button
                  type="button"
                  onClick={() => void holdemUseTimeBank()}
                  title={`Time Bank (+${Math.ceil(mySeat.timeBankRemainingMs / 1000)}s, Key: T)`}
                  className="poker-console-key rounded-full px-2 py-1 text-[9px] font-black text-[#ffe6a3]"
                >
                  +{Math.ceil(mySeat.timeBankRemainingMs / 1000)}s
                </button>
              )}
            </div>
          )}

          {/* OPPONENT SEATS PERCHED AROUND OVAL RAIL */}
          {opponentSeats.map((seat, idx) => {
            const coords = getOpponentSeatPosition(opponentSeats.length, idx);
            const isActive =
              state.phase !== 'WAITING' &&
              state.phase !== 'SHOWDOWN' &&
              state.currentTurnSeat === seat.seatIndex;
            const isDealer = state.dealerSeat === seat.seatIndex && state.handNumber > 0;
            const isSB = state.smallBlindSeat === seat.seatIndex && state.handNumber > 0;
            const isBB = state.bigBlindSeat === seat.seatIndex && state.handNumber > 0;
            const isWinner = winnerSeatSet.has(seat.seatIndex);
            const settle = settlementBySeat.get(seat.seatIndex);

            return (
              <div
                key={seat.playerId}
                style={{ left: `${coords.x}%`, top: `${coords.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
              >
                <PokerSeatOrb
                  seat={seat}
                  seatNumber={seat.seatIndex + 1}
                  coords={coords}
                  compact={compact}
                  dense={isDenseTable}
                  isActive={isActive}
                  isDealer={isDealer}
                  isSB={isSB}
                  isBB={isBB}
                  isWinner={isWinner}
                  wonAmount={settle && settle.totalWon > 0 ? settle.totalWon : 0}
                  actionAnimKey={`${state.handNumber}-${seat.lastAction?.type ?? 'none'}-${seat.lastAction?.amount ?? 0}-${seat.hasFolded}`}
                  turnDeadline={isActive ? state.turnDeadline : null}
                  turnTimeoutMs={state.config.turnTimeoutMs}
                  cardStyle={cardStyle}
                  fourColor={fourColorDeck}
                  onOpenProfile={() =>
                    setProfileTarget({
                      playerId: seat.playerId,
                      username: seat.username,
                      displayName: seat.displayName,
                      avatar: seat.avatar,
                      chips: seat.stack,
                      isBot: seat.isBot,
                      botDifficulty: seat.botDifficulty,
                    })
                  }
                />
                {avatarBubbles[seat.playerId] && (
                  <AvatarSpeechBubble
                    text={avatarBubbles[seat.playerId]!.text}
                    compact={compact}
                    position={coords.y < 30 ? 'top' : coords.x < 45 ? 'left' : 'right'}
                  />
                )}
              </div>
            );
          })}
        </div>
      </main>

      {/* BOTTOM-LEFT HUD (Reference UI: Chat Orb + Recessed Chip Vault + Claymorphic Mint '+' Top-Up) */}
      <div
        className={`fixed z-30 flex items-center gap-2 ${
          compact ? 'bottom-2 left-2' : 'bottom-3.5 left-4 gap-3'
        }`}
      >
        <button
          type="button"
          onClick={() => setChatOpen((o) => !o)}
          aria-label="Table Chat"
          className={`poker-console-key relative rounded-2xl flex items-center justify-center text-[#eef3ff] shrink-0 ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          }`}
        >
          <svg
            width={compact ? 16 : 20}
            height={compact ? 16 : 20}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          {visibleChatMessages.length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#f06595] text-white text-[8px] font-black flex items-center justify-center">
              {visibleChatMessages.length}
            </span>
          )}
        </button>

        <QuickEmotePicker
          emotes={HOLDEM_QUICK_EMOTES}
          compact={compact}
          lang={lang}
          variant="holdem"
          onSend={(rx) => void sendChat(rx, true)}
        />

        {/* Reference Chip Stack Pill with Attached Claymorphic '+' Top-Up Button */}
        <div
          className={`flex items-center rounded-2xl bg-[#273247]/78 border border-white/14 shadow-lg overflow-hidden ${
            compact ? 'h-9 pl-2' : 'h-11 pl-3'
          }`}
        >
          <img
            src="/icons/chip-gold.png"
            alt=""
            width={512}
            height={512}
            className={compact ? 'w-5 h-5 object-contain mr-1.5' : 'w-6 h-6 object-contain mr-2'}
          />
          <span
            className={`font-black tabular-nums text-white pr-2.5 ${
              compact ? 'text-xs' : 'text-sm'
            }`}
          >
            {mySeat ? mySeat.stack.toLocaleString() : user.chips.toLocaleString()}
          </span>
          {!isWaitingSpectator && (
            <button
              type="button"
              onClick={openTopUpModal}
              disabled={!canTopUpNow}
              title={
                canTopUpNow
                  ? lang === 'id'
                    ? 'Top Up Stack Meja'
                    : 'Top Up Table Stack'
                  : lang === 'id'
                    ? 'Top-up tersedia antar hand atau setelah Fold'
                    : 'Top-up available between hands or after folding'
              }
              className={`ref-cta-btn-sm h-full flex items-center justify-center font-black disabled:opacity-40 ${
                compact ? 'w-8 text-base rounded-r-xl' : 'w-10 text-lg rounded-r-xl'
              }`}
            >
              +
            </button>
          )}
        </div>
      </div>

      {/* BOTTOM-RIGHT SCULPTED POKER BETTING CONSOLE (Reference UI: Bet Box + Rainbow Slider + MIN/1/2/POT/MAX + Fold/CHECK/CALL/Raise!) */}
      <div
        className={`fixed z-30 flex flex-col items-end ${
          compact ? 'bottom-2 right-2 w-[174px] gap-1.5' : 'bottom-3.5 right-4 w-[248px] gap-2'
        }`}
      >
        {isWaitingSpectator ? (
          <div className="poker-console-box rounded-2xl p-3 w-full space-y-1.5 text-center">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 text-[#ffe6a3] text-[10px] font-black">
              WAITING
            </span>
            <p className="text-[11px] text-[#e6eeff] font-semibold leading-snug">
              {lang === 'id'
                ? 'Hand berlangsung — kamu otomatis duduk di hand berikutnya.'
                : 'Hand in progress — seated automatically next hand.'}
            </p>
          </div>
        ) : mySeat && mySeat.stack === 0 && (state.phase === 'WAITING' || state.phase === 'SHOWDOWN') ? (
          <div className="poker-console-box rounded-2xl p-3 w-full space-y-2 text-center">
            <p className="text-xs font-bold text-[#ffb8cb]">
              {lang === 'id' ? 'Chip meja habis!' : 'Out of table chips!'}
            </p>
            {canTopUpNow && (
              <button
                type="button"
                onClick={openTopUpModal}
                className="w-full ref-cta-btn-sm min-h-[34px] rounded-xl text-xs font-extrabold uppercase"
              >
                {lang === 'id' ? 'Top Up Stack' : 'Rebuy / Top Up'}
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Status pill above console when waiting for another seat OR glowing YOUR TURN */}
            {isMyTurn ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#63e6be]/20 border border-[#63e6be]/75 text-[#98f0e0] text-[9px] font-black uppercase tracking-wider animate-pulse">
                <span className="w-1.5 h-1.5 rounded-full bg-[#63e6be]" />
                {lang === 'id' ? 'Giliran Kamu' : 'Your Turn'}
              </span>
            ) : state.phase !== 'WAITING' &&
              state.phase !== 'SHOWDOWN' &&
              state.currentTurnSeat !== null ? (
              <span className="px-2.5 py-0.5 rounded-full bg-[#242e42]/80 border border-white/12 text-[10px] font-semibold text-[#cfe0ff] truncate max-w-full">
                {lang === 'id' ? 'Giliran ' : 'Turn: '}
                <strong className="text-white">
                  {state.seats[state.currentTurnSeat]?.displayName ?? ''}
                </strong>
              </span>
            ) : null}

            {/* Upper Frosted Bet Display + Cyan-to-Pink Gradient Slider */}
            <div
              className={`poker-console-box w-full rounded-2xl flex flex-col items-center justify-center transition-opacity ${
                compact ? 'px-2.5 py-2 gap-1.5' : 'px-4 py-3 gap-2.5'
              } ${canBetOrRaise ? 'opacity-100' : 'opacity-45'}`}
            >
              <div className="flex items-center justify-center gap-1">
                <span
                  className={`font-light tracking-wide text-white/95 tabular-nums ${
                    compact ? 'text-sm' : 'text-xl'
                  }`}
                >
                  {displayBetAmount.toLocaleString()}
                </span>
                <span className="text-[#63e6be] font-black text-xs">⚡</span>
              </div>

              <input
                type="range"
                disabled={!canBetOrRaise || sliderMax <= sliderMin}
                min={sliderMin}
                max={sliderMax}
                step={Math.max(10, state.config.smallBlind)}
                value={Math.min(sliderMax, Math.max(sliderMin, displayBetAmount))}
                onChange={(e) => setBetAmount(Number(e.target.value))}
                aria-label="Bet amount slider"
                style={{ '--slider-pct': `${sliderPct}%` } as CSSProperties}
                className="poker-bet-slider w-full disabled:cursor-not-allowed"
              />
            </div>

            {/* Middle Row: 4 Frosted Quick-Bet Preset Keys (MIN | 1/2 | POT | MAX) */}
            <div className={`w-full grid grid-cols-4 ${compact ? 'gap-1' : 'gap-1.5'}`}>
              {(
                [
                  ['MIN', () => applyQuickBet(legal?.minBetOrRaiseTo ?? state.config.bigBlind)],
                  ['1/2', () => applyQuickBet(potHalf)],
                  ['POT', () => applyQuickBet(potFull)],
                  ['MAX', () => applyQuickBet(legal?.maxBetOrRaiseTo ?? state.config.maxBuyIn)],
                ] as const
              ).map(([label, handler]) => (
                <button
                  key={label}
                  type="button"
                  disabled={!canBetOrRaise}
                  onClick={handler}
                  className={`poker-console-key rounded-xl font-bold uppercase tracking-wide text-white/90 disabled:opacity-35 ${
                    compact ? 'h-7 text-[9px]' : 'h-10 text-[11px]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Bottom Row: 4 Primary Action Keys (Coral-Pink Fold | CHECK | CALL | Mint-Blue Bet/Raise) */}
            <div
              className={`w-full grid grid-cols-4 rounded-2xl ${
                compact ? 'gap-1' : 'gap-1.5'
              } ${isMyTurn ? 'p-0.5 animate-poker-turn-pulse' : ''}`}
            >
              {/* Fold (Coral-Pink Arrow Pill matching reference) */}
              <button
                type="button"
                data-sfx="none"
                disabled={!isMyTurn || !legal?.canFold || submitting}
                onClick={() => void doAction('fold')}
                title="Fold (Key: F)"
                className={`sculpt-btn-pink rounded-xl font-black flex flex-col items-center justify-center leading-none disabled:opacity-30 ${
                  compact ? 'h-9 text-[9px]' : 'h-12 text-[11px]'
                }`}
              >
                <svg
                  width={compact ? 14 : 18}
                  height={compact ? 14 : 18}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M19 7v4H9.83l2.58-2.59L11 7l-5 5 5 5 1.41-1.41L9.83 13H21V7z" />
                </svg>
                {!compact && <span className="text-[8px] opacity-90 mt-0.5">FOLD</span>}
              </button>

              {/* CHECK Key */}
              <button
                type="button"
                data-sfx="none"
                disabled={!isMyTurn || !legal?.canCheck || submitting}
                onClick={() => void doAction('check')}
                title="Check (Key: C / Space)"
                className={`poker-console-key rounded-xl font-extrabold uppercase tracking-wide flex flex-col items-center justify-center leading-tight disabled:opacity-30 ${
                  compact ? 'h-9 text-[8px]' : 'h-12 text-[10px]'
                } ${isMyTurn && legal?.canCheck ? 'text-white ring-1 ring-[#98f0e0]/60' : 'text-white/75'}`}
              >
                <span>CHECK</span>
              </button>

              {/* CALL Key */}
              <button
                type="button"
                data-sfx="none"
                disabled={!isMyTurn || !legal?.canCall || submitting}
                onClick={() => void doAction('call')}
                title="Call (Key: C / Space)"
                className={`poker-console-key rounded-xl font-extrabold uppercase tracking-wide flex flex-col items-center justify-center leading-tight disabled:opacity-30 ${
                  compact ? 'h-9 text-[8px]' : 'h-12 text-[10px]'
                } ${isMyTurn && legal?.canCall ? 'text-[#98f0e0] ring-1 ring-[#6cbcf2]/65' : 'text-white/75'}`}
              >
                <span>CALL</span>
                {isMyTurn && legal?.canCall && (
                  <span className="text-[8px] text-[#ffe6a3] tabular-nums">
                    {formatShortChips(legal.callAmount)}
                  </span>
                )}
              </button>

              {/* BET / RAISE / ALL-IN (Claymorphic Mint-to-Blue Arrow Pill matching reference) */}
              <button
                type="button"
                data-sfx="none"
                disabled={!canConfirmAgg || submitting}
                onClick={() => {
                  if (!legal) return;
                  if (betAmount >= legal.maxBetOrRaiseTo && legal.canAllIn) {
                    void doAction('all_in');
                  } else if (legal.canBet) {
                    void doAction('bet', betAmount);
                  } else if (legal.canRaise) {
                    void doAction('raise', betAmount);
                  } else if (legal.canAllIn) {
                    void doAction('all_in');
                  }
                }}
                title="Bet / Raise / All-In (Key: R / Enter)"
                className={`ref-cta-btn-sm rounded-xl font-black flex flex-col items-center justify-center leading-none disabled:opacity-30 ${
                  compact ? 'h-9 text-[8px]' : 'h-12 text-[10px]'
                }`}
              >
                <svg
                  width={compact ? 14 : 18}
                  height={compact ? 14 : 18}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M5 17v-4h9.17l-2.58 2.59L13 17l5-5-5-5-1.41 1.41L14.17 11H3v6z" />
                </svg>
                {!compact && (
                  <span className="text-[8px] font-black mt-0.5 uppercase">
                    {legal && betAmount >= legal.maxBetOrRaiseTo
                      ? 'ALL-IN'
                      : legal?.canBet
                        ? 'BET'
                        : 'RAISE'}
                  </span>
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {/* HAND HISTORY DRAWER */}
      {historyOpen && (
        <aside
          aria-label="Hand History"
          className={`fixed left-3 z-40 w-80 max-w-[calc(100vw-1.5rem)] glass-panel rounded-2xl flex flex-col overflow-hidden max-h-[68dvh] ${
            compact ? 'top-12' : 'top-16'
          }`}
        >
          <div className="px-3.5 py-2 bg-black/20 border-b border-white/12 flex items-center justify-between">
            <span className="text-xs font-black text-white">
              {lang === 'id' ? 'Riwayat Hand Terakhir' : 'Recent Hand History'}
            </span>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="text-xs text-white/70 hover:text-white px-1.5"
            >
              ✕
            </button>
          </div>
          <div className="flex-1 overflow-y-auto no-scrollbar divide-y divide-white/10 p-2.5 space-y-2 text-xs">
            {state.handHistory.length === 0 ? (
              <p className="text-white/55 text-center py-6">
                {lang === 'id' ? 'Belum ada hand selesai.' : 'No completed hands yet.'}
              </p>
            ) : (
              state.handHistory.map((h) => (
                <div key={`${h.handNumber}-${h.timestamp}`} className="pt-2 first:pt-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-[#98f0e0]">Hand #{h.handNumber}</span>
                    <span className="font-extrabold text-[#ffe6a3] tabular-nums">
                      Pot {h.totalPot.toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-white font-semibold truncate">
                    {h.winnerNames.join(', ')}
                    {h.wonByFold
                      ? ' (Fold Win)'
                      : h.winningHandLabel
                        ? ` — ${h.winningHandLabel}`
                        : ''}
                  </p>
                  {h.communityCards.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {h.communityCards.map((c) => (
                        <MiniPokerPill key={c} cardId={c} />
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* FLOATING CHAT DRAWER */}
      {chatOpen && (
        <aside
          aria-label="Poker Chat"
          className={`fixed left-3 z-40 w-72 max-w-[calc(100vw-1.5rem)] glass-panel rounded-2xl flex flex-col overflow-hidden ${
            compact ? 'bottom-12 max-h-[calc(100dvh-4.5rem)]' : 'bottom-16'
          }`}
        >
          <div className="px-3 py-2 bg-black/20 border-b border-white/15 flex items-center justify-between">
            <span className="text-xs font-bold">Table Chat</span>
            <button type="button" onClick={() => setChatOpen(false)} className="text-xs text-white/70 px-1">
              ✕
            </button>
          </div>
          <div className={`${compact ? 'h-28' : 'h-40'} overflow-y-auto p-2.5 space-y-1.5 text-xs`}>
            {visibleChatMessages.length === 0 ? (
              <p className="text-white/55 text-center py-4">No messages yet.</p>
            ) : (
              visibleChatMessages.map((m) => (
                <div key={m.id} className="leading-snug">
                  <span className="font-bold text-[#74c0fc]">{m.senderName}: </span>
                  <span className="text-[#f1f5ff]">{m.text}</span>
                </div>
              ))
            )}
          </div>
          <div className="px-2.5 pb-1.5 flex flex-wrap gap-1">
            {QUICK_REACTIONS.map((rx) => (
              <button
                key={rx}
                type="button"
                onClick={() => void sendChat(rx, true)}
                className="px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/20 text-[10px] font-semibold"
              >
                {rx}
              </button>
            ))}
          </div>
          <form onSubmit={handleChatSubmit} className="p-2 border-t border-white/15 flex gap-1.5">
            <input
              type="text"
              maxLength={140}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Write a message..."
              className="flex-1 min-h-[32px] px-2.5 rounded-xl bg-[#222c3f]/90 border border-white/15 text-xs text-white placeholder-white/45"
            />
            <button type="submit" className="ref-cta-btn-sm min-h-[32px] px-3 rounded-xl text-xs font-extrabold">
              Send
            </button>
          </form>
        </aside>
      )}

      {/* TOP-UP MODAL */}
      {topUpOpen && mySeat && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTopUpOpen(false);
          }}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <form onSubmit={submitTopUp} className="glass-panel rounded-3xl max-w-sm w-full p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">
                {lang === 'id' ? 'Top Up Chip Meja' : 'Top Up Table Stack'}
              </h2>
              <button
                type="button"
                onClick={() => setTopUpOpen(false)}
                className="sculpt-btn min-h-[28px] px-3 rounded-full text-xs font-bold"
              >
                ✕
              </button>
            </div>
            <div className="text-xs text-[#cfe0ff] space-y-1">
              <p>
                Current Stack: <strong className="text-[#ffe6a3]">{mySeat.stack.toLocaleString()}</strong>
              </p>
              <p>
                Max Buy-In: <strong className="text-white">{state.config.maxBuyIn.toLocaleString()}</strong>
              </p>
              <p>
                Wallet Balance: <strong className="text-[#98f0e0]">{user.chips.toLocaleString()}</strong>
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Add Chips:</span>
                <span className="text-[#98f0e0] tabular-nums">+{topUpAmount.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={Math.min(state.config.bigBlind, maxAllowedTopUp)}
                max={maxAllowedTopUp}
                step={Math.max(100, state.config.smallBlind)}
                value={topUpAmount}
                onChange={(e) => setTopUpAmount(Number(e.target.value))}
                className="w-full accent-[#63e6be]"
              />
            </div>
            <button type="submit" className="w-full ref-cta-btn min-h-[40px] rounded-2xl text-xs font-extrabold uppercase">
              Confirm Top Up
            </button>
          </form>
        </div>
      )}

      {/* POKER HAND RANKINGS QUICK REFERENCE */}
      {rankingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRankingsOpen(false);
          }}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <div className="glass-panel rounded-3xl max-w-md w-full p-5 space-y-3 max-h-[88dvh] overflow-y-auto no-scrollbar">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">
                {lang === 'id' ? 'Urutan Tangan Texas Hold’em' : "Texas Hold'em Hand Rankings"}
              </h2>
              <button
                type="button"
                onClick={() => setRankingsOpen(false)}
                className="sculpt-btn min-h-[28px] px-3 rounded-full text-xs font-bold"
              >
                Close
              </button>
            </div>
            <div className="divide-y divide-white/10 text-xs">
              {POKER_RANKINGS.map((r, i) => (
                <div key={r.name} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    <span className="text-[#98f0e0] mr-1.5">{i + 1}.</span>
                    {r.name}
                  </span>
                  <span className="font-mono text-[11px] text-[#ffe6a3]">{r.sample}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* KEYBOARD SHORTCUTS MODAL */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShortcutsOpen(false);
          }}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <div className="glass-panel rounded-3xl max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">Poker Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="sculpt-btn min-h-[28px] px-3 rounded-full text-xs font-bold"
              >
                Close
              </button>
            </div>
            <div className="divide-y divide-white/10 text-xs">
              {(
                [
                  ['F', 'Fold'],
                  ['C / Space', 'Check or Call'],
                  ['R / Enter', 'Bet / Raise / All-In'],
                  ['A', 'Set Bet Slider to All-In'],
                  ['T', 'Activate Time Bank'],
                  ['?', 'Toggle Shortcuts Help'],
                  ['Esc', 'Close active dialog'],
                ] as const
              ).map(([k, desc]) => (
                <div key={k} className="py-1.5 flex items-center justify-between">
                  <span className="text-[#dce6fa]">{desc}</span>
                  <kbd className="px-2 py-0.5 rounded-lg bg-[#242e42] border border-white/20 font-mono text-[11px] font-bold text-[#98f0e0]">
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* REPORT PLAYER MODAL */}
      {reportTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <form onSubmit={handleSubmitReport} className="glass-panel rounded-3xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">Report {reportTarget.displayName}</h2>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-xs font-bold"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setReportReason(r.id)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-xs font-bold border text-left ${
                    reportReason === r.id
                      ? 'bg-[#d4447c]/35 border-[#ff87a6] text-white'
                      : 'bg-[#242e42]/75 border-white/12 text-white/75'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              maxLength={240}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details..."
              className="w-full sculpt-input rounded-2xl p-2.5 text-xs resize-none"
            />
            <button
              type="submit"
              disabled={reportBusy}
              className="w-full sculpt-btn-pink min-h-[38px] rounded-2xl text-xs font-black"
            >
              {reportBusy ? 'Sending...' : 'Submit Report'}
            </button>
          </form>
        </div>
      )}

      {profileTarget && (
        <PlayerProfileModal
          target={profileTarget}
          compact={compact}
          onClose={() => setProfileTarget(null)}
          onReport={(tTarget) => setReportTarget(tTarget)}
        />
      )}
      {showMyProfile && <ProfileModal compact={compact} onClose={() => setShowMyProfile(false)} />}
      {showInviteModal && (
        <InvitePlayerModal
          roomId={activeHoldemRoom.roomId}
          roomName={activeHoldemRoom.name}
          inviteCode={activeHoldemRoom.inviteCode}
          compact={compact}
          onClose={() => setShowInviteModal(false)}
        />
      )}
    </div>
  );
}

/**
 * Inward street bet chip pill (matching reference: stacked chip icon + amount).
 */
function BetChipBadge({ amount, compact }: { amount: number; compact: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-[#242e42]/85 border border-white/15 font-bold text-[#dbe6ff] tabular-nums shadow ${
        compact ? 'px-1.5 py-[2px] text-[8px]' : 'px-2 py-0.5 text-[10px]'
      }`}
    >
      <img
        src="/icons/chip-gold.png"
        alt=""
        width={512}
        height={512}
        className={compact ? 'w-3 h-3 object-contain' : 'w-4 h-4 object-contain'}
      />
      <span>{formatShortChips(amount)}</span>
    </span>
  );
}

/**
 * Reference-styled Opponent Seat Orb perched directly on the oval rail:
 * - Circular framed avatar + seat number / name + stack
 * - Two subtle glowing mint dots when holding active hole cards
 * - Reference action ribbon (CHECK pink, FOLD blue, RAISE/BET gold) across bottom edge
 * - Inward bet chip stack & revealed showdown cards cleanly facing toward the center felt!
 */
function PokerSeatOrb({
  seat,
  seatNumber,
  coords,
  compact,
  dense,
  isActive,
  isDealer,
  isSB,
  isBB,
  isWinner,
  wonAmount,
  actionAnimKey,
  turnDeadline,
  turnTimeoutMs,
  cardStyle,
  fourColor,
  onOpenProfile,
}: {
  seat: HoldemClientSeat;
  seatNumber: number;
  coords: { x: number; y: number };
  compact: boolean;
  dense: boolean;
  isActive: boolean;
  isDealer: boolean;
  isSB: boolean;
  isBB: boolean;
  isWinner: boolean;
  wonAmount: number;
  actionAnimKey: string;
  turnDeadline: number | null;
  turnTimeoutMs: number;
  cardStyle: 'modern' | 'classic';
  fourColor: boolean;
  onOpenProfile: () => void;
}) {
  const ribbon = (() => {
    if (seat.isSittingOut) return { text: 'SIT OUT', cls: 'poker-ribbon-gold' };
    if (seat.hasFolded) return { text: 'FOLD', cls: 'poker-ribbon-blue' };
    if (seat.isAllIn) return { text: 'ALL-IN', cls: 'poker-ribbon-pink' };
    if (!seat.isConnected)
      return { text: seat.isBot ? 'AUTO' : 'OFF', cls: 'poker-ribbon-gold' };
    if (!seat.lastAction) return null;
    switch (seat.lastAction.type) {
      case 'check':
        return { text: 'CHECK', cls: 'poker-ribbon-pink' };
      case 'call':
        return { text: `CALL ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'poker-ribbon-blue' };
      case 'bet':
        return { text: `BET ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'poker-ribbon-gold' };
      case 'raise':
        return { text: `RAISE ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'poker-ribbon-gold' };
      case 'sb':
        return { text: `SB ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'bg-[#2a364e] text-[#a5d8ff] border border-white/15' };
      case 'bb':
        return { text: `BB ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'bg-[#2a364e] text-[#ffe6a3] border border-white/15' };
      default:
        return null;
    }
  })();

  // Determine inward offset direction toward table center (50, 50) for bet chips & showdown cards
  const inwardClass =
    coords.y <= 20
      ? 'top-full left-1/2 -translate-x-1/2 mt-1.5'
      : coords.y >= 88
        ? 'bottom-full left-1/2 -translate-x-1/2 mb-1.5'
        : coords.x < 50
          ? 'left-full top-1/2 -translate-y-1/2 ml-2'
          : 'right-full top-1/2 -translate-y-1/2 mr-2';

  // Ultra-slim horizontal pill mode for 7–9 player tables on phones (~42px tall -> zero overlap!)
  if (compact && dense) {
    return (
      <div className="relative flex flex-col items-center">
        {seat.revealedCards && seat.revealedCards.length === 2 && (
          <div className="flex items-center -space-x-2 mb-0.5 scale-[0.78] origin-bottom animate-show-reveal">
            {seat.revealedCards.map((cid) => (
              <PlayingCard
                key={cid}
                cardId={cid}
                size="xs"
                cardStyle={cardStyle}
                fourColor={fourColor}
              />
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onOpenProfile}
          className={`relative flex items-center gap-1 rounded-full bg-[#242e42]/92 border px-1.5 py-0.5 shadow-lg transition-transform ${
            isWinner
              ? 'border-[#63e6be] ring-1 ring-[#63e6be] scale-105'
              : isActive
                ? 'border-[#74c0fc] ring-1 ring-[#74c0fc] scale-105'
                : seat.hasFolded || seat.isSittingOut
                  ? 'border-white/15 opacity-55'
                  : 'border-white/30'
          }`}
        >
          <div className="relative shrink-0">
            {isActive && turnDeadline ? (
              <TurnGauge deadline={turnDeadline} totalMs={turnTimeoutMs} variant="ring" size={26} />
            ) : (
              <span className="w-6 h-6 rounded-full bg-[#303d56] border border-white/30 flex items-center justify-center text-[8px] font-black text-white">
                {seat.avatar}
              </span>
            )}
            {isDealer && (
              <span className="poker-dealer-coin absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full text-[7px] font-black flex items-center justify-center">
                D
              </span>
            )}
          </div>

          <div className="text-left leading-tight max-w-[54px] pr-0.5">
            <p className="text-[8px] font-bold text-white truncate">{seat.displayName}</p>
            <p className="text-[7px] font-black text-[#8be8e5] tabular-nums">
              {formatShortChips(seat.stack)}
            </p>
          </div>

          {seat.hasCards && !seat.hasFolded && !seat.revealedCards && (
            <span className="flex flex-col gap-0.5 shrink-0" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[#63e6be] shadow-[0_0_4px_#63e6be]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#63e6be] shadow-[0_0_4px_#63e6be]" />
            </span>
          )}
        </button>

        {isWinner && wonAmount > 0 ? (
          <span className="animate-poker-action-pop -mt-0.5 px-1.5 py-[2px] rounded-full bg-[#12382c]/95 border border-[#63e6be] text-[#63e6be] text-[7px] font-black whitespace-nowrap">
            +{formatShortChips(wonAmount)}
          </span>
        ) : ribbon ? (
          <span
            key={actionAnimKey}
            className={`animate-poker-action-pop -mt-0.5 px-1.5 py-[2px] rounded-full text-[7px] font-black whitespace-nowrap ${ribbon.cls}`}
          >
            {ribbon.text}
          </span>
        ) : null}

        {seat.currentBet > 0 && (
          <div className={`pointer-events-none absolute ${inwardClass}`}>
            <BetChipBadge amount={seat.currentBet} compact />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex flex-col items-center">
      {/* Subtle Seat Number & Name above orb */}
      <span className="text-[9px] font-semibold text-white/65 leading-none mb-0.5 truncate max-w-[92px]">
        {seatNumber} • {seat.displayName}
      </span>

      {/* Circular Framed Avatar Orb Perched on Rail */}
      <button
        type="button"
        onClick={onOpenProfile}
        className={`relative rounded-full flex items-center justify-center font-black shadow-lg transition-transform hover:scale-105 ${
          compact ? 'w-9 h-9 text-[10px]' : dense ? 'w-11 h-11 text-xs' : 'w-13 h-13 text-sm'
        } ${
          isWinner
            ? 'bg-[#1a3e38] ring-2 ring-[#63e6be] border-2 border-[#98f0e0] scale-105'
            : isActive
              ? 'bg-[#2a3954] ring-2 ring-[#74c0fc] border-2 border-white scale-105'
              : seat.hasFolded || seat.isSittingOut
                ? 'bg-[#242c3e]/85 border-2 border-white/25 opacity-60'
                : 'bg-[#2c3850] border-2 border-white/80'
        }`}
      >
        {isActive && turnDeadline ? (
          <TurnGauge
            deadline={turnDeadline}
            totalMs={turnTimeoutMs}
            variant="ring"
            size={compact ? 36 : dense ? 44 : 52}
          />
        ) : (
          <span className="text-[#eef3ff]">{seat.avatar}</span>
        )}

        {/* Dealer Coin / SB / BB */}
        {isDealer ? (
          <span className="poker-dealer-coin absolute -top-1 -right-1 w-4 h-4 rounded-full text-[9px] font-black flex items-center justify-center">
            D
          </span>
        ) : isSB || isBB ? (
          <span className="absolute -top-1 -right-1 px-1 h-4 rounded-full bg-[#242e42] border border-white/30 text-[#a5d8ff] text-[7px] font-black flex items-center justify-center">
            {isSB ? 'SB' : 'BB'}
          </span>
        ) : null}

        {/* Reference-Style Action Ribbon across bottom edge of avatar orb */}
        {isWinner && wonAmount > 0 ? (
          <span className="animate-poker-action-pop absolute -bottom-2 px-2 py-0.5 rounded-full bg-[#12382c] border border-[#63e6be] text-[#63e6be] text-[8px] font-black whitespace-nowrap shadow">
            +{formatShortChips(wonAmount)}
          </span>
        ) : ribbon ? (
          <span
            key={actionAnimKey}
            className={`animate-poker-action-pop absolute -bottom-2 px-2.5 py-0.5 rounded-full text-[8px] font-black tracking-wider whitespace-nowrap ${ribbon.cls}`}
          >
            {ribbon.text}
          </span>
        ) : null}
      </button>

      {/* Compact Stack Readout below ribbon */}
      <span className="mt-2.5 px-2 py-[2px] rounded-full bg-[#242e42]/80 border border-white/10 text-[9px] font-bold text-[#8be8e5] tabular-nums">
        {formatShortChips(seat.stack)}
      </span>

      {/* INWARD FELT ELEMENTS (Reference: 2 Green Active-Card Dots, Bet Chip Stack, or Showdown Revealed Cards!) */}
      <div className={`pointer-events-none absolute flex flex-col items-center gap-1 ${inwardClass}`}>
        {seat.hasCards && !seat.hasFolded && !seat.revealedCards && (
          <div className="flex items-center gap-1" aria-hidden="true">
            <span className="w-2 h-2 rounded-full bg-[#63e6be] shadow-[0_0_6px_rgba(99,230,190,0.9)]" />
            <span className="w-2 h-2 rounded-full bg-[#63e6be] shadow-[0_0_6px_rgba(99,230,190,0.9)]" />
          </div>
        )}

        {seat.currentBet > 0 && <BetChipBadge amount={seat.currentBet} compact={compact} />}

        {seat.revealedCards && seat.revealedCards.length === 2 && (
          <div className="flex flex-col items-center gap-0.5 animate-show-reveal">
            <div className="flex items-center -space-x-1.5">
              {seat.revealedCards.map((cid) => (
                <PlayingCard
                  key={cid}
                  cardId={cid}
                  size="xs"
                  cardStyle={cardStyle}
                  fourColor={fourColor}
                />
              ))}
            </div>
            {seat.revealedLabel && (
              <span className="px-1.5 py-[2px] rounded-full bg-[#242e42]/95 border border-white/20 text-[#dbe6ff] text-[8px] font-bold whitespace-nowrap">
                {seat.revealedLabel.split(' (')[0]}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function HoldemDealingOverlay({ targets }: { targets: Array<{ x: number; y: number }> }) {
  const packets: Array<{ id: string; ex: string; ey: string; rot: string; delay: number }> = [];
  let step = 0;
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      const rot = t.x < 50 ? '-14deg' : t.x > 50 ? '14deg' : round === 0 ? '-6deg' : '6deg';
      packets.push({
        id: `${round}-${i}`,
        ex: `${t.x}%`,
        ey: `${t.y}%`,
        rot,
        delay: step * 68,
      });
      step++;
    }
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-visible"
      aria-hidden="true"
    >
      <div className="animate-deal-deck absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 w-9 h-12 sm:w-11 sm:h-15 rounded-lg bg-[#394660] border-2 border-[#74c0fc] shadow-lg flex items-center justify-center">
        <span className="text-[#74c0fc] text-sm font-black">♠</span>
      </div>

      {packets.map((pkt) => (
        <div
          key={pkt.id}
          className="animate-poker-deal-packet w-7 h-10 sm:w-8 sm:h-11 rounded-md bg-gradient-to-br from-[#4b5b7a] to-[#2c3850] border border-[#98f0e0]/80 shadow-md"
          style={
            {
              animationDelay: `${pkt.delay}ms`,
              '--pkt-ex': pkt.ex,
              '--pkt-ey': pkt.ey,
              '--pkt-rot': pkt.rot,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function HoldemChipFlightOverlay({
  result,
  mySeatIdx,
  opponentSeats,
  compact,
}: {
  result: HoldemHandResult;
  mySeatIdx: number | null;
  opponentSeats: HoldemClientSeat[];
  compact: boolean;
}) {
  const winnerSeats = [...new Set(result.pots.flatMap((p) => p.winnerSeats))];
  const chips: Array<{ id: string; ex: string; ey: string; delay: number }> = [];

  for (const wSeat of winnerSeats) {
    let target = { x: 50, y: 98 };
    if (wSeat !== mySeatIdx) {
      const oppIdx = opponentSeats.findIndex((s) => s.seatIndex === wSeat);
      if (oppIdx >= 0) {
        target = getOpponentSeatPosition(opponentSeats.length, oppIdx);
      }
    }
    for (let i = 0; i < 6; i++) {
      chips.push({
        id: `win-${wSeat}-${i}`,
        ex: `${target.x}%`,
        ey: `${target.y}%`,
        delay: i * 75,
      });
    }
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-visible"
      aria-hidden="true"
    >
      {chips.map((c) => (
        <img
          key={c.id}
          src="/icons/chip-gold.png"
          alt=""
          width={512}
          height={512}
          className={`animate-chip-fly object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] ${
            compact ? 'w-5 h-5' : 'w-7 h-7'
          }`}
          style={
            {
              animationDelay: `${c.delay}ms`,
              '--chip-sx': '50%',
              '--chip-sy': '38%',
              '--chip-ex': c.ex,
              '--chip-ey': c.ey,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function MiniPokerPill({ cardId }: { cardId: StandardCardId }) {
  const suit = cardId.slice(-1);
  const rank = cardId.slice(0, -1);
  const sym = suit === 'D' ? '♦' : suit === 'C' ? '♣' : suit === 'H' ? '♥' : '♠';
  const color =
    suit === 'H'
      ? 'text-[#ff87a6]'
      : suit === 'D'
        ? 'text-[#74c0fc]'
        : suit === 'C'
          ? 'text-[#63e6be]'
          : 'text-[#e8effd]';
  return (
    <span className={`px-1.5 py-0.5 rounded bg-[#2a3449] border border-white/15 font-mono text-[10px] font-bold ${color}`}>
      {rank}
      {sym}
    </span>
  );
}

/**
 * Clean clockwise oval rail coordinates (% left, % top) for 1..9 seats.
 * 5 opponents (6-Max) matches the exact reference seat geometry:
 * Seat 2 (mid-left), Seat 3 (top-left), Seat 4 (top-center), Seat 5 (top-right), Seat 6 (mid-right).
 */
function getOpponentSeatPosition(count: number, idx: number): { x: number; y: number } {
  const presets: Record<number, Array<{ x: number; y: number }>> = {
    1: [{ x: 50, y: 1 }],
    2: [
      { x: 24, y: 8 },
      { x: 76, y: 8 },
    ],
    3: [
      { x: 3, y: 50 },
      { x: 50, y: 1 },
      { x: 97, y: 50 },
    ],
    4: [
      { x: 4, y: 60 },
      { x: 22, y: 7 },
      { x: 78, y: 7 },
      { x: 96, y: 60 },
    ],
    5: [
      { x: 3, y: 62 },
      { x: 14, y: 11 },
      { x: 50, y: 1 },
      { x: 86, y: 11 },
      { x: 97, y: 62 },
    ],
    6: [
      { x: 6, y: 74 },
      { x: 4, y: 28 },
      { x: 32, y: 1 },
      { x: 68, y: 1 },
      { x: 96, y: 28 },
      { x: 94, y: 74 },
    ],
    7: [
      { x: 8, y: 82 },
      { x: 2, y: 44 },
      { x: 20, y: 8 },
      { x: 50, y: 0 },
      { x: 80, y: 8 },
      { x: 98, y: 44 },
      { x: 92, y: 82 },
    ],
    8: [
      { x: 11, y: 86 },
      { x: 2, y: 51 },
      { x: 15, y: 14 },
      { x: 38, y: 0 },
      { x: 62, y: 0 },
      { x: 85, y: 14 },
      { x: 98, y: 51 },
      { x: 89, y: 86 },
    ],
    9: [
      { x: 50, y: 98 },
      { x: 11, y: 86 },
      { x: 2, y: 51 },
      { x: 15, y: 14 },
      { x: 38, y: 0 },
      { x: 62, y: 0 },
      { x: 85, y: 14 },
      { x: 98, y: 51 },
      { x: 89, y: 86 },
    ],
  };

  const list = presets[Math.max(1, Math.min(9, count))] ?? presets[5]!;
  return list[idx % list.length]!;
}

function formatShortChips(amount: number): string {
  if (amount >= 1_000_000) {
    const m = amount / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (amount >= 1_000) {
    const k = amount / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return amount.toLocaleString();
}
