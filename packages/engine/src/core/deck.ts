import { CardId, FULL_DECK } from '../types/cards.js';
import { createCryptoRng, createSeededRng, Rng } from './rng.js';

export function fisherYatesShuffle<T>(items: readonly T[], rng?: Rng): T[] {
  const sourceRng = rng ?? createCryptoRng();
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = sourceRng.nextInt(i + 1);
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return result;
}

/**
 * Creates a shuffled 52-card deck.
 * When `includeRareJoker` is true, with probability `jokerSpawnChance` (default 20%)
 * exactly ONE non-3D card is replaced with a single Joker ('JR'), so at most ONE
 * player at the table can ever receive the rare Joker while 3D is always preserved.
 */
export function createShuffledDeck(
  seed?: number | string,
  includeRareJoker = false,
  jokerSpawnChance = 0.2,
): CardId[] {
  const rng = seed !== undefined ? createSeededRng(seed) : createCryptoRng();
  const shuffled: CardId[] = fisherYatesShuffle(FULL_DECK, rng);

  if (includeRareJoker && jokerSpawnChance > 0) {
    const roll = rng.nextInt(1000) / 1000;
    if (roll < jokerSpawnChance) {
      // Pick a random index whose card is NOT '3D' and replace it with the single Joker ('JR')
      let replaceIdx = rng.nextInt(52);
      if (shuffled[replaceIdx] === '3D') {
        replaceIdx = (replaceIdx + 1) % 52;
      }
      shuffled[replaceIdx] = 'JR';
    }
  }

  return shuffled;
}
