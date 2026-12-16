// coded by : arxenovasocial.com
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Client, Pool } from 'pg';
import {
  calculateCapsaRoundXp,
  calculateHoldemHandXp,
  FriendEntry,
  FriendshipStatus,
  getLevelProgress,
  getTotalXpForLevel,
  LeaderboardEntry,
  LeaderboardPeriod,
  PlayerReport,
  PlayerRoomPresence,
  PublicPlayerProfile,
  ReportReason,
  UserProfile,
  UserRole,
  WalletTransaction,
} from '@arxenova/engine';

export interface StoredUser extends UserProfile {
  passwordHash?: string;
  googleId?: string;
  lastBankruptcyClaimAt?: string;
  createdAt: string;
  lastLoginAt: string;
}

interface StoredFriendship {
  requesterId: string;
  addresseeId: string;
  status: 'pending' | 'accepted';
  createdAt: string;
  updatedAt: string;
}

interface StoredMatchRecord {
  id: string;
  userId: string;
  gameType: 'capsa' | 'holdem';
  isMultiplayer: boolean;
  won: boolean;
  chipDelta: number;
  playedAt: string;
}

interface JsonDbSchema {
  users: Record<string, StoredUser>;
  emailIndex: Record<string, string>;
  usernameIndex: Record<string, string>;
  transactions: WalletTransaction[];
  matchRecords: StoredMatchRecord[];
  reports: PlayerReport[];
  blocks: Record<string, string[]>;
  friendships: StoredFriendship[];
}

export function sanitizeUsernameInput(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsername(clean: string): boolean {
  return /^[a-z0-9_]{3,20}$/.test(clean);
}

function deriveUsernameBase(seed: string): string {
  const cleaned = seed
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  const base = cleaned.length >= 3 ? cleaned : `player_${cleaned || 'arx'}`;
  return base.slice(0, 15).replace(/_+$/, '') || 'player';
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const INITIAL_CHIPS = 100_000;
export const MAX_CHIPS_CAP = 999_999_999_999;
export const BANKRUPTCY_CLAIM_AMOUNT = 100_000;
export const BANKRUPTCY_RELIEF_COOLDOWN_MS = 12 * 60 * 60 * 1000;
export const DAILY_BONUS_CHIPS = 50_000;
export const DAILY_BONUS_XP = 15;
export const REFILL_THRESHOLD = 5_000;
export const REFILL_AMOUNT = 50_000;
export const REFILL_COOLDOWN_MS = 60 * 60 * 1000;
export const MAX_BLOCKS_PER_USER = 200;

function clampChips(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_CHIPS_CAP, Math.max(0, Math.floor(value)));
}

function escapeLikePattern(q: string): string {
  return q.replace(/[\\%_]/g, '\\$&');
}

const DEFAULT_STATS: UserProfile['stats'] = {
  capsa: {
    multiplayerPlayed: 0,
    multiplayerWon: 0,
    botPlayed: 0,
    botWon: 0,
    biggestWin: 0,
  },
  holdem: {
    multiplayerPlayed: 0,
    multiplayerWon: 0,
    botPlayed: 0,
    botWon: 0,
    biggestWin: 0,
  },
};

function normalizeUser(raw: Partial<StoredUser> & { id: string }): StoredUser {
  const now = new Date().toISOString();
  const displayName = raw.displayName || 'Player';
  const username = raw.username ? sanitizeUsernameInput(raw.username) : '';
  const stats: UserProfile['stats'] = {
    capsa: {
      multiplayerPlayed: Number(raw.stats?.capsa?.multiplayerPlayed ?? 0),
      multiplayerWon: Number(raw.stats?.capsa?.multiplayerWon ?? 0),
      botPlayed: Number(raw.stats?.capsa?.botPlayed ?? 0),
      botWon: Number(raw.stats?.capsa?.botWon ?? 0),
      biggestWin: Number(raw.stats?.capsa?.biggestWin ?? 0),
    },
    holdem: {
      multiplayerPlayed: Number(raw.stats?.holdem?.multiplayerPlayed ?? 0),
      multiplayerWon: Number(raw.stats?.holdem?.multiplayerWon ?? 0),
      botPlayed: Number(raw.stats?.holdem?.botPlayed ?? 0),
      botWon: Number(raw.stats?.holdem?.botWon ?? 0),
      biggestWin: Number(raw.stats?.holdem?.biggestWin ?? 0),
    },
  };
  let xp = Number.isFinite(Number(raw.xp)) ? Math.max(0, Math.floor(Number(raw.xp))) : 0;
  const rawLevel = Math.max(1, Math.floor(Number(raw.level ?? 1)));
  if (xp === 0 && rawLevel > 1) {
    xp = getTotalXpForLevel(rawLevel);
  }
  const computedLevel = Math.max(rawLevel, getLevelProgress(xp).level);
  return {
    id: raw.id,
    type: raw.type === 'registered' ? 'registered' : 'guest',
    role: raw.role === 'admin' ? 'admin' : 'user',
    username,
    displayName,
    avatar: raw.avatar || displayName.slice(0, 2).toUpperCase(),
    email: raw.email,
    passwordHash: raw.passwordHash,
    googleId: raw.googleId,
    chips: clampChips(Number(raw.chips ?? INITIAL_CHIPS)),
    level: computedLevel,
    xp,
    blockedUserIds: Array.isArray(raw.blockedUserIds) ? [...raw.blockedUserIds] : [],
    stats,
    lastDailyBonusAt: raw.lastDailyBonusAt,
    lastRefillAt: raw.lastRefillAt,
    lastBankruptcyClaimAt: raw.lastBankruptcyClaimAt,
    bankruptcyClaimAmount: clampChips(Number(raw.bankruptcyClaimAmount ?? 0)),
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
  private userLocks = new Map<string, Promise<unknown>>();
  private data: JsonDbSchema = {
    users: Object.create(null) as Record<string, StoredUser>,
    emailIndex: Object.create(null) as Record<string, string>,
    usernameIndex: Object.create(null) as Record<string, string>,
    transactions: [],
    matchRecords: [],
    reports: [],
    blocks: Object.create(null) as Record<string, string[]>,
    friendships: [],
  };

  private async withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.userLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chain = prev.then(() => gate);
    this.userLocks.set(userId, chain);
    await prev;
    try {
      return await task();
    } finally {
      release();
      if (this.userLocks.get(userId) === chain) {
        this.userLocks.delete(userId);
      }
    }
  }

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
      await this.backfillMissingJsonUsernames();
      console.log(`[DB] Running in local JSON fallback mode (${DB_FILE}). Set DATABASE_URL to use PostgreSQL.`);
      return;
    }

    await this.ensureDatabaseExists();

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL DEFAULT 'guest',
        role TEXT NOT NULL DEFAULT 'user',
        username TEXT,
        display_name TEXT NOT NULL,
        avatar TEXT NOT NULL DEFAULT 'AR',
        email TEXT UNIQUE,
        password_hash TEXT,
        google_id TEXT,
        chips BIGINT NOT NULL DEFAULT ${INITIAL_CHIPS},
        level INT NOT NULL DEFAULT 1,
        xp INT NOT NULL DEFAULT 0,
        stats JSONB NOT NULL,
        last_daily_bonus_at TIMESTAMPTZ,
        last_refill_at TIMESTAMPTZ,
        last_bankruptcy_claim_at TIMESTAMPTZ,
        bankruptcy_claim_amount BIGINT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INT NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS bankruptcy_claim_amount BIGINT NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_bankruptcy_claim_at TIMESTAMPTZ;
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

      CREATE TABLE IF NOT EXISTS friendships (
        requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (requester_id, addressee_id),
        CHECK (requester_id <> addressee_id)
      );
      CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships (addressee_id, status);
      CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships (requester_id, status);

      CREATE TABLE IF NOT EXISTS match_records (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        game_type TEXT NOT NULL DEFAULT 'capsa',
        is_multiplayer BOOLEAN NOT NULL DEFAULT true,
        won BOOLEAN NOT NULL DEFAULT false,
        chip_delta BIGINT NOT NULL DEFAULT 0,
        played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_match_records_lb
        ON match_records (is_multiplayer, game_type, played_at DESC);
    `);

    await this.backfillMissingPgUsernames();
    await this.backfillMissingPgXp();
    await this.backfillPgMatchRecords();
    await this.pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
        ON users (LOWER(username))
        WHERE username IS NOT NULL;
    `);

    console.log(`[DB] PostgreSQL connected (${this.pgConfig?.dbName}) and schema ensured.`);
  }

  private async backfillMissingJsonUsernames(): Promise<void> {
    let changed = false;
    for (const user of Object.values(this.data.users)) {
      if (!user.username || !isValidUsername(user.username)) {
        const seed =
          user.role === 'admin'
            ? 'admin'
            : user.email
              ? user.email.split('@')[0] || user.displayName
              : user.displayName;
        const generated = await this.generateUniqueUsername(seed);
        user.username = generated;
        this.data.usernameIndex[generated] = user.id;
        changed = true;
      } else {
        this.data.usernameIndex[user.username] = user.id;
      }
    }
    if (changed) this.saveJson();
  }

  private async backfillMissingPgUsernames(): Promise<void> {
    if (!this.pool) return;
    const res = await this.pool.query(
      `SELECT id, role, email, display_name FROM users WHERE username IS NULL OR TRIM(username) = ''`,
    );
    for (const row of res.rows) {
      const id = String(row.id);
      const role = String(row.role ?? 'user');
      const email = row.email ? String(row.email) : '';
      const displayName = String(row.display_name ?? 'player');
      const seed = role === 'admin' ? 'admin' : email ? email.split('@')[0] || displayName : displayName;
      const username = await this.generateUniqueUsername(seed);
      await this.pool.query('UPDATE users SET username = $2 WHERE id = $1', [id, username]);
    }
  }

  private async backfillMissingPgXp(): Promise<void> {
    if (!this.pool) return;
    const res = await this.pool.query(
      `SELECT id, level, stats FROM users WHERE COALESCE(xp, 0) = 0`,
    );
    for (const row of res.rows) {
      const id = String(row.id);
      const existingLevel = Math.max(1, Number(row.level ?? 1));
      const rawStats = (row.stats as UserProfile['stats'] | null) ?? DEFAULT_STATS;
      const mpPlayed = Number(rawStats?.capsa?.multiplayerPlayed ?? 0);
      const mpWon = Number(rawStats?.capsa?.multiplayerWon ?? 0);
      const botPlayed = Number(rawStats?.capsa?.botPlayed ?? 0);
      const botWon = Number(rawStats?.capsa?.botWon ?? 0);
      const retroXp =
        mpWon * 90 +
        Math.max(0, mpPlayed - mpWon) * 40 +
        botWon * 45 +
        Math.max(0, botPlayed - botWon) * 20;
      const minXpForLevel = existingLevel > 1 ? getTotalXpForLevel(existingLevel) : 0;
      const finalXp = Math.max(retroXp, minXpForLevel);
      if (finalXp > 0) {
        const finalLevel = Math.max(existingLevel, getLevelProgress(finalXp).level);
        await this.pool.query('UPDATE users SET xp = $2, level = $3 WHERE id = $1', [
          id,
          finalXp,
          finalLevel,
        ]);
      }
    }
  }

  private async backfillPgMatchRecords(): Promise<void> {
    if (!this.pool) return;
    const countRes = await this.pool.query('SELECT COUNT(*)::int AS cnt FROM match_records');
    const existing = Number(countRes.rows[0]?.cnt ?? 0);
    if (existing > 0) return;

    await this.pool.query(`
      INSERT INTO match_records (id, user_id, game_type, is_multiplayer, won, chip_delta, played_at)
      SELECT
        'mr_' || wt.id,
        wt.user_id,
        'capsa',
        (COALESCE(wt.note, '') ILIKE '%Multiplayer%'),
        (wt.reason = 'round_win'),
        wt.delta,
        wt.created_at
      FROM wallet_transactions wt
      WHERE wt.reason IN ('round_win', 'round_loss')
      ON CONFLICT (id) DO NOTHING
    `);
  }

  async generateUniqueUsername(seed: string): Promise<string> {
    const base = deriveUsernameBase(seed);
    if (!(await this.getUserByUsername(base))) {
      return base;
    }
    for (let attempt = 0; attempt < 25; attempt++) {
      const suffix = crypto.randomInt(100, 9999);
      const candidate = `${base.slice(0, 15)}_${suffix}`;
      if (!(await this.getUserByUsername(candidate))) {
        return candidate;
      }
    }
    return `user_${crypto.randomBytes(4).toString('hex')}`;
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
          const users = Object.create(null) as Record<string, StoredUser>;
          const emailIndex = Object.create(null) as Record<string, string>;
          const usernameIndex = Object.create(null) as Record<string, string>;
          const blocks = Object.create(null) as Record<string, string[]>;
          for (const [bid, blist] of Object.entries(parsed.blocks ?? {})) {
            if (Array.isArray(blist)) blocks[bid] = blist.filter((v): v is string => typeof v === 'string');
          }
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
            if (normalized.username) {
              usernameIndex[normalized.username] = id;
            }
          }
          this.data = {
            users,
            emailIndex,
            usernameIndex,
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            matchRecords: Array.isArray(parsed.matchRecords) ? parsed.matchRecords : [],
            reports: Array.isArray(parsed.reports) ? parsed.reports : [],
            blocks,
            friendships: Array.isArray(parsed.friendships) ? parsed.friendships : [],
          };
        }
      }
    } catch (err) {
      console.error('[DB] Failed to load existing db.json:', err);
    }
  }

  private saveJson(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmpFile = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tmpFile, DB_FILE);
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
      username: row.username ? String(row.username) : '',
      displayName: String(row.display_name),
      avatar: String(row.avatar),
      email: row.email ? String(row.email) : undefined,
      passwordHash: row.password_hash ? String(row.password_hash) : undefined,
      googleId: row.google_id ? String(row.google_id) : undefined,
      chips: Number(row.chips ?? 0),
      level: Number(row.level ?? 1),
      xp: Number(row.xp ?? 0),
      blockedUserIds,
      stats: rawStats,
      lastDailyBonusAt: row.last_daily_bonus_at ? new Date(String(row.last_daily_bonus_at)).toISOString() : undefined,
      lastRefillAt: row.last_refill_at ? new Date(String(row.last_refill_at)).toISOString() : undefined,
      lastBankruptcyClaimAt: row.last_bankruptcy_claim_at
        ? new Date(String(row.last_bankruptcy_claim_at)).toISOString()
        : undefined,
      bankruptcyClaimAmount: clampChips(Number(row.bankruptcy_claim_amount ?? 0)),
      createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
      lastLoginAt: row.last_login_at ? new Date(String(row.last_login_at)).toISOString() : new Date().toISOString(),
    });
  }

  async getBlockedIds(userId: string): Promise<string[]> {
    if (!this.pool) {
      const fromBlocks = Object.hasOwn(this.data.blocks, userId) ? this.data.blocks[userId] : undefined;
      const fromUser = Object.hasOwn(this.data.users, userId) ? this.data.users[userId]?.blockedUserIds : undefined;
      return [...(fromBlocks ?? fromUser ?? [])];
    }
    const res = await this.pool.query(
      'SELECT blocked_id FROM user_blocks WHERE blocker_id = $1 ORDER BY created_at DESC',
      [userId],
    );
    return res.rows.map((r) => String(r.blocked_id));
  }

  async isBlockedBetween(userA: string, userB: string): Promise<boolean> {
    if (userA === userB) return false;
    if (!this.pool) {
      const aBlocks = Object.hasOwn(this.data.blocks, userA) ? this.data.blocks[userA]! : [];
      const bBlocks = Object.hasOwn(this.data.blocks, userB) ? this.data.blocks[userB]! : [];
      return aBlocks.includes(userB) || bBlocks.includes(userA);
    }
    const res = await this.pool.query(
      `SELECT 1 FROM user_blocks
       WHERE (blocker_id = $1 AND blocked_id = $2)
          OR (blocker_id = $2 AND blocked_id = $1)
       LIMIT 1`,
      [userA, userB],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async getUserById(id: string): Promise<StoredUser | null> {
    if (!id) return null;
    if (!this.pool) {
      if (!Object.hasOwn(this.data.users, id)) return null;
      const u = this.data.users[id]!;
      const blocked = Object.hasOwn(this.data.blocks, id) ? this.data.blocks[id]! : u.blockedUserIds;
      return { ...u, blockedUserIds: [...blocked] };
    }
    const res = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    if (res.rowCount === 0) return null;
    const blocked = await this.getBlockedIds(id);
    return this.mapPgUserRow(res.rows[0] as Record<string, unknown>, blocked);
  }

  async getUsersByIds(ids: string[]): Promise<StoredUser[]> {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (uniqueIds.length === 0) return [];
    if (!this.pool) {
      const result: StoredUser[] = [];
      for (const id of uniqueIds) {
        if (!Object.hasOwn(this.data.users, id)) continue;
        const u = this.data.users[id]!;
        const blocked = Object.hasOwn(this.data.blocks, id) ? this.data.blocks[id]! : u.blockedUserIds;
        result.push({ ...u, blockedUserIds: [...blocked] });
      }
      return result;
    }
    const res = await this.pool.query('SELECT * FROM users WHERE id = ANY($1::text[])', [uniqueIds]);
    return res.rows.map((r) => this.mapPgUserRow(r as Record<string, unknown>));
  }

  async getUserByEmail(email: string): Promise<StoredUser | null> {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;
    if (!this.pool) {
      const id = Object.hasOwn(this.data.emailIndex, clean) ? this.data.emailIndex[clean] : undefined;
      return id ? this.getUserById(id) : null;
    }
    const res = await this.pool.query('SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1', [clean]);
    if (res.rowCount === 0) return null;
    const row = res.rows[0] as Record<string, unknown>;
    const blocked = await this.getBlockedIds(String(row.id));
    return this.mapPgUserRow(row, blocked);
  }

  async getUserByUsername(username: string): Promise<StoredUser | null> {
    const clean = sanitizeUsernameInput(username);
    if (!clean) return null;
    if (!this.pool) {
      const id = Object.hasOwn(this.data.usernameIndex, clean) ? this.data.usernameIndex[clean] : undefined;
      return id ? this.getUserById(id) : null;
    }
    const res = await this.pool.query('SELECT * FROM users WHERE LOWER(username) = $1 LIMIT 1', [
      clean,
    ]);
    if (res.rowCount === 0) return null;
    const row = res.rows[0] as Record<string, unknown>;
    const blocked = await this.getBlockedIds(String(row.id));
    return this.mapPgUserRow(row, blocked);
  }

  async getUserByIdentifier(identifier: string): Promise<StoredUser | null> {
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    if (trimmed.indexOf('@') > 0) {
      const byEmail = await this.getUserByEmail(trimmed);
      if (byEmail) return byEmail;
      return this.getUserByUsername(trimmed);
    }
    const byUsername = await this.getUserByUsername(trimmed);
    if (byUsername) return byUsername;
    return this.getUserByEmail(trimmed);
  }

  async saveUser(user: StoredUser): Promise<StoredUser> {
    const normalized = normalizeUser(user);
    if (!this.pool) {
      const prev = this.data.users[normalized.id];
      if (prev?.username && prev.username !== normalized.username) {
        if (this.data.usernameIndex[prev.username] === normalized.id) {
          delete this.data.usernameIndex[prev.username];
        }
      }
      if (prev?.email && prev.email.toLowerCase() !== normalized.email?.toLowerCase()) {
        if (this.data.emailIndex[prev.email.toLowerCase()] === normalized.id) {
          delete this.data.emailIndex[prev.email.toLowerCase()];
        }
      }
      this.data.users[normalized.id] = normalized;
      if (normalized.email) {
        this.data.emailIndex[normalized.email.trim().toLowerCase()] = normalized.id;
      }
      if (normalized.username) {
        this.data.usernameIndex[normalized.username] = normalized.id;
      }
      this.data.blocks[normalized.id] = [...normalized.blockedUserIds];
      this.saveJson();
      return normalized;
    }

    await this.pool.query(
      `INSERT INTO users (
        id, type, role, username, display_name, avatar, email, password_hash, google_id,
        chips, level, xp, stats, last_daily_bonus_at, last_refill_at, last_bankruptcy_claim_at, bankruptcy_claim_amount, created_at, last_login_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9,
        $10, $11, $12, $13::jsonb, $14, $15, $16, $17, $18, $19
      )
      ON CONFLICT (id) DO UPDATE SET
        type = EXCLUDED.type,
        role = EXCLUDED.role,
        username = EXCLUDED.username,
        display_name = EXCLUDED.display_name,
        avatar = EXCLUDED.avatar,
        email = EXCLUDED.email,
        password_hash = EXCLUDED.password_hash,
        google_id = EXCLUDED.google_id,
        chips = EXCLUDED.chips,
        level = EXCLUDED.level,
        xp = EXCLUDED.xp,
        stats = EXCLUDED.stats,
        last_daily_bonus_at = EXCLUDED.last_daily_bonus_at,
        last_refill_at = EXCLUDED.last_refill_at,
        last_bankruptcy_claim_at = EXCLUDED.last_bankruptcy_claim_at,
        bankruptcy_claim_amount = EXCLUDED.bankruptcy_claim_amount,
        last_login_at = EXCLUDED.last_login_at`,
      [
        normalized.id,
        normalized.type,
        normalized.role,
        normalized.username || null,
        normalized.displayName,
        normalized.avatar,
        normalized.email ?? null,
        normalized.passwordHash ?? null,
        normalized.googleId ?? null,
        normalized.chips,
        normalized.level,
        normalized.xp,
        JSON.stringify(normalized.stats),
        normalized.lastDailyBonusAt ?? null,
        normalized.lastRefillAt ?? null,
        normalized.lastBankruptcyClaimAt ?? null,
        normalized.bankruptcyClaimAmount ?? 0,
        normalized.createdAt,
        normalized.lastLoginAt,
      ],
    );
    return normalized;
  }

  async touchLastLogin(userId: string): Promise<void> {
    const now = new Date().toISOString();
    if (!this.pool) {
      await this.withUserLock(userId, async () => {
        if (!Object.hasOwn(this.data.users, userId)) return;
        this.data.users[userId]!.lastLoginAt = now;
        this.saveJson();
      });
      return;
    }
    await this.pool.query('UPDATE users SET last_login_at = $2 WHERE id = $1', [userId, now]);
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

  private async withLockedUserMutation<T>(
    userId: string,
    mutate: (
      user: StoredUser,
      helpers: {
        writeTx: (tx: Omit<WalletTransaction, 'id' | 'createdAt'>) => Promise<WalletTransaction>;
        writeMatch: (m: Omit<StoredMatchRecord, 'id' | 'playedAt'>) => Promise<void>;
      },
    ) => Promise<{ commit: boolean; result: T }>,
  ): Promise<T | null> {
    if (!this.pool) {
      return this.withUserLock(userId, async () => {
        if (!Object.hasOwn(this.data.users, userId)) return null;
        const current = this.data.users[userId]!;
        const blocked = Object.hasOwn(this.data.blocks, userId)
          ? this.data.blocks[userId]!
          : current.blockedUserIds;
        const user: StoredUser = {
          ...current,
          blockedUserIds: [...blocked],
          stats: {
            capsa: { ...current.stats.capsa },
            holdem: current.stats.holdem ? { ...current.stats.holdem } : undefined,
          },
        };
        const pendingTx: WalletTransaction[] = [];
        const pendingMatch: StoredMatchRecord[] = [];
        const helpers = {
          writeTx: async (tx: Omit<WalletTransaction, 'id' | 'createdAt'>) => {
            const full: WalletTransaction = {
              id: `tx_${crypto.randomUUID()}`,
              ...tx,
              createdAt: new Date().toISOString(),
            };
            pendingTx.push(full);
            return full;
          },
          writeMatch: async (m: Omit<StoredMatchRecord, 'id' | 'playedAt'>) => {
            pendingMatch.push({
              id: `mr_${crypto.randomUUID()}`,
              ...m,
              playedAt: new Date().toISOString(),
            });
          },
        };
        const outcome = await mutate(user, helpers);
        if (outcome.commit) {
          this.data.users[userId] = normalizeUser(user);
          for (const tx of pendingTx) {
            this.data.transactions.unshift(tx);
          }
          if (this.data.transactions.length > 2000) {
            this.data.transactions = this.data.transactions.slice(0, 2000);
          }
          for (const m of pendingMatch) {
            this.data.matchRecords.unshift(m);
          }
          if (this.data.matchRecords.length > 5000) {
            this.data.matchRecords = this.data.matchRecords.slice(0, 5000);
          }
          this.saveJson();
        }
        return outcome.result;
      });
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (res.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      const blockedRes = await client.query(
        'SELECT blocked_id FROM user_blocks WHERE blocker_id = $1 ORDER BY created_at DESC',
        [userId],
      );
      const blocked = blockedRes.rows.map((r) => String(r.blocked_id));
      const user = this.mapPgUserRow(res.rows[0] as Record<string, unknown>, blocked);
      const helpers = {
        writeTx: async (tx: Omit<WalletTransaction, 'id' | 'createdAt'>) => {
          const full: WalletTransaction = {
            id: `tx_${crypto.randomUUID()}`,
            ...tx,
            createdAt: new Date().toISOString(),
          };
          await client.query(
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
        },
        writeMatch: async (m: Omit<StoredMatchRecord, 'id' | 'playedAt'>) => {
          const full: StoredMatchRecord = {
            id: `mr_${crypto.randomUUID()}`,
            ...m,
            playedAt: new Date().toISOString(),
          };
          await client.query(
            `INSERT INTO match_records (id, user_id, game_type, is_multiplayer, won, chip_delta, played_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              full.id,
              full.userId,
              full.gameType,
              full.isMultiplayer,
              full.won,
              full.chipDelta,
              full.playedAt,
            ],
          );
        },
      };
      const outcome = await mutate(user, helpers);
      if (outcome.commit) {
        const normalized = normalizeUser(user);
        await client.query(
          `UPDATE users
           SET chips = $2,
               level = $3,
               xp = $4,
               stats = $5::jsonb,
               last_daily_bonus_at = $6,
               last_refill_at = $7,
               last_bankruptcy_claim_at = $8,
               bankruptcy_claim_amount = $9
           WHERE id = $1`,
          [
            normalized.id,
            normalized.chips,
            normalized.level,
            normalized.xp,
            JSON.stringify(normalized.stats),
            normalized.lastDailyBonusAt ?? null,
            normalized.lastRefillAt ?? null,
            normalized.lastBankruptcyClaimAt ?? null,
            normalized.bankruptcyClaimAmount ?? 0,
          ],
        );
        await client.query('COMMIT');
      } else {
        await client.query('ROLLBACK');
      }
      return outcome.result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async updateProfile(
    userId: string,
    input: { displayName?: string; username?: string; avatar?: string },
  ): Promise<{ ok: true; user: StoredUser } | { ok: false; error: string }> {
    let nextDisplayName: string | undefined;
    let nextUsername: string | undefined;
    let nextAvatar: string | undefined;

    if (typeof input.displayName === 'string') {
      const cleanName = input.displayName.trim();
      if (cleanName.length < 2 || cleanName.length > 24) {
        return { ok: false, error: 'Nama tampilan harus 2 sampai 24 karakter.' };
      }
      nextDisplayName = cleanName;
    }

    if (typeof input.username === 'string') {
      const cleanUsername = sanitizeUsernameInput(input.username);
      if (!isValidUsername(cleanUsername)) {
        return {
          ok: false,
          error: 'Username harus 3 sampai 20 karakter (huruf kecil, angka, atau underscore _).',
        };
      }
      nextUsername = cleanUsername;
    }

    if (typeof input.avatar === 'string') {
      const cleanAvatar = input.avatar.trim();
      if (cleanAvatar.length < 1 || cleanAvatar.length > 8) {
        return { ok: false, error: 'Avatar tidak valid.' };
      }
      nextAvatar = cleanAvatar;
    }

    if (!this.pool) {
      return this.withUserLock(userId, async () => {
        if (!Object.hasOwn(this.data.users, userId)) {
          return { ok: false, error: 'Pengguna tidak ditemukan.' };
        }
        const target = this.data.users[userId]!;
        if (nextUsername && nextUsername !== target.username) {
          const ownerId = Object.hasOwn(this.data.usernameIndex, nextUsername)
            ? this.data.usernameIndex[nextUsername]
            : undefined;
          if (ownerId && ownerId !== userId) {
            return { ok: false, error: `Username @${nextUsername} sudah dipakai pemain lain.` };
          }
          if (target.username && this.data.usernameIndex[target.username] === userId) {
            delete this.data.usernameIndex[target.username];
          }
          target.username = nextUsername;
          this.data.usernameIndex[nextUsername] = userId;
        }
        if (nextDisplayName !== undefined) target.displayName = nextDisplayName;
        if (nextAvatar !== undefined) target.avatar = nextAvatar;
        this.saveJson();
        const blocked = Object.hasOwn(this.data.blocks, userId)
          ? this.data.blocks[userId]!
          : target.blockedUserIds;
        return { ok: true, user: { ...target, blockedUserIds: [...blocked] } };
      });
    }

    // Targeted column update never touches chips or bonus timestamps.
    try {
      const existing = await this.getUserById(userId);
      if (!existing) return { ok: false, error: 'Pengguna tidak ditemukan.' };
      const finalName = nextDisplayName ?? existing.displayName;
      const finalUsername = nextUsername ?? existing.username;
      const finalAvatar = nextAvatar ?? existing.avatar;
      if (nextUsername && nextUsername !== existing.username) {
        const conflict = await this.getUserByUsername(nextUsername);
        if (conflict && conflict.id !== userId) {
          return { ok: false, error: `Username @${nextUsername} sudah dipakai pemain lain.` };
        }
      }
      const res = await this.pool.query(
        `UPDATE users
         SET display_name = $2, username = $3, avatar = $4
         WHERE id = $1
         RETURNING *`,
        [userId, finalName, finalUsername || null, finalAvatar],
      );
      if (res.rowCount === 0) return { ok: false, error: 'Pengguna tidak ditemukan.' };
      const blocked = await this.getBlockedIds(userId);
      return { ok: true, user: this.mapPgUserRow(res.rows[0] as Record<string, unknown>, blocked) };
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        return { ok: false, error: 'Username sudah dipakai pemain lain.' };
      }
      throw err;
    }
  }

  async recordCapsaRound(
    userId: string,
    opts: {
      isMultiplayer: boolean;
      won: boolean;
      isInstantWin?: boolean;
      chipDelta: number;
      newChips?: number;
    },
  ): Promise<{
    user: StoredUser;
    xpEarned: number;
    leveledUp: boolean;
    previousLevel: number;
    isBankrupt: boolean;
  } | null> {
    const cleanDelta = Number.isFinite(opts.chipDelta) ? Math.trunc(opts.chipDelta) : 0;
    return this.withLockedUserMutation(userId, async (user, { writeTx, writeMatch }) => {
      const previousLevel = user.level;
      const nextChips = clampChips(user.chips + cleanDelta);
      const actualDelta = nextChips - user.chips;
      user.chips = nextChips;

      const isBankrupt = !opts.won && user.chips === 0;
      if (isBankrupt) {
        const lastClaim = user.lastBankruptcyClaimAt
          ? new Date(user.lastBankruptcyClaimAt).getTime()
          : 0;
        const cooldownElapsed = !lastClaim || Date.now() - lastClaim >= BANKRUPTCY_RELIEF_COOLDOWN_MS;
        if (cooldownElapsed) {
          user.bankruptcyClaimAmount = BANKRUPTCY_CLAIM_AMOUNT;
        }
      }

      if (opts.isMultiplayer) {
        user.stats.capsa.multiplayerPlayed += 1;
        if (opts.won) user.stats.capsa.multiplayerWon += 1;
      } else {
        user.stats.capsa.botPlayed += 1;
        if (opts.won) user.stats.capsa.botWon += 1;
      }
      if (actualDelta > user.stats.capsa.biggestWin) {
        user.stats.capsa.biggestWin = actualDelta;
      }

      const xpEarned = calculateCapsaRoundXp({
        isMultiplayer: opts.isMultiplayer,
        won: opts.won,
        isInstantWin: opts.isInstantWin,
      });
      user.xp = Math.max(0, user.xp + xpEarned);
      user.level = Math.max(user.level, getLevelProgress(user.xp).level);

      await writeMatch({
        userId: user.id,
        gameType: 'capsa',
        isMultiplayer: opts.isMultiplayer,
        won: opts.won,
        chipDelta: actualDelta,
      });
      if (actualDelta !== 0) {
        await writeTx({
          userId: user.id,
          delta: actualDelta,
          balanceAfter: user.chips,
          reason: actualDelta > 0 ? 'round_win' : 'round_loss',
          note: opts.isMultiplayer ? 'Capsa Banting Multiplayer' : 'Capsa Banting vs Bot',
        });
      }

      return {
        commit: true,
        result: {
          user: normalizeUser(user),
          xpEarned,
          leveledUp: user.level > previousLevel,
          previousLevel,
          isBankrupt,
        },
      };
    });
  }

  async recordHoldemHand(
    userId: string,
    opts: {
      isMultiplayer: boolean;
      won: boolean;
      reachedShowdown?: boolean;
      chipDelta: number;
    },
  ): Promise<{ user: StoredUser; xpEarned: number; leveledUp: boolean; previousLevel: number } | null> {
    const cleanDelta = Number.isFinite(opts.chipDelta) ? Math.trunc(opts.chipDelta) : 0;
    return this.withLockedUserMutation(userId, async (user, { writeTx, writeMatch }) => {
      const previousLevel = user.level;
      const nextChips = clampChips(user.chips + cleanDelta);
      const actualDelta = nextChips - user.chips;
      user.chips = nextChips;

      if (!user.stats.holdem) {
        user.stats.holdem = {
          multiplayerPlayed: 0,
          multiplayerWon: 0,
          botPlayed: 0,
          botWon: 0,
          biggestWin: 0,
        };
      }

      if (opts.isMultiplayer) {
        user.stats.holdem.multiplayerPlayed += 1;
        if (opts.won) user.stats.holdem.multiplayerWon += 1;
      } else {
        user.stats.holdem.botPlayed += 1;
        if (opts.won) user.stats.holdem.botWon += 1;
      }
      if (actualDelta > user.stats.holdem.biggestWin) {
        user.stats.holdem.biggestWin = actualDelta;
      }

      const xpEarned = calculateHoldemHandXp({
        isMultiplayer: opts.isMultiplayer,
        won: opts.won,
        reachedShowdown: opts.reachedShowdown,
      });
      user.xp = Math.max(0, user.xp + xpEarned);
      user.level = Math.max(user.level, getLevelProgress(user.xp).level);

      await writeMatch({
        userId: user.id,
        gameType: 'holdem',
        isMultiplayer: opts.isMultiplayer,
        won: opts.won,
        chipDelta: actualDelta,
      });
      if (actualDelta !== 0) {
        await writeTx({
          userId: user.id,
          delta: actualDelta,
          balanceAfter: user.chips,
          reason: actualDelta > 0 ? 'round_win' : 'round_loss',
          note: opts.isMultiplayer ? "Texas Hold'em Multiplayer" : "Texas Hold'em vs Bot",
        });
      }

      return {
        commit: true,
        result: {
          user: normalizeUser(user),
          xpEarned,
          leveledUp: user.level > previousLevel,
          previousLevel,
        },
      };
    });
  }

  async claimDailyBonus(
    userId: string,
  ): Promise<
    { ok: true; user: StoredUser; added: number; xpEarned: number; leveledUp: boolean } | { ok: false; error: string }
  > {
    const out = await this.withLockedUserMutation<
      { ok: true; user: StoredUser; added: number; xpEarned: number; leveledUp: boolean } | { ok: false; error: string }
    >(userId, async (user, { writeTx }) => {
      const now = Date.now();
      if (user.lastDailyBonusAt) {
        const elapsed = now - new Date(user.lastDailyBonusAt).getTime();
        if (elapsed < 24 * 60 * 60 * 1000) {
          const hoursLeft = Math.ceil((24 * 60 * 60 * 1000 - elapsed) / (60 * 60 * 1000));
          return {
            commit: false,
            result: { ok: false, error: `Daily bonus already claimed. Try again in ${hoursLeft}h.` },
          };
        }
      }

      const previousLevel = user.level;
      user.chips = clampChips(user.chips + DAILY_BONUS_CHIPS);
      if (user.chips >= REFILL_THRESHOLD) {
        user.bankruptcyClaimAmount = 0;
      }
      user.xp = Math.max(0, user.xp + DAILY_BONUS_XP);
      user.level = Math.max(user.level, getLevelProgress(user.xp).level);
      user.lastDailyBonusAt = new Date(now).toISOString();

      await writeTx({
        userId: user.id,
        delta: DAILY_BONUS_CHIPS,
        balanceAfter: user.chips,
        reason: 'daily_bonus',
        note: 'Free Daily Bonus',
      });

      return {
        commit: true,
        result: {
          ok: true,
          user: normalizeUser(user),
          added: DAILY_BONUS_CHIPS,
          xpEarned: DAILY_BONUS_XP,
          leveledUp: user.level > previousLevel,
        },
      };
    });
    return out ?? { ok: false, error: 'User not found.' };
  }

  async claimBankruptcyRefill(
    userId: string,
  ): Promise<{ ok: true; user: StoredUser; added: number } | { ok: false; error: string }> {
    const out = await this.withLockedUserMutation<
      { ok: true; user: StoredUser; added: number } | { ok: false; error: string }
    >(userId, async (user, { writeTx }) => {
      if (user.chips >= REFILL_THRESHOLD) {
        return {
          commit: false,
          result: {
            ok: false,
            error: `Isi ulang gratis hanya tersedia jika chip di bawah ${REFILL_THRESHOLD.toLocaleString()}.`,
          },
        };
      }

      const now = Date.now();
      if (user.lastRefillAt) {
        const elapsed = now - new Date(user.lastRefillAt).getTime();
        if (elapsed < REFILL_COOLDOWN_MS) {
          const minsLeft = Math.ceil((REFILL_COOLDOWN_MS - elapsed) / 60_000);
          return {
            commit: false,
            result: { ok: false, error: `Tunggu ${minsLeft} menit lagi untuk isi ulang gratis.` },
          };
        }
      }

      user.chips = clampChips(user.chips + REFILL_AMOUNT);
      user.bankruptcyClaimAmount = 0;
      user.lastRefillAt = new Date(now).toISOString();

      await writeTx({
        userId: user.id,
        delta: REFILL_AMOUNT,
        balanceAfter: user.chips,
        reason: 'refill',
        note: 'Isi Ulang Gratis',
      });

      return {
        commit: true,
        result: { ok: true, user: normalizeUser(user), added: REFILL_AMOUNT },
      };
    });
    return out ?? { ok: false, error: 'Pengguna tidak ditemukan.' };
  }

  async claimBankruptcyRelief(
    userId: string,
  ): Promise<{ ok: true; user: StoredUser; added: number } | { ok: false; error: string }> {
    const out = await this.withLockedUserMutation<
      { ok: true; user: StoredUser; added: number } | { ok: false; error: string }
    >(userId, async (user, { writeTx }) => {
      const pendingAmount = Math.min(
        BANKRUPTCY_CLAIM_AMOUNT,
        Math.max(0, Math.floor(user.bankruptcyClaimAmount ?? 0)),
      );
      if (pendingAmount <= 0) {
        return {
          commit: false,
          result: { ok: false, error: 'Tidak ada klaim chip bangkrut yang tersedia.' },
        };
      }
      if (user.chips >= REFILL_THRESHOLD) {
        user.bankruptcyClaimAmount = 0;
        return {
          commit: true,
          result: {
            ok: false,
            error: `Klaim bangkrut hanya berlaku jika chip di bawah ${REFILL_THRESHOLD.toLocaleString()}.`,
          },
        };
      }

      const now = Date.now();
      if (user.lastBankruptcyClaimAt) {
        const elapsed = now - new Date(user.lastBankruptcyClaimAt).getTime();
        if (elapsed < BANKRUPTCY_RELIEF_COOLDOWN_MS) {
          const hoursLeft = Math.ceil((BANKRUPTCY_RELIEF_COOLDOWN_MS - elapsed) / (60 * 60 * 1000));
          return {
            commit: false,
            result: {
              ok: false,
              error: `Klaim bantuan bangkrut sudah dipakai. Coba lagi dalam ${hoursLeft} jam.`,
            },
          };
        }
      }

      user.chips = clampChips(user.chips + pendingAmount);
      user.bankruptcyClaimAmount = 0;
      user.lastBankruptcyClaimAt = new Date(now).toISOString();

      await writeTx({
        userId: user.id,
        delta: pendingAmount,
        balanceAfter: user.chips,
        reason: 'refill',
        note: `Klaim Bangkrut (+${pendingAmount.toLocaleString()} Chip)`,
      });

      return {
        commit: true,
        result: { ok: true, user: normalizeUser(user), added: pendingAmount },
      };
    });
    return out ?? { ok: false, error: 'Pengguna tidak ditemukan.' };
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

    const out = await this.withLockedUserMutation<
      | { ok: true; user: StoredUser; delta: number; transaction: WalletTransaction }
      | { ok: false; error: string }
    >(targetUserId, async (user, { writeTx }) => {
      const previousChips = user.chips;
      const nextChips = clampChips(previousChips + cleanAmount);
      const actualDelta = nextChips - previousChips;
      user.chips = nextChips;
      if (user.chips >= REFILL_THRESHOLD) {
        user.bankruptcyClaimAmount = 0;
      }

      const tx = await writeTx({
        userId: user.id,
        delta: actualDelta,
        balanceAfter: user.chips,
        reason: 'admin_inject',
        note:
          note?.trim().slice(0, 120) ||
          (actualDelta >= 0 ? 'Suntik chip dari Admin' : 'Penyesuaian chip dari Admin'),
        refId: adminId,
      });

      return {
        commit: true,
        result: { ok: true, user: normalizeUser(user), delta: actualDelta, transaction: tx },
      };
    });
    return out ?? { ok: false, error: 'Pengguna target tidak ditemukan.' };
  }

  async deleteUser(
    targetUserId: string,
    adminId: string,
  ): Promise<{ ok: true; deletedUser: StoredUser } | { ok: false; error: string }> {
    const cleanId = targetUserId.trim();
    if (!cleanId) {
      return { ok: false, error: 'ID pengguna tidak valid.' };
    }
    if (cleanId === adminId) {
      return { ok: false, error: 'Tidak dapat menghapus akun admin sendiri.' };
    }

    const user = await this.getUserById(cleanId);
    if (!user) {
      return { ok: false, error: 'Pengguna tidak ditemukan.' };
    }
    if (user.role === 'admin') {
      return { ok: false, error: 'Akun dengan role Admin tidak dapat dihapus.' };
    }

    if (!this.pool) {
      delete this.data.users[user.id];
      if (user.email) {
        delete this.data.emailIndex[user.email.toLowerCase()];
      }
      for (const [emailKey, uid] of Object.entries(this.data.emailIndex)) {
        if (uid === user.id) delete this.data.emailIndex[emailKey];
      }
      if (user.username) {
        delete this.data.usernameIndex[user.username.toLowerCase()];
      }
      for (const [unameKey, uid] of Object.entries(this.data.usernameIndex)) {
        if (uid === user.id) delete this.data.usernameIndex[unameKey];
      }

      this.data.transactions = this.data.transactions.filter((t) => t.userId !== user.id);
      this.data.matchRecords = this.data.matchRecords.filter((m) => m.userId !== user.id);
      this.data.friendships = this.data.friendships.filter(
        (f) => f.requesterId !== user.id && f.addresseeId !== user.id,
      );
      this.data.reports = this.data.reports.filter(
        (r) => r.targetId !== user.id && r.reporterId !== user.id,
      );

      delete this.data.blocks[user.id];
      for (const [blockerId, list] of Object.entries(this.data.blocks)) {
        if (list.includes(user.id)) {
          this.data.blocks[blockerId] = list.filter((id) => id !== user.id);
        }
      }
      for (const other of Object.values(this.data.users)) {
        if (other.blockedUserIds.includes(user.id)) {
          other.blockedUserIds = other.blockedUserIds.filter((id) => id !== user.id);
        }
      }

      this.saveJson();
      return { ok: true, deletedUser: user };
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM user_blocks WHERE blocked_id = $1', [user.id]);
      await client.query('DELETE FROM reports WHERE target_id = $1 OR reporter_id = $1', [user.id]);
      await client.query('DELETE FROM users WHERE id = $1', [user.id]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    return { ok: true, deletedUser: user };
  }

  async listUsers(query?: string, limit = 50): Promise<UserProfile[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));
    const q = (query ?? '').trim().replace(/^@+/, '').toLowerCase();

    if (!this.pool) {
      const all = Object.values(this.data.users)
        .filter((u) => {
          if (!q) return true;
          return (
            u.username.toLowerCase().includes(q) ||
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
      const pattern = `%${escapeLikePattern(q)}%`;
      const res = await this.pool.query(
        `SELECT * FROM users
         WHERE LOWER(COALESCE(username, '')) LIKE $1 ESCAPE '\\'
            OR LOWER(display_name) LIKE $1 ESCAPE '\\'
            OR LOWER(COALESCE(email, '')) LIKE $1 ESCAPE '\\'
            OR LOWER(id) LIKE $1 ESCAPE '\\'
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

  async getFriendshipStatus(viewerId: string, targetId: string): Promise<FriendshipStatus> {
    if (viewerId === targetId) return 'none';
    if (!this.pool) {
      const match = this.data.friendships.find(
        (f) =>
          (f.requesterId === viewerId && f.addresseeId === targetId) ||
          (f.requesterId === targetId && f.addresseeId === viewerId),
      );
      if (!match) return 'none';
      if (match.status === 'accepted') return 'friends';
      return match.requesterId === viewerId ? 'outgoing_pending' : 'incoming_pending';
    }

    const res = await this.pool.query(
      `SELECT requester_id, addressee_id, status FROM friendships
       WHERE (requester_id = $1 AND addressee_id = $2)
          OR (requester_id = $2 AND addressee_id = $1)
       LIMIT 1`,
      [viewerId, targetId],
    );
    if (res.rowCount === 0) return 'none';
    const row = res.rows[0] as { requester_id: string; status: string };
    if (row.status === 'accepted') return 'friends';
    return row.requester_id === viewerId ? 'outgoing_pending' : 'incoming_pending';
  }

  private async getFriendshipMap(viewerId: string): Promise<Map<string, FriendshipStatus>> {
    const map = new Map<string, FriendshipStatus>();
    if (!this.pool) {
      for (const f of this.data.friendships) {
        if (f.requesterId === viewerId) {
          map.set(f.addresseeId, f.status === 'accepted' ? 'friends' : 'outgoing_pending');
        } else if (f.addresseeId === viewerId) {
          map.set(f.requesterId, f.status === 'accepted' ? 'friends' : 'incoming_pending');
        }
      }
      return map;
    }

    const res = await this.pool.query(
      `SELECT requester_id, addressee_id, status FROM friendships
       WHERE requester_id = $1 OR addressee_id = $1`,
      [viewerId],
    );
    for (const row of res.rows) {
      const reqId = String(row.requester_id);
      const addId = String(row.addressee_id);
      const status = String(row.status);
      if (reqId === viewerId) {
        map.set(addId, status === 'accepted' ? 'friends' : 'outgoing_pending');
      } else {
        map.set(reqId, status === 'accepted' ? 'friends' : 'incoming_pending');
      }
    }
    return map;
  }

  async getPublicPlayerProfile(
    targetId: string,
    viewerId: string,
    onlineUserIds: Set<string>,
    getRoomPresence?: (uid: string) => PlayerRoomPresence | undefined,
  ): Promise<PublicPlayerProfile | null> {
    const target = await this.getUserById(targetId);
    if (!target) return null;
    const [friendshipStatus, blockedIds, isBlockedAny] = await Promise.all([
      this.getFriendshipStatus(viewerId, target.id),
      this.getBlockedIds(viewerId),
      this.isBlockedBetween(viewerId, target.id),
    ]);
    return {
      id: target.id,
      username: target.username,
      displayName: target.displayName,
      avatar: target.avatar,
      type: target.type,
      role: target.role,
      level: target.level,
      xp: target.xp,
      chips: target.chips,
      stats: target.stats,
      isOnline: onlineUserIds.has(target.id),
      friendshipStatus,
      isBlocked: blockedIds.includes(target.id),
      currentRoom:
        friendshipStatus === 'friends' && !isBlockedAny
          ? getRoomPresence?.(target.id)
          : undefined,
    };
  }

  async searchPlayersByUsername(
    query: string,
    viewerId: string,
    onlineUserIds: Set<string>,
    limit = 20,
    getRoomPresence?: (uid: string) => PlayerRoomPresence | undefined,
    onlineOnly = false,
  ): Promise<PublicPlayerProfile[]> {
    const safeLimit = Math.min(40, Math.max(1, limit));
    const q = sanitizeUsernameInput(query);
    const onlineOtherIds = onlineOnly
      ? [...onlineUserIds].filter((id) => id !== viewerId)
      : null;
    if (onlineOtherIds && onlineOtherIds.length === 0) {
      return [];
    }

    const [friendshipMap, blockedIds] = await Promise.all([
      this.getFriendshipMap(viewerId),
      this.getBlockedIds(viewerId),
    ]);
    const blockedSet = new Set(blockedIds);

    let matches: StoredUser[] = [];
    if (!this.pool) {
      const candidates = Object.values(this.data.users).filter(
        (u) => u.id !== viewerId && (!onlineOnly || onlineUserIds.has(u.id)),
      );
      if (!q) {
        matches = candidates
          .sort((a, b) => {
            const aOn = onlineUserIds.has(a.id) ? 1 : 0;
            const bOn = onlineUserIds.has(b.id) ? 1 : 0;
            if (bOn !== aOn) return bOn - aOn;
            return new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime();
          })
          .slice(0, safeLimit);
      } else {
        const scored = candidates
          .map((u) => {
            const uname = u.username.toLowerCase();
            const dname = u.displayName.toLowerCase();
            let score = 0;
            if (uname === q) score = 100;
            else if (uname.startsWith(q)) score = 80;
            else if (uname.includes(q)) score = 60;
            else if (dname.includes(q)) score = 30;
            return { u, score };
          })
          .filter((x) => x.score > 0)
          .sort(
            (a, b) =>
              b.score - a.score ||
              new Date(b.u.lastLoginAt).getTime() - new Date(a.u.lastLoginAt).getTime(),
          )
          .slice(0, safeLimit);
        matches = scored.map((x) => x.u);
      }
    } else if (!q) {
      const res = onlineOtherIds
        ? await this.pool.query(
            `SELECT * FROM users WHERE id = ANY($1::text[]) ORDER BY last_login_at DESC LIMIT $2`,
            [onlineOtherIds, safeLimit],
          )
        : await this.pool.query(
            `SELECT * FROM users WHERE id <> $1 ORDER BY last_login_at DESC LIMIT $2`,
            [viewerId, safeLimit],
          );
      matches = res.rows.map((r) => this.mapPgUserRow(r as Record<string, unknown>));
    } else {
      const exact = q;
      const escaped = escapeLikePattern(q);
      const prefix = `${escaped}%`;
      const contains = `%${escaped}%`;
      const res = onlineOtherIds
        ? await this.pool.query(
            `SELECT * FROM users
             WHERE id = ANY($1::text[])
               AND (LOWER(COALESCE(username, '')) LIKE $4 ESCAPE '\\' OR LOWER(display_name) LIKE $4 ESCAPE '\\')
             ORDER BY
               CASE
                 WHEN LOWER(COALESCE(username, '')) = $2 THEN 0
                 WHEN LOWER(COALESCE(username, '')) LIKE $3 ESCAPE '\\' THEN 1
                 WHEN LOWER(COALESCE(username, '')) LIKE $4 ESCAPE '\\' THEN 2
                 ELSE 3
               END,
               last_login_at DESC
             LIMIT $5`,
            [onlineOtherIds, exact, prefix, contains, safeLimit],
          )
        : await this.pool.query(
            `SELECT * FROM users
             WHERE id <> $1
               AND (LOWER(COALESCE(username, '')) LIKE $4 ESCAPE '\\' OR LOWER(display_name) LIKE $4 ESCAPE '\\')
             ORDER BY
               CASE
                 WHEN LOWER(COALESCE(username, '')) = $2 THEN 0
                 WHEN LOWER(COALESCE(username, '')) LIKE $3 ESCAPE '\\' THEN 1
                 WHEN LOWER(COALESCE(username, '')) LIKE $4 ESCAPE '\\' THEN 2
                 ELSE 3
               END,
               last_login_at DESC
             LIMIT $5`,
            [viewerId, exact, prefix, contains, safeLimit],
          );
      matches = res.rows.map((r) => this.mapPgUserRow(r as Record<string, unknown>));
    }

    return matches.map((u) => {
      const fStatus = friendshipMap.get(u.id) ?? 'none';
      const isBlocked = blockedSet.has(u.id);
      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatar: u.avatar,
        type: u.type,
        role: u.role,
        level: u.level,
        xp: u.xp,
        chips: u.chips,
        stats: u.stats,
        isOnline: onlineUserIds.has(u.id),
        friendshipStatus: fStatus,
        isBlocked,
        currentRoom: fStatus === 'friends' && !isBlocked ? getRoomPresence?.(u.id) : undefined,
      };
    });
  }

  async sendFriendRequest(
    requesterId: string,
    targetId: string,
  ): Promise<
    | { ok: true; status: FriendshipStatus; target: StoredUser; autoAccepted: boolean; shouldNotify: boolean }
    | { ok: false; error: string }
  > {
    if (requesterId === targetId) {
      return { ok: false, error: 'Tidak dapat menambahkan diri sendiri sebagai teman.' };
    }
    const target = await this.getUserById(targetId);
    if (!target) {
      return { ok: false, error: 'Pemain tidak ditemukan.' };
    }
    if (await this.isBlockedBetween(requesterId, targetId)) {
      return { ok: false, error: 'Tidak dapat mengirim permintaan pertemanan ke pemain ini.' };
    }

    const current = await this.getFriendshipStatus(requesterId, targetId);
    if (current === 'friends') {
      return { ok: true, status: 'friends', target, autoAccepted: false, shouldNotify: false };
    }
    if (current === 'outgoing_pending') {
      return { ok: true, status: 'outgoing_pending', target, autoAccepted: false, shouldNotify: false };
    }

    const now = new Date().toISOString();

    if (current === 'incoming_pending') {
      if (!this.pool) {
        const existing = this.data.friendships.find(
          (f) => f.requesterId === targetId && f.addresseeId === requesterId,
        );
        if (existing) {
          existing.status = 'accepted';
          existing.updatedAt = now;
          this.saveJson();
        }
      } else {
        await this.pool.query(
          `UPDATE friendships SET status = 'accepted', updated_at = $3
           WHERE requester_id = $1 AND addressee_id = $2`,
          [targetId, requesterId, now],
        );
      }
      return { ok: true, status: 'friends', target, autoAccepted: true, shouldNotify: true };
    }

    if (!this.pool) {
      this.data.friendships.push({
        requesterId,
        addresseeId: targetId,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });
      this.saveJson();
    } else {
      await this.pool.query(
        `INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at)
         VALUES ($1, $2, 'pending', $3, $3)
         ON CONFLICT (requester_id, addressee_id) DO NOTHING`,
        [requesterId, targetId, now],
      );
    }
    return { ok: true, status: 'outgoing_pending', target, autoAccepted: false, shouldNotify: true };
  }

  async respondFriendRequest(
    userId: string,
    requesterId: string,
    accept: boolean,
  ): Promise<{ ok: true; status: FriendshipStatus; requester: StoredUser } | { ok: false; error: string }> {
    const requester = await this.getUserById(requesterId);
    if (!requester) {
      return { ok: false, error: 'Pengguna tidak ditemukan.' };
    }

    const current = await this.getFriendshipStatus(userId, requesterId);
    if (current !== 'incoming_pending') {
      return { ok: false, error: 'Permintaan pertemanan tidak ditemukan atau sudah diproses.' };
    }

    const now = new Date().toISOString();
    if (accept) {
      if (!this.pool) {
        const row = this.data.friendships.find(
          (f) => f.requesterId === requesterId && f.addresseeId === userId,
        );
        if (row) {
          row.status = 'accepted';
          row.updatedAt = now;
          this.saveJson();
        }
      } else {
        await this.pool.query(
          `UPDATE friendships SET status = 'accepted', updated_at = $3
           WHERE requester_id = $1 AND addressee_id = $2`,
          [requesterId, userId, now],
        );
      }
      return { ok: true, status: 'friends', requester };
    }

    await this.removeFriend(userId, requesterId);
    return { ok: true, status: 'none', requester };
  }

  async removeFriend(userId: string, targetId: string): Promise<void> {
    if (!this.pool) {
      this.data.friendships = this.data.friendships.filter(
        (f) =>
          !(
            (f.requesterId === userId && f.addresseeId === targetId) ||
            (f.requesterId === targetId && f.addresseeId === userId)
          ),
      );
      this.saveJson();
      return;
    }

    await this.pool.query(
      `DELETE FROM friendships
       WHERE (requester_id = $1 AND addressee_id = $2)
          OR (requester_id = $2 AND addressee_id = $1)`,
      [userId, targetId],
    );
  }

  async listFriends(
    userId: string,
    onlineUserIds: Set<string>,
    getRoomPresence?: (uid: string) => PlayerRoomPresence | undefined,
  ): Promise<FriendEntry[]> {
    const entries: FriendEntry[] = [];
    if (!this.pool) {
      for (const f of this.data.friendships) {
        if (f.requesterId !== userId && f.addresseeId !== userId) continue;
        const otherId = f.requesterId === userId ? f.addresseeId : f.requesterId;
        const other = this.data.users[otherId];
        if (!other) continue;
        const status: FriendEntry['status'] =
          f.status === 'accepted'
            ? 'accepted'
            : f.addresseeId === userId
              ? 'incoming'
              : 'outgoing';
        entries.push({
          userId: other.id,
          username: other.username,
          displayName: other.displayName,
          avatar: other.avatar,
          level: other.level,
          xp: other.xp,
          chips: other.chips,
          isOnline: onlineUserIds.has(other.id),
          status,
          since: f.updatedAt || f.createdAt,
          currentRoom: status === 'accepted' ? getRoomPresence?.(other.id) : undefined,
        });
      }
    } else {
      const res = await this.pool.query(
        `SELECT f.requester_id, f.addressee_id, f.status, f.updated_at,
                u.id AS other_id, u.username, u.display_name, u.avatar, u.level, u.xp, u.chips
         FROM friendships f
         JOIN users u ON u.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
         WHERE f.requester_id = $1 OR f.addressee_id = $1
         ORDER BY f.updated_at DESC`,
        [userId],
      );
      for (const r of res.rows) {
        const reqId = String(r.requester_id);
        const rawStatus = String(r.status);
        const otherId = String(r.other_id);
        const status: FriendEntry['status'] =
          rawStatus === 'accepted' ? 'accepted' : reqId === userId ? 'outgoing' : 'incoming';
        entries.push({
          userId: otherId,
          username: r.username ? String(r.username) : '',
          displayName: String(r.display_name),
          avatar: String(r.avatar),
          level: Number(r.level ?? 1),
          xp: Number(r.xp ?? 0),
          chips: Number(r.chips ?? 0),
          isOnline: onlineUserIds.has(otherId),
          status,
          since: r.updated_at ? new Date(String(r.updated_at)).toISOString() : new Date().toISOString(),
          currentRoom: status === 'accepted' ? getRoomPresence?.(otherId) : undefined,
        });
      }
    }

    const order: Record<FriendEntry['status'], number> = { incoming: 0, accepted: 1, outgoing: 2 };
    entries.sort((a, b) => {
      const aOrd = order[a.status] ?? 99;
      const bOrd = order[b.status] ?? 99;
      if (aOrd !== bOrd) return aOrd - bOrd;
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return new Date(b.since).getTime() - new Date(a.since).getTime();
    });
    return entries;
  }

  async blockUser(blockerId: string, targetId: string): Promise<string[]> {
    if (blockerId === targetId) return this.getBlockedIds(blockerId);
    const target = await this.getUserById(targetId);
    if (!target) return this.getBlockedIds(blockerId);

    const existing = await this.getBlockedIds(blockerId);
    if (existing.includes(targetId) || existing.length >= MAX_BLOCKS_PER_USER) {
      return existing;
    }

    if (!this.pool) {
      const current = new Set(existing);
      current.add(targetId);
      const next = [...current];
      this.data.blocks[blockerId] = next;
      if (Object.hasOwn(this.data.users, blockerId)) {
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

  async logMatchRecord(input: {
    userId: string;
    gameType: 'capsa' | 'holdem';
    isMultiplayer: boolean;
    won: boolean;
    chipDelta: number;
  }): Promise<void> {
    const rec: StoredMatchRecord = {
      id: `mr_${crypto.randomUUID()}`,
      userId: input.userId,
      gameType: input.gameType,
      isMultiplayer: input.isMultiplayer,
      won: input.won,
      chipDelta: Math.trunc(input.chipDelta),
      playedAt: new Date().toISOString(),
    };

    if (!this.pool) {
      this.data.matchRecords.unshift(rec);
      if (this.data.matchRecords.length > 5000) {
        this.data.matchRecords = this.data.matchRecords.slice(0, 5000);
      }
      this.saveJson();
      return;
    }

    await this.pool.query(
      `INSERT INTO match_records (id, user_id, game_type, is_multiplayer, won, chip_delta, played_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [rec.id, rec.userId, rec.gameType, rec.isMultiplayer, rec.won, rec.chipDelta, rec.playedAt],
    );
  }

  async getMultiplayerLeaderboard(
    limit = 20,
    period: LeaderboardPeriod = 'all',
    game: 'all' | 'capsa' | 'holdem' = 'all',
  ): Promise<LeaderboardEntry[]> {
    const safeLimit = Math.min(100, Math.max(1, limit));

    if (period === 'daily' || period === 'weekly') {
      const windowMs = period === 'daily' ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
      const sinceIso = new Date(Date.now() - windowMs).toISOString();

      if (!this.pool) {
        const sinceMs = Date.now() - windowMs;
        const agg = new Map<string, { wins: number; played: number; netChips: number }>();
        for (const rec of this.data.matchRecords) {
          if (!rec.isMultiplayer) continue;
          if (game !== 'all' && rec.gameType !== game) continue;
          if (new Date(rec.playedAt).getTime() < sinceMs) continue;
          const prev = agg.get(rec.userId) ?? { wins: 0, played: 0, netChips: 0 };
          prev.played += 1;
          if (rec.won) prev.wins += 1;
          prev.netChips += rec.chipDelta;
          agg.set(rec.userId, prev);
        }

        const rows = [...agg.entries()]
          .map(([userId, s]) => {
            const u = this.data.users[userId];
            if (!u) return null;
            return { u, ...s };
          })
          .filter((x): x is { u: StoredUser; wins: number; played: number; netChips: number } =>
            Boolean(x),
          );

        rows.sort((a, b) => {
          if (b.wins !== a.wins) return b.wins - a.wins;
          if (b.netChips !== a.netChips) return b.netChips - a.netChips;
          return b.u.chips - a.u.chips;
        });

        return rows.slice(0, safeLimit).map((r, idx) => ({
          rank: idx + 1,
          userId: r.u.id,
          username: r.u.username,
          displayName: r.u.displayName,
          avatar: r.u.avatar,
          wins: r.wins,
          played: r.played,
          winRate: Math.round((r.wins / Math.max(1, r.played)) * 100),
          chips: r.u.chips,
          netChips: r.netChips,
        }));
      }

      const gameFilterSql = game === 'all' ? '' : 'AND m.game_type = $3';
      const queryParams = game === 'all' ? [sinceIso, safeLimit] : [sinceIso, safeLimit, game];
      const res = await this.pool.query(
        `SELECT u.id, u.username, u.display_name, u.avatar, u.chips,
                COUNT(*)::int AS mp_played,
                SUM(CASE WHEN m.won THEN 1 ELSE 0 END)::int AS mp_won,
                COALESCE(SUM(m.chip_delta), 0)::bigint AS net_chips
         FROM match_records m
         JOIN users u ON u.id = m.user_id
         WHERE m.is_multiplayer = true
           AND m.played_at >= $1::timestamptz
           ${gameFilterSql}
         GROUP BY u.id, u.username, u.display_name, u.avatar, u.chips
         ORDER BY mp_won DESC, net_chips DESC, u.chips DESC
         LIMIT $2`,
        queryParams,
      );

      return res.rows.map((r, idx) => {
        const wins = Number(r.mp_won ?? 0);
        const played = Number(r.mp_played ?? 0);
        return {
          rank: idx + 1,
          userId: String(r.id),
          username: r.username ? String(r.username) : undefined,
          displayName: String(r.display_name),
          avatar: String(r.avatar),
          wins,
          played,
          winRate: Math.round((wins / Math.max(1, played)) * 100),
          chips: Number(r.chips ?? 0),
          netChips: Number(r.net_chips ?? 0),
        };
      });
    }

    if (!this.pool) {
      const getGameCounts = (u: StoredUser) => {
        const cW = u.stats.capsa.multiplayerWon;
        const cP = u.stats.capsa.multiplayerPlayed;
        const hW = u.stats.holdem?.multiplayerWon ?? 0;
        const hP = u.stats.holdem?.multiplayerPlayed ?? 0;
        if (game === 'capsa') return { wins: cW, played: cP };
        if (game === 'holdem') return { wins: hW, played: hP };
        return { wins: cW + hW, played: cP + hP };
      };

      const eligible = Object.values(this.data.users)
        .map((u) => ({ u, ...getGameCounts(u) }))
        .filter((x) => x.played > 0);

      eligible.sort((a, b) => {
        if (b.wins !== a.wins) return b.wins - a.wins;
        return b.u.chips - a.u.chips;
      });

      return eligible.slice(0, safeLimit).map((x, idx) => ({
        rank: idx + 1,
        userId: x.u.id,
        username: x.u.username,
        displayName: x.u.displayName,
        avatar: x.u.avatar,
        wins: x.wins,
        played: x.played,
        winRate: Math.round((x.wins / Math.max(1, x.played)) * 100),
        chips: x.u.chips,
      }));
    }

    const wonExpr =
      game === 'capsa'
        ? `COALESCE((stats->'capsa'->>'multiplayerWon')::int, 0)`
        : game === 'holdem'
          ? `COALESCE((stats->'holdem'->>'multiplayerWon')::int, 0)`
          : `(COALESCE((stats->'capsa'->>'multiplayerWon')::int, 0) + COALESCE((stats->'holdem'->>'multiplayerWon')::int, 0))`;
    const playedExpr =
      game === 'capsa'
        ? `COALESCE((stats->'capsa'->>'multiplayerPlayed')::int, 0)`
        : game === 'holdem'
          ? `COALESCE((stats->'holdem'->>'multiplayerPlayed')::int, 0)`
          : `(COALESCE((stats->'capsa'->>'multiplayerPlayed')::int, 0) + COALESCE((stats->'holdem'->>'multiplayerPlayed')::int, 0))`;

    const res = await this.pool.query(
      `SELECT id, username, display_name, avatar, chips,
              ${wonExpr} AS mp_won,
              ${playedExpr} AS mp_played
       FROM users
       WHERE ${playedExpr} > 0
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
        username: r.username ? String(r.username) : undefined,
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
      username: user.username,
      displayName: user.displayName,
      avatar: user.avatar,
      email: user.email,
      chips: user.chips,
      level: user.level,
      xp: user.xp,
      blockedUserIds: user.blockedUserIds ?? [],
      stats: user.stats,
      lastDailyBonusAt: user.lastDailyBonusAt,
      lastRefillAt: user.lastRefillAt,
      bankruptcyClaimAmount: Math.max(0, Math.floor(user.bankruptcyClaimAmount ?? 0)),
    };
  }
}
