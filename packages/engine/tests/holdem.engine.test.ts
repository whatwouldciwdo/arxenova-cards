// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  applyHoldemAction,
  calculateSidePots,
  createHoldemState,
  getHoldemLegalActions,
  HoldemPlayerInput,
  HoldemSeatState,
  startHoldemHand,
  toHoldemClientState,
} from '../src/index.js';

function makePlayers(stacks: number[]): HoldemPlayerInput[] {
  return stacks.map((stack, i) => ({
    playerId: `p${i}`,
    displayName: `Player ${i}`,
    avatar: `P${i}`,
    isBot: false,
    stack,
  }));
}

describe("Texas Hold'em Rules Engine (TH-01, TH-04)", () => {
  it('applies Heads-Up rule: Dealer posts Small Blind and acts first preflop, Big Blind acts first postflop', () => {
    const base = createHoldemState(makePlayers([20_000, 20_000]), {
      smallBlind: 500,
      bigBlind: 1_000,
    });
    const s1 = startHoldemHand(base, 'hu-seed-1');

    expect(s1.phase).toBe('PREFLOP');
    expect(s1.dealerSeat).toBe(0);
    expect(s1.smallBlindSeat).toBe(0);
    expect(s1.bigBlindSeat).toBe(1);
    expect(s1.currentTurnSeat).toBe(0); // Dealer/SB acts first preflop!
    expect(s1.seats[0]!.currentBet).toBe(500);
    expect(s1.seats[1]!.currentBet).toBe(1_000);

    // SB calls 500, BB checks -> Flop dealt -> BB (seat 1) acts first postflop!
    const r1 = applyHoldemAction(s1, 'p0', 'call');
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.currentTurnSeat).toBe(1);

    const r2 = applyHoldemAction(r1.state, 'p1', 'check');
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.phase).toBe('FLOP');
    expect(r2.state.communityCards).toHaveLength(3);
    expect(r2.state.currentTurnSeat).toBe(1); // Non-dealer acts first postflop!
  });

  it('enforces minimum raise increments and prevents short all-in from reopening betting', () => {
    const base = createHoldemState(makePlayers([50_000, 50_000, 2_400]), {
      smallBlind: 500,
      bigBlind: 1_000,
    });
    const s1 = startHoldemHand(base, 'minraise-seed');
    // 3 players: D=0, SB=1 (500), BB=2 (1000, remaining 1400). First to act = seat 0 (UTG/D)
    expect(s1.currentTurnSeat).toBe(0);

    // Illegal raise below minRaise (to 1500 when min is 2000) -> rejected
    const badRaise = applyHoldemAction(s1, 'p0', 'raise', 1_500);
    expect(badRaise.ok).toBe(false);

    // Valid raise to 2000 (increment = 1000)
    const r0 = applyHoldemAction(s1, 'p0', 'raise', 2_000);
    expect(r0.ok).toBe(true);
    if (!r0.ok) return;

    // Seat 1 calls 2000
    const r1 = applyHoldemAction(r0.state, 'p1', 'call');
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // Seat 2 (BB) shoves all-in for 2400 total (raise delta = 400 < minRaise 1000!)
    const r2 = applyHoldemAction(r1.state, 'p2', 'all_in');
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    // Action returns to Seat 0 who ALREADY acted -> short all-in does NOT reopen raising!
    expect(r2.state.currentTurnSeat).toBe(0);
    const legal0 = getHoldemLegalActions(r2.state, 'p0');
    expect(legal0?.canCall).toBe(true);
    expect(legal0?.callAmount).toBe(400);
    expect(legal0?.canRaise).toBe(false);
  });

  it('computes multi-way Main Pot and Side Pots accurately including dead money from folded players', () => {
    const mockSeats: HoldemSeatState[] = [
      {
        seatIndex: 0,
        playerId: 'p0',
        displayName: 'Short',
        avatar: 'S',
        isBot: false,
        isConnected: true,
        stack: 0,
        holeCards: [],
        currentBet: 0,
        totalCommitted: 1_000,
        hasFolded: false,
        isAllIn: true,
        isSittingOut: false,
        hasActedThisStreet: true,
        inHand: true,
        timeBankRemainingMs: 30_000,
      },
      {
        seatIndex: 1,
        playerId: 'p1',
        displayName: 'Folder',
        avatar: 'F',
        isBot: false,
        isConnected: true,
        stack: 5_000,
        holeCards: [],
        currentBet: 0,
        totalCommitted: 2_000,
        hasFolded: true,
        isAllIn: false,
        isSittingOut: false,
        hasActedThisStreet: true,
        inHand: true,
        timeBankRemainingMs: 30_000,
      },
      {
        seatIndex: 2,
        playerId: 'p2',
        displayName: 'Mid',
        avatar: 'M',
        isBot: false,
        isConnected: true,
        stack: 0,
        holeCards: [],
        currentBet: 0,
        totalCommitted: 4_000,
        hasFolded: false,
        isAllIn: true,
        isSittingOut: false,
        hasActedThisStreet: true,
        inHand: true,
        timeBankRemainingMs: 30_000,
      },
      {
        seatIndex: 3,
        playerId: 'p3',
        displayName: 'Deep',
        avatar: 'D',
        isBot: false,
        isConnected: true,
        stack: 10_000,
        holeCards: [],
        currentBet: 0,
        totalCommitted: 6_000,
        hasFolded: false,
        isAllIn: false,
        isSittingOut: false,
        hasActedThisStreet: true,
        inHand: true,
        timeBankRemainingMs: 30_000,
      },
    ];

    const pots = calculateSidePots(mockSeats);
    // Total committed = 1000 + 2000 + 4000 + 6000 = 13000
    // Main pot (0..1000): 4 players * 1000 = 4000, eligible [0, 2, 3]
    // Side pot 1 (1000..4000): (1000*3 from p1,p2,p3) + (2000*2 from p2,p3) = 7000, eligible [2, 3]
    // Side pot 2 (uncalled 4000..6000): 2000, eligible [3]
    expect(pots).toEqual([
      { amount: 4_000, eligibleSeatIndices: [0, 2, 3] },
      { amount: 7_000, eligibleSeatIndices: [2, 3] },
      { amount: 2_000, eligibleSeatIndices: [3] },
    ]);
    expect(pots.reduce((s, p) => s + p.amount, 0)).toBe(13_000);
  });

  it('runs out all-in 3-way side pot to showdown with exact chip conservation', () => {
    const base = createHoldemState(makePlayers([3_000, 8_000, 20_000]), {
      smallBlind: 500,
      bigBlind: 1_000,
    });
    const initialTotal = 31_000;
    const s1 = startHoldemHand(base, 'allin-3way-seed');

    const r1 = applyHoldemAction(s1, 'p0', 'all_in');
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = applyHoldemAction(r1.state, 'p1', 'all_in');
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    const r3 = applyHoldemAction(r2.state, 'p2', 'call');
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;

    expect(r3.state.phase).toBe('SHOWDOWN');
    expect(r3.state.communityCards).toHaveLength(5);
    expect(r3.handResult).toBeDefined();
    expect(r3.handResult!.wonByFold).toBe(false);
    expect(r3.handResult!.pots.length).toBeGreaterThanOrEqual(2);

    const endTotal = r3.state.seats.reduce((sum, s) => sum + s.stack, 0);
    expect(endTotal).toBe(initialTotal);
    const deltaSum = r3.handResult!.settlements.reduce((sum, s) => sum + s.netDelta, 0);
    expect(deltaSum).toBe(0);
  });

  it('NEVER leaks opponent hole cards in client state before showdown or on fold wins (TH-04)', () => {
    const base = createHoldemState(makePlayers([20_000, 20_000, 20_000]), {
      smallBlind: 500,
      bigBlind: 1_000,
    });
    const s1 = startHoldemHand(base, 'privacy-seed');

    const viewP0 = toHoldemClientState(s1, 'p0');
    expect(viewP0.myHoleCards).toHaveLength(2);
    expect(JSON.stringify(viewP0)).not.toContain(s1.seats[1]!.holeCards[0]!);
    expect(JSON.stringify(viewP0)).not.toContain(s1.seats[1]!.holeCards[1]!);
    expect(JSON.stringify(viewP0)).not.toContain(s1.seats[2]!.holeCards[0]!);
    expect(JSON.stringify(viewP0)).not.toContain(s1.seats[2]!.holeCards[1]!);

    // Spectator view leaks ZERO hole cards
    const viewSpec = toHoldemClientState(s1, 'spectator_99');
    expect(viewSpec.mySeatIndex).toBeNull();
    expect(viewSpec.myHoleCards).toEqual([]);
    for (const seat of s1.seats) {
      expect(JSON.stringify(viewSpec)).not.toContain(seat.holeCards[0]!);
      expect(JSON.stringify(viewSpec)).not.toContain(seat.holeCards[1]!);
    }

    // Fold win hides winner's hole cards from opponents
    const f1 = applyHoldemAction(s1, 'p0', 'fold');
    expect(f1.ok).toBe(true);
    if (!f1.ok) return;
    const f2 = applyHoldemAction(f1.state, 'p1', 'fold');
    expect(f2.ok).toBe(true);
    if (!f2.ok) return;
    expect(f2.state.phase).toBe('SHOWDOWN');
    expect(f2.handResult?.wonByFold).toBe(true);

    const viewFoldedP0 = toHoldemClientState(f2.state, 'p0');
    expect(viewFoldedP0.seats[2]!.revealedCards).toBeUndefined();
    expect(JSON.stringify(viewFoldedP0)).not.toContain(s1.seats[2]!.holeCards[0]!);
  });

  it('sanitizes negative, NaN, or zero Holdem blinds and buy-in bounds defensively', () => {
    const state = createHoldemState(makePlayers([50_000, 50_000]), {
      smallBlind: -500,
      bigBlind: Number.NaN,
      minBuyIn: 0,
      maxBuyIn: -100,
      turnTimeoutMs: 1,
    });
    expect(state.config.smallBlind).toBeGreaterThan(0);
    expect(state.config.bigBlind).toBeGreaterThanOrEqual(state.config.smallBlind);
    expect(state.config.minBuyIn).toBeGreaterThanOrEqual(state.config.bigBlind);
    expect(state.config.maxBuyIn).toBeGreaterThanOrEqual(state.config.minBuyIn);
    expect(state.config.turnTimeoutMs).toBeGreaterThanOrEqual(3_000);
  });
});
