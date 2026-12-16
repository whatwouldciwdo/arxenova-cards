// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  compareHoldemHands,
  createShuffledDeck,
  evaluateHoldemHand,
  fastScoreHoldemCards,
  StandardCardId,
} from '../src/index.js';

describe("Texas Hold'em 7-Card Hand Evaluator (TH-02)", () => {
  it('ranks all 10 hand categories in strict order from High Card to Royal Flush', () => {
    const hands: StandardCardId[][] = [
      ['2D', '5C', '8H', 'JS', 'AD'], // High Card
      ['4D', '4S', '8H', 'JC', 'AD'], // One Pair
      ['4D', '4S', '9H', '9C', 'AD'], // Two Pair
      ['7D', '7S', '7H', 'KC', '2D'], // Three of a Kind
      ['4D', '5C', '6H', '7S', '8D'], // Straight
      ['2H', '5H', '9H', 'JH', 'KH'], // Flush
      ['8D', '8S', '8H', '3C', '3D'], // Full House
      ['9D', '9S', '9H', '9C', '2D'], // Four of a Kind
      ['5S', '6S', '7S', '8S', '9S'], // Straight Flush
      ['10S', 'JS', 'QS', 'KS', 'AS'], // Royal Flush
    ];

    const evals = hands.map((h) => evaluateHoldemHand(h));
    for (let i = 1; i < evals.length; i++) {
      expect(compareHoldemHands(evals[i]!, evals[i - 1]!)).toBeGreaterThan(0);
    }
    expect(evals[0]!.category).toBe('HIGH_CARD');
    expect(evals[9]!.category).toBe('ROYAL_FLUSH');
  });

  it('recognizes Wheel Straight (A-2-3-4-5) as 5-high and loses to 2-3-4-5-6', () => {
    const wheel = evaluateHoldemHand(['AD', '2C', '3H', '4S', '5D', 'KC', 'QH']);
    const sixHigh = evaluateHoldemHand(['2D', '3C', '4H', '5S', '6D', 'KC', 'QH']);

    expect(wheel.category).toBe('STRAIGHT');
    expect(wheel.tiebreakers).toEqual([5]);
    expect(sixHigh.category).toBe('STRAIGHT');
    expect(sixHigh.tiebreakers).toEqual([6]);
    expect(compareHoldemHands(sixHigh, wheel)).toBeGreaterThan(0);
  });

  it('recognizes Wheel Straight Flush (A-2-3-4-5 suited) cleanly', () => {
    const wheelSf = evaluateHoldemHand(['AH', '2H', '3H', '4H', '5H', 'KS', 'QD']);
    expect(wheelSf.category).toBe('STRAIGHT_FLUSH');
    expect(wheelSf.tiebreakers).toEqual([5]);
  });

  it('breaks ties accurately with kickers across Pair, Two Pair, Trips, and Quads', () => {
    // One Pair: same pair of Aces, K kicker beats Q kicker
    const pairK = evaluateHoldemHand(['AD', 'AS', 'KH', '9C', '4D', '2S', '3C']);
    const pairQ = evaluateHoldemHand(['AC', 'AH', 'QS', '9D', '4S', '2C', '3H']);
    expect(compareHoldemHands(pairK, pairQ)).toBeGreaterThan(0);

    // Two Pair: Kings & Tens with Ace kicker beats Kings & Tens with Queen kicker
    const tpA = evaluateHoldemHand(['KD', 'KS', '10H', '10C', 'AD', '5S', '2C']);
    const tpQ = evaluateHoldemHand(['KC', 'KH', '10D', '10S', 'QD', '5C', '2H']);
    expect(compareHoldemHands(tpA, tpQ)).toBeGreaterThan(0);

    // Counterfeited lower pair on board: board has QQ 99 A -> player with 55 plays QQ 99 A (split!)
    const board: StandardCardId[] = ['QD', 'QS', '9H', '9C', 'AD'];
    const p1 = evaluateHoldemHand([...board, '5D', '5C']);
    const p2 = evaluateHoldemHand([...board, '2S', '3H']);
    expect(p1.category).toBe('TWO_PAIR');
    expect(compareHoldemHands(p1, p2)).toBe(0);
  });

  it('produces exact 0 comparison (split pot) when best 5 cards are tied regardless of suits', () => {
    const board: StandardCardId[] = ['10D', 'JC', 'QH', 'KS', '2D'];
    const p1 = evaluateHoldemHand([...board, 'AS', '3C']); // A-high straight
    const p2 = evaluateHoldemHand([...board, 'AH', '9D']); // A-high straight
    expect(p1.category).toBe('STRAIGHT');
    expect(p2.category).toBe('STRAIGHT');
    expect(compareHoldemHands(p1, p2)).toBe(0);
  });

  it('picks the best 5 cards out of 7 when both flush and full house are present', () => {
    const res = evaluateHoldemHand(['KH', 'KD', 'KS', '8H', '8C', '2H', '5H']);
    expect(res.category).toBe('FULL_HOUSE');
    expect(res.tiebreakers).toEqual([13, 8]);
    expect(res.bestCards).toHaveLength(5);
  });

  it('fastScoreHoldemCards matches exact evaluateHoldemHand score across 300 random 7-card hands', () => {
    for (let i = 0; i < 300; i++) {
      const hand = createShuffledDeck(`fast-eq-${i}`, false, 0).slice(0, 7) as StandardCardId[];
      expect(fastScoreHoldemCards(hand)).toBe(evaluateHoldemHand(hand).score);
    }
  });
});
