// coded by : arxenovasocial.com
import { createShuffledDeck } from '../core/deck.js';
import { createCryptoRng, createSeededRng } from '../core/rng.js';
import { CardId, sortCapsaCardsByRank } from '../types/cards.js';
import {
  CapsaClientState,
  CapsaCombo,
  CapsaComboType,
  CapsaConfig,
  CapsaEngineState,
  CapsaPlayerInput,
  CapsaRoundMission,
  CapsaRoundMissionType,
  CapsaRoundResult,
  CapsaSeatInternal,
  CapsaSeatSettlement,
  DEFAULT_CAPSA_CONFIG,
  InstantWinType,
  ShowCardCategory,
  ShowOffRecord,
} from '../types/capsa.js';
import {
  canBeatCombo,
  detectInstantWin,
  detectShowableHighlights,
  evaluateCombo,
  isBig2BombPlay,
} from './combinations.js';

export type EngineActionResult =
  | {
      ok: true;
      state: CapsaEngineState;
      combo?: CapsaCombo;
      tableReset?: boolean;
      roundResult?: CapsaRoundResult;
    }
  | { ok: false; error: string };

export type PrePlayShowResult =
  | {
      ok: true;
      state: CapsaEngineState;
      shownRecord?: ShowOffRecord;
      transitionedToPlaying: boolean;
    }
  | { ok: false; error: string };

interface MissionCatalogEntry {
  type: CapsaRoundMissionType;
  requiredCombo: CapsaComboType | null;
  multipliers: readonly number[];
  weight: number;
}

const MISSION_CATALOG: readonly MissionCatalogEntry[] = [
  { type: 'WIN_ROUND', requiredCombo: null, multipliers: [2, 3], weight: 20 },
  { type: 'PLAY_STRAIGHT', requiredCombo: 'STRAIGHT', multipliers: [2, 3, 4], weight: 24 },
  { type: 'PLAY_FLUSH', requiredCombo: 'FLUSH', multipliers: [2, 3, 4], weight: 24 },
  { type: 'PLAY_FULL_HOUSE', requiredCombo: 'FULL_HOUSE', multipliers: [3, 4], weight: 16 },
  { type: 'PLAY_FOUR_OF_A_KIND', requiredCombo: 'FOUR_OF_A_KIND', multipliers: [3, 4, 5], weight: 11 },
  { type: 'PLAY_STRAIGHT_FLUSH', requiredCombo: 'STRAIGHT_FLUSH', multipliers: [4, 5], weight: 5 },
];

export function rollRoundMission(seed?: number | string): CapsaRoundMission {
  const rng = seed !== undefined ? createSeededRng(seed) : createCryptoRng();
  const totalWeight = MISSION_CATALOG.reduce((sum, item) => sum + item.weight, 0);
  let pick = rng.nextInt(totalWeight);
  let chosen = MISSION_CATALOG[0]!;
  for (const item of MISSION_CATALOG) {
    if (pick < item.weight) {
      chosen = item;
      break;
    }
    pick -= item.weight;
  }
  const mult = chosen.multipliers[rng.nextInt(chosen.multipliers.length)]!;
  return {
    type: chosen.type,
    requiredCombo: chosen.requiredCombo,
    multiplier: mult,
    completedBySeats: [],
  };
}

function doesComboSatisfyMission(
  comboType: CapsaComboType,
  mission: CapsaRoundMission | null,
): boolean {
  if (!mission || !mission.requiredCombo) return false;
  if (mission.requiredCombo === 'STRAIGHT_FLUSH') {
    return comboType === 'STRAIGHT_FLUSH' || comboType === 'ROYAL_FLUSH';
  }
  return comboType === mission.requiredCombo;
}

export function createCapsaState(
  players: readonly CapsaPlayerInput[],
  config?: Partial<CapsaConfig>,
): CapsaEngineState {
  if (players.length !== 4) {
    throw new Error(`Capsa Banting requires exactly 4 players, received ${players.length}`);
  }

  const rawStake = config?.baseStake ?? DEFAULT_CAPSA_CONFIG.baseStake;
  const safeBaseStake =
    Number.isFinite(rawStake) && rawStake > 0
      ? Math.floor(rawStake)
      : DEFAULT_CAPSA_CONFIG.baseStake;
  const rawTurnMs = config?.turnTimeoutMs ?? DEFAULT_CAPSA_CONFIG.turnTimeoutMs;
  const safeTurnMs =
    Number.isFinite(rawTurnMs) && rawTurnMs >= 3_000
      ? Math.floor(rawTurnMs)
      : DEFAULT_CAPSA_CONFIG.turnTimeoutMs;
  const rawShowMs = config?.prePlayShowTimeoutMs ?? DEFAULT_CAPSA_CONFIG.prePlayShowTimeoutMs;
  const safeShowMs =
    Number.isFinite(rawShowMs) && rawShowMs >= 2_000
      ? Math.floor(rawShowMs)
      : DEFAULT_CAPSA_CONFIG.prePlayShowTimeoutMs;
  const rawJokerChance = config?.jokerSpawnChance ?? DEFAULT_CAPSA_CONFIG.jokerSpawnChance;
  const safeJokerChance = Number.isFinite(rawJokerChance)
    ? Math.min(1, Math.max(0, rawJokerChance))
    : DEFAULT_CAPSA_CONFIG.jokerSpawnChance;

  const mergedConfig: CapsaConfig = {
    ...DEFAULT_CAPSA_CONFIG,
    ...config,
    baseStake: safeBaseStake,
    turnTimeoutMs: safeTurnMs,
    prePlayShowTimeoutMs: safeShowMs,
    jokerSpawnChance: safeJokerChance,
  };

  const seats: CapsaSeatInternal[] = players.map((p, idx) => ({
    seatIndex: idx,
    playerId: p.playerId,
    username: p.username,
    displayName: p.displayName,
    avatar: p.avatar,
    isBot: p.isBot,
    botDifficulty: p.botDifficulty,
    isConnected: p.isConnected ?? true,
    chips: Number.isFinite(p.chips) ? Math.max(0, Math.floor(p.chips)) : 0,
    hand: [],
    hasPassed: false,
    hasPlayedAnyCard: false,
    lastAction: undefined,
  }));

  return {
    version: 1,
    roundNumber: 0,
    phase: 'WAITING',
    config: mergedConfig,
    seats,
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
  };
}

export function startCapsaRound(
  prevState: CapsaEngineState,
  seed?: number | string,
  now: number = Date.now(),
): CapsaEngineState {
  const deck = createShuffledDeck(
    seed,
    prevState.config.jokerEnabled,
    prevState.config.jokerSpawnChance,
  );
  const nextRoundNumber = prevState.roundNumber + 1;
  const roundMission = prevState.config.roundMissionEnabled
    ? rollRoundMission(seed !== undefined ? `${seed}:mission:${nextRoundNumber}` : undefined)
    : null;

  const seats: CapsaSeatInternal[] = prevState.seats.map((seat, idx) => {
    const rawHand = deck.slice(idx * 13, (idx + 1) * 13);
    return {
      ...seat,
      hand: sortCapsaCardsByRank(rawHand),
      hasPassed: false,
      hasPlayedAnyCard: false,
      lastAction: undefined,
    };
  });

  if (prevState.config.instantWinEnabled) {
    const instantWin = findBestInstantWinner(seats);
    if (instantWin) {
      const { settledSeats, roundResult } = settleRound(
        seats,
        instantWin.seatIndex,
        nextRoundNumber,
        prevState.config.baseStake,
        [],
        roundMission,
        instantWin.type,
      );

      return {
        ...prevState,
        version: prevState.version + 1,
        roundNumber: nextRoundNumber,
        phase: 'ROUND_END',
        seats: settledSeats,
        currentTurnSeat: instantWin.seatIndex,
        tableOwnerSeat: null,
        tablePlay: null,
        mustInclude3D: false,
        previousWinnerSeat: instantWin.seatIndex,
        pendingShowSeats: [],
        showOffs: [],
        roundMission,
        playHistory: [],
        actionLog: [
          ...prevState.actionLog,
          {
            version: prevState.version + 1,
            seatIndex: instantWin.seatIndex,
            playerId: seats[instantWin.seatIndex]!.playerId,
            action: 'instant_win',
            timestamp: now,
          },
        ],
        lastResult: roundResult,
      };
    }
  }

  let starterSeat = 0;
  let mustInclude3D = false;

  if (nextRoundNumber === 1 || prevState.previousWinnerSeat === null) {
    const holder3D = seats.findIndex((s) => s.hand.includes('3D'));
    starterSeat = holder3D >= 0 ? holder3D : 0;
    mustInclude3D = true;
  } else {
    starterSeat = prevState.previousWinnerSeat;
    mustInclude3D = false;
  }

  const pendingShowSeats = seats
    .filter((s) => detectShowableHighlights(s.hand).length > 0)
    .map((s) => s.seatIndex);

  return {
    ...prevState,
    version: prevState.version + 1,
    roundNumber: nextRoundNumber,
    phase: pendingShowSeats.length > 0 ? 'PRE_PLAY_SHOW' : 'PLAYING',
    seats,
    currentTurnSeat: starterSeat,
    tableOwnerSeat: null,
    tablePlay: null,
    mustInclude3D,
    pendingShowSeats,
    showOffs: [],
    roundMission,
    playHistory: [],
    lastResult: null,
  };
}

export function submitPrePlayShowDecision(
  state: CapsaEngineState,
  playerId: string,
  show: boolean,
  category?: ShowCardCategory,
): PrePlayShowResult {
  if (state.phase !== 'PRE_PLAY_SHOW') {
    return { ok: false, error: 'Fase pilihan Show Kartu sudah selesai.' };
  }

  const seat = state.seats.find((s) => s.playerId === playerId);
  if (!seat) {
    return { ok: false, error: 'Pemain tidak ditemukan di meja.' };
  }

  if (!state.pendingShowSeats.includes(seat.seatIndex)) {
    return { ok: false, error: 'Kamu sudah menentukan pilihan atau tidak memiliki kartu spesial.' };
  }

  let shownRecord: ShowOffRecord | undefined;
  let nextShowOffs = state.showOffs;

  if (show) {
    const highlights = detectShowableHighlights(seat.hand);
    if (highlights.length === 0) {
      return { ok: false, error: 'Tidak ada kartu spesial yang dapat ditunjukkan.' };
    }
    const chosen = category
      ? highlights.find((h) => h.category === category)
      : highlights[0];
    if (!chosen) {
      return { ok: false, error: 'Kategori kartu spesial tersebut tidak ada di tanganmu.' };
    }

    shownRecord = {
      seatIndex: seat.seatIndex,
      playerId: seat.playerId,
      displayName: seat.displayName,
      category: chosen.category,
      cards: chosen.cards,
      multiplier: 2,
    };
    nextShowOffs = [...state.showOffs, shownRecord];
  }

  const remainingPending = state.pendingShowSeats.filter((idx) => idx !== seat.seatIndex);
  const transitionedToPlaying = remainingPending.length === 0;

  return {
    ok: true,
    shownRecord,
    transitionedToPlaying,
    state: {
      ...state,
      version: state.version + 1,
      phase: transitionedToPlaying ? 'PLAYING' : 'PRE_PLAY_SHOW',
      pendingShowSeats: remainingPending,
      showOffs: nextShowOffs,
    },
  };
}

export function finalizePrePlayShow(state: CapsaEngineState): CapsaEngineState {
  if (state.phase !== 'PRE_PLAY_SHOW') return state;
  return {
    ...state,
    version: state.version + 1,
    phase: 'PLAYING',
    pendingShowSeats: [],
  };
}

function findBestInstantWinner(
  seats: readonly CapsaSeatInternal[],
): { seatIndex: number; type: InstantWinType } | null {
  let best: { seatIndex: number; type: InstantWinType; priority: number } | null = null;

  for (const seat of seats) {
    const winType = detectInstantWin(seat.hand);
    if (!winType) continue;
    const priority = (winType === 'DRAGON' ? 10 : 5) + (seat.hand.includes('2S') ? 1 : 0);
    if (!best || priority > best.priority) {
      best = { seatIndex: seat.seatIndex, type: winType, priority };
    }
  }

  return best ? { seatIndex: best.seatIndex, type: best.type } : null;
}

export function applyCapsaPlay(
  state: CapsaEngineState,
  playerId: string,
  cards: readonly CardId[],
  now: number = Date.now(),
): EngineActionResult {
  if (state.phase !== 'PLAYING') {
    return { ok: false, error: 'Ronde belum dimulai atau sudah berakhir.' };
  }

  const currentSeat = state.seats[state.currentTurnSeat];
  if (!currentSeat || currentSeat.playerId !== playerId) {
    return { ok: false, error: 'Bukan giliran kamu.' };
  }

  if (cards.length === 0) {
    return { ok: false, error: 'Pilih minimal satu kartu untuk dimainkan.' };
  }

  const handSet = new Set(currentSeat.hand);
  const seen = new Set<CardId>();
  for (const c of cards) {
    if (!handSet.has(c) || seen.has(c)) {
      return { ok: false, error: 'Kartu tidak ditemukan di tangan kamu.' };
    }
    seen.add(c);
  }

  const combo = evaluateCombo(cards);
  if (!combo) {
    return { ok: false, error: 'Kombinasi kartu tidak valid.' };
  }

  if (state.mustInclude3D && !combo.cards.includes('3D')) {
    return { ok: false, error: 'Langkah pertama ronde 1 wajib menyertakan 3♦.' };
  }

  if (state.tablePlay && !canBeatCombo(combo, state.tablePlay.combo)) {
    return { ok: false, error: 'Kombinasi harus sejenis dan lebih tinggi dari kartu di meja.' };
  }

  const remainingHand = currentSeat.hand.filter((c) => !seen.has(c));
  const nextVersion = state.version + 1;

  const updatedSeats: CapsaSeatInternal[] = state.seats.map((seat) => {
    if (seat.seatIndex !== currentSeat.seatIndex) return seat;
    return {
      ...seat,
      hand: remainingHand,
      hasPlayedAnyCard: true,
      lastAction: 'play',
    };
  });

  const newTablePlay = {
    seatIndex: currentSeat.seatIndex,
    playerId: currentSeat.playerId,
    combo,
  };

  const nextActionLog = [
    ...state.actionLog,
    {
      version: nextVersion,
      seatIndex: currentSeat.seatIndex,
      playerId: currentSeat.playerId,
      action: 'play' as const,
      cards: combo.cards,
      comboType: combo.type,
      timestamp: now,
    },
  ];

  let nextRoundMission = state.roundMission;
  if (
    nextRoundMission &&
    doesComboSatisfyMission(combo.type, nextRoundMission) &&
    !nextRoundMission.completedBySeats.includes(currentSeat.seatIndex)
  ) {
    nextRoundMission = {
      ...nextRoundMission,
      completedBySeats: [...nextRoundMission.completedBySeats, currentSeat.seatIndex],
    };
  }

  const isBombWin = Boolean(state.tablePlay && isBig2BombPlay(combo, state.tablePlay.combo));
  if (remainingHand.length === 0 || isBombWin) {
    const { settledSeats, roundResult } = settleRound(
      updatedSeats,
      currentSeat.seatIndex,
      state.roundNumber,
      state.config.baseStake,
      state.showOffs,
      nextRoundMission,
      isBombWin ? 'BOMB' : undefined,
    );

    return {
      ok: true,
      combo,
      roundResult,
      state: {
        ...state,
        version: nextVersion,
        phase: 'ROUND_END',
        seats: settledSeats,
        tableOwnerSeat: currentSeat.seatIndex,
        tablePlay: newTablePlay,
        mustInclude3D: false,
        previousWinnerSeat: currentSeat.seatIndex,
        roundMission: nextRoundMission,
        playHistory: [...state.playHistory, newTablePlay],
        actionLog: nextActionLog,
        lastResult: roundResult,
      },
    };
  }

  const nextTurnSeat = findNextActiveSeat(
    updatedSeats,
    currentSeat.seatIndex,
    state.config.passLocksRound,
  );

  let tableReset = false;
  let finalSeats = updatedSeats;
  let finalTablePlay: typeof state.tablePlay = newTablePlay;
  let finalTableOwner: number | null = currentSeat.seatIndex;

  if (nextTurnSeat === currentSeat.seatIndex) {
    tableReset = true;
    finalTablePlay = null;
    finalTableOwner = null;
    finalSeats = updatedSeats.map((s) => ({
      ...s,
      hasPassed: false,
      lastAction: undefined,
    }));
  }

  return {
    ok: true,
    combo,
    tableReset,
    state: {
      ...state,
      version: nextVersion,
      seats: finalSeats,
      currentTurnSeat: nextTurnSeat,
      tableOwnerSeat: finalTableOwner,
      tablePlay: finalTablePlay,
      mustInclude3D: false,
      roundMission: nextRoundMission,
      playHistory: [...state.playHistory, newTablePlay],
      actionLog: nextActionLog,
    },
  };
}

export function applyCapsaPass(
  state: CapsaEngineState,
  playerId: string,
  now: number = Date.now(),
): EngineActionResult {
  if (state.phase !== 'PLAYING') {
    return { ok: false, error: 'Ronde belum dimulai atau sudah berakhir.' };
  }

  const currentSeat = state.seats[state.currentTurnSeat];
  if (!currentSeat || currentSeat.playerId !== playerId) {
    return { ok: false, error: 'Bukan giliran kamu.' };
  }

  if (state.tablePlay === null || state.tableOwnerSeat === null) {
    return { ok: false, error: 'Kamu sedang memegang kontrol meja, tidak bisa pass.' };
  }

  const nextVersion = state.version + 1;
  const updatedSeats: CapsaSeatInternal[] = state.seats.map((seat) => {
    if (seat.seatIndex !== currentSeat.seatIndex) return seat;
    return {
      ...seat,
      hasPassed: true,
      lastAction: 'pass',
    };
  });

  const nextActionLog = [
    ...state.actionLog,
    {
      version: nextVersion,
      seatIndex: currentSeat.seatIndex,
      playerId: currentSeat.playerId,
      action: 'pass' as const,
      timestamp: now,
    },
  ];

  const everyoneElsePassed = updatedSeats.every(
    (s) => s.seatIndex === state.tableOwnerSeat || s.hasPassed,
  );

  if (everyoneElsePassed) {
    const ownerSeat = state.tableOwnerSeat;
    const resetSeats = updatedSeats.map((s) => ({
      ...s,
      hasPassed: false,
      lastAction: undefined,
    }));

    return {
      ok: true,
      tableReset: true,
      state: {
        ...state,
        version: nextVersion,
        seats: resetSeats,
        currentTurnSeat: ownerSeat,
        tableOwnerSeat: null,
        tablePlay: null,
        actionLog: nextActionLog,
      },
    };
  }

  const nextTurnSeat = findNextActiveSeat(
    updatedSeats,
    currentSeat.seatIndex,
    state.config.passLocksRound,
  );

  return {
    ok: true,
    tableReset: false,
    state: {
      ...state,
      version: nextVersion,
      seats: updatedSeats,
      currentTurnSeat: nextTurnSeat,
      actionLog: nextActionLog,
    },
  };
}

function findNextActiveSeat(
  seats: readonly CapsaSeatInternal[],
  fromSeat: number,
  passLocksRound: boolean,
): number {
  for (let offset = 1; offset <= 4; offset++) {
    const idx = (fromSeat + offset) % 4;
    const candidate = seats[idx]!;
    if (!passLocksRound || !candidate.hasPassed) {
      return idx;
    }
  }
  return fromSeat;
}

function settleRound(
  seats: readonly CapsaSeatInternal[],
  winnerSeat: number,
  roundNumber: number,
  baseStake: number,
  showOffs: readonly ShowOffRecord[],
  roundMission: CapsaRoundMission | null,
  instantWinType?: InstantWinType,
): { settledSeats: CapsaSeatInternal[]; roundResult: CapsaRoundResult } {
  const showOffSeats = new Set(showOffs.map((s) => s.seatIndex));
  const winnerShowedOff = showOffSeats.has(winnerSeat);
  const missionTriggered =
    roundMission !== null &&
    (roundMission.type === 'WIN_ROUND' || roundMission.completedBySeats.includes(winnerSeat));
  const missionMultiplier = missionTriggered && roundMission ? roundMission.multiplier : 1;

  let totalWinnings = 0;
  const settlements: CapsaSeatSettlement[] = [];

  const provisionalDeltas = new Map<
    number,
    { delta: number; cardMultiplier: number; showOffMultiplier: number; missionMultiplier: number }
  >();

  for (const seat of seats) {
    if (seat.seatIndex === winnerSeat) continue;

    const remainingCount = seat.hand.length;
    let cardMultiplier = 1;
    if (instantWinType === 'DRAGON' || instantWinType === 'FOUR_TWOS') {
      cardMultiplier = 3;
    } else if (remainingCount === 13) {
      cardMultiplier = 3;
    } else if (remainingCount >= 10) {
      cardMultiplier = 2;
    }

    const loserShowedOff = showOffSeats.has(seat.seatIndex);
    let showOffMultiplier = 1;
    if (winnerShowedOff) showOffMultiplier *= 2;
    if (loserShowedOff) showOffMultiplier *= 2;

    const safeStake = Number.isFinite(baseStake) && baseStake > 0 ? Math.floor(baseStake) : 0;
    const rawLoss = Math.max(
      0,
      remainingCount * safeStake * cardMultiplier * showOffMultiplier * missionMultiplier,
    );
    const actualLoss = Math.max(0, Math.min(Math.max(0, seat.chips), rawLoss));
    totalWinnings += actualLoss;
    provisionalDeltas.set(seat.seatIndex, {
      delta: -actualLoss,
      cardMultiplier,
      showOffMultiplier,
      missionMultiplier,
    });
  }

  const settledSeats: CapsaSeatInternal[] = seats.map((seat) => {
    if (seat.seatIndex === winnerSeat) {
      const newChips = seat.chips + totalWinnings;
      settlements.push({
        seatIndex: seat.seatIndex,
        playerId: seat.playerId,
        displayName: seat.displayName,
        remainingCards: [...seat.hand],
        remainingCount: seat.hand.length,
        multiplier: instantWinType === 'DRAGON' || instantWinType === 'FOUR_TWOS' ? 3 : 1,
        showOffMultiplier: winnerShowedOff ? 2 : 1,
        missionMultiplier,
        didShowOff: winnerShowedOff,
        chipDelta: totalWinnings,
        newChips,
        isBankrupt: false,
      });
      return { ...seat, chips: newChips };
    }

    const entry = provisionalDeltas.get(seat.seatIndex)!;
    const newChips = Math.max(0, seat.chips + entry.delta);
    settlements.push({
      seatIndex: seat.seatIndex,
      playerId: seat.playerId,
      displayName: seat.displayName,
      remainingCards: [...seat.hand],
      remainingCount: seat.hand.length,
      multiplier: entry.cardMultiplier,
      showOffMultiplier: entry.showOffMultiplier,
      missionMultiplier: entry.missionMultiplier,
      didShowOff: showOffSeats.has(seat.seatIndex),
      chipDelta: entry.delta,
      newChips,
      isBankrupt: newChips <= 0,
    });
    return { ...seat, chips: newChips };
  });

  const winner = settledSeats[winnerSeat]!;
  const roundResult: CapsaRoundResult = {
    roundNumber,
    winnerSeat,
    winnerId: winner.playerId,
    winnerName: winner.displayName,
    instantWinType,
    missionBonus: roundMission
      ? {
          type: roundMission.type,
          multiplier: roundMission.multiplier,
          triggered: missionTriggered,
        }
      : undefined,
    settlements,
  };

  return { settledSeats, roundResult };
}

export function toCapsaClientState(
  state: CapsaEngineState,
  viewerPlayerId: string | null,
  turnDeadline: number | null = null,
  prePlayShowDeadline: number | null = null,
): CapsaClientState {
  const mySeat = viewerPlayerId
    ? state.seats.find((s) => s.playerId === viewerPlayerId) ?? null
    : null;

  const myPendingShowDecision =
    state.phase === 'PRE_PLAY_SHOW' &&
    mySeat !== null &&
    state.pendingShowSeats.includes(mySeat.seatIndex);

  const myShowableOptions = myPendingShowDecision && mySeat
    ? detectShowableHighlights(mySeat.hand)
    : [];

  return {
    version: state.version,
    roundNumber: state.roundNumber,
    phase: state.phase,
    config: state.config,
    seats: state.seats.map((s) => ({
      seatIndex: s.seatIndex,
      playerId: s.playerId,
      username: s.username,
      displayName: s.displayName,
      avatar: s.avatar,
      isBot: s.isBot,
      botDifficulty: s.botDifficulty,
      isConnected: s.isConnected,
      chips: s.chips,
      cardCount: s.hand.length,
      hasPassed: s.hasPassed,
      lastAction: s.lastAction,
    })),
    mySeatIndex: mySeat ? mySeat.seatIndex : null,
    myHand: mySeat ? [...mySeat.hand] : [],
    myPendingShowDecision,
    myShowableOptions,
    showOffs: state.showOffs,
    roundMission: state.roundMission,
    currentTurnSeat: state.currentTurnSeat,
    tableOwnerSeat: state.tableOwnerSeat,
    tablePlay: state.tablePlay,
    mustInclude3D: state.mustInclude3D,
    lastResult: state.lastResult,
    turnDeadline,
    prePlayShowDeadline,
  };
}
