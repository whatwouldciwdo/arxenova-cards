// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  applyCapsaPass,
  applyCapsaPlay,
  createCapsaState,
  createShuffledDeck,
  finalizePrePlayShow,
  getMinChipsForStake,
  rollRoundMission,
  startCapsaRound,
  submitPrePlayShowDecision,
  toCapsaClientState,
  CapsaPlayerInput,
} from '../src/index.js';

const PLAYERS: CapsaPlayerInput[] = [
  { playerId: 'p1', displayName: 'Alice', avatar: 'A', isBot: false, chips: 10_000 },
  { playerId: 'p2', displayName: 'Bob', avatar: 'B', isBot: true, botDifficulty: 'medium', chips: 10_000 },
  { playerId: 'p3', displayName: 'Cici', avatar: 'C', isBot: true, botDifficulty: 'medium', chips: 10_000 },
  { playerId: 'p4', displayName: 'Dodi', avatar: 'D', isBot: true, botDifficulty: 'medium', chips: 10_000 },
];

describe('Capsa Banting Engine', () => {
  it('spawns at most 1 rare Joker per round while preserving 3D', () => {
    let jokerRounds = 0;
    for (let i = 0; i < 200; i++) {
      const deck = createShuffledDeck(`rare-joker-seed-${i}`, true, 0.2);
      expect(deck.length).toBe(52);
      expect(deck).toContain('3D');
      const jokerCount = deck.filter((c) => c === 'JR' || c === 'JB').length;
      expect(jokerCount).toBeLessThanOrEqual(1);
      if (jokerCount === 1) jokerRounds++;
    }
    // With 20% spawn chance across 200 rounds, expect roughly 20..65 rounds
    expect(jokerRounds).toBeGreaterThan(10);
    expect(jokerRounds).toBeLessThan(80);
  });

  it('deals 13 cards, enters PRE_PLAY_SHOW, transitions to PLAYING, and enforces 3D on opening move', () => {
    const initial = createCapsaState(PLAYERS, { instantWinEnabled: false, jokerEnabled: false });
    let state = startCapsaRound(initial, 'seed-round-1');

    // Standard deck always has 2S so PRE_PLAY_SHOW triggers
    expect(state.phase).toBe('PRE_PLAY_SHOW');
    expect(state.pendingShowSeats.length).toBeGreaterThan(0);

    // Finalize pre-play decisions -> PLAYING
    state = finalizePrePlayShow(state);
    expect(state.phase).toBe('PLAYING');
    expect(state.mustInclude3D).toBe(true);

    const starter = state.seats[state.currentTurnSeat]!;
    expect(starter.hand).toContain('3D');

    // Attempt to play a card that is NOT 3D
    const non3D = starter.hand.find((c) => c !== '3D')!;
    const badPlay = applyCapsaPlay(state, starter.playerId, [non3D]);
    expect(badPlay.ok).toBe(false);

    // Attempt to pass on free lead
    const badPass = applyCapsaPass(state, starter.playerId);
    expect(badPass.ok).toBe(false);

    // Play 3D
    const goodPlay = applyCapsaPlay(state, starter.playerId, ['3D']);
    expect(goodPlay.ok).toBe(true);
    if (goodPlay.ok) {
      expect(goodPlay.state.mustInclude3D).toBe(false);
      expect(goodPlay.state.tableOwnerSeat).toBe(starter.seatIndex);
      expect(goodPlay.state.seats[starter.seatIndex]!.hand.length).toBe(12);
    }
  });

  it('applies x2 penalty to all 3 opponents when Show Off player wins, and x2 to Show Off player if they lose', () => {
    const base = createCapsaState(PLAYERS, {
      baseStake: 100,
      instantWinEnabled: false,
      jokerEnabled: false,
      roundMissionEnabled: false,
    });
    let state = startCapsaRound(base, 'seed-showoff-math');
    expect(state.phase).toBe('PRE_PLAY_SHOW');

    // Seat holding 2S declares Show Off
    const showSeatIdx = state.pendingShowSeats[0]!;
    const showSeatPlayer = state.seats[showSeatIdx]!;
    const dec = submitPrePlayShowDecision(state, showSeatPlayer.playerId, true);
    expect(dec.ok).toBe(true);
    if (!dec.ok) return;
    state = finalizePrePlayShow(dec.state);
    expect(state.showOffs.length).toBe(1);
    expect(state.showOffs[0]!.seatIndex).toBe(showSeatIdx);

    // Scenario A: Show Off player wins with 1 card left while opponents have 5 cards each
    const winScenarioState = {
      ...state,
      phase: 'PLAYING' as const,
      currentTurnSeat: showSeatIdx,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      seats: state.seats.map((s) =>
        s.seatIndex === showSeatIdx
          ? { ...s, hand: ['2S' as const] }
          : { ...s, hand: ['3D', '4C', '5H', '6S', '7D'] as ('3D' | '4C' | '5H' | '6S' | '7D')[] },
      ),
    };

    const winRes = applyCapsaPlay(winScenarioState, showSeatPlayer.playerId, ['2S']);
    expect(winRes.ok).toBe(true);
    if (!winRes.ok || !winRes.roundResult) return;

    // Each of the 3 losers has 5 cards * 100 base * 1 cardMult * 2 showOffMult = -1000
    for (const s of winRes.roundResult.settlements) {
      if (s.seatIndex === showSeatIdx) {
        expect(s.chipDelta).toBe(3000);
        expect(s.showOffMultiplier).toBe(2);
      } else {
        expect(s.chipDelta).toBe(-1000);
        expect(s.showOffMultiplier).toBe(2);
      }
    }

    // Scenario B: A non-Show-Off player wins -> Show Off loser pays x2 (-1000), other 2 losers pay normal (-500)
    const otherWinnerIdx = (showSeatIdx + 1) % 4;
    const otherWinner = state.seats[otherWinnerIdx]!;
    const loseScenarioState = {
      ...state,
      phase: 'PLAYING' as const,
      currentTurnSeat: otherWinnerIdx,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      seats: state.seats.map((s) =>
        s.seatIndex === otherWinnerIdx
          ? { ...s, hand: ['AS' as const] }
          : { ...s, hand: ['3D', '4C', '5H', '6S', '7D'] as ('3D' | '4C' | '5H' | '6S' | '7D')[] },
      ),
    };

    const loseRes = applyCapsaPlay(loseScenarioState, otherWinner.playerId, ['AS']);
    expect(loseRes.ok).toBe(true);
    if (!loseRes.ok || !loseRes.roundResult) return;

    for (const s of loseRes.roundResult.settlements) {
      if (s.seatIndex === otherWinnerIdx) {
        expect(s.chipDelta).toBe(2000); // 1000 from showOff loser + 500 + 500
      } else if (s.seatIndex === showSeatIdx) {
        expect(s.chipDelta).toBe(-1000);
        expect(s.showOffMultiplier).toBe(2);
      } else {
        expect(s.chipDelta).toBe(-500);
        expect(s.showOffMultiplier).toBe(1);
      }
    }
  });

  it('resets table (banting) when all 3 other players pass', () => {
    const initial = createCapsaState(PLAYERS, { instantWinEnabled: false, jokerEnabled: false });
    let state = finalizePrePlayShow(startCapsaRound(initial, 'seed-banting-test'));

    const ownerSeat = state.currentTurnSeat;
    const ownerId = state.seats[ownerSeat]!.playerId;
    const playRes = applyCapsaPlay(state, ownerId, ['3D']);
    expect(playRes.ok).toBe(true);
    if (!playRes.ok) return;
    state = playRes.state;

    for (let i = 0; i < 3; i++) {
      const actor = state.seats[state.currentTurnSeat]!;
      const passRes = applyCapsaPass(state, actor.playerId);
      expect(passRes.ok).toBe(true);
      if (!passRes.ok) return;
      state = passRes.state;
      if (i === 2) {
        expect(passRes.tableReset).toBe(true);
      }
    }

    expect(state.tablePlay).toBeNull();
    expect(state.tableOwnerSeat).toBeNull();
    expect(state.currentTurnSeat).toBe(ownerSeat);
    expect(state.seats.every((s) => !s.hasPassed)).toBe(true);
  });

  it('triggers instant BOMB win when Pair of 2s counters Four of a Kind and above', () => {
    const initial = createCapsaState(PLAYERS, {
      baseStake: 100,
      instantWinEnabled: false,
      jokerEnabled: false,
    });
    let state = finalizePrePlayShow(startCapsaRound(initial, 'seed-bomb-test'));
    const initialTotal = state.seats.reduce((s, x) => s + x.chips, 0);

    // Seat 0 plays Four of a Kind, Seat 1 counters with Pair of 2s while still holding other cards
    state = {
      ...state,
      phase: 'PLAYING',
      currentTurnSeat: 0,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      seats: state.seats.map((s, idx) => {
        if (idx === 0) return { ...s, hand: ['AD', 'AC', 'AH', 'AS', '3D', '4C'] };
        if (idx === 1) return { ...s, hand: ['2H', '2S', '5D', '6C', '7H'] };
        return { ...s, hand: ['8D', '9C', '10H', 'JS', 'QD'] };
      }),
    };

    const p0 = applyCapsaPlay(state, state.seats[0]!.playerId, ['AD', 'AC', 'AH', 'AS', '3D']);
    expect(p0.ok).toBe(true);
    if (!p0.ok) return;

    const bombRes = applyCapsaPlay(p0.state, p0.state.seats[1]!.playerId, ['2H', '2S']);
    expect(bombRes.ok).toBe(true);
    if (!bombRes.ok) return;

    expect(bombRes.state.phase).toBe('ROUND_END');
    expect(bombRes.roundResult?.instantWinType).toBe('BOMB');
    expect(bombRes.roundResult?.winnerSeat).toBe(1);
    const totalAfter = bombRes.state.seats.reduce((s, x) => s + x.chips, 0);
    expect(totalAfter).toBe(initialTotal);
  });

  it('never leaks opponent cards in toCapsaClientState', () => {
    const initial = createCapsaState(PLAYERS, { instantWinEnabled: false });
    const state = startCapsaRound(initial, 'seed-hide-test');

    const p1View = toCapsaClientState(state, 'p1');
    expect(p1View.mySeatIndex).toBe(0);
    expect(p1View.myHand.length).toBe(13);
    for (const seat of p1View.seats) {
      expect('hand' in seat).toBe(false);
      expect(seat.cardCount).toBe(13);
    }
  });

  it('marks losing players whose chips drop to 0 as bankrupt in settlement', () => {
    const playersWithLowStack = PLAYERS.map((p, idx) => ({
      ...p,
      chips: idx === 1 ? 500 : 10_000,
    }));
    const initial = createCapsaState(playersWithLowStack, {
      baseStake: 1_000,
      instantWinEnabled: false,
      jokerEnabled: false,
      roundMissionEnabled: false,
    });
    let state = finalizePrePlayShow(startCapsaRound(initial, 'seed-bankrupt-test'));
    state = {
      ...state,
      phase: 'PLAYING',
      currentTurnSeat: 0,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      seats: state.seats.map((s, idx) =>
        idx === 0 ? { ...s, hand: ['2S'] } : { ...s, hand: ['3D', '4C', '5H'] },
      ),
    };

    const res = applyCapsaPlay(state, state.seats[0]!.playerId, ['2S']);
    expect(res.ok).toBe(true);
    if (!res.ok || !res.roundResult) return;

    const winnerSettlement = res.roundResult.settlements.find((s) => s.seatIndex === 0)!;
    const bankruptSettlement = res.roundResult.settlements.find((s) => s.seatIndex === 1)!;
    const survivorSettlement = res.roundResult.settlements.find((s) => s.seatIndex === 2)!;

    expect(winnerSettlement.isBankrupt).toBe(false);
    expect(bankruptSettlement.newChips).toBe(0);
    expect(bankruptSettlement.chipDelta).toBe(-500);
    expect(bankruptSettlement.isBankrupt).toBe(true);
    expect(survivorSettlement.newChips).toBe(7_000);
    expect(survivorSettlement.isBankrupt).toBe(false);
  });

  it('rolls varied random Round Missions and stacks Four of a Kind x4 with Show Off x2 (= x8)', () => {
    const seenTypes = new Set<string>();
    const seenMults = new Set<number>();
    for (let i = 0; i < 80; i++) {
      const m = rollRoundMission(`mission-dist-${i}`);
      seenTypes.add(m.type);
      seenMults.add(m.multiplier);
      expect(m.multiplier).toBeGreaterThanOrEqual(2);
      expect(m.multiplier).toBeLessThanOrEqual(5);
    }
    expect(seenTypes.has('WIN_ROUND')).toBe(true);
    expect(seenTypes.has('PLAY_FLUSH')).toBe(true);
    expect(seenTypes.has('PLAY_STRAIGHT')).toBe(true);
    expect(seenMults.size).toBeGreaterThanOrEqual(3);

    // Build controlled scenario: Seat 0 declares Show Off (x2), mission is 4 of a Kind x4,
    // Seat 0 plays Four of a Kind and then wins with their last card -> total bonus x8!
    const base = createCapsaState(
      PLAYERS.map((p) => ({ ...p, chips: 100_000 })),
      { baseStake: 100, instantWinEnabled: false, jokerEnabled: false, roundMissionEnabled: true },
    );
    let state = finalizePrePlayShow(startCapsaRound(base, 'seed-mission-stack'));
    const initialTotal = state.seats.reduce((s, x) => s + x.chips, 0);

    state = {
      ...state,
      phase: 'PLAYING',
      currentTurnSeat: 0,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      showOffs: [
        {
          seatIndex: 0,
          playerId: 'p1',
          displayName: 'Alice',
          category: 'FOUR_OF_A_KIND',
          cards: ['AD', 'AC', 'AH', 'AS', '3D'],
          multiplier: 2,
        },
      ],
      roundMission: {
        type: 'PLAY_FOUR_OF_A_KIND',
        requiredCombo: 'FOUR_OF_A_KIND',
        multiplier: 4,
        completedBySeats: [],
      },
      seats: state.seats.map((s, idx) =>
        idx === 0
          ? { ...s, hand: ['AD', 'AC', 'AH', 'AS', '3D', '2S'] }
          : { ...s, hand: ['4D', '5C', '6H', '7S', '8D'] },
      ),
    };

    // Seat 0 plays 4 of a Kind -> completes mission for Seat 0
    const play4ok = applyCapsaPlay(state, 'p1', ['AD', 'AC', 'AH', 'AS', '3D']);
    expect(play4ok.ok).toBe(true);
    if (!play4ok.ok) return;
    expect(play4ok.state.roundMission?.completedBySeats).toContain(0);

    // Other 3 players pass so Seat 0 gets free lead and plays final 2S
    let sNow = play4ok.state;
    for (const pid of ['p2', 'p3', 'p4']) {
      const pRes = applyCapsaPass(sNow, pid);
      expect(pRes.ok).toBe(true);
      if (!pRes.ok) return;
      sNow = pRes.state;
    }

    const winRes = applyCapsaPlay(sNow, 'p1', ['2S']);
    expect(winRes.ok).toBe(true);
    if (!winRes.ok || !winRes.roundResult) return;

    expect(winRes.roundResult.missionBonus).toEqual({
      type: 'PLAY_FOUR_OF_A_KIND',
      multiplier: 4,
      triggered: true,
    });
    // Each loser has 5 cards * 100 base * 1 cardMult * 2 showOff * 4 mission = -4000 (total +12000)
    for (const row of winRes.roundResult.settlements) {
      if (row.seatIndex === 0) {
        expect(row.missionMultiplier).toBe(4);
        expect(row.showOffMultiplier).toBe(2);
        expect(row.chipDelta).toBe(12_000);
      } else {
        expect(row.missionMultiplier).toBe(4);
        expect(row.chipDelta).toBe(-4_000);
      }
    }
    const finalTotal = winRes.state.seats.reduce((s, x) => s + x.chips, 0);
    expect(finalTotal).toBe(initialTotal);
  });

  it('does not trigger combo mission if only a losing player played the required combo, and triggers WIN_ROUND automatically', () => {
    const base = createCapsaState(
      PLAYERS.map((p) => ({ ...p, chips: 100_000 })),
      { baseStake: 100, instantWinEnabled: false, jokerEnabled: false, roundMissionEnabled: true },
    );
    const started = finalizePrePlayShow(startCapsaRound(base, 'seed-mission-winner-only'));

    // Mission Flush x3 completed only by Seat 1, but Seat 0 wins -> mission does NOT trigger
    const noTriggerState = {
      ...started,
      phase: 'PLAYING' as const,
      currentTurnSeat: 0,
      mustInclude3D: false,
      tablePlay: null,
      tableOwnerSeat: null,
      showOffs: [],
      roundMission: {
        type: 'PLAY_FLUSH' as const,
        requiredCombo: 'FLUSH' as const,
        multiplier: 3,
        completedBySeats: [1],
      },
      seats: started.seats.map((s, idx) =>
        idx === 0 ? { ...s, hand: ['2S' as const] } : { ...s, hand: ['4D', '5C', '6H', '7S'] as ('4D' | '5C' | '6H' | '7S')[] },
      ),
    };
    const r1 = applyCapsaPlay(noTriggerState, 'p1', ['2S']);
    expect(r1.ok).toBe(true);
    if (!r1.ok || !r1.roundResult) return;
    expect(r1.roundResult.missionBonus?.triggered).toBe(false);
    expect(r1.roundResult.settlements[0]!.chipDelta).toBe(1200); // 3 * (4 * 100)

    // Mission WIN_ROUND x3 -> automatically triggers for Seat 0
    const winRoundState = {
      ...noTriggerState,
      roundMission: {
        type: 'WIN_ROUND' as const,
        requiredCombo: null,
        multiplier: 3,
        completedBySeats: [],
      },
    };
    const r2 = applyCapsaPlay(winRoundState, 'p1', ['2S']);
    expect(r2.ok).toBe(true);
    if (!r2.ok || !r2.roundResult) return;
    expect(r2.roundResult.missionBonus?.triggered).toBe(true);
    expect(r2.roundResult.settlements[0]!.chipDelta).toBe(3600);
  });

  it('rejects negative or NaN stakes from printing chips in settlement or bypassing min chips', () => {
    expect(getMinChipsForStake(-100_000)).toBe(Number.MAX_SAFE_INTEGER);
    expect(getMinChipsForStake(0)).toBe(Number.MAX_SAFE_INTEGER);
    expect(getMinChipsForStake(Number.NaN)).toBe(Number.MAX_SAFE_INTEGER);

    const sanitized = createCapsaState(
      PLAYERS.map((p) => ({ ...p, chips: 50_000 })),
      { baseStake: -1_000_000, turnTimeoutMs: 1, jokerSpawnChance: 5 },
    );
    expect(sanitized.config.baseStake).toBeGreaterThan(0);
    expect(sanitized.config.turnTimeoutMs).toBeGreaterThanOrEqual(3_000);
    expect(sanitized.config.jokerSpawnChance).toBeLessThanOrEqual(1);
  });
});
