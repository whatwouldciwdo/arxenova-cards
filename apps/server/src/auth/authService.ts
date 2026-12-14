import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { UserProfile } from '@arxenova/engine';
import { Database, INITIAL_CHIPS, StoredUser } from '../store/database.js';

const JWT_SECRET = process.env.JWT_SECRET || 'arxenova-dev-secret-change-in-prod';
const TOKEN_TTL = '30d';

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

  verifyToken(token: string): StoredUser | null {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as AuthTokenPayload;
      if (!decoded?.userId) return null;
      return this.db.getUserById(decoded.userId);
    } catch {
      return null;
    }
  }

  loginAsGuest(customName?: string): { token: string; user: UserProfile } {
    const suffix = crypto.randomInt(1000, 9999);
    const cleanName = (customName ?? '').trim().slice(0, 20);
    const displayName = cleanName.length >= 2 ? cleanName : `Tamu_${suffix}`;
    const now = new Date().toISOString();

    const stored: StoredUser = {
      id: `guest_${crypto.randomUUID()}`,
      type: 'guest',
      displayName,
      avatar: displayName.slice(0, 2).toUpperCase(),
      chips: INITIAL_CHIPS,
      level: 1,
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

    this.db.saveUser(stored);
    return {
      token: this.signToken(stored.id),
      user: this.db.toPublicProfile(stored),
    };
  }

  registerWithEmail(input: {
    displayName: string;
    email: string;
    password: string;
    isAdultConfirmed: boolean;
  }): { ok: true; token: string; user: UserProfile } | { ok: false; error: string } {
    const displayName = input.displayName.trim();
    const email = input.email.trim().toLowerCase();

    if (!input.isAdultConfirmed) {
      return { ok: false, error: 'Kamu harus mengonfirmasi berusia 17 tahun ke atas.' };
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
    if (this.db.getUserByEmail(email)) {
      return { ok: false, error: 'Email sudah terdaftar. Silakan masuk.' };
    }

    const now = new Date().toISOString();
    const stored: StoredUser = {
      id: `usr_${crypto.randomUUID()}`,
      type: 'registered',
      displayName,
      email,
      avatar: displayName.slice(0, 2).toUpperCase(),
      passwordHash: hashPassword(input.password),
      chips: INITIAL_CHIPS,
      level: 1,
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

    this.db.saveUser(stored);
    return {
      ok: true,
      token: this.signToken(stored.id),
      user: this.db.toPublicProfile(stored),
    };
  }

  loginWithEmail(input: {
    email: string;
    password: string;
  }): { ok: true; token: string; user: UserProfile } | { ok: false; error: string } {
    const email = input.email.trim().toLowerCase();
    const user = this.db.getUserByEmail(email);
    if (!user || !user.passwordHash) {
      return { ok: false, error: 'Email atau password salah.' };
    }
    if (!verifyPassword(input.password, user.passwordHash)) {
      return { ok: false, error: 'Email atau password salah.' };
    }

    user.lastLoginAt = new Date().toISOString();
    this.db.saveUser(user);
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
