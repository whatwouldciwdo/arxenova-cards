import fs from 'node:fs';
import path from 'node:path';
import { LeaderboardEntry, UserProfile } from '@arxenova/engine';

export interface StoredUser extends UserProfile {
  passwordHash?: string;
  googleId?: string;
  createdAt: string;
  lastLoginAt: string;
}

interface DbSchema {
  users: Record<string, StoredUser>;
  emailIndex: Record<string, string>; // lowercased email -> userId
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const INITIAL_CHIPS = 100_000;
export const DAILY_BONUS_CHIPS = 50_000;
export const REFILL_THRESHOLD = 5_000;
export const REFILL_AMOUNT = 50_000;
export const REFILL_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

export class Database {
  private data: DbSchema = { users: {}, emailIndex: {} };

  constructor() {
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as DbSchema;
        if (parsed && typeof parsed === 'object' && parsed.users) {
          this.data = parsed;
        }
      }
    } catch (err) {
      console.warn('[DB] Failed to load existing db.json, starting fresh:', err);
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.error('[DB] Failed to persist db.json:', err);
    }
  }

  getUserById(id: string): StoredUser | null {
    return this.data.users[id] ?? null;
  }

  getUserByEmail(email: string): StoredUser | null {
    const id = this.data.emailIndex[email.trim().toLowerCase()];
    return id ? this.getUserById(id) : null;
  }

  saveUser(user: StoredUser): StoredUser {
    this.data.users[user.id] = user;
    if (user.email) {
      this.data.emailIndex[user.email.trim().toLowerCase()] = user.id;
    }
    this.save();
    return user;
  }

  updateChips(userId: string, newChips: number): StoredUser | null {
    const user = this.data.users[userId];
    if (!user) return null;
    user.chips = Math.max(0, Math.floor(newChips));
    this.save();
    return user;
  }

  recordCapsaRound(
    userId: string,
    opts: { isMultiplayer: boolean; won: boolean; chipDelta: number; newChips: number },
  ): StoredUser | null {
    const user = this.data.users[userId];
    if (!user) return null;

    user.chips = Math.max(0, Math.floor(opts.newChips));
    if (opts.isMultiplayer) {
      user.stats.capsa.multiplayerPlayed += 1;
      if (opts.won) user.stats.capsa.multiplayerWon += 1;
    } else {
      user.stats.capsa.botPlayed += 1;
      if (opts.won) user.stats.capsa.botWon += 1;
    }
    if (opts.chipDelta > user.stats.capsa.biggestWin) {
      user.stats.capsa.biggestWin = opts.chipDelta;
    }

    const totalPlayed =
      user.stats.capsa.multiplayerPlayed + user.stats.capsa.botPlayed;
    user.level = Math.max(1, Math.floor(totalPlayed / 5) + 1);

    this.save();
    return user;
  }

  claimDailyBonus(userId: string): { ok: true; user: StoredUser; added: number } | { ok: false; error: string } {
    const user = this.data.users[userId];
    if (!user) return { ok: false, error: 'Pengguna tidak ditemukan.' };

    const now = Date.now();
    if (user.lastDailyBonusAt) {
      const elapsed = now - new Date(user.lastDailyBonusAt).getTime();
      if (elapsed < 24 * 60 * 60 * 1000) {
        const hoursLeft = Math.ceil((24 * 60 * 60 * 1000 - elapsed) / (60 * 60 * 1000));
        return { ok: false, error: `Bonus harian sudah diklaim. Coba lagi dalam ${hoursLeft} jam.` };
      }
    }

    user.chips += DAILY_BONUS_CHIPS;
    user.lastDailyBonusAt = new Date(now).toISOString();
    this.save();
    return { ok: true, user, added: DAILY_BONUS_CHIPS };
  }

  claimBankruptcyRefill(userId: string): { ok: true; user: StoredUser; added: number } | { ok: false; error: string } {
    const user = this.data.users[userId];
    if (!user) return { ok: false, error: 'Pengguna tidak ditemukan.' };

    if (user.chips >= REFILL_THRESHOLD) {
      return {
        ok: false,
        error: `Isi ulang gratis hanya tersedia jika chip di bawah ${REFILL_THRESHOLD.toLocaleString()}.`,
      };
    }

    const now = Date.now();
    if (user.lastRefillAt) {
      const elapsed = now - new Date(user.lastRefillAt).getTime();
      if (elapsed < REFILL_COOLDOWN_MS) {
        const minsLeft = Math.ceil((REFILL_COOLDOWN_MS - elapsed) / 60_000);
        return { ok: false, error: `Tunggu ${minsLeft} menit lagi untuk isi ulang gratis.` };
      }
    }

    user.chips += REFILL_AMOUNT;
    user.lastRefillAt = new Date(now).toISOString();
    this.save();
    return { ok: true, user, added: REFILL_AMOUNT };
  }

  /**
   * Leaderboard strictly includes multiplayer games only (excludes vs Bot).
   */
  getMultiplayerLeaderboard(limit = 20): LeaderboardEntry[] {
    const eligible = Object.values(this.data.users).filter(
      (u) => u.stats.capsa.multiplayerPlayed > 0,
    );

    eligible.sort((a, b) => {
      if (b.stats.capsa.multiplayerWon !== a.stats.capsa.multiplayerWon) {
        return b.stats.capsa.multiplayerWon - a.stats.capsa.multiplayerWon;
      }
      return b.chips - a.chips;
    });

    return eligible.slice(0, limit).map((u, idx) => ({
      rank: idx + 1,
      userId: u.id,
      displayName: u.displayName,
      avatar: u.avatar,
      wins: u.stats.capsa.multiplayerWon,
      played: u.stats.capsa.multiplayerPlayed,
      winRate: Math.round(
        (u.stats.capsa.multiplayerWon / Math.max(1, u.stats.capsa.multiplayerPlayed)) * 100,
      ),
      chips: u.chips,
    }));
  }

  toPublicProfile(user: StoredUser): UserProfile {
    return {
      id: user.id,
      type: user.type,
      displayName: user.displayName,
      avatar: user.avatar,
      email: user.email,
      chips: user.chips,
      level: user.level,
      stats: user.stats,
      lastDailyBonusAt: user.lastDailyBonusAt,
      lastRefillAt: user.lastRefillAt,
    };
  }
}
