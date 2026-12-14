import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getTotalXpForLevel, UserProfile } from '@arxenova/engine';
import {
  Database,
  INITIAL_CHIPS,
  isValidUsername,
  sanitizeUsernameInput,
  StoredUser,
} from '../store/database.js';

const JWT_SECRET = process.env.JWT_SECRET || 'arxenova-dev-secret-change-in-prod';
const TOKEN_TTL = '30d';
const DEFAULT_ADMIN_EMAIL = 'admin@arxenovasocial.com';
const DEFAULT_ADMIN_PASSWORD = 'AdminArxenova2026!';
const ADMIN_INITIAL_CHIPS = 10_000_000;

export interface AuthTokenPayload {
  userId: string;
}

export class AuthService {
  constructor(private readonly db: Database) {}

  signToken(userId: string): string {
    return jwt.sign({ userId } satisfies AuthTokenPayload, JWT_SECRET, {
      expiresIn: TOKEN_TTL,
    });
  }

  async verifyToken(token: string): Promise<StoredUser | null> {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as AuthTokenPayload;
      if (!decoded?.userId) return null;
      return await this.db.getUserById(decoded.userId);
    } catch {
      return null;
    }
  }

  /**
   * Ensures at least one Admin account exists based on ADMIN_EMAIL / ADMIN_PASSWORD env vars.
   */
  async ensureAdminAccount(): Promise<void> {
    const email = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
    const displayName = (process.env.ADMIN_DISPLAY_NAME || 'Admin Arxenova').trim();

    if (!process.env.ADMIN_PASSWORD) {
      console.warn(
        `[AUTH] ADMIN_PASSWORD belum diset di .env! Menggunakan password default untuk ${email}. Segera ubah di production.`,
      );
    }

    const existing = await this.db.getUserByEmail(email);
    if (existing) {
      let changed = false;
      if (existing.role !== 'admin') {
        existing.role = 'admin';
        changed = true;
      }
      if (!existing.username) {
        existing.username = await this.db.generateUniqueUsername(
          process.env.ADMIN_USERNAME || 'admin',
        );
        changed = true;
      }
      if (process.env.ADMIN_PASSWORD && process.env.ADMIN_RESET_PASSWORD === 'true') {
        existing.passwordHash = hashPassword(password);
        changed = true;
      }
      if (changed) {
        await this.db.saveUser(existing);
      }
      console.log(`[AUTH] Admin account ready: ${email} (@${existing.username}, role=admin)`);
      return;
    }

    const adminUsername = await this.db.generateUniqueUsername(
      process.env.ADMIN_USERNAME || 'admin',
    );
    const now = new Date().toISOString();
    const adminUser: StoredUser = {
      id: `admin_${crypto.randomUUID()}`,
      type: 'registered',
      role: 'admin',
      username: adminUsername,
      displayName,
      email,
      avatar: '👑',
      passwordHash: hashPassword(password),
      chips: ADMIN_INITIAL_CHIPS,
      level: 99,
      xp: getTotalXpForLevel(99),
      blockedUserIds: [],
      stats: {
        capsa: {
          multiplayerPlayed: 0,
          multiplayerWon: 0,
          botPlayed: 0,
          botWon: 0,
          biggestWin: 0,
        },
      },
      createdAt: now,
      lastLoginAt: now,
    };

    await this.db.saveUser(adminUser);
    await this.db.logTransaction({
      userId: adminUser.id,
      delta: ADMIN_INITIAL_CHIPS,
      balanceAfter: ADMIN_INITIAL_CHIPS,
      reason: 'initial',
      note: 'Saldo awal akun Admin',
    });
    console.log(`[AUTH] Seeded Admin account: ${email}`);
  }

  async loginAsGuest(customName?: string): Promise<{ token: string; user: UserProfile }> {
    const suffix = crypto.randomInt(1000, 9999);
    const cleanName = (customName ?? '').trim().slice(0, 20);
    const displayName = cleanName.length >= 2 ? cleanName : `Tamu_${suffix}`;
    const username = await this.db.generateUniqueUsername(cleanName || `tamu_${suffix}`);
    const now = new Date().toISOString();

    const stored: StoredUser = {
      id: `guest_${crypto.randomUUID()}`,
      type: 'guest',
      role: 'user',
      username,
      displayName,
      avatar: displayName.slice(0, 2).toUpperCase(),
      chips: INITIAL_CHIPS,
      level: 1,
      xp: 0,
      blockedUserIds: [],
      stats: {
        capsa: {
          multiplayerPlayed: 0,
          multiplayerWon: 0,
          botPlayed: 0,
          botWon: 0,
          biggestWin: 0,
        },
      },
      createdAt: now,
      lastLoginAt: now,
    };

    await this.db.saveUser(stored);
    await this.db.logTransaction({
      userId: stored.id,
      delta: INITIAL_CHIPS,
      balanceAfter: INITIAL_CHIPS,
      reason: 'initial',
      note: 'Chip awal pemain baru',
    });
    return {
      token: this.signToken(stored.id),
      user: this.db.toPublicProfile(stored),
    };
  }

  async registerWithEmail(input: {
    displayName?: string;
    username: string;
    email: string;
    password: string;
    isAdultConfirmed: boolean;
  }): Promise<{ ok: true; token: string; user: UserProfile } | { ok: false; error: string }> {
    const cleanUsername = sanitizeUsernameInput(input.username || '');
    const displayName = (input.displayName ?? '').trim() || cleanUsername;
    const email = input.email.trim().toLowerCase();

    if (!input.isAdultConfirmed) {
      return { ok: false, error: 'Kamu harus mengonfirmasi berusia 17 tahun ke atas.' };
    }
    if (!isValidUsername(cleanUsername)) {
      return {
        ok: false,
        error: 'Username harus 3–20 karakter (huruf kecil, angka, atau underscore _).',
      };
    }
    if (displayName.length < 2 || displayName.length > 24) {
      return { ok: false, error: 'Nama tampilan harus 2 sampai 24 karakter.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Format email tidak valid.' };
    }
    if (input.password.length < 6) {
      return { ok: false, error: 'Password minimal 6 karakter.' };
    }
    if (await this.db.getUserByUsername(cleanUsername)) {
      return { ok: false, error: `Username @${cleanUsername} sudah digunakan. Pilih yang lain.` };
    }
    if (await this.db.getUserByEmail(email)) {
      return { ok: false, error: 'Email sudah terdaftar. Silakan masuk.' };
    }

    const now = new Date().toISOString();
    const stored: StoredUser = {
      id: `usr_${crypto.randomUUID()}`,
      type: 'registered',
      role: 'user',
      username: cleanUsername,
      displayName,
      email,
      avatar: displayName.slice(0, 2).toUpperCase(),
      passwordHash: hashPassword(input.password),
      chips: INITIAL_CHIPS,
      level: 1,
      xp: 0,
      blockedUserIds: [],
      stats: {
        capsa: {
          multiplayerPlayed: 0,
          multiplayerWon: 0,
          botPlayed: 0,
          botWon: 0,
          biggestWin: 0,
        },
      },
      createdAt: now,
      lastLoginAt: now,
    };

    await this.db.saveUser(stored);
    await this.db.logTransaction({
      userId: stored.id,
      delta: INITIAL_CHIPS,
      balanceAfter: INITIAL_CHIPS,
      reason: 'initial',
      note: 'Chip awal registrasi',
    });
    return {
      ok: true,
      token: this.signToken(stored.id),
      user: this.db.toPublicProfile(stored),
    };
  }

  async loginWithEmail(input: {
    identifier?: string;
    email?: string;
    password: string;
  }): Promise<{ ok: true; token: string; user: UserProfile } | { ok: false; error: string }> {
    const rawIdentifier = (input.identifier ?? input.email ?? '').trim();
    if (!rawIdentifier) {
      return { ok: false, error: 'Masukkan username atau email.' };
    }
    const user = await this.db.getUserByIdentifier(rawIdentifier);
    if (!user || !user.passwordHash) {
      return { ok: false, error: 'Username / email atau password salah.' };
    }
    if (!verifyPassword(input.password, user.passwordHash)) {
      return { ok: false, error: 'Username / email atau password salah.' };
    }

    user.lastLoginAt = new Date().toISOString();
    await this.db.saveUser(user);
    return {
      ok: true,
      token: this.signToken(user.id),
      user: this.db.toPublicProfile(user),
    };
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expected] = storedHash.split(':');
  if (!salt || !expected) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}
