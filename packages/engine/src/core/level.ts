export interface LevelProgress {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
}

/**
 * XP required to advance from `level` to `level + 1`:
 * Lv 1 -> 2: 100 XP, Lv 2 -> 3: 150 XP, Lv 3 -> 4: 200 XP, ...
 */
export function getXpRequiredForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 100 + (safeLevel - 1) * 50;
}

/**
 * Computes current level and progress bar metrics from cumulative total XP.
 */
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

/**
 * Total cumulative XP at the start of a given level.
 */
export function getTotalXpForLevel(targetLevel: number): number {
  const safe = Math.max(1, Math.floor(targetLevel));
  let total = 0;
  for (let lv = 1; lv < safe; lv++) {
    total += getXpRequiredForLevel(lv);
  }
  return total;
}

/**
 * XP awarded after completing a Capsa Banting round.
 */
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

/**
 * XP awarded after completing a Texas Hold'em hand.
 */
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

/**
 * Minimum chips required to enter or be invited to a table at a given base stake.
 * Covers a standard 13-card hand at 1x stake (e.g., 1K stake -> 13K min chips).
 */
export function getMinChipsForStake(baseStake: number): number {
  return Math.max(0, Math.floor(baseStake) * 13);
}
