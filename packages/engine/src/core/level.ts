// coded by : arxenovasocial.com
export interface LevelProgress {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
}

export function getXpRequiredForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 100 + (safeLevel - 1) * 50;
}

export function getLevelProgress(totalXp: number): LevelProgress {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 1;
  let remaining = safeXp;
  let needed = getXpRequiredForLevel(level);

  while (remaining >= needed && level < 999) {
    remaining -= needed;
    level += 1;
    needed = getXpRequiredForLevel(level);
  }

  return {
    level,
    totalXp: safeXp,
    currentLevelXp: remaining,
    nextLevelXp: needed,
    progressPercent: Math.min(100, Math.round((remaining / Math.max(1, needed)) * 100)),
  };
}

export function getTotalXpForLevel(targetLevel: number): number {
  const safe = Math.max(1, Math.floor(targetLevel));
  let total = 0;
  for (let lv = 1; lv < safe; lv++) {
    total += getXpRequiredForLevel(lv);
  }
  return total;
}

export function calculateCapsaRoundXp(opts: {
  isMultiplayer: boolean;
  won: boolean;
  isInstantWin?: boolean;
}): number {
  if (opts.isMultiplayer) {
    const base = opts.won ? 90 : 40;
    return base + (opts.won && opts.isInstantWin ? 40 : 0);
  }
  const base = opts.won ? 45 : 20;
  return base + (opts.won && opts.isInstantWin ? 25 : 0);
}

export function calculateHoldemHandXp(opts: {
  isMultiplayer: boolean;
  won: boolean;
  reachedShowdown?: boolean;
}): number {
  if (opts.isMultiplayer) {
    const base = opts.won ? 30 : 12;
    return base + (opts.won && opts.reachedShowdown ? 10 : 0);
  }
  const base = opts.won ? 14 : 6;
  return base + (opts.won && opts.reachedShowdown ? 6 : 0);
}

export function getMinChipsForStake(baseStake: number): number {
  if (!Number.isFinite(baseStake) || baseStake <= 0) return Number.MAX_SAFE_INTEGER;
  return Math.floor(baseStake) * 13;
}
