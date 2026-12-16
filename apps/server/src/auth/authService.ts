// coded by : arxenovasocial.com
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

const SCRYPT_OPTIONS: crypto.ScryptOptions = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveScryptKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

const WEAK_JWT_PLACEHOLDERS = new Set([
  'arxenova-dev-secret-change-in-prod',
  'ganti-dengan-string-acak-minimal-32-karakter',
  'ganti-dengan-random-secret-minimal-32-karakter',
]);

const WEAK_ADMIN_PASSWORDS = new Set([
  'AdminArxenova2026!',
  'GantiPasswordAdminKuat2026!',
]);

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim() ?? '';
  if (configured.length >= 32 && !WEAK_JWT_PLACEHOLDERS.has(configured)) {
    return configured;
  }
  const ephemeral = crypto.randomBytes(48).toString('hex');
  console.warn(
    '[SECURITY] JWT_SECRET tidak valid atau masih memakai placeholder (< 32 karakter). Menggunakan secret acak sementara per restart; segera isi JWT_SECRET unik di .env!',
  );
  return ephemeral;
}

const JWT_SECRET = resolveJwtSecret();
const TOKEN_TTL = '14d';
const ADMIN_INITIAL_CHIPS = 10_000_000;
const DUMMY_PASSWORD_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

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
      const decoded = jwt.verify(token, JWT_SECRET, {
        algorithms: ['HS256'],
      }) as Partial<AuthTokenPayload>;
      if (!decoded || typeof decoded.userId !== 'string' || !decoded.userId.trim()) {
        return null;
      }
      return await this.db.getUserById(decoded.userId);
    } catch {
      return null;
    }
  }

  async ensureAdminAccount(): Promise<void> {
    const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const password = (process.env.ADMIN_PASSWORD || '').trim();
    const displayName = (process.env.ADMIN_DISPLAY_NAME || 'Admin Arxenova').trim();

    if (!email) return;

    const existing = await this.db.getUserByEmail(email);
    if (existing) {
      if (existing.role !== 'admin') {
        console.error(
          `[SECURITY] Email ${email} sudah dimiliki akun non-admin. Promosi otomatis dibatalkan.`,
        );
        return;
      }
      let changed = false;
      if (!existing.username) {
        existing.username = await this.db.generateUniqueUsername(
          process.env.ADMIN_USERNAME || 'admin',
        );
        changed = true;
      }
      if (
        password &&
        !WEAK_ADMIN_PASSWORDS.has(password) &&
        process.env.ADMIN_RESET_PASSWORD === 'true'
      ) {
        existing.passwordHash = await hashPassword(password);
        changed = true;
      }
      if (changed) {
        await this.db.saveUser(existing);
      }
      console.log(`[AUTH] Admin account ready: ${email} (@${existing.username}, role=admin)`);
      return;
    }

    if (!password || password.length < 10 || WEAK_ADMIN_PASSWORDS.has(password)) {
      console.warn(
        '[SECURITY] ADMIN_PASSWORD belum diset dengan password kuat (>= 10 karakter). Melewati pembuatan akun admin otomatis.',
      );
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
      passwordHash: await hashPassword(password),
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
    if (input.password.length < 6 || input.password.length > 128) {
      return { ok: false, error: 'Password harus 6 sampai 128 karakter.' };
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
      passwordHash: await hashPassword(input.password),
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
    if (input.password.length > 128) {
      return { ok: false, error: 'Username / email atau password salah.' };
    }
    const user = await this.db.getUserByIdentifier(rawIdentifier);
    if (!user || !user.passwordHash) {
      await verifyPassword(input.password, DUMMY_PASSWORD_HASH);
      return { ok: false, error: 'Username / email atau password salah.' };
    }
    if (!(await verifyPassword(input.password, user.passwordHash))) {
      return { ok: false, error: 'Username / email atau password salah.' };
    }

    await this.db.touchLastLogin(user.id);
    const fresh = (await this.db.getUserById(user.id)) ?? user;
    return {
      ok: true,
      token: this.signToken(fresh.id),
      user: this.db.toPublicProfile(fresh),
    };
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await deriveScryptKey(password, salt);
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, expected] = storedHash.split(':');
  if (!salt || !expected) return false;
  const derived = await deriveScryptKey(password, salt);
  const expectedBuf = Buffer.from(expected, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}
