import { CSSProperties, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  CapsaComboType,
  CapsaRoundMission,
  CapsaRoundMissionType,
  CapsaRoundResult,
  CardId,
  evaluateCombo,
  findLegalPlays,
  getHintCombo,
  ReportReason,
  scanHandCombos,
  ShowCardCategory,
  ShowOffRecord,
  sortCapsaCardsByRank,
  sortCapsaCardsBySuit,
} from '@arxenova/engine';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { buildRoomInviteUrl, copyTextToClipboard } from '../lib/roomLink';
import { sound } from '../lib/sound';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { CapsaRoundResultModal } from './CapsaRoundResultModal';
import { CapsaTutorialModal } from './CapsaTutorialModal';
import { InvitePlayerModal } from './InvitePlayerModal';
import { PlayingCard } from './PlayingCard';
import { PlayerProfileModal, PlayerProfileTarget } from './PlayerProfileModal';
import { ProfileModal } from './ProfileModal';
import {
  AvatarSpeechBubble,
  CAPSA_QUICK_EMOTES,
  QuickEmotePicker,
  TableThrowOverlay,
} from './TableReactions';
import { TurnGauge } from './TurnGauge';

const QUICK_REACTIONS = ['Mantap!', 'Aduh!', 'Banting!', 'GG!'];

const REPORT_REASONS: { id: ReportReason; label: string }[] = [
  { id: 'abusive_chat', label: 'Chat Kasar / Toxic' },
  { id: 'cheating_collusion', label: 'Curang / Kolusi' },
  { id: 'stalling', label: 'Sengaja Lama (Stalling)' },
  { id: 'inappropriate_name', label: 'Nama Tidak Pantas' },
];

const BIG_COMBO_TYPES = new Set<CapsaComboType>([
  'TRIPLE',
  'STRAIGHT',
  'FLUSH',
  'FULL_HOUSE',
  'FOUR_OF_A_KIND',
  'STRAIGHT_FLUSH',
  'ROYAL_FLUSH',
  'JOKER',
]);

type SortMode = 'rank' | 'suit';

export function CapsaTable() {
  const {
    user,
    token,
    socketConnected,
    reconnecting,
    activeRoom,
    lastXpGain,
    chatMessages,
    avatarBubbles,
    tableThrows,
    shownCardsEvent,
    lang,
    soundEnabled,
    fourColorDeck,
    tableTheme,
    cardStyle,
    toggleSound,
    toggleFourColorDeck,
    toggleTableTheme,
    toggleCardStyle,
    playCards,
    passTurn,
    submitPrePlayDecision,
    nextRound,
    fillBots,
    startRoom,
    leaveRoom,
    exitBankruptRoom,
    sendChat,
    showToast,
  } = useAppStore();

  const viewport = useViewportMode();
  const compact = viewport.isCompactLandscape;
  const isSlate = tableTheme === 'slate';

  const t = copy[lang];
  const [selected, setSelected] = useState<CardId[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>('rank');
  const [customGroups, setCustomGroups] = useState<CardId[][]>([]);
  const [comboCycleIdx, setComboCycleIdx] = useState<Record<string, number>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [comboPanelOpen, setComboPanelOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [chosenShowCategory, setChosenShowCategory] = useState<ShowCardCategory | null>(null);
  const [openShowOffSeats, setOpenShowOffSeats] = useState<Record<number, boolean>>({});

  const [isDealing, setIsDealing] = useState(false);
  const lastDealtRoundRef = useRef<number>(0);
  const dealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Flying chips settlement animation before Round Result modal opens
  const [chipFlightResult, setChipFlightResult] = useState<CapsaRoundResult | null>(null);
  const [showRoundModal, setShowRoundModal] = useState(false);
  const lastResultRoundRef = useRef<number>(0);
  const roundModalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearFlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // In-table Player Profile (View Profile, Add Friend, Block, Report) & Invite / Tutorial / Shortcuts state
  const [profileTarget, setProfileTarget] = useState<PlayerProfileTarget | null>(null);
  const [showMyProfile, setShowMyProfile] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [autoPassing, setAutoPassing] = useState(false);
  const lastAutoPassKeyRef = useRef<string | null>(null);
  const hintCycleIdxRef = useRef<number>(-1);
  const lastHintTurnKeyRef = useRef<string>('');
  const [reportTarget, setReportTarget] = useState<{ playerId: string; displayName: string } | null>(
    null,
  );
  const [reportReason, setReportReason] = useState<ReportReason>('abusive_chat');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  const [comboBanner, setComboBanner] = useState<{
    key: string;
    label: string;
    tier: CapsaComboType;
  } | null>(null);
  const lastPlayKeyRef = useRef<string | null>(null);

  const state = activeRoom?.state;

  // Clear animation timers cleanly on unmount (and reset refs for React StrictMode remounts)
  useEffect(() => {
    return () => {
      if (dealTimerRef.current) {
        clearTimeout(dealTimerRef.current);
        dealTimerRef.current = null;
      }
      if (roundModalTimerRef.current) {
        clearTimeout(roundModalTimerRef.current);
        roundModalTimerRef.current = null;
      }
      if (clearFlightTimerRef.current) {
        clearTimeout(clearFlightTimerRef.current);
        clearFlightTimerRef.current = null;
      }
      lastDealtRoundRef.current = 0;
      lastResultRoundRef.current = 0;
    };
  }, []);

  // Reset per-room animation refs if switching rooms without unmounting
  useEffect(() => {
    lastDealtRoundRef.current = 0;
    lastResultRoundRef.current = 0;
    if (dealTimerRef.current) {
      clearTimeout(dealTimerRef.current);
      dealTimerRef.current = null;
    }
    setIsDealing(false);
  }, [activeRoom?.roomId]);

  // Trigger flying chips animation at ROUND_END before showing summary modal
  useEffect(() => {
    if (!state) return;
    if (state.phase === 'ROUND_END' && state.lastResult) {
      const roundNo = state.lastResult.roundNumber;
      if (roundNo !== lastResultRoundRef.current) {
        lastResultRoundRef.current = roundNo;
        if (roundModalTimerRef.current) clearTimeout(roundModalTimerRef.current);
        if (clearFlightTimerRef.current) clearTimeout(clearFlightTimerRef.current);
        setChipFlightResult(state.lastResult);
        setShowRoundModal(false);
        roundModalTimerRef.current = setTimeout(() => {
          roundModalTimerRef.current = null;
          setShowRoundModal(true);
        }, 1150);
        clearFlightTimerRef.current = setTimeout(() => {
          clearFlightTimerRef.current = null;
          setChipFlightResult(null);
        }, 1450);
      }
    } else {
      if (roundModalTimerRef.current) {
        clearTimeout(roundModalTimerRef.current);
        roundModalTimerRef.current = null;
      }
      if (clearFlightTimerRef.current) {
        clearTimeout(clearFlightTimerRef.current);
        clearFlightTimerRef.current = null;
      }
      setShowRoundModal(false);
      setChipFlightResult(null);
      if (state.phase === 'WAITING') {
        lastResultRoundRef.current = 0;
      }
    }
  }, [state?.phase, state?.lastResult]);

  // Trigger dealing animation & reset custom groups on each new round.
  // NOTE: Timer is stored in dealTimerRef (not cancelled by effect cleanup) so
  // PRE_PLAY_SHOW -> PLAYING transitions never abort setIsDealing(false).
  useEffect(() => {
    if (!state) return;
    if (
      (state.phase === 'PRE_PLAY_SHOW' || state.phase === 'PLAYING') &&
      state.roundNumber > lastDealtRoundRef.current
    ) {
      lastDealtRoundRef.current = state.roundNumber;
      setCustomGroups([]);
      setOpenShowOffSeats({});
      if (dealTimerRef.current) clearTimeout(dealTimerRef.current);
      if (state.tablePlay) {
        setIsDealing(false);
        dealTimerRef.current = null;
      } else {
        setIsDealing(true);
        dealTimerRef.current = setTimeout(() => {
          dealTimerRef.current = null;
          setIsDealing(false);
        }, 1500);
      }
      return;
    }

    if (state.phase === 'WAITING' || state.phase === 'ROUND_END') {
      if (dealTimerRef.current) {
        clearTimeout(dealTimerRef.current);
        dealTimerRef.current = null;
      }
      setIsDealing(false);
      if (state.phase === 'WAITING') {
        lastDealtRoundRef.current = 0;
        setCustomGroups([]);
        setOpenShowOffSeats({});
      }
    }
  }, [state?.phase, state?.roundNumber]);

  // End dealing animation immediately once any card is played onto the table
  useEffect(() => {
    if (state?.tablePlay && isDealing) {
      if (dealTimerRef.current) {
        clearTimeout(dealTimerRef.current);
        dealTimerRef.current = null;
      }
      setIsDealing(false);
    }
  }, [state?.tablePlay, isDealing]);

  // Turn countdown warning tick SFX whenever an active player's turn drops to <= 10 seconds
  useEffect(() => {
    if (!state || !soundEnabled) return;
    const countingDownNow = Boolean(activeRoom?.countdownSeconds && activeRoom.countdownSeconds > 0);
    if (state.phase !== 'PLAYING' || countingDownNow || !state.turnDeadline) return;

    const deadline = state.turnDeadline;
    const waiting = Boolean(activeRoom?.isWaiting || state.mySeatIndex === null);
    const myTurnNow = !waiting && state.currentTurnSeat === state.mySeatIndex;
    let lastTickedSec = -1;

    const checkTick = () => {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) return;
      const sec = Math.ceil(remainingMs / 1000);
      if (sec <= 10 && sec >= 1 && sec !== lastTickedSec) {
        lastTickedSec = sec;
        sound.playTurnTimerTick(sec, myTurnNow);
      }
    };

    checkTick();
    const interval = setInterval(checkTick, 100);
    return () => clearInterval(interval);
  }, [
    state?.phase,
    state?.turnDeadline,
    state?.currentTurnSeat,
    state?.mySeatIndex,
    state?.version,
    activeRoom?.isWaiting,
    activeRoom?.countdownSeconds,
    soundEnabled,
  ]);

  useEffect(() => {
    if (state?.myPendingShowDecision && state.myShowableOptions.length > 0) {
      setChosenShowCategory(state.myShowableOptions[0]!.category);
    } else {
      setChosenShowCategory(null);
    }
  }, [state?.myPendingShowDecision, state?.roundNumber]);

  const legalPlays = useMemo(() => {
    if (!state || state.phase !== 'PLAYING' || activeRoom?.isWaiting || state.mySeatIndex === null) {
      return [];
    }
    return findLegalPlays(state.myHand, state.tablePlay?.combo ?? null, state.mustInclude3D);
  }, [
    state?.phase,
    state?.myHand,
    state?.tablePlay,
    state?.mustInclude3D,
    activeRoom?.isWaiting,
    state?.mySeatIndex,
  ]);

  const hasLegalPlay = legalPlays.length > 0;

  // Always-on Auto-Pass: triggers ONLY when it is our turn, a table play exists,
  // we still hold cards, and literally ZERO legal card/combination in hand can beat the table.
  useEffect(() => {
    const waiting = Boolean(activeRoom?.isWaiting || state?.mySeatIndex === null);
    const myTurnNow =
      !waiting && state?.phase === 'PLAYING' && state.currentTurnSeat === state.mySeatIndex;
    const canPassNow = myTurnNow && state?.tablePlay !== null;
    const countingDownNow = Boolean(activeRoom?.countdownSeconds && activeRoom.countdownSeconds > 0);

    if (
      !canPassNow ||
      hasLegalPlay ||
      submitting ||
      countingDownNow ||
      isDealing ||
      !state ||
      state.myHand.length === 0
    ) {
      setAutoPassing(false);
      return;
    }

    const turnKey = `${state.roundNumber}:${state.version}`;
    if (lastAutoPassKeyRef.current === turnKey) return;

    setAutoPassing(true);
    const timer = setTimeout(() => {
      lastAutoPassKeyRef.current = turnKey;
      setSubmitting(true);
      void passTurn()
        .then((res) => {
          if (res.ok) {
            setSelected([]);
            showToast(
              lang === 'id'
                ? 'Auto-Pass: tidak ada kartu yang bisa melawan.'
                : 'Auto-passed: no legal card can beat the table.',
            );
          }
        })
        .finally(() => {
          setSubmitting(false);
          setAutoPassing(false);
        });
    }, 850);

    return () => {
      clearTimeout(timer);
      setAutoPassing(false);
    };
  }, [
    activeRoom?.isWaiting,
    activeRoom?.countdownSeconds,
    state?.phase,
    state?.currentTurnSeat,
    state?.mySeatIndex,
    state?.tablePlay,
    state?.myHand.length,
    state?.roundNumber,
    state?.version,
    hasLegalPlay,
    submitting,
    isDealing,
    passTurn,
    showToast,
    lang,
  ]);

  // Desktop keyboard shortcuts ref (updated every render so keydown listener stays fresh)
  const shortcutHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => shortcutHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Trigger dramatic combo banner ONLY on a new play (NEVER on Pass!)
  useEffect(() => {
    if (!state?.tablePlay) return;
    const playKey = `${state.roundNumber}:${state.tablePlay.seatIndex}:${state.tablePlay.combo.cards.join(',')}`;
    if (playKey === lastPlayKeyRef.current) return;
    lastPlayKeyRef.current = playKey;

    if (BIG_COMBO_TYPES.has(state.tablePlay.combo.type)) {
      setComboBanner({
        key: playKey,
        label: formatComboLabel(state.tablePlay.combo.type).toUpperCase(),
        tier: state.tablePlay.combo.type,
      });
      const timer = setTimeout(() => {
        setComboBanner((curr) => (curr?.key === playKey ? null : curr));
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [state?.roundNumber, state?.tablePlay]);

  useEffect(() => {
    if (!state) return;
    const handSet = new Set(state.myHand);
    setSelected((prev) => prev.filter((c) => handSet.has(c)));
    setCustomGroups((prev) =>
      prev
        .map((grp) => grp.filter((c) => handSet.has(c)))
        .filter((grp) => grp.length > 0),
    );
  }, [state?.myHand]);

  const { groupedCardSet, ungroupedSortedHand } = useMemo(() => {
    if (!state) return { groupedCardSet: new Set<CardId>(), ungroupedSortedHand: [] as CardId[] };
    const inGroup = new Set<CardId>(customGroups.flat());
    const ungrouped = state.myHand.filter((c) => !inGroup.has(c));
    const sorted =
      sortMode === 'rank'
        ? sortCapsaCardsByRank(ungrouped)
        : sortCapsaCardsBySuit(ungrouped);
    return { groupedCardSet: inGroup, ungroupedSortedHand: sorted };
  }, [state?.myHand, customGroups, sortMode]);

  const scannedCombos = useMemo(() => {
    if (!state || state.phase !== 'PLAYING') return [];
    return scanHandCombos(state.myHand, state.tablePlay?.combo ?? null, state.mustInclude3D);
  }, [state?.myHand, state?.tablePlay, state?.mustInclude3D, state?.phase]);

  const selectedCombo = useMemo(() => {
    if (selected.length === 0) return null;
    return evaluateCombo(selected);
  }, [selected]);

  if (!activeRoom || !state || !user) return null;

  const isWaitingSpectator = Boolean(activeRoom.isWaiting || state.mySeatIndex === null);
  const waitingPlayers = activeRoom.waitingPlayers ?? [];
  const mySeatIdx = state.mySeatIndex ?? 0;
  const countdownSeconds = activeRoom.countdownSeconds ?? null;
  const isCountingDown = countdownSeconds !== null && countdownSeconds > 0;
  const isMyTurn =
    !isWaitingSpectator && state.phase === 'PLAYING' && state.currentTurnSeat === state.mySeatIndex;
  const canPass = isMyTurn && state.tablePlay !== null;
  const isHost = activeRoom.hostId === user.id;

  const showOffBySeat = new Map(state.showOffs.map((s) => [s.seatIndex, s]));

  const getRelativeSeat = (offset: number) => {
    if (state.seats.length <= offset) return null;
    const idx = (mySeatIdx + offset) % state.seats.length;
    return state.seats[idx] ?? null;
  };

  // Counter-clockwise seat mapping (New Big2): Bottom (me or seat 0) -> Right (+1) -> Top (+2) -> Left (+3)
  const seatRight = state.seats.length === 4 ? getRelativeSeat(1) : state.seats[1] ?? null;
  const seatTop = state.seats.length === 4 ? getRelativeSeat(2) : state.seats[2] ?? null;
  const seatLeft = state.seats.length === 4 ? getRelativeSeat(3) : state.seats[3] ?? null;
  const seatBottomSpectated = isWaitingSpectator ? state.seats[0] ?? null : null;
  const mySeat = !isWaitingSpectator ? state.seats[mySeatIdx] ?? null : null;

  const tablePlayRelSeat = state.tablePlay
    ? (state.tablePlay.seatIndex - mySeatIdx + 4) % 4
    : null;

  const isFrontComboPlay = Boolean(
    state.tablePlay &&
      state.tablePlay.combo.type !== 'SINGLE' &&
      state.tablePlay.combo.type !== 'PAIR',
  );

  const throwDirectionClass = (() => {
    if (tablePlayRelSeat === null) return '';
    if (tablePlayRelSeat === 0) return 'throw-from-bottom';
    if (tablePlayRelSeat === 1) return 'throw-from-right';
    if (tablePlayRelSeat === 2) return 'throw-from-top';
    return 'throw-from-left';
  })();

  const frontComboPositionClass = (() => {
    if (tablePlayRelSeat === 0) {
      return compact
        ? 'bottom-[42px] left-1/2 -translate-x-1/2'
        : 'bottom-[64px] left-1/2 -translate-x-1/2';
    }
    if (tablePlayRelSeat === 1) {
      return compact
        ? 'right-[54px] top-1/2 -translate-y-1/2'
        : 'right-[86px] top-1/2 -translate-y-1/2';
    }
    if (tablePlayRelSeat === 2) {
      return compact
        ? 'top-[40px] left-1/2 -translate-x-1/2'
        : 'top-[62px] left-1/2 -translate-x-1/2';
    }
    return compact
      ? 'left-[54px] top-1/2 -translate-y-1/2'
      : 'left-[86px] top-1/2 -translate-y-1/2';
  })();

  const tablePlayRenderKey = state.tablePlay
    ? `${state.roundNumber}-${state.tablePlay.seatIndex}-${state.tablePlay.combo.cards.join('-')}`
    : 'empty';

  const canGroupSelected = selected.length >= 1 && selected.length <= 5;
  const hasSelectedInGroup = selected.some((c) => groupedCardSet.has(c));

  const myShowOff = showOffBySeat.get(mySeatIdx) ?? null;
  const isMyShowOffExpanded =
    Boolean(myShowOff) &&
    (Boolean(openShowOffSeats[mySeatIdx]) || shownCardsEvent?.seatIndex === mySeatIdx);

  function toggleCard(cardId: CardId) {
    setSelected((prev) =>
      prev.includes(cardId) ? prev.filter((c) => c !== cardId) : [...prev, cardId],
    );
  }

  function handleCreateManualGroup() {
    if (selected.length === 0 || selected.length > 5) {
      showToast(
        lang === 'id'
          ? 'Pilih 1 sampai 5 kartu untuk dijadikan grup.'
          : 'Select 1 to 5 cards to group.',
      );
      return;
    }
    const selSet = new Set(selected);
    const orderedGroup = sortCapsaCardsByRank(selected);
    setCustomGroups((prev) => {
      const cleaned = prev
        .map((grp) => grp.filter((c) => !selSet.has(c)))
        .filter((grp) => grp.length > 0);
      return [...cleaned, orderedGroup];
    });
    setSelected([]);
  }

  function handleUngroupSelected() {
    const selSet = new Set(selected);
    setCustomGroups((prev) =>
      prev
        .map((grp) => grp.filter((c) => !selSet.has(c)))
        .filter((grp) => grp.length > 0),
    );
    setSelected([]);
  }

  function handleUngroupIndex(groupIdx: number) {
    setCustomGroups((prev) => prev.filter((_, idx) => idx !== groupIdx));
  }

  function handleSelectComboChip(type: CapsaComboType) {
    const group = scannedCombos.find((g) => g.type === type);
    if (!group) return;
    const pool = isMyTurn && group.playableCombos.length > 0 ? group.playableCombos : group.combos;
    if (pool.length === 0) return;

    const nextIdx = ((comboCycleIdx[type] ?? -1) + 1) % pool.length;
    setComboCycleIdx((prev) => ({ ...prev, [type]: nextIdx }));
    setSelected(pool[nextIdx]!.cards);
  }

  function toggleSeatShowOff(seatIndex: number) {
    setOpenShowOffSeats((prev) => ({ ...prev, [seatIndex]: !prev[seatIndex] }));
  }

  async function handlePlay() {
    if (!isMyTurn || selected.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const res = await playCards(selected);
      if (res.ok) setSelected([]);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePass() {
    if (!canPass || submitting) return;
    setSubmitting(true);
    try {
      await passTurn();
      setSelected([]);
    } finally {
      setSubmitting(false);
    }
  }

  function handleHint() {
    if (!state || !isMyTurn) return;
    if (legalPlays.length === 0) {
      showToast(
        lang === 'id'
          ? 'Tidak ada kombinasi yang bisa mengalahkan. Tekan Pass.'
          : 'No beating combo available. Press Pass.',
      );
      return;
    }
    const turnKey = `${state.roundNumber}:${state.version}`;
    if (lastHintTurnKeyRef.current !== turnKey) {
      lastHintTurnKeyRef.current = turnKey;
      hintCycleIdxRef.current = -1;
      const smartHint = getHintCombo(
        state.myHand,
        state.tablePlay?.combo ?? null,
        state.mustInclude3D,
      );
      if (smartHint) {
        const idxInLegal = legalPlays.findIndex(
          (lp) => lp.cards.join(',') === smartHint.cards.join(','),
        );
        hintCycleIdxRef.current = idxInLegal >= 0 ? idxInLegal : 0;
        setSelected(smartHint.cards);
        return;
      }
    }
    const nextIdx = (hintCycleIdxRef.current + 1) % legalPlays.length;
    hintCycleIdxRef.current = nextIdx;
    setSelected(legalPlays[nextIdx]!.cards);
  }

  async function handlePrePlayShow(show: boolean) {
    setSubmitting(true);
    try {
      await submitPrePlayDecision(show, show ? (chosenShowCategory ?? undefined) : undefined);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyInviteLink() {
    if (!activeRoom) return;
    const shareUrl = buildRoomInviteUrl(activeRoom.inviteCode, activeRoom.roomId);
    const ok = await copyTextToClipboard(shareUrl);
    showToast(
      ok
        ? lang === 'id'
          ? `Link meja disalin! Tempel ke WhatsApp/Discord.${activeRoom.inviteCode ? ` (${activeRoom.inviteCode})` : ''}`
          : `Table link copied! Paste into WhatsApp or Discord.${activeRoom.inviteCode ? ` (${activeRoom.inviteCode})` : ''}`
        : shareUrl,
    );
  }

  // Keep desktop keyboard shortcut handler up-to-date every render
  const orderedHandCards = [...customGroups.flat(), ...ungroupedSortedHand];
  shortcutHandlerRef.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      if (e.key === 'Escape') {
        target.blur();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (
        showShortcutsModal ||
        showTutorialModal ||
        menuOpen ||
        chatOpen ||
        profileTarget ||
        showMyProfile ||
        showInviteModal ||
        reportTarget
      ) {
        setShowShortcutsModal(false);
        setShowTutorialModal(false);
        setMenuOpen(false);
        setChatOpen(false);
        setProfileTarget(null);
        setShowMyProfile(false);
        setShowInviteModal(false);
        setReportTarget(null);
      } else if (selected.length > 0) {
        setSelected([]);
      }
      return;
    }

    const modalBlocking =
      showTutorialModal ||
      Boolean(profileTarget) ||
      showMyProfile ||
      showInviteModal ||
      Boolean(reportTarget) ||
      showRoundModal;

    if (e.key === '?' && !modalBlocking) {
      e.preventDefault();
      setShowShortcutsModal((o) => !o);
      return;
    }

    if (modalBlocking || showShortcutsModal || isWaitingSpectator) return;

    const lower = e.key.toLowerCase();
    if (e.key === 'Enter' || e.key === ' ') {
      if (isMyTurn && selected.length > 0 && selectedCombo && !submitting) {
        e.preventDefault();
        void handlePlay();
      }
      return;
    }
    if (lower === 'p') {
      if (canPass && !submitting) {
        e.preventDefault();
        void handlePass();
      }
      return;
    }
    if (lower === 'h') {
      if (isMyTurn) {
        e.preventDefault();
        handleHint();
      }
      return;
    }
    if (lower === 's') {
      e.preventDefault();
      setSortMode((m) => (m === 'rank' ? 'suit' : 'rank'));
      return;
    }
    if (lower === 'g') {
      if (state.phase === 'PLAYING' && canGroupSelected) {
        e.preventDefault();
        handleCreateManualGroup();
      }
      return;
    }
    if (lower === 'c' || e.key === 'Backspace') {
      if (selected.length > 0) {
        e.preventDefault();
        setSelected([]);
      }
      return;
    }
    // Number keys 1-9, 0 select/deselect card positions 1..10 in hand
    if (state.phase === 'PLAYING' && /^[0-9]$/.test(e.key)) {
      const idx = e.key === '0' ? 9 : Number(e.key) - 1;
      const cid = orderedHandCards[idx];
      if (cid) {
        e.preventDefault();
        toggleCard(cid);
      }
    }
  };

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    await sendChat(chatInput.trim(), false);
    setChatInput('');
  }

  const blockedSet = new Set(user.blockedUserIds ?? []);
  const visibleChatMessages = chatMessages.filter((m) => !blockedSet.has(m.senderId));
  const hiddenChatCount = chatMessages.length - visibleChatMessages.length;

  const isMyPassed =
    !isWaitingSpectator &&
    state.phase === 'PLAYING' &&
    state.tablePlay !== null &&
    Boolean(mySeat?.hasPassed);

  function openSeatProfile(seat: {
    playerId: string;
    username?: string;
    displayName: string;
    avatar: string;
    chips: number;
    isBot: boolean;
    botDifficulty?: 'easy' | 'medium' | 'hard';
  }) {
    setProfileTarget({
      playerId: seat.playerId,
      username: seat.username,
      displayName: seat.displayName,
      avatar: seat.avatar,
      chips: seat.chips,
      isBot: seat.isBot,
      botDifficulty: seat.botDifficulty,
    });
  }

  async function handleSubmitReport(e: FormEvent) {
    e.preventDefault();
    if (!token || !reportTarget || reportBusy) return;
    setReportBusy(true);
    try {
      await api.createReport(token, {
        targetId: reportTarget.playerId,
        targetName: reportTarget.displayName,
        roomId: activeRoom?.roomId,
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      showToast(`Laporan terhadap ${reportTarget.displayName} terkirim ke Admin.`);
      setReportTarget(null);
      setReportDetails('');
      setReportReason('abusive_chat');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim laporan.');
    } finally {
      setReportBusy(false);
    }
  }

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] w-full overflow-hidden relative flex flex-col justify-between select-none text-[#f1f5ff] ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* TOP-LEFT FLOATING SCULPTED CLUSTER (Reference UI: Menu, Home, Combo Hints Toggle) */}
      <div
        className={`fixed z-30 flex items-center gap-1.5 ${
          compact ? 'top-2 left-2.5' : 'top-4 left-4 gap-2'
        }`}
      >
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Pengaturan Meja"
          aria-expanded={menuOpen}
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

        {state.phase === 'PLAYING' && scannedCombos.length > 0 && (
          <button
            type="button"
            onClick={() => setComboPanelOpen((o) => !o)}
            aria-label="Toggle Panel Petunjuk Combo"
            title="Petunjuk Combo"
            className={`sculpt-btn relative rounded-full flex items-center justify-center text-[#eef3ff] ${
              compact ? 'w-9 h-9' : 'w-11 h-11'
            } ${comboPanelOpen ? 'ring-2 ring-[#63e6be]/80' : ''}`}
          >
            <span className={compact ? 'text-xs font-black' : 'text-sm font-black'}>♠</span>
            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#63e6be] text-[#0f2033] text-[9px] font-black flex items-center justify-center">
              {scannedCombos.length}
            </span>
          </button>
        )}

        {/* Top-Left New Big2 Random Round Mission Bonus (e.g. 4 of a Kind x4, Flush x3, Win x2) */}
        {state.roundMission && state.phase !== 'WAITING' && (
          <RoundMissionBadge
            mission={state.roundMission}
            mySeatIdx={mySeatIdx}
            isWaitingSpectator={isWaitingSpectator}
            hasShowOff={state.showOffs.length > 0}
            seats={state.seats}
            lang={lang}
            compact={compact}
            onExplain={() => {
              const m = state.roundMission!;
              const label = formatMissionLabel(m.type, lang);
              const stacked = state.showOffs.length > 0 ? m.multiplier * 2 : m.multiplier;
              showToast(
                m.type === 'WIN_ROUND'
                  ? lang === 'id'
                    ? `Bonus Misi Ronde: Menangkan ronde ini untuk hadiah ×${m.multiplier}${state.showOffs.length > 0 ? ` (×${stacked} dengan Show Off ×2)` : ''}!`
                    : `Round Mission: Win this round for ×${m.multiplier}${state.showOffs.length > 0 ? ` (×${stacked} with Show Off ×2)` : ''}!`
                  : lang === 'id'
                    ? `Bonus Misi: Mainkan ${label} lalu menangkan ronde untuk hadiah ×${m.multiplier}${state.showOffs.length > 0 ? ` (×${stacked} dengan Show Off ×2)` : ''}!`
                    : `Round Mission: Play ${label} and win the round for ×${m.multiplier}${state.showOffs.length > 0 ? ` (×${stacked} with Show Off ×2)` : ''}!`,
              );
            }}
          />
        )}
      </div>

      {/* FLOATING SETTINGS MENU POPOVER (Top-Left) */}
      {menuOpen && (
        <div
          role="dialog"
          aria-label="Menu Pengaturan Meja"
          className={`fixed z-40 glass-panel rounded-2xl p-3 space-y-2 w-60 max-h-[84dvh] overflow-y-auto no-scrollbar ${
            compact ? 'top-12 left-2.5' : 'top-16 left-4'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-[#dbe6ff] pb-1 border-b border-white/15">
            <span>{lang === 'id' ? 'Pengaturan Meja' : 'Table Settings'}</span>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="text-white/70 hover:text-white px-1"
            >
              ✕
            </button>
          </div>

          <button
            type="button"
            onClick={toggleTableTheme}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>{lang === 'id' ? 'Tema Meja' : 'Table Theme'}</span>
            <span className="text-[#74c0fc] font-bold">
              {isSlate ? 'Slate Modern' : 'Emerald'}
            </span>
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
            <span>{lang === 'id' ? 'Suara (SFX)' : 'Sound (SFX)'}</span>
            <span className="font-bold text-[#ffe399]">{soundEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setShowTutorialModal(true);
            }}
            className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
          >
            <span>{lang === 'id' ? 'Tutorial & Aturan' : 'Tutorial & Rules'}</span>
            <span className="text-[#98f0e0] font-bold">Guide</span>
          </button>

          {!compact && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setShowShortcutsModal(true);
              }}
              className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
            >
              <span>{lang === 'id' ? 'Pintasan Keyboard' : 'Keyboard Shortcuts'}</span>
              <span className="px-1.5 py-0.5 rounded bg-white/15 font-mono text-[10px] font-bold">
                ?
              </span>
            </button>
          )}

          {compact && (
            <button
              type="button"
              onClick={() =>
                void (viewport.isFullscreen
                  ? viewport.exitFullscreen()
                  : viewport.enterLandscapeFullscreen())
              }
              className="w-full min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center justify-between"
            >
              <span>{lang === 'id' ? 'Layar Penuh' : 'Fullscreen'}</span>
              <span className="font-bold">
                {viewport.isFullscreen
                  ? lang === 'id'
                    ? 'Keluar'
                    : 'Exit'
                  : lang === 'id'
                    ? 'Aktifkan'
                    : 'Enter'}
              </span>
            </button>
          )}

          {activeRoom.mode !== 'bot' && (
            <button
              type="button"
              onClick={() => void handleCopyInviteLink()}
              className="w-full min-h-[34px] px-3 rounded-xl bg-[#63e6be]/20 border border-[#63e6be]/50 text-xs font-bold text-[#a9f5dc]"
            >
              {lang === 'id' ? 'Salin Link Meja' : 'Copy Invite Link'}
              {activeRoom.inviteCode ? ` (${activeRoom.inviteCode})` : ''}
            </button>
          )}
        </div>
      )}

      {/* RECONNECTING BANNER (Shown cleanly when network drops mid-game) */}
      {(reconnecting || !socketConnected) && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed top-2.5 left-1/2 -translate-x-1/2 z-50 glass-panel rounded-full px-3.5 py-1.5 border border-[#ffe399]/60 flex items-center gap-2 text-[11px] font-bold text-[#ffe6a3] shadow-lg"
        >
          <span className="w-2 h-2 rounded-full bg-[#ffe399] animate-ping shrink-0" />
          <span>
            {lang === 'id'
              ? 'Koneksi terputus — Menyambung ulang ke meja...'
              : 'Connection lost — Reconnecting to your seat...'}
          </span>
        </div>
      )}

      {/* TOP-RIGHT COMPACT ROOM STATUS / INVITE PILL */}
      <div
        className={`fixed z-20 flex items-center gap-1.5 ${
          compact ? 'top-2 right-2.5' : 'top-4 right-4'
        }`}
      >
        <button
          type="button"
          onClick={() => setShowInviteModal(true)}
          title={lang === 'id' ? 'Undang Teman / Pemain Lobi' : 'Invite Friends or Lobby Players'}
          className={`ref-cta-btn-sm rounded-full font-extrabold flex items-center gap-1 ${
            compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
          }`}
        >
          <span>+ {lang === 'id' ? 'Undang' : 'Invite'}</span>
        </button>
        {waitingPlayers.length > 0 && (
          <span
            title={waitingPlayers.map((w) => w.displayName).join(', ')}
            className={`rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 font-bold text-[#ffe6a3] ${
              compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            {waitingPlayers.length} {lang === 'id' ? 'Menunggu' : 'Waiting'}
          </span>
        )}
        {activeRoom.inviteCode && (
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            title={
              lang === 'id'
                ? 'Salin link undangan meja (?join=...)'
                : 'Copy shareable invite link (?join=...)'
            }
            className={`sculpt-btn rounded-full font-mono font-bold text-[#74c0fc] flex items-center gap-1 ${
              compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
            }`}
          >
            <svg
              width={compact ? 11 : 13}
              height={compact ? 11 : 13}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            <span>{activeRoom.inviteCode}</span>
          </button>
        )}
        <div
          className={`rounded-full bg-[#242d40]/70 border border-white/15 font-bold text-[#dbe6ff] ${
            compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
          }`}
        >
          <span>{state.roundNumber > 0 ? `R${state.roundNumber}` : 'Lobby'}</span>
          <span className="mx-1.5 opacity-45">•</span>
          <span className="text-[#98f0e0]">{formatShortChips(state.config.baseStake)}</span>
        </div>
      </div>

      {/* FLOATING LEFT GLASS COMBO HINTS PANEL (Reference UI: translucent card on left!) */}
      {state.phase === 'PLAYING' && scannedCombos.length > 0 && comboPanelOpen && (
        <aside
          aria-label="Petunjuk Kombinasi di Tangan"
          className={`fixed z-30 glass-panel rounded-2xl flex flex-col no-scrollbar overflow-y-auto ${
            compact
              ? 'left-2 bottom-[62px] w-[108px] max-h-[116px] p-1.5 gap-1'
              : 'left-4 top-[44%] -translate-y-1/2 w-40 max-h-[260px] p-2.5 gap-1.5'
          }`}
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[9px] font-extrabold uppercase tracking-wider text-[#cfe0ff]">
              {lang === 'id' ? 'Combo' : 'Combos'}
            </span>
            <button
              type="button"
              onClick={() => setComboPanelOpen(false)}
              className="text-[10px] text-white/60 hover:text-white leading-none"
              aria-label="Sembunyikan Petunjuk Combo"
            >
              ✕
            </button>
          </div>
          {scannedCombos.map((group) => {
            const canBeatNow = isMyTurn && group.playableCombos.length > 0;
            const count = canBeatNow ? group.playableCombos.length : group.combos.length;
            return (
              <button
                key={group.type}
                type="button"
                onClick={() => handleSelectComboChip(group.type)}
                className={`rounded-lg font-bold border text-left flex items-center justify-between gap-1 transition-all shrink-0 ${
                  compact ? 'min-h-[24px] px-2 text-[10px]' : 'min-h-[32px] px-2.5 text-xs'
                } ${
                  group.type === 'JOKER'
                    ? 'bg-[#7f1d1d]/85 border-[#ffe399] text-[#fef08a]'
                    : canBeatNow
                      ? 'bg-[#63e6be]/25 border-[#63e6be] text-[#d3fff1] shadow-sm'
                      : 'bg-[#2a3449]/65 border-white/12 text-[#d2ddf5] hover:bg-[#36435e]/80'
                }`}
              >
                <span className="truncate">{formatComboLabel(group.type)}</span>
                <span className="opacity-80 tabular-nums shrink-0">({count})</span>
              </button>
            );
          })}
        </aside>
      )}

      {/* MAIN SCULPTED OVAL TABLE STAGE — Wide & Spacious on Mobile Landscape and Desktop */}
      <main
        className={`flex-1 min-h-0 relative flex items-center justify-center safe-area-x ${
          compact ? 'pt-5 pb-4 px-5' : 'pt-10 pb-8 px-8 sm:px-14'
        }`}
      >
        {/* Sculpted Oval Outer Rail */}
        <div
          className={`relative w-full h-full flex items-center justify-center ${
            isSlate ? 'slate-table-rail' : 'emerald-table-rail'
          } ${
            compact
              ? 'max-w-[94vw] rounded-[104px] p-2.5'
              : 'max-w-[1280px] max-h-[640px] rounded-[260px] p-4 sm:p-6'
          }`}
        >
          {/* Recessed Matte Inner Felt */}
          <div
            className={`relative w-full h-full flex flex-col items-center justify-center text-center ${
              isSlate ? 'slate-table-felt' : 'emerald-table-felt'
            } ${compact ? 'rounded-[94px] px-8 py-2' : 'rounded-[238px] px-14 py-6'}`}
          >
            {/* Subtle Center Table Label positioned cleanly below Top Seat capsule */}
            {!compact && !(isFrontComboPlay && tablePlayRelSeat === 2) && (
              <p className="absolute top-[54px] left-1/2 -translate-x-1/2 text-[10px] font-bold uppercase tracking-widest text-white/45 pointer-events-none whitespace-nowrap">
                {activeRoom.name}
                {state.config.jokerEnabled ? ' • JOKER' : ''}
              </p>
            )}

            {/* Pre-Game 5-4-3-2-1 Countdown Overlay */}
            {isCountingDown && (
              <PreGameCountdownOverlay seconds={countdownSeconds} lang={lang} compact={compact} />
            )}

            {/* Dealing Animation Overlay */}
            {isDealing &&
              !isCountingDown &&
              !state.tablePlay &&
              !state.myPendingShowDecision && <DealingOverlay />}

            {/* Big Combo Burst Callout */}
            {comboBanner && (
              <div
                key={comboBanner.key}
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 animate-combo-burst ${
                  compact ? 'top-4' : 'top-7'
                }`}
              >
                <span
                  className={`inline-block rounded-full font-black tracking-wider shadow-xl border ${
                    compact ? 'px-3 py-0.5 text-[10px]' : 'px-4 py-1.5 text-xs sm:text-sm'
                  } ${
                    comboBanner.tier === 'JOKER'
                      ? 'bg-[#7f1d1d] text-[#fef08a] border-[#facc15]'
                      : comboBanner.tier === 'ROYAL_FLUSH' || comboBanner.tier === 'STRAIGHT_FLUSH'
                        ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0e1f33] border-white/60'
                        : comboBanner.tier === 'FOUR_OF_A_KIND'
                          ? 'bg-[#d4447c] text-white border-[#ffc9de]'
                          : 'bg-[#283348]/95 text-[#74c0fc] border-[#74c0fc]/70'
                  }`}
                >
                  {comboBanner.label}!
                </span>
              </div>
            )}

            {/* Center Content: WAITING / PRE_PLAY_SHOW / PLAYED CARDS / FREE LEAD */}
            {state.phase === 'WAITING' ? (
              <div className={compact ? 'space-y-1.5' : 'space-y-3'}>
                <p className={`font-extrabold text-[#f1f5ff] ${compact ? 'text-xs' : 'text-base'}`}>
                  {t.waitingPlayers} ({state.seats.length}/4)
                </p>
                {isHost ? (
                  <div className="flex items-center justify-center flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowInviteModal(true)}
                      className={`sculpt-btn rounded-full font-bold text-[#98f0e0] ${
                        compact ? 'min-h-[30px] px-3 text-[10px]' : 'min-h-[40px] px-4 text-xs'
                      }`}
                    >
                      + {lang === 'id' ? 'Undang Pemain' : 'Invite Players'}
                    </button>
                    {activeRoom.mode !== 'bot' && (
                      <button
                        type="button"
                        onClick={() => void handleCopyInviteLink()}
                        className={`sculpt-btn rounded-full font-bold text-[#74c0fc] ${
                          compact ? 'min-h-[30px] px-3 text-[10px]' : 'min-h-[40px] px-4 text-xs'
                        }`}
                      >
                        {lang === 'id' ? 'Salin Link' : 'Copy Link'}
                      </button>
                    )}
                    {state.seats.length < 4 && (
                      <button
                        type="button"
                        disabled={isCountingDown}
                        onClick={() => void fillBots('medium')}
                        className={`sculpt-btn rounded-full font-bold text-[#eef3ff] disabled:opacity-40 ${
                          compact ? 'min-h-[30px] px-3 text-[10px]' : 'min-h-[40px] px-4 text-xs'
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
                      className={`ref-cta-btn rounded-full font-black disabled:opacity-40 ${
                        compact ? 'min-h-[30px] px-4 text-[10px]' : 'min-h-[40px] px-5 text-xs'
                      }`}
                    >
                      {t.startGame}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-white/65">
                      {lang === 'id' ? 'Menunggu host memulai...' : 'Waiting for host to start...'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowInviteModal(true)}
                      className={`sculpt-btn rounded-full font-bold text-[#98f0e0] ${
                        compact ? 'min-h-[28px] px-3 text-[10px]' : 'min-h-[34px] px-4 text-xs'
                      }`}
                    >
                      + {lang === 'id' ? 'Undang Pemain' : 'Invite Players'}
                    </button>
                  </div>
                )}
              </div>
            ) : state.phase === 'PRE_PLAY_SHOW' ? (
              state.myPendingShowDecision && state.myShowableOptions.length > 0 ? (
                /* Transparent compact Show Off ×2 glass prompt right inside the oval */
                <div
                  role="dialog"
                  aria-label="Pilihan Show Off"
                  className={`w-full glass-panel rounded-2xl animate-show-reveal max-h-full overflow-y-auto no-scrollbar ${
                    compact ? 'max-w-[270px] p-2 space-y-1' : 'max-w-sm p-3.5 space-y-2.5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-[#ffe399]">
                      Show Off ×2?
                    </span>
                    <span className="text-[10px] text-[#d3e2ff]">Menang ×2 • Kalah ×2</span>
                  </div>

                  {state.prePlayShowDeadline && (
                    <TurnGauge
                      deadline={state.prePlayShowDeadline}
                      totalMs={state.config.prePlayShowTimeoutMs}
                      variant="bar"
                    />
                  )}

                  {state.myShowableOptions.length > 1 && (
                    <div className="flex flex-wrap justify-center gap-1">
                      {state.myShowableOptions.map((opt) => (
                        <button
                          key={opt.category}
                          type="button"
                          onClick={() => setChosenShowCategory(opt.category)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            chosenShowCategory === opt.category
                              ? 'bg-[#63e6be] border-white text-[#0f2033]'
                              : 'bg-white/10 border-white/20 text-[#e4ecff]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {(() => {
                    const activeOpt =
                      state.myShowableOptions.find((o) => o.category === chosenShowCategory) ??
                      state.myShowableOptions[0]!;
                    return (
                      <div className="flex items-center justify-center gap-1">
                        {activeOpt.cards.map((cid) => (
                          <PlayingCard
                            key={cid}
                            cardId={cid}
                            size={compact ? 'xs' : 'sm'}
                            cardStyle={cardStyle}
                            fourColor={fourColorDeck}
                          />
                        ))}
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handlePrePlayShow(false)}
                      className={`sculpt-btn rounded-full font-bold text-[#eef3ff] ${
                        compact ? 'min-h-[28px] text-[10px]' : 'min-h-[36px] text-xs'
                      }`}
                    >
                      Jangan
                    </button>
                    <button
                      type="button"
                      data-sfx="none"
                      disabled={submitting}
                      onClick={() => void handlePrePlayShow(true)}
                      className={`sculpt-btn-cyan rounded-full font-black text-[#0f2033] ${
                        compact ? 'min-h-[28px] text-[10px]' : 'min-h-[36px] text-xs'
                      }`}
                    >
                      Tunjukkan ×2
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 max-w-xs w-full">
                  <p className="text-xs font-bold text-[#a5d8ff]">
                    {lang === 'id' ? 'Menunggu pilihan Show Off ×2...' : 'Waiting for Show Off ×2...'}
                  </p>
                  {state.prePlayShowDeadline && (
                    <TurnGauge
                      deadline={state.prePlayShowDeadline}
                      totalMs={state.config.prePlayShowTimeoutMs}
                      variant="bar"
                    />
                  )}
                </div>
              )
            ) : state.tablePlay ? (
              isFrontComboPlay ? (
                <>
                  {/* Subtle center turn readout while the active combo is fanned in front of its player */}
                  <p className={`font-semibold text-white/45 pointer-events-none ${compact ? 'text-[10px]' : 'text-xs'}`}>
                    {isMyTurn
                      ? t.yourTurn
                      : `Giliran ${state.seats[state.currentTurnSeat]?.displayName ?? ''}`}
                  </p>

                  {/* Non-Pair Combo fanned directly in front of the player who slammed it (New Big2 style) */}
                  <div
                    className={`absolute z-20 flex flex-col items-center gap-1 pointer-events-none ${frontComboPositionClass}`}
                  >
                    <div
                      className={`inline-flex items-center gap-1.5 rounded-full bg-[#242e42]/88 border border-white/15 font-bold text-[#74c0fc] shadow-sm whitespace-nowrap ${
                        compact ? 'px-2 py-0.5 text-[9px]' : 'px-2.5 py-0.5 text-[11px]'
                      }`}
                    >
                      <span className="text-[#ffe399] font-extrabold">
                        {formatComboLabel(state.tablePlay.combo.type)}
                      </span>
                      <span className="text-white/75 font-semibold">
                        • {state.seats[state.tablePlay.seatIndex]?.displayName}
                      </span>
                    </div>
                    <div
                      key={tablePlayRenderKey}
                      className={`flex items-end justify-center ${throwDirectionClass}`}
                    >
                      {state.tablePlay.combo.cards.map((cid, idx, arr) => {
                        const mid = (arr.length - 1) / 2;
                        const angle = arr.length >= 3 ? (idx - mid) * 3.5 : 0;
                        const arcY = arr.length >= 3 ? Math.abs(idx - mid) * 2 : 0;
                        return (
                          <div
                            key={cid}
                            style={{
                              transform: `rotate(${angle}deg) translateY(${arcY}px)`,
                            }}
                            className={idx > 0 ? (compact ? '-ml-3' : '-ml-3.5') : ''}
                          >
                            <PlayingCard
                              cardId={cid}
                              size={compact ? 'xs' : 'sm'}
                              cardStyle={cardStyle}
                              fourColor={fourColorDeck}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                /* SINGLE & PAIR stay cleanly centered on the felt */
                <div className="flex flex-col items-center gap-1">
                  <div
                    className={`flex items-center gap-1.5 font-bold text-[#74c0fc] ${
                      compact ? 'text-[10px]' : 'text-xs'
                    }`}
                  >
                    <span>{formatComboLabel(state.tablePlay.combo.type)}</span>
                    <span className="text-white/60 font-normal">
                      • {state.seats[state.tablePlay.seatIndex]?.displayName}
                    </span>
                  </div>
                  <div
                    key={tablePlayRenderKey}
                    className={`flex items-center justify-center ${
                      compact ? 'gap-1' : 'gap-1.5 sm:gap-2'
                    } ${throwDirectionClass}`}
                  >
                    {state.tablePlay.combo.cards.map((cid) => (
                      <PlayingCard
                        key={cid}
                        cardId={cid}
                        size={compact ? 'sm' : 'md'}
                        cardStyle={cardStyle}
                        fourColor={fourColorDeck}
                      />
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-0.5">
                <p className={`font-bold text-[#e6eeff] ${compact ? 'text-xs' : 'text-sm'}`}>
                  {state.mustInclude3D
                    ? lang === 'id'
                      ? 'Ronde 1: Wajib awali 3♦'
                      : 'Round 1: Must include 3♦'
                    : lang === 'id'
                      ? 'Meja Kosong • Bebas Main'
                      : 'Free Lead'}
                </p>
                <p className={compact ? 'text-[10px] text-white/60' : 'text-xs text-white/60'}>
                  {isMyTurn
                    ? t.yourTurn
                    : `Giliran ${state.seats[state.currentTurnSeat]?.displayName ?? ''}`}
                </p>
              </div>
            )}
          </div>

          {/* Flying Winner Chips & Floating Settlement Overlay */}
          {chipFlightResult && !isCountingDown && (
            <ChipFlightOverlay
              result={chipFlightResult}
              mySeatIdx={mySeatIdx}
              compact={compact}
            />
          )}

          {/* Real-time Throwable Props Flight + Impact Overlay */}
          <TableThrowOverlay
            throws={tableThrows}
            compact={compact}
            resolveCoords={(playerId) => {
              const found = state.seats.find((s) => s.playerId === playerId);
              if (!found) return null;
              const rel = (found.seatIndex - mySeatIdx + 4) % 4;
              if (rel === 0) return { x: 50, y: 98 };
              if (rel === 1) return { x: 98, y: 50 };
              if (rel === 2) return { x: 50, y: 2 };
              return { x: 2, y: 50 };
            }}
          />

          {/* RIM-PERCHED SEAT ORBS (Top, Right, Left — Counter-Clockwise!) */}
          {/* Top Seat perched on upper rail */}
          <div
            className={`absolute left-1/2 -translate-x-1/2 z-20 ${
              compact ? '-top-4' : '-top-7'
            }`}
          >
            {seatTop ? (
              <SeatOrb
                seat={seatTop}
                compact={compact}
                position="top"
                isActive={state.phase === 'PLAYING' && state.currentTurnSeat === seatTop.seatIndex}
                isPassed={state.phase === 'PLAYING' && state.tablePlay !== null && seatTop.hasPassed}
                isBankrupt={state.phase === 'ROUND_END' && seatTop.chips <= 0}
                turnDeadline={
                  state.phase === 'PLAYING' && state.currentTurnSeat === seatTop.seatIndex
                    ? state.turnDeadline
                    : null
                }
                turnTimeoutMs={state.config.turnTimeoutMs}
                showOff={showOffBySeat.get(seatTop.seatIndex) ?? null}
                showOffOpen={
                  Boolean(openShowOffSeats[seatTop.seatIndex]) ||
                  shownCardsEvent?.seatIndex === seatTop.seatIndex
                }
                cardStyle={cardStyle}
                fourColor={fourColorDeck}
                isBlocked={blockedSet.has(seatTop.playerId)}
                speechBubble={avatarBubbles[seatTop.playerId]?.text}
                onOpenProfile={() => openSeatProfile(seatTop)}
                onToggleShowOff={() => toggleSeatShowOff(seatTop.seatIndex)}
              />
            ) : (
              <EmptyOrb compact={compact} onClick={() => setShowInviteModal(true)} />
            )}
          </div>

          {/* Left Seat perched on left curved rail */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 z-20 ${
              compact ? '-left-4' : '-left-7'
            }`}
          >
            {seatLeft ? (
              <SeatOrb
                seat={seatLeft}
                compact={compact}
                position="left"
                isActive={state.phase === 'PLAYING' && state.currentTurnSeat === seatLeft.seatIndex}
                isPassed={state.phase === 'PLAYING' && state.tablePlay !== null && seatLeft.hasPassed}
                isBankrupt={state.phase === 'ROUND_END' && seatLeft.chips <= 0}
                turnDeadline={
                  state.phase === 'PLAYING' && state.currentTurnSeat === seatLeft.seatIndex
                    ? state.turnDeadline
                    : null
                }
                turnTimeoutMs={state.config.turnTimeoutMs}
                showOff={showOffBySeat.get(seatLeft.seatIndex) ?? null}
                showOffOpen={
                  Boolean(openShowOffSeats[seatLeft.seatIndex]) ||
                  shownCardsEvent?.seatIndex === seatLeft.seatIndex
                }
                cardStyle={cardStyle}
                fourColor={fourColorDeck}
                isBlocked={blockedSet.has(seatLeft.playerId)}
                speechBubble={avatarBubbles[seatLeft.playerId]?.text}
                onOpenProfile={() => openSeatProfile(seatLeft)}
                onToggleShowOff={() => toggleSeatShowOff(seatLeft.seatIndex)}
              />
            ) : (
              <EmptyOrb compact={compact} onClick={() => setShowInviteModal(true)} />
            )}
          </div>

          {/* Right Seat perched on right curved rail */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 z-20 ${
              compact ? '-right-4' : '-right-7'
            }`}
          >
            {seatRight ? (
              <SeatOrb
                seat={seatRight}
                compact={compact}
                position="right"
                isActive={state.phase === 'PLAYING' && state.currentTurnSeat === seatRight.seatIndex}
                isPassed={state.phase === 'PLAYING' && state.tablePlay !== null && seatRight.hasPassed}
                isBankrupt={state.phase === 'ROUND_END' && seatRight.chips <= 0}
                turnDeadline={
                  state.phase === 'PLAYING' && state.currentTurnSeat === seatRight.seatIndex
                    ? state.turnDeadline
                    : null
                }
                turnTimeoutMs={state.config.turnTimeoutMs}
                showOff={showOffBySeat.get(seatRight.seatIndex) ?? null}
                showOffOpen={
                  Boolean(openShowOffSeats[seatRight.seatIndex]) ||
                  shownCardsEvent?.seatIndex === seatRight.seatIndex
                }
                cardStyle={cardStyle}
                fourColor={fourColorDeck}
                isBlocked={blockedSet.has(seatRight.playerId)}
                speechBubble={avatarBubbles[seatRight.playerId]?.text}
                onOpenProfile={() => openSeatProfile(seatRight)}
                onToggleShowOff={() => toggleSeatShowOff(seatRight.seatIndex)}
              />
            ) : (
              <EmptyOrb compact={compact} onClick={() => setShowInviteModal(true)} />
            )}
          </div>

          {/* MY SEAT ORB PERCHED ON BOTTOM CENTER OF THE OVAL RAIL (Exact mirror of Top/Left/Right SeatOrb) */}
          {!isWaitingSpectator && (
            <div
              className={`absolute left-1/2 -translate-x-1/2 z-30 flex flex-col items-center ${
                compact ? '-bottom-4' : '-bottom-7'
              }`}
            >
              {avatarBubbles[user.id] && (
                <AvatarSpeechBubble
                  text={avatarBubbles[user.id]!.text}
                  compact={compact}
                  position="bottom"
                />
              )}
              {/* Name & Chips Capsule facing inward above the orb (matches SeatOrb matte slate plate) */}
              <button
                type="button"
                onClick={() => setShowMyProfile(true)}
                title={lang === 'id' ? 'Lihat Profil Saya' : 'View My Profile'}
                className={`mb-1.5 rounded-full bg-[#242e42]/88 hover:bg-[#2f3c56] border text-center leading-tight shadow transition-colors ${
                  isMyPassed
                    ? 'border-[#ff87a6]/55'
                    : isMyTurn
                      ? 'border-[#63e6be]/70'
                      : 'border-white/12'
                } ${compact ? 'px-2.5 py-0.5 max-w-[104px]' : 'px-3 py-1 max-w-[140px]'}`}
              >
                <p
                  className={`font-bold text-[#f1f5ff] truncate ${
                    compact ? 'text-[9px]' : 'text-[11px]'
                  }`}
                >
                  {mySeat?.displayName ?? user.displayName}
                </p>
                <p
                  className={`text-[#74c0fc] font-bold tabular-nums ${
                    compact ? 'text-[8px]' : 'text-[10px]'
                  }`}
                >
                  {formatShortChips(mySeat?.chips ?? user.chips)}
                </p>
              </button>

              {/* Circular Avatar / TurnGauge Orb anchored dead-center on the bottom oval rail */}
              <div className="relative flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => setShowMyProfile(true)}
                  aria-label={
                    isMyTurn
                      ? `${mySeat?.displayName ?? user.displayName}: ${lang === 'id' ? 'Giliranmu' : 'Your Turn'}`
                      : lang === 'id'
                        ? 'Lihat Profil Saya'
                        : 'View My Profile'
                  }
                  title={lang === 'id' ? 'Lihat Profil Saya' : 'View My Profile'}
                  className={`relative rounded-full flex items-center justify-center font-black shadow-lg transition-transform hover:ring-2 hover:ring-[#74c0fc]/85 ${
                    compact ? 'w-10 h-10 text-xs' : 'w-14 h-14 text-sm'
                  } ${
                    isMyTurn && state.turnDeadline
                      ? 'bg-[#2a3954]'
                      : isMyTurn
                        ? 'bg-[#2a3954] ring-2 ring-[#63e6be]'
                        : isMyPassed
                          ? 'bg-[#2b354a]/90 border-2 border-[#ff87a6]/75 opacity-85'
                          : 'bg-[#2b354a] border-2 border-white/25'
                  }`}
                >
                  {isMyTurn && state.turnDeadline ? (
                    <TurnGauge
                      deadline={state.turnDeadline}
                      totalMs={state.config.turnTimeoutMs}
                      variant="ring"
                      size={compact ? 40 : 56}
                    />
                  ) : (
                    <span className="text-[#eef3ff]">{mySeat?.avatar ?? user.avatar}</span>
                  )}

                  {/* Single consistent bottom-edge status ribbon (matches PASS ribbon on opponent SeatOrbs) */}
                  {isMyPassed ? (
                    <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#c2255c] border border-[#ffc9dc]/70 text-white text-[8px] font-black tracking-wider shadow whitespace-nowrap">
                      PASS
                    </span>
                  ) : isMyTurn ? (
                    <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#63e6be] text-[#0d1f33] text-[8px] font-black tracking-wider shadow whitespace-nowrap">
                      {lang === 'id' ? 'GILIRAN' : 'TURN'}
                    </span>
                  ) : null}
                </button>

                {/* Show Off ×2 badge & expandable mini-cards anchored to the right so orb never shifts off center */}
                {myShowOff && (
                  <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleSeatShowOff(mySeatIdx)}
                      className="px-2 py-0.5 rounded-full bg-[#ffe399]/20 hover:bg-[#ffe399]/35 border border-[#ffe399] text-[#ffe399] text-[9px] font-black whitespace-nowrap"
                    >
                      Show ×2
                    </button>
                    {isMyShowOffExpanded && (
                      <div className="flex items-center gap-0.5 glass-panel rounded-xl px-1.5 py-1 animate-show-reveal">
                        {myShowOff.cards.map((cid) => (
                          <MiniCardPill
                            key={cid}
                            cardId={cid}
                            cardStyle={cardStyle}
                            fourColor={fourColorDeck}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Bottom Seated Player indicator when viewing table in WAITING spectator status */}
          {seatBottomSpectated && (
            <div
              className={`absolute left-1/2 -translate-x-1/2 z-20 ${
                compact ? '-bottom-3' : '-bottom-5'
              }`}
            >
              <button
                type="button"
                onClick={() => openSeatProfile(seatBottomSpectated)}
                className="rounded-full bg-[#242e42]/90 hover:bg-[#2f3c56] border border-white/20 px-3 py-1 flex items-center gap-2 shadow-lg text-xs"
              >
                <span className="w-6 h-6 rounded-full sculpt-orb flex items-center justify-center text-[10px] font-black text-white">
                  {seatBottomSpectated.avatar}
                </span>
                <span className="font-bold text-white truncate max-w-[110px]">
                  {seatBottomSpectated.displayName}
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-[#6cbcf2]/25 text-[#a5d8ff] text-[10px] font-black tabular-nums">
                  {seatBottomSpectated.cardCount}
                </span>
                {state.phase === 'PLAYING' &&
                  state.tablePlay !== null &&
                  seatBottomSpectated.hasPassed && (
                    <span className="px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#f3709c] to-[#d4447c] text-white text-[9px] font-black">
                      PASS
                    </span>
                  )}
              </button>
            </div>
          )}
        </div>
      </main>

      {/* BOTTOM DOCK: Chat (Left) + Timer/Avatar + 13-Card Hand with GROUP + Sculpted Action Cluster (Right) */}
      <footer
        className={`relative shrink-0 safe-area-x safe-area-b flex items-end justify-between gap-2 ${
          compact ? 'pb-1.5 pt-1' : 'px-4 pb-3 pt-2'
        }`}
      >
        {/* Bottom-Left: Chat Floating Button (+ own mini profile pill only when waiting spectator) */}
        <div className="flex items-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setChatOpen((o) => !o)}
            aria-label="Buka Chat Meja"
            className={`sculpt-btn relative rounded-full flex items-center justify-center text-[#eef3ff] ${
              compact ? 'w-9 h-9' : 'w-12 h-12'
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
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#f06595] text-white text-[9px] font-black flex items-center justify-center">
                {visibleChatMessages.length}
              </span>
            )}
          </button>

          <QuickEmotePicker
            emotes={CAPSA_QUICK_EMOTES}
            compact={compact}
            lang={lang}
            variant="capsa"
            onSend={(rx) => void sendChat(rx, true)}
          />

          {isWaitingSpectator && (
            <button
              type="button"
              onClick={() => setShowMyProfile(true)}
              title={lang === 'id' ? 'Lihat Profil Saya' : 'View My Profile'}
              className="relative shrink-0 rounded-full hover:ring-2 hover:ring-[#74c0fc]/75 transition-all"
            >
              <div
                className={`rounded-full bg-[#2a354b] border-2 border-white/25 flex items-center justify-center font-extrabold text-[#dbe6ff] shadow-md ${
                  compact ? 'w-9 h-9 text-[11px]' : 'w-11 h-11 text-xs'
                }`}
              >
                {user.avatar}
              </div>
              <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-[#f59f00] text-[#1d1404] text-[7px] font-black tracking-wider shadow whitespace-nowrap">
                WAIT
              </span>
            </button>
          )}
        </div>

        {/* Center-Bottom + Right: WAITING Spectator Banner OR 13-Card Hand + Action Cluster */}
        {isWaitingSpectator ? (
          <div className="flex-1 min-w-0 flex items-center justify-between gap-2 glass-panel rounded-2xl px-3.5 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ffe399]/20 border border-[#ffe399]/70 text-[#ffe6a3] text-[10px] font-black tracking-wider shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#ffe399] animate-pulse" />
                WAITING
              </span>
              <p className={`text-[#e6eeff] font-semibold truncate ${compact ? 'text-[10px]' : 'text-xs'}`}>
                {state.phase === 'ROUND_END'
                  ? lang === 'id'
                    ? 'Ronde selesai — tekan Ronde Berikutnya untuk langsung ikut bermain!'
                    : 'Round finished — press Next Round to take your seat!'
                  : lang === 'id'
                    ? 'Permainan sedang berlangsung — kamu otomatis masuk bermain di ronde berikutnya.'
                    : 'Game in progress — you will automatically take a seat on the next round.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowInviteModal(true)}
                className={`sculpt-btn rounded-xl font-bold text-[#98f0e0] ${
                  compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-xs'
                }`}
              >
                + {lang === 'id' ? 'Undang' : 'Invite'}
              </button>
              <button
                type="button"
                onClick={() => void leaveRoom()}
                className={`sculpt-btn-pink rounded-xl font-black ${
                  compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
                }`}
              >
                {t.leaveTable}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Center-Bottom: Fixed-height 13-Card Hand + Floating "GROUP" Strip (table never resizes on group/ungroup!) */}
            <div className="flex-1 min-w-0 relative flex flex-col items-center">
          {/* Floating GROUP / UNGROUP pill strip directly above selected cards */}
          {selected.length > 0 && state.phase === 'PLAYING' && (
            <div
              className={`absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 whitespace-nowrap ${
                compact ? 'top-0' : '-top-1'
              }`}
            >
              <button
                type="button"
                disabled={!canGroupSelected}
                onClick={handleCreateManualGroup}
                className={`sculpt-btn-cyan rounded-full font-black text-[#0f2033] disabled:opacity-40 ${
                  compact ? 'min-h-[24px] px-2.5 text-[10px]' : 'min-h-[30px] px-3.5 text-xs'
                }`}
              >
                GROUP ({selected.length}/5)
              </button>
              {hasSelectedInGroup && (
                <button
                  type="button"
                  onClick={handleUngroupSelected}
                  className={`sculpt-btn rounded-full font-bold text-[#eef3ff] ${
                    compact ? 'min-h-[24px] px-2 text-[10px]' : 'min-h-[30px] px-3 text-xs'
                  }`}
                >
                  UNGROUP
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelected([])}
                className={`sculpt-btn rounded-full font-semibold text-white/80 ${
                  compact ? 'min-h-[24px] px-2 text-[10px]' : 'min-h-[30px] px-2.5 text-[11px]'
                }`}
              >
                ✕
              </button>
            </div>
          )}

          {/* Hand Cards Row — locked constant height so adding/removing card groups NEVER shrinks or grows the oval table */}
          <div
            className={`w-full overflow-x-auto no-scrollbar flex items-end ${
              compact ? 'h-[94px]' : 'h-[116px] sm:h-[140px]'
            }`}
          >
            {state.myHand.length === 0 ? (
              <div className="w-full h-full flex items-center justify-center">
                <p className="text-center text-xs text-white/60">
                  {state.phase === 'WAITING'
                    ? 'Kartu dibagikan setelah mulai...'
                    : 'Kartu habis!'}
                </p>
              </div>
            ) : (
              <div
                className={`flex items-end min-w-max mx-auto px-1 ${
                  compact ? 'gap-1.5' : 'gap-2.5'
                }`}
              >
                {/* Player-defined Custom Groups */}
                {customGroups.map((grpCards, gIdx) => {
                  const evalGrp = evaluateCombo(grpCards);
                  const grpLabel = evalGrp ? formatComboLabel(evalGrp.type) : `G${gIdx + 1}`;
                  return (
                    <div
                      key={`custom-grp-${gIdx}-${grpCards.join('-')}`}
                      className={`relative flex flex-col items-center rounded-xl bg-[#273247]/80 border border-[#63e6be]/65 ${
                        compact ? 'px-1 pt-0.5 pb-0.5' : 'px-1.5 pt-1 pb-1'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between gap-1 px-0.5 leading-none">
                        <button
                          type="button"
                          onClick={() => setSelected(grpCards)}
                          className="text-[9px] font-extrabold uppercase tracking-wider text-[#63e6be] hover:underline"
                        >
                          {grpLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUngroupIndex(gIdx)}
                          className="text-[9px] text-white/60 hover:text-white font-bold px-0.5"
                          aria-label="Buka grup"
                        >
                          ✕
                        </button>
                      </div>
                      <div className={`flex items-end ${compact ? 'pt-0.5' : 'pt-1 gap-1'}`}>
                        {grpCards.map((cardId, cIdx) => (
                          <PlayingCard
                            key={cardId}
                            cardId={cardId}
                            interactive
                            size={compact ? 'sm' : 'md'}
                            cardStyle={cardStyle}
                            selected={selected.includes(cardId)}
                            fourColor={fourColorDeck}
                            className={compact && cIdx > 0 ? '-ml-3' : ''}
                            onClick={() => toggleCard(cardId)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* Remaining Sorted Ungrouped Hand */}
                {ungroupedSortedHand.length > 0 && (
                  <div className={`flex items-end ${compact ? 'pb-0.5' : 'gap-1 pb-1'}`}>
                    {ungroupedSortedHand.map((cardId, idx) => (
                      <PlayingCard
                        key={cardId}
                        cardId={cardId}
                        interactive
                        size={compact ? 'sm' : 'md'}
                        cardStyle={cardStyle}
                        selected={selected.includes(cardId)}
                        fourColor={fourColorDeck}
                        dealAnimIndex={isDealing ? idx : null}
                        className={compact && idx > 0 ? '-ml-3' : ''}
                        onClick={() => toggleCard(cardId)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom-Right: Sculpted Action Cluster (Reference UI: mini pills top + Pink Pass & Cyan Play bottom!) */}
        <div className={`relative flex flex-col items-end shrink-0 ${compact ? 'gap-1' : 'gap-1.5'}`}>
          {/* Floating Auto-Pass indicator (absolute so it never shifts footer/table height) */}
          {autoPassing && (
            <span className="pointer-events-none absolute -top-6 right-0 whitespace-nowrap px-2.5 py-0.5 rounded-full bg-[#ffe399]/20 border border-[#ffe399]/60 text-[#ffe6a3] text-[10px] font-bold animate-pulse">
              {lang === 'id' ? 'Tidak ada kartu lawan • Auto-Pass...' : 'No legal play • Auto-passing...'}
            </span>
          )}

          {/* Top Mini Utility Pills: Sort + Hint */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSortMode((m) => (m === 'rank' ? 'suit' : 'rank'))}
              title={lang === 'id' ? 'Ubah urutan kartu (Shortcut: S)' : 'Toggle sort order (Key: S)'}
              className={`sculpt-btn rounded-xl font-bold text-[#e5eeff] ${
                compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-xs'
              }`}
            >
              {sortMode === 'rank' ? (lang === 'id' ? 'Angka' : 'Rank') : lang === 'id' ? 'Jenis' : 'Suit'}
              {!compact && <kbd className="ml-1.5 text-[9px] opacity-55 font-mono">S</kbd>}
            </button>
            <button
              type="button"
              disabled={!isMyTurn}
              onClick={handleHint}
              title={lang === 'id' ? 'Petunjuk kombinasi (Shortcut: H)' : 'Cycle legal combo hints (Key: H)'}
              className={`sculpt-btn rounded-xl font-bold text-[#a9f5dc] disabled:opacity-40 ${
                compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
            >
              {t.hint}
              {!compact && <kbd className="ml-1.5 text-[9px] opacity-65 font-mono">H</kbd>}
            </button>
          </div>

          {/* Primary Action Pills: Coral-Pink PASS + Luminous Cyan BANTING */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-sfx="none"
              disabled={!canPass || submitting}
              onClick={() => void handlePass()}
              title={lang === 'id' ? 'Lewati giliran (Shortcut: P)' : 'Pass turn (Key: P)'}
              className={`sculpt-btn-pink rounded-2xl font-black text-white disabled:opacity-35 ${
                compact ? 'min-h-[34px] px-3.5 text-xs' : 'min-h-[44px] px-5 text-sm'
              } ${isMyTurn && canPass && !hasLegalPlay ? 'ring-2 ring-[#ffe399]/80' : ''}`}
            >
              {t.pass}
              {!compact && <kbd className="ml-1.5 text-[10px] opacity-70 font-mono">P</kbd>}
            </button>
            <button
              type="button"
              data-sfx="none"
              disabled={!isMyTurn || selected.length === 0 || !selectedCombo || submitting}
              onClick={() => void handlePlay()}
              title={lang === 'id' ? 'Banting kartu terpilih (Shortcut: Enter / Space)' : 'Play selected cards (Key: Enter / Space)'}
              className={`sculpt-btn-cyan rounded-2xl font-black disabled:opacity-35 ${
                compact ? 'min-h-[34px] px-3.5 text-xs' : 'min-h-[44px] px-5 text-sm'
              }`}
            >
              {t.play}
              {selectedCombo && !compact ? ` (${formatComboLabel(selectedCombo.type)})` : ''}
              {!compact && !selectedCombo && (
                <kbd className="ml-1.5 text-[10px] opacity-70 font-mono">↵</kbd>
              )}
            </button>
          </div>
        </div>
          </>
        )}
      </footer>

      {/* FLOATING GLASS CHAT DRAWER (Bottom-Left) */}
      {chatOpen && (
        <aside
          aria-label="Chat Meja"
          className={`fixed left-3 z-40 w-72 max-w-[calc(100vw-1.5rem)] glass-panel rounded-2xl flex flex-col overflow-hidden ${
            compact ? 'bottom-12 max-h-[calc(100dvh-4.5rem)]' : 'bottom-18'
          }`}
        >
          <div className="px-3 py-2 bg-black/20 border-b border-white/15 flex items-center justify-between">
            <span className="text-xs font-bold">Chat Meja</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="text-xs text-white/70 hover:text-white px-2 py-0.5"
            >
              Tutup
            </button>
          </div>
          <div className={`${compact ? 'h-28' : 'h-44'} overflow-y-auto p-2.5 space-y-1.5 text-xs`}>
            {hiddenChatCount > 0 && (
              <p className="text-[10px] text-white/50 italic text-center">
                {hiddenChatCount} pesan dari pemain diblokir disembunyikan.
              </p>
            )}
            {visibleChatMessages.length === 0 ? (
              <p className="text-white/55 text-center py-4">Belum ada pesan.</p>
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
                className="px-2 py-0.5 rounded-full bg-white/12 hover:bg-white/20 text-[10px] font-semibold text-[#eef3ff]"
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
              placeholder="Tulis pesan..."
              className="flex-1 min-h-[32px] px-2.5 rounded-xl bg-[#222c3f]/90 border border-white/15 text-xs text-white placeholder-white/45"
            />
            <button
              type="submit"
              className="sculpt-btn-cyan min-h-[32px] px-3 rounded-xl text-[#0f2033] font-black text-xs"
            >
              Kirim
            </button>
          </form>
        </aside>
      )}

      {/* REPORT PLAYER MODAL (Multiplayer Safety) */}
      {reportTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-player-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <form
            onSubmit={handleSubmitReport}
            className={`glass-panel rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto ${
              compact ? 'p-3.5 space-y-2' : 'p-5 space-y-3.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="report-player-title" className={`font-black text-white ${compact ? 'text-sm' : 'text-base'}`}>
                Laporkan {reportTarget.displayName}
              </h2>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-xs font-bold text-white"
              >
                Batal
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {REPORT_REASONS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setReportReason(r.id)}
                  className={`rounded-xl font-bold text-left border transition-all ${
                    compact ? 'min-h-[30px] px-2.5 text-[10px]' : 'min-h-[36px] px-3 text-xs'
                  } ${
                    reportReason === r.id
                      ? 'bg-[#d4447c]/35 border-[#ff87a6] text-white'
                      : 'bg-[#242e42]/75 border-white/12 text-white/75 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <textarea
              rows={compact ? 2 : 3}
              maxLength={240}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Detail tambahan (opsional)..."
              className="w-full sculpt-input rounded-2xl p-2.5 text-xs resize-none"
            />

            <button
              type="submit"
              disabled={reportBusy}
              className={`w-full sculpt-btn-pink rounded-2xl text-white font-black disabled:opacity-50 ${
                compact ? 'min-h-[34px] text-xs' : 'min-h-[42px] text-sm'
              }`}
            >
              {reportBusy ? 'Mengirim...' : 'Kirim Laporan ke Admin'}
            </button>
          </form>
        </div>
      )}

      {/* IN-TABLE PLAYER PROFILE MODAL (View Profile, Stats, Add Friend, Block, Report) */}
      {profileTarget && (
        <PlayerProfileModal
          target={profileTarget}
          compact={compact}
          onClose={() => setProfileTarget(null)}
          onReport={(tTarget) => setReportTarget(tTarget)}
        />
      )}

      {showMyProfile && (
        <ProfileModal compact={compact} onClose={() => setShowMyProfile(false)} />
      )}

      {showInviteModal && (
        <InvitePlayerModal
          roomId={activeRoom.roomId}
          roomName={activeRoom.name}
          inviteCode={activeRoom.inviteCode}
          compact={compact}
          onClose={() => setShowInviteModal(false)}
        />
      )}

      {showTutorialModal && (
        <CapsaTutorialModal
          compact={compact}
          initialTab="tutorial"
          onClose={() => setShowTutorialModal(false)}
        />
      )}

      {showShortcutsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowShortcutsModal(false);
          }}
          className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 text-[#f1f5ff]"
        >
          <div className="glass-panel rounded-3xl max-w-md w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 id="shortcuts-modal-title" className="text-base font-black text-white">
                {lang === 'id' ? 'Pintasan Keyboard Desktop' : 'Desktop Keyboard Shortcuts'}
              </h2>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="sculpt-btn min-h-[28px] px-3 rounded-full text-xs font-bold text-white"
              >
                {lang === 'id' ? 'Tutup' : 'Close'}
              </button>
            </div>
            <div className="divide-y divide-white/10 text-xs">
              {(
                [
                  ['Enter / Space', lang === 'id' ? 'Banting kartu terpilih' : 'Play selected cards'],
                  ['P', lang === 'id' ? 'Pass giliran' : 'Pass turn'],
                  ['H', lang === 'id' ? 'Petunjuk (tekan ulang untuk variasi)' : 'Hint (press again to cycle combos)'],
                  ['S', lang === 'id' ? 'Ganti urutan Angka / Jenis' : 'Toggle Sort (Rank / Suit)'],
                  ['G', lang === 'id' ? 'Buat Grup kartu terpilih' : 'Group selected cards'],
                  ['1 – 9, 0', lang === 'id' ? 'Pilih / batal kartu posisi 1–10' : 'Toggle cards 1–10 in hand'],
                  ['C / Esc', lang === 'id' ? 'Bersihkan pilihan / tutup popup' : 'Clear selection / close dialog'],
                  ['?', lang === 'id' ? 'Buka daftar pintasan ini' : 'Toggle this shortcuts help'],
                ] as const
              ).map(([keyLabel, desc]) => (
                <div key={keyLabel} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#dce6fa]">{desc}</span>
                  <kbd className="px-2 py-0.5 rounded-lg bg-[#242e42] border border-white/20 font-mono text-[11px] font-bold text-[#98f0e0] shrink-0">
                    {keyLabel}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ROUND RESULT MODAL (opens after flying chips animation finishes) */}
      {state.phase === 'ROUND_END' && state.lastResult && showRoundModal && !isCountingDown && (
        <CapsaRoundResultModal
          result={state.lastResult}
          seats={state.seats}
          currentUserId={user.id}
          isWaitingSpectator={isWaitingSpectator}
          lastXpGain={lastXpGain}
          lang={lang}
          compact={compact}
          leaveLabel={t.leaveTable}
          nextRoundLabel={t.nextRound}
          onLeave={() => void leaveRoom()}
          onNextRound={() => void nextRound()}
          onBankruptExit={exitBankruptRoom}
        />
      )}
    </div>
  );
}

/**
 * Rim-perched circular opponent orb (clickable to inspect player profile & add friend).
 */
function SeatOrb({
  seat,
  compact,
  position,
  isActive,
  isPassed,
  isBankrupt,
  turnDeadline,
  turnTimeoutMs,
  showOff,
  showOffOpen,
  cardStyle,
  fourColor,
  isBlocked,
  speechBubble,
  onOpenProfile,
  onToggleShowOff,
}: {
  seat: {
    playerId: string;
    username?: string;
    displayName: string;
    avatar: string;
    isBot: boolean;
    botDifficulty?: 'easy' | 'medium' | 'hard';
    isConnected: boolean;
    chips: number;
    cardCount: number;
    hasPassed: boolean;
  };
  compact: boolean;
  position: 'top' | 'left' | 'right';
  isActive: boolean;
  isPassed: boolean;
  isBankrupt?: boolean;
  turnDeadline: number | null;
  turnTimeoutMs: number;
  showOff: ShowOffRecord | null;
  showOffOpen: boolean;
  cardStyle: 'modern' | 'classic';
  fourColor: boolean;
  isBlocked: boolean;
  speechBubble?: string;
  onOpenProfile: () => void;
  onToggleShowOff: () => void;
}) {
  // Position the persistent PASS callout tag cleanly facing inward toward the felt
  const passTagPositionClass =
    position === 'top'
      ? 'top-full left-1/2 -translate-x-1/2 mt-1'
      : position === 'left'
        ? 'left-full top-1/2 -translate-y-1/2 ml-2'
        : 'right-full top-1/2 -translate-y-1/2 mr-2';

  return (
    <div
      className={`relative flex items-center gap-1.5 ${
        position === 'top' ? 'flex-row' : 'flex-col'
      }`}
    >
      <div className="relative flex flex-col items-center">
        {/* Circular Avatar Orb with Active Turn Ring (clickable to view player profile & add friend) */}
        <button
          type="button"
          onClick={onOpenProfile}
          title={`Lihat profil ${seat.displayName}${seat.username ? ` (@${seat.username})` : ''}`}
          className={`relative rounded-full flex items-center justify-center font-black shadow-lg transition-transform hover:ring-2 hover:ring-[#74c0fc]/85 ${
            compact ? 'w-10 h-10 text-xs' : 'w-14 h-14 text-sm'
          } ${
            isActive
              ? 'bg-[#2a3954] ring-2 ring-[#63e6be] scale-105'
              : isPassed
                ? 'bg-[#2b354a]/90 border-2 border-[#ff87a6]/75 opacity-85'
                : 'bg-[#2b354a] border-2 border-white/25'
          }`}
        >
          {isActive && turnDeadline ? (
            <TurnGauge
              deadline={turnDeadline}
              totalMs={turnTimeoutMs}
              variant="ring"
              size={compact ? 40 : 54}
            />
          ) : (
            <span className="text-[#eef3ff]">{seat.avatar}</span>
          )}

          {/* Card Count Chip Badge (top-right of orb) */}
          <span
            className={`absolute -top-1 -right-1 rounded-full bg-gradient-to-br from-[#63e6be] to-[#50b8f7] text-[#0d1f33] font-black tabular-nums shadow flex items-center justify-center ${
              compact ? 'min-w-[18px] h-[18px] text-[9px] px-1' : 'min-w-[22px] h-[22px] text-[11px] px-1'
            }`}
            title="Sisa kartu"
          >
            {seat.cardCount}
          </span>

          {/* Persistent BANKRUPT / PASS pill or Offline/Autopilot indicator tucked across bottom edge of orb */}
          {isBankrupt ? (
            <span className="absolute -bottom-1.5 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#ff6b8b] to-[#c92a54] border border-[#ffd2df]/80 text-white text-[7px] font-black tracking-wider shadow whitespace-nowrap">
              BANGKRUT
            </span>
          ) : isPassed ? (
            <span className="absolute -bottom-1.5 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#f3709c] to-[#d4447c] border border-[#ffd2df]/70 text-white text-[8px] font-black tracking-wider shadow whitespace-nowrap">
              PASS
            </span>
          ) : !seat.isConnected ? (
            <span
              title={seat.isBot ? 'Autopilot while reconnecting' : 'Disconnected — waiting to reconnect'}
              className="absolute -bottom-1.5 px-1.5 py-0.5 rounded-full bg-[#f59f00] text-[#1d1404] text-[7px] font-black tracking-wider shadow whitespace-nowrap"
            >
              {seat.isBot ? 'AUTO' : 'OFFLINE'}
            </span>
          ) : null}
        </button>

        {/* Name & Chips Capsule beneath orb (also opens player profile) */}
        <button
          type="button"
          onClick={onOpenProfile}
          className={`mt-1.5 rounded-full bg-[#242e42]/85 hover:bg-[#2f3c56] border text-center leading-tight shadow transition-colors ${
            isPassed ? 'border-[#ff87a6]/55' : 'border-white/12'
          } ${compact ? 'px-2 py-0.5 max-w-[92px]' : 'px-2.5 py-1 max-w-[130px]'}`}
        >
          <p className={`font-bold text-[#f1f5ff] truncate ${compact ? 'text-[9px]' : 'text-[11px]'}`}>
            {seat.displayName}
          </p>
          <p className={`text-[#74c0fc] font-bold tabular-nums ${compact ? 'text-[8px]' : 'text-[10px]'}`}>
            {formatShortChips(seat.chips)}
            {isBlocked ? ' • Blk' : ''}
          </p>
        </button>

        {showOff && (
          <button
            type="button"
            onClick={onToggleShowOff}
            className="mt-0.5 px-2 py-0.5 rounded-full bg-[#ffe399]/20 hover:bg-[#ffe399]/30 border border-[#ffe399] text-[8px] font-black text-[#ffe399]"
          >
            Show ×2
          </button>
        )}

        {/* Prominent Persistent PASS Callout facing inward toward the table until table resets */}
        {isPassed && (
          <div
            className={`pointer-events-none absolute z-30 animate-show-reveal ${passTagPositionClass}`}
          >
            <span
              className={`inline-block rounded-full bg-gradient-to-r from-[#f3709c] to-[#d4447c] border border-[#ffd2df]/80 text-white font-black tracking-wider shadow-[0_4px_12px_rgba(212,68,124,0.55)] whitespace-nowrap ${
                compact ? 'px-2.5 py-0.5 text-[9px]' : 'px-3 py-1 text-[11px]'
              }`}
            >
              PASS
            </span>
          </div>
        )}
      </div>

      {/* Compact Inline Show Off Mini-Cards right beside the player's orb */}
      {showOff && showOffOpen && (
        <div className="flex items-center gap-0.5 glass-panel rounded-xl px-1.5 py-1 animate-show-reveal">
          <span className="text-[9px] font-black text-[#ffe399] mr-0.5">
            {formatShowCategoryLabel(showOff.category)}
          </span>
          {showOff.cards.map((cid) => (
            <MiniCardPill key={cid} cardId={cid} cardStyle={cardStyle} fourColor={fourColor} />
          ))}
        </div>
      )}

      {/* Quick Reaction / Short Chat Speech Bubble right beside opponent avatar */}
      {speechBubble && (
        <AvatarSpeechBubble text={speechBubble} compact={compact} position={position} />
      )}
    </div>
  );
}

function ChipFlightOverlay({
  result,
  mySeatIdx,
  compact,
}: {
  result: CapsaRoundResult;
  mySeatIdx: number;
  compact: boolean;
}) {
  // Seat coordinates in percentage relative to the oval table container
  // Counter-clockwise: 0=Bottom (me), 1=Right, 2=Top, 3=Left
  const seatCoords: Record<number, { x: number; y: number }> = {
    0: { x: 50, y: 94 },
    1: { x: 94, y: 50 },
    2: { x: 50, y: 6 },
    3: { x: 6, y: 50 },
  };

  const winnerRel = (result.winnerSeat - mySeatIdx + 4) % 4;
  const target = seatCoords[winnerRel] ?? { x: 50, y: 50 };

  const chips: {
    id: string;
    sx: string;
    sy: string;
    ex: string;
    ey: string;
    delay: number;
  }[] = [];

  for (const s of result.settlements) {
    if (s.chipDelta >= 0) continue;
    const rel = (s.seatIndex - mySeatIdx + 4) % 4;
    const origin = seatCoords[rel] ?? { x: 50, y: 50 };
    const count = 5;
    for (let i = 0; i < count; i++) {
      const jitterX = (i - 2) * 1.4;
      const jitterY = ((i % 2) * 2 - 1) * 1.4;
      chips.push({
        id: `${s.seatIndex}-${i}`,
        sx: `${origin.x + jitterX}%`,
        sy: `${origin.y + jitterY}%`,
        ex: `${target.x}%`,
        ey: `${target.y}%`,
        delay: i * 85,
      });
    }
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-visible"
      aria-hidden="true"
    >
      {/* Golden poker chips flying from losing seats to the winner seat */}
      {chips.map((c) => (
        <img
          key={c.id}
          src="/icons/chip-gold.png"
          alt=""
          width={512}
          height={512}
          className={`animate-chip-fly object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] ${
            compact ? 'w-6 h-6' : 'w-8 h-8'
          }`}
          style={
            {
              animationDelay: `${c.delay}ms`,
              '--chip-sx': c.sx,
              '--chip-sy': c.sy,
              '--chip-ex': c.ex,
              '--chip-ey': c.ey,
            } as CSSProperties
          }
        />
      ))}

      {/* Floating + / - chip settlement numbers over each seat */}
      {result.settlements.map((s) => {
        if (s.chipDelta === 0) return null;
        const rel = (s.seatIndex - mySeatIdx + 4) % 4;
        const pos = seatCoords[rel] ?? { x: 50, y: 50 };
        const isWin = s.chipDelta > 0;
        return (
          <span
            key={`delta-${s.seatIndex}`}
            className={`absolute animate-float-delta font-black tabular-nums rounded-full px-2.5 py-0.5 shadow-lg border whitespace-nowrap ${
              compact ? 'text-[11px]' : 'text-sm'
            } ${
              isWin
                ? 'bg-[#12382c]/90 border-[#63e6be] text-[#63e6be]'
                : 'bg-[#3d1726]/90 border-[#ff87a6] text-[#ff87a6]'
            }`}
            style={{
              left: `${pos.x}%`,
              top: `${pos.y}%`,
              animationDelay: isWin ? '220ms' : '40ms',
            }}
          >
            {isWin ? `+${s.chipDelta.toLocaleString()}` : s.chipDelta.toLocaleString()}
          </span>
        );
      })}
    </div>
  );
}

function EmptyOrb({ compact, onClick }: { compact: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`ref-cta-btn-sm rounded-full font-black flex items-center justify-center ${
        compact ? 'w-9 h-9 text-base' : 'w-12 h-12 text-xl'
      }`}
      title="Invite player to seat"
    >
      +
    </button>
  );
}

function MiniCardPill({
  cardId,
  cardStyle,
  fourColor,
}: {
  cardId: CardId;
  cardStyle: 'modern' | 'classic';
  fourColor: boolean;
}) {
  const isJoker = cardId === 'JR' || cardId === 'JB';
  const suit = isJoker ? '' : cardId.slice(-1);
  const rank = isJoker ? 'JK' : cardId.slice(0, -1);
  const sym =
    suit === 'D' ? '♦' : suit === 'C' ? '♣' : suit === 'H' ? '♥' : suit === 'S' ? '♠' : '★';

  const isModern = cardStyle === 'modern';
  const textColor = isJoker
    ? 'text-[#ffe399]'
    : isModern
      ? suit === 'H'
        ? 'text-[#ff87a6]'
        : suit === 'C'
          ? 'text-[#c0a6ff]'
          : suit === 'D'
            ? 'text-[#74c0fc]'
            : 'text-[#a5d8ff]'
      : fourColor
        ? suit === 'H'
          ? 'text-[#c92a2a]'
          : suit === 'D'
            ? 'text-[#1864ab]'
            : suit === 'C'
              ? 'text-[#2b8a3e]'
              : 'text-[#16191b]'
        : suit === 'H' || suit === 'D'
          ? 'text-[#c92a2a]'
          : 'text-[#16191b]';

  return (
    <span
      className={`inline-flex items-center justify-center gap-0.5 min-w-[24px] h-6 px-1 rounded-md border text-[10px] font-extrabold leading-none shadow-sm ${
        isModern || isJoker
          ? 'bg-[#39455e] border-white/25'
          : 'bg-[#faf7f0] border-[#d4a24c]'
      } ${textColor}`}
    >
      <span>{rank}</span>
      <span>{sym}</span>
    </span>
  );
}

function PreGameCountdownOverlay({
  seconds,
  lang,
  compact,
}: {
  seconds: number;
  lang: 'id' | 'en';
  compact: boolean;
}) {
  const size = compact ? 64 : 108;
  const stroke = compact ? 5 : 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const progress = seconds / 5;
  const dashOffset = c * (1 - progress);

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`absolute inset-0 z-30 glass-panel rounded-[inherit] flex flex-col items-center justify-center ${
        compact ? 'gap-1 p-2' : 'gap-2.5 p-4'
      }`}
    >
      <div
        className={`flex items-center gap-1.5 font-extrabold uppercase tracking-widest text-[#74c0fc] ${
          compact ? 'text-[10px]' : 'text-xs'
        }`}
      >
        <svg
          width={compact ? 14 : 18}
          height={compact ? 14 : 18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="10" y1="2" x2="14" y2="2" />
          <line x1="12" y1="14" x2="15" y2="11" />
          <circle cx="12" cy="14" r="8" />
        </svg>
        <span>{lang === 'id' ? 'Bersiap' : 'Get Ready'}</span>
      </div>

      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={seconds <= 2 ? '#ff87a6' : '#63e6be'}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-500 ease-out"
          />
        </svg>

        <div
          key={seconds}
          className="absolute inset-0 flex items-center justify-center animate-countdown-pop"
        >
          <span
            className={`font-black tabular-nums leading-none text-white drop-shadow ${
              compact ? 'text-2xl' : 'text-5xl'
            }`}
          >
            {seconds}
          </span>
        </div>
      </div>

      {!compact && (
        <p className="text-xs text-white/75">
          {lang === 'id' ? 'Kartu segera dibagikan...' : 'Dealing cards shortly...'}
        </p>
      )}
    </div>
  );
}

function DealingOverlay() {
  const vectors = [
    { tx: '0px', ty: '145px', rot: '8deg' },
    { tx: '195px', ty: '0px', rot: '20deg' },
    { tx: '0px', ty: '-135px', rot: '-12deg' },
    { tx: '-195px', ty: '0px', rot: '-20deg' },
  ];

  const packets = Array.from({ length: 16 }, (_, idx) => {
    const v = vectors[idx % 4]!;
    return { id: idx, delay: idx * 55, ...v };
  });

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
      aria-hidden="true"
    >
      <div className="relative w-10 h-14 sm:w-12 sm:h-16 flex items-center justify-center">
        <div className="animate-deal-deck absolute inset-0 rounded-lg bg-[#394660] border-2 border-[#74c0fc] shadow-lg flex items-center justify-center">
          <span className="text-[#74c0fc] text-base font-black">♠</span>
        </div>
        {packets.map((pkt) => (
          <div
            key={pkt.id}
            className="absolute inset-0 rounded-lg bg-[#475675] border border-[#63e6be]/80 animate-deal-fly"
            style={
              {
                animationDelay: `${pkt.delay}ms`,
                '--deal-tx': pkt.tx,
                '--deal-ty': pkt.ty,
                '--deal-rot': pkt.rot,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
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

function formatComboLabel(type: string): string {
  switch (type) {
    case 'SINGLE':
      return 'Single';
    case 'PAIR':
      return 'Pair';
    case 'TRIPLE':
      return 'Triple';
    case 'STRAIGHT':
      return 'Straight';
    case 'FLUSH':
      return 'Flush';
    case 'FULL_HOUSE':
      return 'Full House';
    case 'FOUR_OF_A_KIND':
      return '4 of a Kind';
    case 'STRAIGHT_FLUSH':
      return 'Straight Flush';
    case 'ROYAL_FLUSH':
      return 'Royal Flush';
    case 'JOKER':
      return 'Joker';
    default:
      return type;
  }
}

function RoundMissionBadge({
  mission,
  mySeatIdx,
  isWaitingSpectator,
  hasShowOff,
  seats,
  lang,
  compact,
  onExplain,
}: {
  mission: CapsaRoundMission;
  mySeatIdx: number;
  isWaitingSpectator: boolean;
  hasShowOff: boolean;
  seats: readonly { seatIndex: number; displayName: string }[];
  lang: 'id' | 'en';
  compact: boolean;
  onExplain: () => void;
}) {
  const isWinAny = mission.type === 'WIN_ROUND';
  const myCompleted =
    !isWaitingSpectator && !isWinAny && mission.completedBySeats.includes(mySeatIdx);
  const completedOtherNames = !isWinAny
    ? mission.completedBySeats
        .filter((idx) => isWaitingSpectator || idx !== mySeatIdx)
        .map((idx) => seats[idx]?.displayName ?? '')
        .filter(Boolean)
    : [];

  const miniTiles = getMissionCardTiles(mission.type);
  const titleText = isWinAny
    ? lang === 'id'
      ? 'Menang Ronde'
      : 'Win Round'
    : `${formatMissionLabel(mission.type, lang)} : ${lang === 'id' ? 'Mainkan' : 'Play'}`;

  return (
    <button
      type="button"
      onClick={onExplain}
      aria-label={`${titleText} ×${mission.multiplier}`}
      title={titleText}
      className={`rounded-2xl bg-[#242e42]/92 hover:bg-[#2c3852] border text-left shadow-md transition-colors flex flex-col justify-center shrink-0 ${
        myCompleted
          ? 'border-[#63e6be]/80'
          : completedOtherNames.length > 0
            ? 'border-[#ffe399]/75'
            : 'border-white/15'
      } ${compact ? 'px-2 py-1 max-w-[144px]' : 'px-3 py-1.5 max-w-[230px]'}`}
    >
      <div className="flex items-center gap-1.5">
        {/* Crisp miniature playing-card motif matching New Big2 mission indicator */}
        <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
          {miniTiles.map((tile, idx) => (
            <span
              key={`${tile}-${idx}`}
              className={`inline-flex items-center justify-center rounded-[3px] font-black leading-none shadow-sm ${
                compact ? 'min-w-[11px] h-[14px] px-0.5 text-[8px]' : 'min-w-[14px] h-[18px] px-0.5 text-[10px]'
              } ${
                mission.type === 'WIN_ROUND'
                  ? 'bg-[#ffe399] text-[#1f1503] px-1'
                  : 'bg-[#f1f5ff] text-[#182235]'
              }`}
            >
              {tile}
            </span>
          ))}
        </span>

        {/* Gold multiplier + live x2 Show Off stack tag */}
        <span
          className={`font-black tabular-nums leading-none text-[#ffe399] ${
            compact ? 'text-xs' : 'text-sm'
          }`}
        >
          ×{mission.multiplier}
        </span>

        {hasShowOff && (
          <span
            className={`rounded-full bg-[#ffe399] text-[#1f1503] font-black tabular-nums leading-none ${
              compact ? 'px-1 py-0.5 text-[8px]' : 'px-1.5 py-0.5 text-[9px]'
            }`}
          >
            ×2
          </span>
        )}
      </div>

      <p
        className={`truncate font-bold leading-tight mt-0.5 ${
          compact ? 'text-[9px]' : 'text-[10px]'
        } ${
          myCompleted
            ? 'text-[#63e6be]'
            : completedOtherNames.length > 0
              ? 'text-[#ffe6a3]'
              : 'text-[#dbe6ff]'
        }`}
      >
        {myCompleted
          ? lang === 'id'
            ? 'Misi Aktif: Menangkan!'
            : 'Mission Ready: Win!'
          : completedOtherNames.length > 0
            ? `${completedOtherNames[0]} • ×${mission.multiplier}`
            : titleText}
      </p>
    </button>
  );
}

function getMissionCardTiles(type: CapsaRoundMissionType): string[] {
  switch (type) {
    case 'WIN_ROUND':
      return ['WIN'];
    case 'PLAY_STRAIGHT':
      return ['5', '6', '7', '8', '9'];
    case 'PLAY_FLUSH':
      return ['♠', '♠', '♠', '♠', '♠'];
    case 'PLAY_FULL_HOUSE':
      return ['K', 'K', 'K', '8', '8'];
    case 'PLAY_FOUR_OF_A_KIND':
      return ['A', 'A', 'A', 'A'];
    case 'PLAY_STRAIGHT_FLUSH':
      return ['10', 'J', 'Q', 'K', 'A'];
  }
}

function formatMissionLabel(type: CapsaRoundMissionType, lang: 'id' | 'en'): string {
  switch (type) {
    case 'WIN_ROUND':
      return lang === 'id' ? 'Menang Ronde' : 'Win Round';
    case 'PLAY_STRAIGHT':
      return 'Straight';
    case 'PLAY_FLUSH':
      return 'Flush';
    case 'PLAY_FULL_HOUSE':
      return 'Full House';
    case 'PLAY_FOUR_OF_A_KIND':
      return '4 of a Kind';
    case 'PLAY_STRAIGHT_FLUSH':
      return 'Straight Flush';
  }
}

function formatShowCategoryLabel(cat: ShowCardCategory): string {
  switch (cat) {
    case 'JOKER':
      return 'JOKER';
    case 'TWO_SPADE':
      return '2♠';
    case 'FOUR_OF_A_KIND':
      return '4oK';
    case 'STRAIGHT_FLUSH':
      return 'SF';
    case 'ROYAL_FLUSH':
      return 'RF';
  }
}
