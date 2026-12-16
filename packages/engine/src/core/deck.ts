// coded by : arxenovasocial.com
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
      // Uniformly choose among the 51 non-3D indices so 3D is preserved without adjacent-slot bias.
      const idx3D = shuffled.indexOf('3D');
      const k = rng.nextInt(idx3D >= 0 ? 51 : 52);
      const replaceIdx = idx3D >= 0 && k >= idx3D ? k + 1 : k;
      shuffled[replaceIdx] = 'JR';
    }
  }

  return shuffled;
}
