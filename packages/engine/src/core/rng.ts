export interface Rng {
  /** Returns integer in [0, maxExclusive - 1] */
  nextInt(maxExclusive: number): number;
}

/**
 * Deterministic PRNG (Mulberry32) used when a seed is explicitly supplied
 * for reproducible tests, simulations, and replays.
 */
export function createSeededRng(seed: number | string): Rng {
  let state = typeof seed === 'number' ? seed >>> 0 : hashStringToUint32(seed);
  if (state === 0) state = 0x9e3779b9;

  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };

  return {
    nextInt(maxExclusive: number): number {
      if (maxExclusive <= 1) return 0;
      return nextUint32() % maxExclusive;
    },
  };
}

/**
 * Cryptographically secure RNG using Web Crypto API (available in Node 20+ & modern browsers).
 * Uses rejection sampling to avoid modulo bias.
 */
export function createCryptoRng(): Rng {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('CSPRNG crypto.getRandomValues is unavailable in this runtime.');
  }
  const buf = new Uint32Array(1);

  return {
    nextInt(maxExclusive: number): number {
      if (maxExclusive <= 1) return 0;
      const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
      let val = 0;
      do {
        cryptoObj.getRandomValues(buf);
        val = buf[0]!;
      } while (val >= limit);
      return val % maxExclusive;
    },
  };
}

function hashStringToUint32(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}
