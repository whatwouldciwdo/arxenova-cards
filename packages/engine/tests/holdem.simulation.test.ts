// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  applyHoldemAction,
  BotDifficulty,
  createHoldemState,
  decideHoldemBotMove,
  HoldemPlayerInput,
  startHoldemHand,
  toHoldemClientState,
} from '../src/index.js';

describe("Texas Hold'em Bot-vs-Bot Stress Simulation", () => {
  it('completes 200 6-max hands cleanly with strict 100% chip conservation and zero illegal moves', () => {
    const difficulties: BotDifficulty[] = ['easy', 'medium', 'hard', 'easy', 'medium', 'hard'];
    const initialStack = 50_000;
    const players: HoldemPlayerInput[] = difficulties.map((diff, i) => ({
      playerId: `bot_${i}`,
      displayName: `Bot ${i}`,
      avatar: `B${i}`,
      isBot: true,
      botDifficulty: diff,
      stack: initialStack,
    }));

    let state = createHoldemState(players, {
      smallBlind: 500,
      bigBlind: 1_000,
      minBuyIn: 20_000,
      maxBuyIn: 100_000,
      maxSeats: 6,
    });

    let totalChipsInSystem = initialStack * players.length;
    let totalHandsPlayed = 0;
    let showdownsReached = 0;

    for (let hand = 1; hand <= 200; hand++) {
      // Top up any busted bot back to 50_000 so 6-max continues cleanly
      const seatsRefilled = state.seats.map((s) => {
        if (s.stack === 0) {
          totalChipsInSystem += initialStack;
          return { ...s, stack: initialStack };
        }
        return s;
      });
      state = { ...state, seats: seatsRefilled };

      state = startHoldemHand(state, `sim-hand-${hand}`);
      let guard = 0;

      while (state.phase !== 'SHOWDOWN') {
        guard++;
        expect(guard).toBeLessThan(120);
        expect(state.currentTurnSeat).not.toBeNull();

        const activeSeat = state.seats[state.currentTurnSeat!]!;
        const botView = toHoldemClientState(state, activeSeat.playerId);
        const decision = decideHoldemBotMove(
          botView,
          activeSeat.botDifficulty ?? 'medium',
          `sim-${hand}-${guard}`,
        );

        const res = applyHoldemAction(state, activeSeat.playerId, decision.action, decision.amount);
        expect(res.ok, `Hand ${hand} step ${guard} (${decision.action} ${decision.amount}): ${res.ok ? '' : res.error}`).toBe(
          true,
        );
        if (!res.ok) break;
        state = res.state;
      }

      totalHandsPlayed++;
      if (state.lastResult && !state.lastResult.wonByFold) {
        showdownsReached++;
      }

      // Strict chip conservation invariant after every single hand!
      const sumStacks = state.seats.reduce((sum, s) => sum + s.stack, 0);
      expect(sumStacks).toBe(totalChipsInSystem);
      for (const s of state.seats) {
        expect(Number.isInteger(s.stack)).toBe(true);
        expect(s.stack).toBeGreaterThanOrEqual(0);
      }
      const deltaSum = state.lastResult!.settlements.reduce((sum, x) => sum + x.netDelta, 0);
      expect(deltaSum).toBe(0);
    }

    expect(totalHandsPlayed).toBe(200);
    expect(showdownsReached).toBeGreaterThan(20);
  });
});
