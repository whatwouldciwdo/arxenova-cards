import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Client, Pool } from 'pg';
import {
  LeaderboardEntry,
  PlayerReport,
  ReportReason,
  UserProfile,
  UserRole,
  WalletTransaction,
} from '@arxenova/engine';

export interface StoredUser extends UserProfile {
  passwordHash?: string;
  googleId?: string;
  createdAt: string;
  lastLoginAt: string;
}

interface JsonDbSchema {
  users: Record<string, StoredUser>;
  emailIndex: Record<string, string>; // lowercased email -> userId
  transactions: WalletTransaction[];
  reports: PlayerReport[];
  blocks: Record<string, string[]>; // blockerId -> blockedId[]
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const INITIAL_CHIPS = 100_000;
export const DAILY_BONUS_CHIPS = 50_000;
export const REFILL_THRESHOLD = 5_000;
export const REFILL_AMOUNT = 50_000;
export const REFILL_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

const DEFAULT_STATS: UserProfile['stats'] = {
  capsa: {
    multiplayerPlayed: 0,
    multiplayerWon: 0,
    botPlayed: 0,
    botWon: 0,
    biggestWin: 0,
  },
};

function normalizeUser(raw: Partial<StoredUser> & { id: string }): StoredUser {
  const now = new Date().toISOString();
  const displayName = raw.displayName || 'Pemain';
  return {
    id: raw.id,
    type: raw.type === 'registered' ? 'registered' : 'guest',
    role: raw.role === 'admin' ? 'admin' : 'user',
    displayName,
    avatar: raw.avatar || displayName.slice(0, 2).toUpperCase(),
    email: raw.email,
    passwordHash: raw.passwordHash,
    googleId: raw.googleId,
    chips: Math.max(0, Math.floor(Number(raw.chips ?? INITIAL_CHIPS))),
    level: Math.max(1, Math.floor(Number(raw.level ?? 1))),
    blockedUserIds: Array.isArray(raw.blockedUserIds) ? [...raw.blockedUserIds] : [],
    stats: {
      capsa: {
        multiplayerPlayed: Number(raw.stats?.capsa?.multiplayerPlayed ?? 0),
        multiplayerWon: Number(raw.stats?.capsa?.multiplayerWon ?? 0),
        botPlayed: Number(raw.stats?.capsa?.botPlayed ?? 0),
        botWon: Number(raw.stats?.capsa?.botWon ?? 0),
        biggestWin: Number(raw.stats?.capsa?.biggestWin ?? 0),
      },
    },
    lastDailyBonusAt: raw.lastDailyBonusAt,
    lastRefillAt: raw.lastRefillAt,
    createdAt: raw.createdAt || now,
    lastLoginAt: raw.lastLoginAt || now,
  };
}

interface ResolvedPgConfig {
  targetUrl: string;
  maintenanceUrl: string;
  dbName: string;
  ssl?: { rejectUnauthorized: false };
}

function resolvePostgresConfig(rawUrl: string): ResolvedPgConfig {
  const parsed = new URL(rawUrl);
  const pathDb = parsed.pathname.replace(/^\/+/, '').trim();
  const dbName = pathDb || (process.env.POSTGRES_DB || 'arxenova_cards').trim();

  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(dbName)) {
    throw new Error(`[DB] Nama database PostgreSQL tidak valid: "${dbName}"`);
  }

  parsed.pathname = `/${dbName}`;
  const targetUrl = parsed.toString();

  const maint = new URL(targetUrl);
  maint.pathname = '/postgres';
  const maintenanceUrl = maint.toString();

  const ssl: { rejectUnauthorized: false } | undefined =
    process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
  return { targetUrl, maintenanceUrl, dbName, ssl };
}

export class Database {
  private pool: Pool | null = null;
  private pgConfig: ResolvedPgConfig | null = null;
  private mode: 'postgres' | 'json' = 'json';
  private data: JsonDbSchema = {
    users: {},
    emailIndex: {},
    transactions: [],
    reports: [],
    blocks: {},
  };

  constructor() {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (databaseUrl) {
      this.mode = 'postgres';
      this.pgConfig = resolvePostgresConfig(databaseUrl);
      this.pool = new Pool({
        connectionString: this.pgConfig.targetUrl,
        ssl: this.pgConfig.ssl,
        max: 15,
      });
    } else {
      this.mode = 'json';
      this.loadJson();
    }
  }

  getEngineMode(): 'postgres' | 'json' {
    return this.mode;
  }

  getDatabaseName(): string | null {
    return this.pgConfig?.dbName ?? null;
  }

  private async ensureDatabaseExists(): Promise<void> {
    if (!this.pool || !this.pgConfig) return;

    try {
      await this.pool.query('SELECT 1');
      return;
    } catch (err) {
      const pgErr = err as { code?: string };
      // 3D000 = invalid_catalog_name (database does not exist yet)
      if (pgErr?.code !== '3D000') {
        throw err;
      }
    }

    const { maintenanceUrl, dbName, ssl } = this.pgConfig;
    console.log(`[DB] Database "${dbName}" belum ada. Membuat database baru otomatis...`);

    const adminClient = new Client({ connectionString: maintenanceUrl, ssl });
    await adminClient.connect();
    try {
      const check = await adminClient.query(
        'SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1',
        [dbName],
      );
      if (check.rowCount === 0) {
        await adminClient.query(`CREATE DATABASE "${dbName}"`);
        console.log(`[DB] Database baru "${dbName}" berhasil dibuat!`);
      }
    } finally {
      await adminClient.end();
    }
  }

  async init(): Promise<void> {
    if (!this.pool) {
      console.log(`[DB] Running in local JSON fallback mode (${DB_FILE}). Set DATABASE_URL to use PostgreSQL.`);
      return;
    }

    await this.ensureDatabaseExists();

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'guest',
        role TEXT NOT NULL DEFAULT 'user',
        display_name TEXT NOT NULL,
        avatar TEXT NOT NULL DEFAULT 'AR',
        email TEXT UNIQUE,
        password_hash TEXT,
        google_id TEXT,
        chips BIGINT NOT NULL DEFAULT ${INITIAL_CHIPS},
        level INT NOT NULL DEFAULT 1,
        stats JSONB NOT NULL,
        last_daily_bonus_at TIMESTAMPTZ,
        last_refill_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        delta BIGINT NOT NULL,
        balance_after BIGINT NOT NULL,
        reason TEXT NOT NULL,
        note TEXT,
        ref_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON wallet_transactions (user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL,
        reporter_name TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_name TEXT NOT NULL,
        room_id TEXT,
        reason TEXT NOT NULL,
        details TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_reports_created ON reports (created_at DESC);

      CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (blocker_id, blocked_id)
      );
    `);

    console.log(`[DB] PostgreSQL connected (${this.pgConfig?.dbName}) and schema ensured.`);
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }

  private loadJson(): void {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<JsonDbSchema>;
        if (parsed && typeof parsed === 'object') {
          const users: Record<string, StoredUser> = {};
          const emailIndex: Record<string, string> = {};
          const blocks: Record<string, string[]> = parsed.blocks ?? {};
          for (const [id, u] of Object.entries(parsed.users ?? {})) {
            const normalized = normalizeUser({
              ...u,
              id,
              blockedUserIds: blocks[id] ?? u.blockedUserIds ?? [],
            });
            users[id] = normalized;
            if (normalized.email) {
              emailIndex[normalized.email.trim().toLowerCase()] = id;
            }
          }
          this.data = {
            users,
            emailIndex,
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            reports: Array.isArray(parsed.reports) ? parsed.reports : [],
            blocks,
          };
        }
      }
    } catch (err) {
      console.warn('[DB] Failed to load existing db.json, starting fresh:', err);
    }
  }

  private saveJson(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DB_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.error('[DB] Failed to persist db.json:', err);
    }
  }

  private mapPgUserRow(row: Record<string, unknown>, blockedUserIds: string[] = []): StoredUser {
    const rawStats = (row.stats as UserProfile['stats'] | null) ?? DEFAULT_STATS;
    return normalizeUser({
      id: String(row.id),
      type: row.type === 'registered' ? 'registered' : 'guest',
      role: (row.role === 'admin' ? 'admin' : 'user') as UserRole,
      displayName: String(row.display_name),
      avatar: String(row.avatar),
      email: row.email ? String(row.email) : undefined,
      passwordHash: row.password_hash ? String(row.password_hash) : undefined,
      googleId: row.google_id ? String(row.google_id) : undefined,
      chips: Number(row.chips ?? 0),
      level: Number(row.level ?? 1),
      blockedUserIds,
      stats: rawStats,
      lastDailyBonusAt: row.last_daily_bonus_at ? new Date(String(row.last_daily_bonus_at)).toISOString() : undefined,
      lastRefillAt: row.last_refill_at ? new Date(String(row.last_refill_at)).toISOString() : undefined,
      createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
      lastLoginAt: row.last_login_at ? new Date(String(row.last_login_at)).toISOString() : new Date().toISOString(),
    });
  }

  async getBlockedIds(userId: string): Promise<string[]> {
    if (!this.pool) {
      return [...(this.data.blocks[userId] ?? this.data.users[userId]?.blockedUserIds ?? [])];
    }
    const res = await this.pool.query(
      'SELECT blocked_id FROM user_blocks WHERE blocker_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    return res.rows.map((r) => String(r.blocked_id));
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    if (!this.pool) {
      const u = this.data.users[id];
      if (!u) return null;
      return { ...u, blockedUserIds: await this.getBlockedIds(id) };
    }
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    if (res.rowCount === 0) return null;
    const blocked = await this.getBlockedIds(id);
    return this.mapPgUserRow(res.rows[0] as Record<string, unknown>, blocked);
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const clean = email.trim().toLowerCase();
    if (!this.pool) {
      const id = this.data.emailIndex[clean];
      return id ? this.getUserById(id) : null;
    }
    const res = await this.pool.query('SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1', [clean]);
    if (res.rowCount === 0) return null;
    const row = res.rows[0] as Record<string, unknown>;
    const blocked = await this.getBlockedIds(String(row.id));
    return this.mapPgUserRow(row, blocked);
  }

  async saveUser(user: StoredUser): Promise<StoredUser> {
    const normalized = normalizeUser(user);
    if (!this.pool) {
      this.data.users[normalized.id] = normalized;
      if (normalized.email) {
        this.data.emailIndex[normalized.email.trim().toLowerCase()] = normalized.id;
      }
      this.data.blocks[normalized.id] = [...normalized.blockedUserIds];
      this.saveJson();
      return normalized;
    }

    await this.pool.query(
      `INSERT INTO users (
        id, type, role, display_name, avatar, email, password_hash, google_id,
        chips, level, stats, last_daily_bonus_at, last_refill_at, created_at, last_login_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11::jsonb, $12, $13, $14, $15
      )
      ON CONFLICT (id) DO UPDATE SET
        type = EXCLUDED.type,
        role = EXCLUDED.role,
        display_name = EXCLUDED.display_name,
        avatar = EXCLUDED.avatar,
        email = EXCLUDED.email,
        password_hash = EXCLUDED.password_hash,
        google_id = EXCLUDED.google_id,
        chips = EXCLUDED.chips,
        level = EXCLUDED.level,
        stats = EXCLUDED.stats,
        last_daily_bonus_at = EXCLUDED.last_daily_bonus_at,
        last_refill_at = EXCLUDED.last_refill_at,
        last_login_at = EXCLUDED.last_login_at`,
      [
        normalized.id,
        normalized.type,
        normalized.role,
        normalized.displayName,
        normalized.avatar,
        normalized.email ?? null,
        normalized.passwordHash ?? null,
        normalized.googleId ?? null,
        normalized.chips,
        normalized.level,
        JSON.stringify(normalized.stats),
        normalized.lastDailyBonusAt ?? null,
        normalized.lastRefillAt ?? null,
        normalized.createdAt,
        normalized.lastLoginAt,
      ],
    );
    return normalized;
  }

  async logTransaction(tx: Omit<WalletTransaction, 'id' | 'createdAt'>): Promise<WalletTransaction> {
    const full: WalletTransaction = {
      id: `tx_${crypto.randomUUID()}`,
      ...tx,
      createdAt: new Date().toISOString(),
    };

    if (!this.pool) {
      this.data.transactions.unshift(full);
      if (this.data.transactions.length > 2000) {
        this.data.transactions = this.data.transactions.slice(0, 2000);
      }
      this.saveJson();
      return full;
    }

    await this.pool.query(
      `INSERT INTO wallet_transactions (id, user_id, delta, balance_after, reason, note, ref_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        full.id,
        full.userId,
        full.delta,
        full.balanceAfter,
        full.reason,
        full.note ?? null,
        full.refId ?? null,
        full.createdAt,
      ],
    );
    return full;
  }

  async getUserTransactions(userId: string, limit = 20): Promise<WalletTransaction[]> {
    const safeLimit = Math.min(50, Math.max(1, limit));
    if (!this.pool) {
      return this.data.transactions.filter((t) => t.userId === userId).slice(0, safeLimit);
    }
    const res = await this.pool.query(
      `SELECT * FROM wallet_transactions
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, safeLimit],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      delta: Number(r.delta),
      balanceAfter: Number(r.balance_after),
      reason: String(r.reason) as WalletTransaction['reason'],
      note: r.note ? String(r.note) : undefined,
      refId: r.ref_id ? String(r.ref_id) : undefined,
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async updateProfile(
    userId: string,
    input: { displayName?: string; avatar?: string },
  ): Promise<{ ok: true; user: StoredUser } | { ok: false; error: string }> {
    const user = await this.getUserById(userId);
    if (!user) return { ok: false, error: 'Pengguna tidak ditemukan.' };

    if (typeof input.displayName === 'string') {
      const cleanName = input.displayName.trim();
      if (cleanName.length < 2 || cleanName.length > 24) {
        return { ok: false, error: 'Nama tampilan harus 2 sampai 24 karakter.' };
      }
      user.displayName = cleanName;
    }

    if (typeof input.avatar === 'string') {
      const cleanAvatar = input.avatar.trim();
      if (cleanAvatar.length < 1 || cleanAvatar.length > 8) {
        return { ok: false, error: 'Avatar tidak valid.' };
      }
      user.avatar = cleanAvatar;
    }

    const saved = await this.saveUser(user);
    return { ok: true, user: saved };
  }

  async recordCapsaRound(
    userId: string,
    opts: { isMultiplayer: boolean; won: boolean; chipDelta: number; newChips: number },
  ): Promise<StoredUser | null> {
    const user = await this.getUserById(userId);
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

    const totalPlayed = user.stats.capsa.multiplayerPlayed + user.stats.capsa.botPlayed;
    user.level = Math.max(1, Math.floor(totalPlayed / 5) + 1);

    const saved = await this.saveUser(user);
    if (opts.chipDelta !== 0) {
      await this.logTransaction({
        userId: saved.id,
        delta: Math.floor(opts.chipDelta),
        balanceAfter: saved.chips,
        reason: opts.chipDelta > 0 ? 'round_win' : 'round_loss',
        note: opts.isMultiplayer ? 'Capsa Banting Multiplayer' : 'Capsa Banting vs Bot',
      });
    }
    return saved;
  }

  async claimDailyBonus(
    userId: string,
  ): Promise<{ ok: true; user: StoredUser; added: number } | { ok: false; error: string }> {
    const user = await this.getUserById(userId);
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
    const saved = await this.saveUser(user);
    await this.logTransaction({
      userId: saved.id,
      delta: DAILY_BONUS_CHIPS,
      balanceAfter: saved.chips,
      reason: 'daily_bonus',
      note: 'Bonus Harian Gratis',
    });
    return { ok: true, user: saved, added: DAILY_BONUS_CHIPS };
  }

  async claimBankruptcyRefill(
    userId: string,
  ): Promise<{ ok: true; user: StoredUser; added: number } | { ok: false; error: string }> {
    const user = await this.getUserById(userId);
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
    const saved = await this.saveUser(user);
    await this.logTransaction({
      userId: saved.id,
      delta: REFILL_AMOUNT,
      balanceAfter: saved.chips,
      reason: 'refill',
      note: 'Isi Ulang Gratis',
    });
    return { ok: true, user: saved, added: REFILL_AMOUNT };
  }

  async injectChips(
    targetUserId: string,
    amount: number,
    adminId: string,
    note?: string,
  ): Promise<
    | { ok: true; user: StoredUser; delta: number; transaction: WalletTransaction }
    | { ok: false; error: string }
  > {
    const cleanAmount = Math.trunc(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount === 0) {
      return { ok: false, error: 'Jumlah chip harus angka valid dan tidak boleh 0.' };
    }
    if (Math.abs(cleanAmount) > 1_000_000_000) {
      return { ok: false, error: 'Maksimal suntik/tarik chip adalah 1.000.000.000 per transaksi.' };
    }

    const user = await this.getUserById(targetUserId);
    if (!user) return { ok: false, error: 'Pengguna target tidak ditemukan.' };

    const previousChips = user.chips;
    const nextChips = Math.max(0, previousChips + cleanAmount);
    const actualDelta = nextChips - previousChips;
    user.chips = nextChips;
    const saved = await this.saveUser(user);

    const tx = await this.logTransaction({
      userId: saved.id,
      delta: actualDelta,
      balanceAfter: saved.chips,
      reason: 'admin_inject',
      note:
        note?.trim().slice(0, 120) ||
        (actualDelta >= 0 ? 'Suntik chip dari Admin' : 'Penyesuaian chip dari Admin'),
      refId: adminId,
    });

    return { ok: true, user: saved, delta: actualDelta, transaction: tx };
  }

  async listUsers(query?: string, limit = 50): Promise<UserProfile[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const q = (query ?? '').trim().toLowerCase();

    if (!this.pool) {
      const all = Object.values(this.data.users)
        .filter((u) => {
          if (!q) return true;
          return (
            u.displayName.toLowerCase().includes(q) ||
            (u.email?.toLowerCase().includes(q) ?? false) ||
            u.id.toLowerCase().includes(q)
          );
        })
        .sort((a, b) => new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime())
        .slice(0, safeLimit);
      return all.map((u) => this.toPublicProfile(u));
    }

    if (q) {
      const pattern = `%${q}%`;
      const res = await this.pool.query(
        `SELECT * FROM users
         WHERE LOWER(display_name) LIKE $1 OR LOWER(COALESCE(email, '')) LIKE $1 OR LOWER(id) LIKE $1
         ORDER BY last_login_at DESC
         LIMIT $2`,
        [pattern, safeLimit],
      );
      return res.rows.map((r) => this.toPublicProfile(this.mapPgUserRow(r as Record<string, unknown>)));
    }

    const res = await this.pool.query(
      `SELECT * FROM users ORDER BY last_login_at DESC LIMIT $1`,
      [safeLimit],
    );
    return res.rows.map((r) => this.toPublicProfile(this.mapPgUserRow(r as Record<string, unknown>)));
  }

  async blockUser(blockerId: string, targetId: string): Promise<string[]> {
    if (blockerId === targetId) return this.getBlockedIds(blockerId);
    if (!this.pool) {
      const current = new Set(this.data.blocks[blockerId] ?? this.data.users[blockerId]?.blockedUserIds ?? []);
      current.add(targetId);
      const next = [...current];
      this.data.blocks[blockerId] = next;
      if (this.data.users[blockerId]) {
        this.data.users[blockerId]!.blockedUserIds = next;
      }
      this.saveJson();
      return next;
    }

    await this.pool.query(
      `INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)
       ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
      [blockerId, targetId],
    );
    return this.getBlockedIds(blockerId);
  }

  async unblockUser(blockerId: string, targetId: string): Promise<string[]> {
    if (!this.pool) {
      const next = (this.data.blocks[blockerId] ?? this.data.users[blockerId]?.blockedUserIds ?? []).filter(
        (id) => id !== targetId,
      );
      this.data.blocks[blockerId] = next;
      if (this.data.users[blockerId]) {
        this.data.users[blockerId]!.blockedUserIds = next;
      }
      this.saveJson();
      return next;
    }

    await this.pool.query(
      `DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`,
      [blockerId, targetId],
    );
    return this.getBlockedIds(blockerId);
  }

  async createReport(input: {
    reporterId: string;
    reporterName: string;
    targetId: string;
    targetName: string;
    roomId?: string;
    reason: ReportReason;
    details?: string;
  }): Promise<PlayerReport> {
    const report: PlayerReport = {
      id: `rep_${crypto.randomUUID()}`,
      reporterId: input.reporterId,
      reporterName: input.reporterName,
      targetId: input.targetId,
      targetName: input.targetName,
      roomId: input.roomId,
      reason: input.reason,
      details: input.details?.trim().slice(0, 300) || undefined,
      status: 'open',
      createdAt: new Date().toISOString(),
    };

    if (!this.pool) {
      this.data.reports.unshift(report);
      if (this.data.reports.length > 500) {
        this.data.reports = this.data.reports.slice(0, 500);
      }
      this.saveJson();
      return report;
    }

    await this.pool.query(
      `INSERT INTO reports (id, reporter_id, reporter_name, target_id, target_name, room_id, reason, details, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        report.id,
        report.reporterId,
        report.reporterName,
        report.targetId,
        report.targetName,
        report.roomId ?? null,
        report.reason,
        report.details ?? null,
        report.status,
        report.createdAt,
      ],
    );
    return report;
  }

  async listReports(limit = 50): Promise<PlayerReport[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));
    if (!this.pool) {
      return this.data.reports.slice(0, safeLimit);
    }
    const res = await this.pool.query(
      `SELECT * FROM reports ORDER BY created_at DESC LIMIT $1`,
      [safeLimit],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterName: String(r.reporter_name),
      targetId: String(r.target_id),
      targetName: String(r.target_name),
      roomId: r.room_id ? String(r.room_id) : undefined,
      reason: String(r.reason) as ReportReason,
      details: r.details ? String(r.details) : undefined,
      status: String(r.status) as PlayerReport['status'],
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  async updateReportStatus(
    reportId: string,
    status: PlayerReport['status'],
  ): Promise<PlayerReport | null> {
    if (!this.pool) {
      const target = this.data.reports.find((r) => r.id === reportId);
      if (!target) return null;
      target.status = status;
      this.saveJson();
      return target;
    }

    const res = await this.pool.query(
      `UPDATE reports SET status = $2 WHERE id = $1 RETURNING *`,
      [reportId, status],
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0] as Record<string, unknown>;
    return {
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterName: String(r.reporter_name),
      targetId: String(r.target_id),
      targetName: String(r.target_name),
      roomId: r.room_id ? String(r.room_id) : undefined,
      reason: String(r.reason) as ReportReason,
      details: r.details ? String(r.details) : undefined,
      status: String(r.status) as PlayerReport['status'],
      createdAt: new Date(String(r.created_at)).toISOString(),
    };
  }

  /**
   * Leaderboard strictly includes multiplayer games only (excludes vs Bot).
   */
  async getMultiplayerLeaderboard(limit = 20): Promise<LeaderboardEntry[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));

    if (!this.pool) {
      const eligible = Object.values(this.data.users).filter(
        (u) => u.stats.capsa.multiplayerPlayed > 0,
      );

      eligible.sort((a, b) => {
        if (b.stats.capsa.multiplayerWon !== a.stats.capsa.multiplayerWon) {
          return b.stats.capsa.multiplayerWon - a.stats.capsa.multiplayerWon;
        }
        return b.chips - a.chips;
      });

      return eligible.slice(0, safeLimit).map((u, idx) => ({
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

    const res = await this.pool.query(
      `SELECT id, display_name, avatar, chips,
              COALESCE((stats->'capsa'->>'multiplayerWon')::int, 0) AS mp_won,
              COALESCE((stats->'capsa'->>'multiplayerPlayed')::int, 0) AS mp_played
       FROM users
       WHERE COALESCE((stats->'capsa'->>'multiplayerPlayed')::int, 0) > 0
       ORDER BY mp_won DESC, chips DESC
       LIMIT $1`,
      [safeLimit],
    );

    return res.rows.map((r, idx) => {
      const wins = Number(r.mp_won ?? 0);
      const played = Number(r.mp_played ?? 0);
      return {
        rank: idx + 1,
        userId: String(r.id),
        displayName: String(r.display_name),
        avatar: String(r.avatar),
        wins,
        played,
        winRate: Math.round((wins / Math.max(1, played)) * 100),
        chips: Number(r.chips ?? 0),
      };
    });
  }

  toPublicProfile(user: StoredUser): UserProfile {
    return {
      id: user.id,
      type: user.type,
      role: user.role ?? 'user',
      displayName: user.displayName,
      avatar: user.avatar,
      email: user.email,
      chips: user.chips,
      level: user.level,
      blockedUserIds: user.blockedUserIds ?? [],
      stats: user.stats,
      lastDailyBonusAt: user.lastDailyBonusAt,
      lastRefillAt: user.lastRefillAt,
    };
  }
}
