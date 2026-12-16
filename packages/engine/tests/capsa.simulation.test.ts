// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  applyCapsaPass,
  applyCapsaPlay,
  createCapsaState,
  decideCapsaBotMove,
  finalizePrePlayShow,
  startCapsaRound,
  submitPrePlayShowDecision,
  toCapsaClientState,
  CapsaPlayerInput,
} from '../src/index.js';

describe('Capsa Banting Bot-vs-Bot Simulation', () => {
  it('completes 200 standard rounds cleanly with strict chip conservation and zero illegal moves', () => {
    runSimulation(200, false);
  });

  it('completes 100 rare-Joker + Show Off rounds cleanly with strict chip conservation and zero illegal moves', () => {
    runSimulation(100, true);
  });
});

function runSimulation(rounds: number, jokerEnabled: boolean) {
  const players: CapsaPlayerInput[] = [
    { playerId: 'b0', displayName: 'Bot Easy', avatar: 'E', isBot: true, botDifficulty: 'easy', chips: 50_000 },
    { playerId: 'b1', displayName: 'Bot Med 1', avatar: 'M', isBot: true, botDifficulty: 'medium', chips: 50_000 },
    { playerId: 'b2', displayName: 'Bot Med 2', avatar: 'M', isBot: true, botDifficulty: 'medium', chips: 50_000 },
    { playerId: 'b3', displayName: 'Bot Hard', avatar: 'H', isBot: true, botDifficulty: 'hard', chips: 50_000 },
  ];

  const initialTotalChips = players.reduce((sum, p) => sum + p.chips, 0);
  let state = createCapsaState(players, {
    baseStake: 100,
    instantWinEnabled: true,
    jokerEnabled,
    jokerSpawnChance: 0.25,
  });

  for (let round = 1; round <= rounds; round++) {
    state = startCapsaRound(state, `sim-${jokerEnabled ? 'joker' : 'std'}-${round}`);

    // Verify at most 1 Joker across all 4 seats
    const totalJokers = state.seats.reduce(
      (sum, s) => sum + s.hand.filter((c) => c === 'JR' || c === 'JB').length,
      0,
    );
    expect(totalJokers).toBeLessThanOrEqual(1);

    // Resolve PRE_PLAY_SHOW decisions (have first eligible seat Show Off on even rounds!)
    if (state.phase === 'PRE_PLAY_SHOW') {
      const pending = [...state.pendingShowSeats];
      for (const seatIdx of pending) {
        const seat = state.seats[seatIdx]!;
        const shouldShow = round % 2 === 0 && seatIdx === pending[0];
        const dec = submitPrePlayShowDecision(state, seat.playerId, shouldShow);
        expect(dec.ok).toBe(true);
        if (dec.ok) state = dec.state;
      }
      state = finalizePrePlayShow(state);
    }

    let safetySteps = 0;

    while (state.phase === 'PLAYING') {
      safetySteps++;
      expect(safetySteps).toBeLessThan(300);

      const actor = state.seats[state.currentTurnSeat]!;
      const clientView = toCapsaClientState(state, actor.playerId);
      const decision = decideCapsaBotMove(clientView, actor.botDifficulty ?? 'medium');

      const res =
        decision.action === 'play'
          ? applyCapsaPlay(state, actor.playerId, decision.cards)
          : applyCapsaPass(state, actor.playerId);

      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.error);
      state = res.state;
    }

    expect(state.phase).toBe('ROUND_END');
    expect(state.lastResult).not.toBeNull();

    const totalChipsNow = state.seats.reduce((sum, s) => sum + s.chips, 0);
    expect(totalChipsNow).toBe(initialTotalChips);
    for (const seat of state.seats) {
      expect(seat.chips).toBeGreaterThanOrEqual(0);
    }
  }
}
