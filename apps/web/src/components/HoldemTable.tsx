import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  HoldemActionType,
  HoldemClientSeat,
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

  const state = activeHoldemRoom?.state;
  const legal = state?.legalActions ?? null;

  // Keep slider initialized to minBetOrRaiseTo whenever turn or legal bounds change
  useEffect(() => {
    if (!legal) return;
    if (legal.canBet || legal.canRaise) {
      setBetAmount((prev) => {
        if (prev >= legal.minBetOrRaiseTo && prev <= legal.maxBetOrRaiseTo) return prev;
        return legal.minBetOrRaiseTo;
      });
    }
  }, [legal?.minBetOrRaiseTo, legal?.maxBetOrRaiseTo, legal?.canBet, legal?.canRaise, state?.version]);

  // Desktop keyboard shortcuts ref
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

  // Arrange opponent seats clockwise starting from viewer's seat (or all seats if spectator)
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
          ? 'Top-up tersedia di antara ronde atau setelah Fold.'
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

  // Update desktop keyboard shortcuts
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

  const primaryAggLabel =
    legal && (betAmount >= legal.maxBetOrRaiseTo || (!legal.canBet && !legal.canRaise))
      ? `All-In ${formatShortChips(legal.allInTo)}`
      : legal?.canBet
        ? `Bet ${formatShortChips(betAmount)}`
        : `Raise ${formatShortChips(betAmount)}`;

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] w-full overflow-hidden relative flex flex-col justify-between select-none text-[#f1f5ff] ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* TOP-LEFT SCULPTED CLUSTER (Menu, Home, Hand History, Rankings) */}
      <div
        className={`fixed z-30 flex items-center gap-1.5 ${
          compact ? 'top-2 left-2.5' : 'top-4 left-4 gap-2'
        }`}
      >
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Table Settings"
          className={`sculpt-btn rounded-full flex items-center justify-center text-[#eef3ff] ${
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
            <line x1="4" y1="17" x2="15" y2="17" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => void leaveRoom()}
          aria-label={t.leaveTable}
          title={t.leaveTable}
          className={`sculpt-btn rounded-full flex items-center justify-center text-[#eef3ff] ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          }`}
        >
          <svg
            width={compact ? 16 : 19}
            height={compact ? 16 : 19}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 10.5L12 3l9 7.5" />
            <path d="M5 10v10h14V10" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => setHistoryOpen((o) => !o)}
          title={lang === 'id' ? 'Riwayat Tangan (Hand History)' : 'Hand History'}
          className={`sculpt-btn relative rounded-full flex items-center justify-center text-[#eef3ff] ${
            compact ? 'w-9 h-9 text-[10px]' : 'w-11 h-11 text-xs'
          } ${historyOpen ? 'ring-2 ring-[#63e6be]/80' : ''}`}
        >
          <span className="font-black">H</span>
          {state.handHistory.length > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#6cbcf2] text-[#0f2033] text-[9px] font-black flex items-center justify-center">
              {state.handHistory.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setRankingsOpen(true)}
          title={lang === 'id' ? 'Urutan Kartu Poker' : 'Poker Hand Rankings'}
          className={`sculpt-btn rounded-full flex items-center justify-center text-[#ffe6a3] font-black ${
            compact ? 'w-9 h-9 text-xs' : 'w-11 h-11 text-sm'
          }`}
        >
          ♠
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

      {/* TOP-RIGHT STATUS & INVITE CLUSTER */}
      <div
        className={`fixed z-20 flex items-center gap-1.5 ${
          compact ? 'top-2 right-2.5' : 'top-4 right-4'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowInviteModal(true)}
          className={`ref-cta-btn-sm rounded-full font-extrabold flex items-center gap-1 ${
            compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
          }`}
        >
          + {lang === 'id' ? 'Undang' : 'Invite'}
        </button>
        {waitingPlayers.length > 0 && (
          <span
            className={`rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 font-bold text-[#ffe6a3] ${
              compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            {waitingPlayers.length} {lang === 'id' ? 'Menunggu' : 'Waiting'}
          </span>
        )}
        {activeHoldemRoom.inviteCode && (
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            title="Copy shareable invite link"
            className={`sculpt-btn rounded-full font-mono font-bold text-[#74c0fc] ${
              compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
            }`}
          >
            {activeHoldemRoom.inviteCode}
          </button>
        )}
        <div
          className={`rounded-full bg-[#242d40]/75 border border-white/15 font-bold text-[#dbe6ff] ${
            compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
          }`}
        >
          <span>{state.handNumber > 0 ? `#${state.handNumber}` : 'Lobby'}</span>
          <span className="mx-1.5 opacity-45">•</span>
          <span className="text-[#98f0e0]">
            {formatShortChips(state.config.smallBlind)}/{formatShortChips(state.config.bigBlind)}
          </span>
        </div>
      </div>

      {/* MAIN OVAL POKER TABLE STAGE */}
      <main
        className={`flex-1 min-h-0 relative flex items-center justify-center safe-area-x ${
          compact ? 'pt-6 pb-2 px-6' : 'pt-12 pb-4 px-10 sm:px-16'
        }`}
      >
        <div
          className={`relative w-full h-full flex items-center justify-center ${
            isSlate ? 'slate-table-rail' : 'emerald-table-rail'
          } ${
            compact
              ? 'max-w-[92vw] rounded-[104px] p-2.5'
              : 'max-w-[1180px] max-h-[580px] rounded-[240px] p-4 sm:p-6'
          }`}
        >
          {/* INNER FELT */}
          <div
            className={`relative w-full h-full flex flex-col items-center justify-center text-center ${
              isSlate ? 'slate-table-felt' : 'emerald-table-felt'
            } ${compact ? 'rounded-[94px] px-6 py-2 gap-1.5' : 'rounded-[218px] px-12 py-5 gap-3'}`}
          >
            {/* Subtle Felt Header */}
            <p
              className={`absolute top-2.5 left-1/2 -translate-x-1/2 font-bold uppercase tracking-widest text-white/45 pointer-events-none whitespace-nowrap ${
                compact ? 'text-[8px]' : 'text-[10px]'
              }`}
            >
              {activeHoldemRoom.name} • NL HOLD&apos;EM
            </p>

            {/* Countdown Overlay */}
            {isCountingDown && (
              <div className="absolute inset-0 z-30 glass-panel rounded-[inherit] flex flex-col items-center justify-center gap-1.5">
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
                        compact ? 'min-h-[28px] px-3 text-[10px]' : 'min-h-[38px] px-4 text-xs'
                      }`}
                    >
                      + {lang === 'id' ? 'Undang' : 'Invite'}
                    </button>
                    {activeHoldemRoom.mode !== 'bot' && (
                      <button
                        type="button"
                        onClick={() => void handleCopyInviteLink()}
                        className={`sculpt-btn rounded-full font-bold text-[#74c0fc] ${
                          compact ? 'min-h-[28px] px-3 text-[10px]' : 'min-h-[38px] px-4 text-xs'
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
                          compact ? 'min-h-[28px] px-3 text-[10px]' : 'min-h-[38px] px-4 text-xs'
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
                        compact ? 'min-h-[28px] px-4 text-[10px]' : 'min-h-[38px] px-5 text-xs'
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
              <>
                {/* TOTAL POT & SIDE POTS DISPLAY */}
                <div className="flex flex-col items-center gap-1">
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-full bg-[#1e2739]/80 border border-[#ffe399]/40 shadow-inner ${
                      compact ? 'px-3 py-0.5 text-[11px]' : 'px-4 py-1 text-sm'
                    }`}
                  >
                    <img
                      src="/icons/chip-gold.png"
                      alt=""
                      width={512}
                      height={512}
                      className={compact ? 'w-4 h-4 object-contain' : 'w-5 h-5 object-contain'}
                    />
                    <span className="text-[10px] uppercase tracking-wider text-white/65 font-bold">
                      POT
                    </span>
                    <span className="font-black tabular-nums text-[#ffe6a3]">
                      {state.totalPot.toLocaleString()}
                    </span>
                  </div>

                  {state.pots.length > 1 && (
                    <div className="flex items-center justify-center flex-wrap gap-1">
                      {state.pots.map((p, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-full bg-black/30 border border-white/15 text-[9px] font-bold text-[#cfe0ff] tabular-nums"
                        >
                          {idx === 0 ? 'Main' : `Side ${idx}`}: {formatShortChips(p.amount)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 5 COMMUNITY CARD SLOTS (FLOP / TURN / RIVER) */}
                <div className={`flex items-center justify-center ${compact ? 'gap-1.5' : 'gap-2.5'}`}>
                  {[0, 1, 2, 3, 4].map((slotIdx) => {
                    const cardId = state.communityCards[slotIdx];
                    if (!cardId) {
                      return (
                        <div
                          key={`slot-${slotIdx}`}
                          className={`rounded-xl border border-dashed border-white/15 bg-black/15 ${
                            compact ? 'w-[38px] h-[54px]' : 'w-[58px] h-[82px]'
                          }`}
                        />
                      );
                    }
                    const highlightWin = winningCardSet.has(cardId);
                    return (
                      <div
                        key={cardId}
                        className={`rounded-xl transition-transform ${
                          highlightWin ? 'ring-2 ring-[#63e6be] -translate-y-1' : ''
                        }`}
                      >
                        <PlayingCard
                          cardId={cardId}
                          size={compact ? 'sm' : 'md'}
                          cardStyle={cardStyle}
                          fourColor={fourColorDeck}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* SHOWDOWN RESULT STRIP */}
                {state.phase === 'SHOWDOWN' && state.lastResult && (
                  <div
                    className={`glass-panel rounded-2xl border border-[#63e6be]/50 flex items-center justify-between gap-2.5 animate-show-reveal ${
                      compact ? 'px-3 py-1.5 max-w-[360px]' : 'px-4 py-2 max-w-lg'
                    }`}
                  >
                    <div className="text-left min-w-0">
                      <p className={`font-black text-[#98f0e0] truncate ${compact ? 'text-[11px]' : 'text-xs'}`}>
                        {state.lastResult.pots
                          .map((p) => {
                            const names = p.winnerSeats
                              .map((si) => state.seats[si]?.displayName ?? '')
                              .join(' & ');
                            return `${names} +${p.amount.toLocaleString()}`;
                          })
                          .join(' • ')}
                      </p>
                      <p className="text-[10px] text-[#dce6fa] truncate">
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
                      className="ref-cta-btn-sm min-h-[28px] px-3 rounded-full text-[10px] font-extrabold uppercase shrink-0"
                    >
                      {lang === 'id' ? 'Lanjut' : 'Next Hand'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* OPPONENT SEATS AROUND OVAL RIM */}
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
                  compact={compact}
                  isActive={isActive}
                  isDealer={isDealer}
                  isSB={isSB}
                  isBB={isBB}
                  isWinner={isWinner}
                  wonAmount={settle && settle.totalWon > 0 ? settle.totalWon : 0}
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
              </div>
            );
          })}
        </div>
      </main>

      {/* BOTTOM POKER DOCK */}
      <footer
        className={`relative shrink-0 safe-area-x safe-area-b flex items-end justify-between gap-2 ${
          compact ? 'pb-1.5 pt-0.5' : 'px-4 pb-3 pt-1'
        }`}
      >
        {/* LEFT: Chat + My Avatar + My 2 Hole Cards + Sit Out / Top-Up */}
        <div className="flex items-end gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setChatOpen((o) => !o)}
            aria-label="Table Chat"
            className={`sculpt-btn relative rounded-full flex items-center justify-center text-[#eef3ff] shrink-0 ${
              compact ? 'w-9 h-9' : 'w-11 h-11'
            }`}
          >
            <svg
              width={compact ? 15 : 19}
              height={compact ? 15 : 19}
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
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#f06595] text-white text-[9px] font-black flex items-center justify-center">
                {visibleChatMessages.length}
              </span>
            )}
          </button>

          {/* My Profile Orb & Stack */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMyProfile(true)}
              className="relative shrink-0 rounded-full hover:ring-2 hover:ring-[#74c0fc]/80"
            >
              {isMyTurn && state.turnDeadline ? (
                <TurnGauge
                  deadline={state.turnDeadline}
                  totalMs={state.config.turnTimeoutMs}
                  variant="ring"
                  size={compact ? 38 : 48}
                />
              ) : (
                <div
                  className={`rounded-full bg-[#2a354b] border-2 flex items-center justify-center font-extrabold text-[#dbe6ff] shadow-md ${
                    compact ? 'w-9 h-9 text-[11px]' : 'w-12 h-12 text-xs'
                  } ${
                    mySeatIdx !== null && winnerSeatSet.has(mySeatIdx)
                      ? 'border-[#63e6be] ring-2 ring-[#63e6be]/60'
                      : mySeat?.hasFolded
                        ? 'border-white/15 opacity-60'
                        : 'border-white/25'
                  }`}
                >
                  {mySeat?.avatar ?? user.avatar}
                </div>
              )}
              {mySeatIdx !== null && state.dealerSeat === mySeatIdx && state.handNumber > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#ffe399] text-[#1c1606] text-[9px] font-black flex items-center justify-center shadow">
                  D
                </span>
              )}
              {mySeat?.isSittingOut && (
                <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-[#f59f00] text-[#1d1404] text-[7px] font-black whitespace-nowrap">
                  SIT OUT
                </span>
              )}
            </button>

            <div className={`leading-tight ${compact ? 'text-[10px]' : 'text-xs'}`}>
              <p className="font-extrabold text-white truncate max-w-[100px] sm:max-w-[130px] flex items-center gap-1">
                <span className="truncate">{mySeat?.displayName ?? user.displayName}</span>
                {mySeatIdx !== null && state.smallBlindSeat === mySeatIdx && state.handNumber > 0 && (
                  <span className="px-1 rounded bg-[#74c0fc]/25 text-[#98d8ff] text-[8px] font-black">
                    SB
                  </span>
                )}
                {mySeatIdx !== null && state.bigBlindSeat === mySeatIdx && state.handNumber > 0 && (
                  <span className="px-1 rounded bg-[#ffe399]/25 text-[#ffe6a3] text-[8px] font-black">
                    BB
                  </span>
                )}
              </p>
              <p className="text-[#ffe6a3] font-black tabular-nums">
                {mySeat ? mySeat.stack.toLocaleString() : user.chips.toLocaleString()}
              </p>
              {mySeat && mySeat.currentBet > 0 && (
                <p className="text-[9px] text-[#98f0e0] font-bold tabular-nums">
                  Bet: {formatShortChips(mySeat.currentBet)}
                </p>
              )}
            </div>
          </div>

          {/* My 2 Hole Cards + Live Hand Label */}
          {!isWaitingSpectator && state.myHoleCards.length === 2 && (
            <div className="flex items-end gap-1.5 pl-1">
              <div
                className={`flex items-end -space-x-2 ${mySeat?.hasFolded ? 'opacity-45 grayscale-[40%]' : ''}`}
              >
                {state.myHoleCards.map((cid) => (
                  <div
                    key={cid}
                    className={
                      winningCardSet.has(cid) ? 'ring-2 ring-[#63e6be] rounded-xl -translate-y-1' : ''
                    }
                  >
                    <PlayingCard
                      cardId={cid}
                      size={compact ? 'sm' : 'md'}
                      cardStyle={cardStyle}
                      fourColor={fourColorDeck}
                    />
                  </div>
                ))}
              </div>
              {state.myBestHand && !mySeat?.hasFolded && (
                <span
                  className={`rounded-full bg-[#242e42]/90 border border-[#63e6be]/50 font-bold text-[#98f0e0] whitespace-nowrap ${
                    compact ? 'px-2 py-0.5 text-[9px]' : 'px-2.5 py-1 text-[11px]'
                  }`}
                >
                  {state.myBestHand.label}
                </span>
              )}
            </div>
          )}

          {/* Sit Out & Top-Up Utility Pills */}
          {!isWaitingSpectator && mySeat && (
            <div className="hidden sm:flex items-center gap-1 pl-1">
              <button
                type="button"
                onClick={() => void holdemSitOut(!mySeat.isSittingOut)}
                className={`sculpt-btn rounded-xl font-bold ${
                  compact ? 'min-h-[26px] px-2 text-[9px]' : 'min-h-[32px] px-2.5 text-[11px]'
                } ${mySeat.isSittingOut ? 'text-[#ffe6a3] ring-1 ring-[#ffe399]/70' : 'text-white/75'}`}
              >
                {mySeat.isSittingOut
                  ? lang === 'id'
                    ? 'Ikut Main'
                    : 'Sit In'
                  : lang === 'id'
                    ? 'Sit Out'
                    : 'Sit Out'}
              </button>
              <button
                type="button"
                disabled={!canTopUpNow}
                onClick={openTopUpModal}
                className={`sculpt-btn rounded-xl font-bold text-[#98f0e0] disabled:opacity-35 ${
                  compact ? 'min-h-[26px] px-2 text-[9px]' : 'min-h-[32px] px-2.5 text-[11px]'
                }`}
              >
                +Top Up
              </button>
            </div>
          )}
        </div>

        {/* RIGHT: WAITING Banner OR Busted Top-Up Prompt OR Betting Controls */}
        {isWaitingSpectator ? (
          <div className="glass-panel rounded-2xl px-3.5 py-2 flex items-center gap-2.5 max-w-md">
            <span className="px-2 py-0.5 rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 text-[#ffe6a3] text-[10px] font-black">
              WAITING
            </span>
            <p className="text-[11px] text-[#e6eeff] font-semibold">
              {lang === 'id'
                ? 'Hand berlangsung — kamu otomatis duduk di hand berikutnya.'
                : 'Hand in progress — you will be seated on the next hand.'}
            </p>
          </div>
        ) : mySeat && mySeat.stack === 0 && (state.phase === 'WAITING' || state.phase === 'SHOWDOWN') ? (
          <div className="glass-panel rounded-2xl px-3.5 py-2 flex items-center gap-2.5">
            <span className="text-xs font-bold text-[#ffb8cb]">
              {lang === 'id' ? 'Chip meja habis!' : 'Out of table chips!'}
            </span>
            {canTopUpNow && (
              <button
                type="button"
                onClick={openTopUpModal}
                className="ref-cta-btn-sm min-h-[30px] px-3.5 rounded-full text-xs font-extrabold uppercase"
              >
                {lang === 'id' ? 'Top Up Stack' : 'Rebuy / Top Up'}
              </button>
            )}
          </div>
        ) : isMyTurn && legal ? (
          <div className={`flex flex-col items-end shrink-0 ${compact ? 'gap-1' : 'gap-1.5'}`}>
            {/* Bet / Raise Quick Presets + Slider */}
            {(legal.canBet || legal.canRaise) && (
              <div className="glass-panel rounded-2xl px-2.5 py-1.5 flex items-center gap-2 flex-wrap justify-end">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyQuickBet(legal.minBetOrRaiseTo)}
                    className="sculpt-btn rounded-lg px-2 py-0.5 text-[10px] font-bold text-white/85"
                  >
                    Min
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickBet(potHalf)}
                    className="sculpt-btn rounded-lg px-2 py-0.5 text-[10px] font-bold text-[#98f0e0]"
                  >
                    ½ Pot
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickBet(potFull)}
                    className="sculpt-btn rounded-lg px-2 py-0.5 text-[10px] font-bold text-[#74c0fc]"
                  >
                    Pot
                  </button>
                  <button
                    type="button"
                    onClick={() => applyQuickBet(legal.maxBetOrRaiseTo)}
                    className="sculpt-btn rounded-lg px-2 py-0.5 text-[10px] font-bold text-[#ffe6a3]"
                  >
                    All-In
                  </button>
                </div>

                {legal.maxBetOrRaiseTo > legal.minBetOrRaiseTo && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      min={legal.minBetOrRaiseTo}
                      max={legal.maxBetOrRaiseTo}
                      step={Math.max(10, state.config.smallBlind)}
                      value={betAmount}
                      onChange={(e) => setBetAmount(Number(e.target.value))}
                      aria-label="Bet amount"
                      className={`accent-[#63e6be] cursor-pointer ${compact ? 'w-20' : 'w-28'}`}
                    />
                    <span className="text-[11px] font-black tabular-nums text-[#ffe6a3] min-w-[44px] text-right">
                      {formatShortChips(betAmount)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Primary Poker Action Buttons: Fold / Check-Call / Bet-Raise-AllIn / +Time */}
            <div className="flex items-center gap-1.5">
              {mySeat && mySeat.timeBankRemainingMs > 0 && (
                <button
                  type="button"
                  onClick={() => void holdemUseTimeBank()}
                  title={`Time Bank: ${Math.ceil(mySeat.timeBankRemainingMs / 1000)}s left (Key: T)`}
                  className={`sculpt-btn rounded-2xl font-bold text-[#ffe6a3] ${
                    compact ? 'min-h-[32px] px-2 text-[10px]' : 'min-h-[42px] px-3 text-xs'
                  }`}
                >
                  +{Math.ceil(mySeat.timeBankRemainingMs / 1000)}s
                </button>
              )}

              <button
                type="button"
                disabled={submitting || !legal.canFold}
                onClick={() => void doAction('fold')}
                className={`sculpt-btn-pink rounded-2xl font-black text-white disabled:opacity-35 ${
                  compact ? 'min-h-[32px] px-3 text-xs' : 'min-h-[42px] px-5 text-sm'
                }`}
              >
                Fold{!compact && <kbd className="ml-1.5 text-[10px] opacity-70 font-mono">F</kbd>}
              </button>

              {legal.canCheck ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void doAction('check')}
                  className={`sculpt-btn rounded-2xl font-black text-[#e8f4ff] disabled:opacity-35 ${
                    compact ? 'min-h-[32px] px-3.5 text-xs' : 'min-h-[42px] px-5 text-sm'
                  }`}
                >
                  Check{!compact && <kbd className="ml-1.5 text-[10px] opacity-65 font-mono">C</kbd>}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting || !legal.canCall}
                  onClick={() => void doAction('call')}
                  className={`sculpt-btn rounded-2xl font-black text-[#98f0e0] disabled:opacity-35 ${
                    compact ? 'min-h-[32px] px-3 text-xs' : 'min-h-[42px] px-5 text-sm'
                  }`}
                >
                  Call {formatShortChips(legal.callAmount)}
                  {!compact && <kbd className="ml-1.5 text-[10px] opacity-65 font-mono">C</kbd>}
                </button>
              )}

              {(legal.canBet || legal.canRaise || legal.canAllIn) && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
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
                  className={`ref-cta-btn rounded-2xl font-extrabold uppercase disabled:opacity-35 ${
                    compact ? 'min-h-[32px] px-3.5 text-[11px]' : 'min-h-[42px] px-5 text-xs'
                  }`}
                >
                  {primaryAggLabel}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {mySeat && (
              <div className="flex sm:hidden items-center gap-1">
                <button
                  type="button"
                  onClick={() => void holdemSitOut(!mySeat.isSittingOut)}
                  className="sculpt-btn min-h-[28px] px-2.5 rounded-xl text-[10px] font-bold text-white/80"
                >
                  {mySeat.isSittingOut ? 'Sit In' : 'Sit Out'}
                </button>
                {canTopUpNow && (
                  <button
                    type="button"
                    onClick={openTopUpModal}
                    className="sculpt-btn min-h-[28px] px-2.5 rounded-xl text-[10px] font-bold text-[#98f0e0]"
                  >
                    +Top Up
                  </button>
                )}
              </div>
            )}
            {state.phase !== 'WAITING' && state.phase !== 'SHOWDOWN' && state.currentTurnSeat !== null && (
              <span className="px-3 py-1.5 rounded-full bg-[#242e42]/80 border border-white/12 text-xs font-semibold text-[#cfe0ff]">
                {lang === 'id' ? 'Giliran ' : 'Turn: '}
                <strong className="text-white">
                  {state.seats[state.currentTurnSeat]?.displayName ?? ''}
                </strong>
              </span>
            )}
          </div>
        )}
      </footer>

      {/* HAND HISTORY DRAWER (TH-05) */}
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
            compact ? 'bottom-12 max-h-[calc(100dvh-4.5rem)]' : 'bottom-18'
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
 * Rim-perched Texas Hold'em opponent orb with Dealer/Blind badges,
 * street bet pill, hidden/revealed hole cards, and Showdown highlight.
 */
function PokerSeatOrb({
  seat,
  compact,
  isActive,
  isDealer,
  isSB,
  isBB,
  isWinner,
  wonAmount,
  turnDeadline,
  turnTimeoutMs,
  cardStyle,
  fourColor,
  onOpenProfile,
}: {
  seat: HoldemClientSeat;
  compact: boolean;
  isActive: boolean;
  isDealer: boolean;
  isSB: boolean;
  isBB: boolean;
  isWinner: boolean;
  wonAmount: number;
  turnDeadline: number | null;
  turnTimeoutMs: number;
  cardStyle: 'modern' | 'classic';
  fourColor: boolean;
  onOpenProfile: () => void;
}) {
  const actionTag = (() => {
    if (seat.isSittingOut) return { text: 'SIT OUT', cls: 'bg-[#f59f00] text-[#1d1404]' };
    if (seat.hasFolded) return { text: 'FOLD', cls: 'bg-slate-600/90 text-white/80' };
    if (seat.isAllIn) return { text: 'ALL-IN', cls: 'bg-gradient-to-r from-[#f3709c] to-[#d4447c] text-white' };
    if (!seat.isConnected)
      return { text: seat.isBot ? 'AUTO' : 'OFFLINE', cls: 'bg-[#f59f00] text-[#1d1404]' };
    if (!seat.lastAction) return null;
    switch (seat.lastAction.type) {
      case 'check':
        return { text: 'CHECK', cls: 'bg-[#2b3c58] text-[#98f0e0] border border-[#63e6be]/50' };
      case 'call':
        return {
          text: `CALL ${formatShortChips(seat.lastAction.amount ?? 0)}`,
          cls: 'bg-[#2b3c58] text-[#74c0fc] border border-[#74c0fc]/50',
        };
      case 'bet':
        return {
          text: `BET ${formatShortChips(seat.lastAction.amount ?? 0)}`,
          cls: 'bg-[#2b3c58] text-[#ffe6a3] border border-[#ffe399]/60',
        };
      case 'raise':
        return {
          text: `RAISE ${formatShortChips(seat.lastAction.amount ?? 0)}`,
          cls: 'bg-[#2b3c58] text-[#ffe6a3] border border-[#ffe399]/60',
        };
      case 'sb':
        return { text: `SB ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'bg-[#253147] text-[#a5d8ff]' };
      case 'bb':
        return { text: `BB ${formatShortChips(seat.lastAction.amount ?? 0)}`, cls: 'bg-[#253147] text-[#ffe6a3]' };
      default:
        return null;
    }
  })();

  return (
    <div className="relative flex flex-col items-center gap-0.5">
      {/* Opponent Cards (2 mini backs while playing, OR revealed cards at Showdown!) */}
      {seat.revealedCards && seat.revealedCards.length === 2 ? (
        <div className="flex items-center -space-x-1.5 mb-0.5 animate-show-reveal">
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
      ) : seat.hasCards && !seat.hasFolded ? (
        <div className="flex items-center -space-x-1.5 mb-0.5" aria-hidden="true">
          <div className="w-5 h-7 rounded bg-gradient-to-br from-[#3c4b68] to-[#263147] border border-[#74c0fc]/50 shadow" />
          <div className="w-5 h-7 rounded bg-gradient-to-br from-[#3c4b68] to-[#263147] border border-[#74c0fc]/50 shadow rotate-6" />
        </div>
      ) : null}

      {/* Avatar Orb */}
      <button
        type="button"
        onClick={onOpenProfile}
        className={`relative rounded-full flex items-center justify-center font-black shadow-lg transition-transform hover:ring-2 hover:ring-[#74c0fc]/85 ${
          compact ? 'w-9 h-9 text-[10px]' : 'w-12 h-12 text-xs'
        } ${
          isWinner
            ? 'bg-[#1a3e38] ring-2 ring-[#63e6be] scale-105'
            : isActive
              ? 'bg-[#2a3954] ring-2 ring-[#74c0fc] scale-105'
              : seat.hasFolded || seat.isSittingOut
                ? 'bg-[#242c3e]/80 border border-white/15 opacity-55'
                : 'bg-[#2b354a] border-2 border-white/25'
        }`}
      >
        {isActive && turnDeadline ? (
          <TurnGauge
            deadline={turnDeadline}
            totalMs={turnTimeoutMs}
            variant="ring"
            size={compact ? 36 : 48}
          />
        ) : (
          <span className="text-[#eef3ff]">{seat.avatar}</span>
        )}

        {isDealer && (
          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#ffe399] text-[#1c1606] text-[9px] font-black flex items-center justify-center shadow">
            D
          </span>
        )}
        {!isDealer && (isSB || isBB) && (
          <span className="absolute -top-1 -right-1 px-1 h-4 rounded-full bg-[#242e42] border border-white/25 text-[#a5d8ff] text-[7px] font-black flex items-center justify-center">
            {isSB ? 'SB' : 'BB'}
          </span>
        )}
      </button>

      {/* Name + Stack Capsule */}
      <button
        type="button"
        onClick={onOpenProfile}
        className={`rounded-full bg-[#242e42]/90 hover:bg-[#2f3c56] border text-center leading-tight shadow ${
          isWinner ? 'border-[#63e6be]' : 'border-white/12'
        } ${compact ? 'px-2 py-0.5 max-w-[84px]' : 'px-2.5 py-0.5 max-w-[116px]'}`}
      >
        <p className={`font-bold text-[#f1f5ff] truncate ${compact ? 'text-[8px]' : 'text-[10px]'}`}>
          {seat.displayName}
        </p>
        <p className={`text-[#ffe6a3] font-bold tabular-nums ${compact ? 'text-[8px]' : 'text-[9px]'}`}>
          {formatShortChips(seat.stack)}
        </p>
      </button>

      {/* Action / Showdown Badge */}
      {isWinner && wonAmount > 0 ? (
        <span className="px-2 py-0.5 rounded-full bg-[#12382c]/95 border border-[#63e6be] text-[#63e6be] text-[8px] font-black whitespace-nowrap shadow">
          +{formatShortChips(wonAmount)}
          {seat.revealedLabel ? ` • ${seat.revealedLabel.split(' (')[0]}` : ''}
        </span>
      ) : seat.revealedLabel ? (
        <span className="px-2 py-0.5 rounded-full bg-[#242e42]/95 border border-white/20 text-[#dbe6ff] text-[8px] font-bold whitespace-nowrap">
          {seat.revealedLabel.split(' (')[0]}
        </span>
      ) : actionTag ? (
        <span
          className={`px-2 py-0.5 rounded-full text-[8px] font-black tracking-wide whitespace-nowrap shadow ${actionTag.cls}`}
        >
          {actionTag.text}
        </span>
      ) : null}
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
 * Clean clockwise oval coordinates (% left, % top) for 1..8 opponents around a Hold'em table
 * when the viewer occupies the bottom center.
 */
function getOpponentSeatPosition(count: number, idx: number): { x: number; y: number } {
  const presets: Record<number, Array<{ x: number; y: number }>> = {
    1: [{ x: 50, y: 2 }],
    2: [
      { x: 24, y: 8 },
      { x: 76, y: 8 },
    ],
    3: [
      { x: 5, y: 46 },
      { x: 50, y: 2 },
      { x: 95, y: 46 },
    ],
    4: [
      { x: 6, y: 55 },
      { x: 24, y: 5 },
      { x: 76, y: 5 },
      { x: 94, y: 55 },
    ],
    5: [
      { x: 7, y: 62 },
      { x: 16, y: 12 },
      { x: 50, y: 1 },
      { x: 84, y: 12 },
      { x: 93, y: 62 },
    ],
    6: [
      { x: 6, y: 66 },
      { x: 8, y: 24 },
      { x: 34, y: 2 },
      { x: 66, y: 2 },
      { x: 92, y: 24 },
      { x: 94, y: 66 },
    ],
    7: [
      { x: 8, y: 74 },
      { x: 4, y: 36 },
      { x: 22, y: 6 },
      { x: 50, y: 1 },
      { x: 78, y: 6 },
      { x: 96, y: 36 },
      { x: 92, y: 74 },
    ],
    8: [
      { x: 10, y: 78 },
      { x: 3, y: 44 },
      { x: 14, y: 12 },
      { x: 38, y: 2 },
      { x: 62, y: 2 },
      { x: 86, y: 12 },
      { x: 97, y: 44 },
      { x: 90, y: 78 },
    ],
  };

  const list = presets[Math.max(1, Math.min(8, count))] ?? presets[5]!;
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
