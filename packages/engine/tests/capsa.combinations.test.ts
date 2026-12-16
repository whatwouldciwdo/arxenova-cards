// coded by : arxenovasocial.com
import { describe, expect, it } from 'vitest';
import {
  canBeatCombo,
  detectInstantWin,
  detectShowableHighlights,
  evaluateCombo,
  groupHandByCombos,
  scanHandCombos,
  CardId,
} from '../src/index.js';

describe('Capsa Banting Combinations', () => {
  it('evaluates singles and compares rank and suit (D < C < H < S, 2 is highest, Jokers above 2)', () => {
    const c3d = evaluateCombo(['3D'])!;
    const c3s = evaluateCombo(['3S'])!;
    const cAd = evaluateCombo(['AD'])!;
    const c2d = evaluateCombo(['2D'])!;
    const c2s = evaluateCombo(['2S'])!;
    const cJb = evaluateCombo(['JB'])!;
    const cJr = evaluateCombo(['JR'])!;

    expect(c3d.type).toBe('SINGLE');
    expect(cJb.type).toBe('JOKER');
    expect(cJr.type).toBe('JOKER');
    expect(canBeatCombo(c3s, c3d)).toBe(true);
    expect(canBeatCombo(c3d, c3s)).toBe(false);
    expect(canBeatCombo(c2d, cAd)).toBe(true);
    expect(canBeatCombo(c2s, c2d)).toBe(true);
    expect(canBeatCombo(cJb, c2s)).toBe(true);
    expect(canBeatCombo(cJr, cJb)).toBe(true);
  });

  it('allows single Joker to beat ANY combo including Pair, Triple, 4 of a Kind, Straight Flush, and Royal Flush', () => {
    const joker = evaluateCombo(['JR'])!;
    const pair2 = evaluateCombo(['2H', '2S'])!;
    const triple2 = evaluateCombo(['2D', '2C', '2S'])!;
    const fourKind = evaluateCombo(['AD', 'AC', 'AH', 'AS', '3D'])!;
    const straightFlush = evaluateCombo(['5S', '6S', '7S', '8S', '9S'])!;
    const royalFlush = evaluateCombo(['10S', 'JS', 'QS', 'KS', 'AS'])!;

    expect(joker.type).toBe('JOKER');
    expect(canBeatCombo(joker, pair2)).toBe(true);
    expect(canBeatCombo(joker, triple2)).toBe(true);
    expect(canBeatCombo(joker, fourKind)).toBe(true);
    expect(canBeatCombo(joker, straightFlush)).toBe(true);
    expect(canBeatCombo(joker, royalFlush)).toBe(true);
    expect(canBeatCombo(royalFlush, joker)).toBe(false);
  });

  it('evaluates pairs and triples properly and REJECTS combining Joker with any other card', () => {
    const p3 = evaluateCombo(['3D', '3C'])!;
    const p3High = evaluateCombo(['3H', '3S'])!;
    const p2 = evaluateCombo(['2D', '2C'])!;
    const badPair = evaluateCombo(['3D', '4D']);

    expect(p3.type).toBe('PAIR');
    expect(badPair).toBeNull();
    expect(canBeatCombo(p3High, p3)).toBe(true);
    expect(canBeatCombo(p2, p3High)).toBe(true);

    const t5 = evaluateCombo(['5D', '5C', '5H'])!;
    const tK = evaluateCombo(['KD', 'KC', 'KS'])!;
    expect(t5.type).toBe('TRIPLE');
    expect(canBeatCombo(tK, t5)).toBe(true);
    expect(canBeatCombo(tK, p2)).toBe(false);

    // Joker CANNOT be combined into Pair, Triple, Full House, Straight, or Royal Flush!
    expect(evaluateCombo(['2D', 'JR'])).toBeNull();
    expect(evaluateCombo(['JB', 'JR'])).toBeNull();
    expect(evaluateCombo(['AD', 'AC', 'JR'])).toBeNull();
    expect(evaluateCombo(['7D', '7C', 'AC', 'AS', 'JR'])).toBeNull();
    expect(evaluateCombo(['10H', 'JH', 'QH', 'KH', 'JR'])).toBeNull();
  });

  it('allows 3-4-5-6-7, 10-J-Q-K-A, and J-Q-K-A-2 straights, while REJECTING A-2-3-4-5 and 2-3-4-5-6', () => {
    const lowStraight = evaluateCombo(['3D', '4C', '5H', '6S', '7D']);
    const highStraight = evaluateCombo(['10D', 'JC', 'QH', 'KS', 'AD']);
    const topStraight = evaluateCombo(['JD', 'QC', 'KH', 'AS', '2D']);
    const topRoyalFlush = evaluateCombo(['JS', 'QS', 'KS', 'AS', '2S']);
    const tenRoyalFlush = evaluateCombo(['10S', 'JS', 'QS', 'KS', 'AS']);
    const wheelA2345 = evaluateCombo(['AD', '2C', '3H', '4S', '5D']);
    const wrap23456 = evaluateCombo(['2D', '3C', '4H', '5S', '6D']);

    expect(lowStraight?.type).toBe('STRAIGHT');
    expect(highStraight?.type).toBe('STRAIGHT');
    expect(topStraight?.type).toBe('STRAIGHT');
    expect(topRoyalFlush?.type).toBe('ROYAL_FLUSH');
    expect(canBeatCombo(highStraight!, lowStraight!)).toBe(true);
    expect(canBeatCombo(topStraight!, highStraight!)).toBe(true);
    expect(canBeatCombo(topRoyalFlush!, tenRoyalFlush!)).toBe(true);
    expect(wheelA2345).toBeNull();
    expect(wrap23456).toBeNull();
  });

  it('allows Big2 Bomb (Pair of 2s) against Four of a Kind and above', () => {
    const pair2 = evaluateCombo(['2H', '2S'])!;
    const pairA = evaluateCombo(['AH', 'AS'])!;
    const fullHouse = evaluateCombo(['KD', 'KC', 'KH', '3D', '3C'])!;
    const fourKind = evaluateCombo(['AD', 'AC', 'AH', 'AS', '3D'])!;
    const royalFlush = evaluateCombo(['JS', 'QS', 'KS', 'AS', '2S'])!;

    expect(canBeatCombo(pair2, fourKind)).toBe(true);
    expect(canBeatCombo(pair2, royalFlush)).toBe(true);
    expect(canBeatCombo(pair2, fullHouse)).toBe(false);
    expect(canBeatCombo(pairA, fourKind)).toBe(false);
  });

  it('orders 5-card tiers: Straight < Flush < Full House < Four of a Kind < Straight Flush < Royal Flush', () => {
    const straight = evaluateCombo(['10D', 'JC', 'QH', 'KS', 'AD'])!;
    const flush = evaluateCombo(['3D', '5D', '7D', '9D', 'JD'])!;
    const fullHouse = evaluateCombo(['4D', '4C', '4H', '3S', '3D'])!;
    const fourKind = evaluateCombo(['3D', '3C', '3H', '3S', '4D'])!;
    const straightFlush = evaluateCombo(['3D', '4D', '5D', '6D', '7D'])!;
    const royalFlush = evaluateCombo(['10S', 'JS', 'QS', 'KS', 'AS'])!;
    const royalFlushHeart = evaluateCombo(['10H', 'JH', 'QH', 'KH', 'AH'])!;

    expect(straight.type).toBe('STRAIGHT');
    expect(flush.type).toBe('FLUSH');
    expect(fullHouse.type).toBe('FULL_HOUSE');
    expect(fourKind.type).toBe('FOUR_OF_A_KIND');
    expect(straightFlush.type).toBe('STRAIGHT_FLUSH');
    expect(royalFlush.type).toBe('ROYAL_FLUSH');
    expect(royalFlushHeart.type).toBe('ROYAL_FLUSH');

    expect(canBeatCombo(flush, straight)).toBe(true);
    expect(canBeatCombo(fullHouse, flush)).toBe(true);
    expect(canBeatCombo(fourKind, fullHouse)).toBe(true);
    expect(canBeatCombo(straightFlush, fourKind)).toBe(true);
    expect(canBeatCombo(royalFlush, straightFlush)).toBe(true);
    expect(canBeatCombo(royalFlush, royalFlushHeart)).toBe(true); // Spade > Heart
    expect(canBeatCombo(straight, flush)).toBe(false);
  });

  it('detects instant-win hands (Dragon and Four 2s)', () => {
    const dragon: CardId[] = [
      '3D', '4C', '5H', '6S', '7D', '8C', '9H', '10S', 'JD', 'QC', 'KH', 'AS', '2D',
    ];
    const fourTwos: CardId[] = [
      '2D', '2C', '2H', '2S', '3D', '3C', '5H', '6S', '7D', '8C', '9H', '10S', 'JD',
    ];
    const normal: CardId[] = [
      '3D', '3C', '4H', '4S', '5D', '6C', '7H', '8S', '9D', '10C', 'JH', 'QS', '2D',
    ];

    expect(detectInstantWin(dragon)).toBe('DRAGON');
    expect(detectInstantWin(fourTwos)).toBe('FOUR_TWOS');
    expect(detectInstantWin(normal)).toBeNull();
  });

  it('detects showable highlights (Joker, Royal Flush, Straight Flush, 4 of a Kind, 2 Spade)', () => {
    const hand: CardId[] = [
      '10S', 'JS', 'QS', 'KS', 'AS', // Royal Flush
      '7D', '7C', '7H', '7S',       // Four of a Kind
      '2S',                          // 2 Spade
      'JR',                          // Joker
      '3D', '4C',
    ];

    const highlights = detectShowableHighlights(hand);
    const categories = highlights.map((h) => h.category);
    expect(categories).toContain('JOKER');
    expect(categories).toContain('ROYAL_FLUSH');
    expect(categories).toContain('FOUR_OF_A_KIND');
    expect(categories).toContain('TWO_SPADE');
  });

  it('scans and groups combos in a player hand cleanly', () => {
    const hand: CardId[] = [
      '10S', 'JS', 'QS', 'KS', 'AS',
      '5D', '5C', '5H',
      '8D', '8S',
      '3D', '4C', '2H',
    ];

    const scanned = scanHandCombos(hand);
    const types = scanned.map((g) => g.type);
    expect(types).toContain('ROYAL_FLUSH');
    expect(types).toContain('TRIPLE');
    expect(types).toContain('PAIR');

    const grouped = groupHandByCombos(hand);
    expect(grouped.orderedCards.length).toBe(hand.length);
    expect(grouped.groups[0]?.type).toBe('ROYAL_FLUSH');
    // 5D,5C,5H + 8D,8S automatically combine into a Full House!
    expect(grouped.groups.some((g) => g.type === 'FULL_HOUSE')).toBe(true);

    const smallHand: CardId[] = ['6D', '6C', '6H', '3D', '4C'];
    const groupedSmall = groupHandByCombos(smallHand);
    expect(groupedSmall.groups[0]?.type).toBe('TRIPLE');
  });
});
