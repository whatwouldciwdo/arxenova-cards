// coded by : arxenovasocial.com
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  ClientToServerEvents,
  LeaderboardPeriod,
  PlayerReport,
  ReportReason,
  ServerToClientEvents,
} from '@arxenova/engine';
import { Database, StoredUser } from './store/database.js';
import { AuthService } from './auth/authService.js';
import { RoomManager } from './rooms/roomManager.js';

const PORT = Number(process.env.PORT || 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const VALID_REPORT_REASONS: ReportReason[] = [
  'abusive_chat',
  'cheating_collusion',
  'stalling',
  'inappropriate_name',
];
const VALID_REPORT_STATUSES: PlayerReport['status'][] = ['open', 'reviewed', 'resolved'];

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: '16kb' }));
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Format JSON tidak valid.' });
      return;
    }
    next(err);
  },
);

function createRateLimiter(maxHits: number, windowMs: number, message: string): express.RequestHandler {
  const buckets = new Map<string, number[]>();
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (buckets.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxHits) {
      res.status(429).json({ error: message });
      return;
    }
    recent.push(now);
    buckets.set(ip, recent);
    if (buckets.size > 5_000) {
      for (const [key, list] of buckets.entries()) {
        if (list.length === 0 || list[list.length - 1]! <= cutoff) {
          buckets.delete(key);
        }
      }
    }
    next();
  };
}

const guestRateLimit = createRateLimiter(
  5,
  10 * 60 * 1000,
  'Terlalu banyak pembuatan akun tamu. Coba lagi beberapa menit lagi.',
);
const authRateLimit = createRateLimiter(
  15,
  10 * 60 * 1000,
  'Terlalu banyak percobaan autentikasi. Tunggu beberapa menit.',
);
const walletRateLimit = createRateLimiter(
  10,
  60 * 1000,
  'Terlalu banyak permintaan dompet. Tunggu sebentar.',
);
const socialRateLimit = createRateLimiter(
  25,
  60 * 1000,
  'Terlalu banyak aksi sosial. Tunggu sebentar.',
);

const db = new Database();
const authService = new AuthService(db);

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: CORS_ORIGIN },
});

const roomManager = new RoomManager(io, db);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'arxenova-card-games-server',
    db: db.getEngineMode(),
    timestamp: Date.now(),
  });
});

app.post('/api/auth/guest', guestRateLimit, async (req, res) => {
  try {
    const { displayName } = req.body ?? {};
    const result = await authService.loginAsGuest(
      typeof displayName === 'string' ? displayName : undefined,
    );
    res.json(result);
  } catch (err) {
    console.error('[API] /api/auth/guest error:', err);
    res.status(500).json({ error: 'Gagal membuat akun tamu.' });
  }
});

app.post('/api/auth/register', authRateLimit, async (req, res) => {
  try {
    const { displayName, username, email, password, isAdultConfirmed } = req.body ?? {};
    if (
      typeof username !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      typeof isAdultConfirmed !== 'boolean'
    ) {
      res.status(400).json({ error: 'Data registrasi tidak valid.' });
      return;
    }
    const result = await authService.registerWithEmail({
      displayName: typeof displayName === 'string' ? displayName : '',
      username,
      email,
      password,
      isAdultConfirmed,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, user: result.user });
  } catch (err) {
    console.error('[API] /api/auth/register error:', err);
    res.status(500).json({ error: 'Gagal mendaftarkan akun.' });
  }
});

app.post('/api/auth/login', authRateLimit, async (req, res) => {
  try {
    const { identifier, email, username, password } = req.body ?? {};
    const rawId =
      typeof identifier === 'string'
        ? identifier
        : typeof username === 'string'
          ? username
          : typeof email === 'string'
            ? email
            : '';
    if (!rawId || typeof password !== 'string') {
      res.status(400).json({ error: 'Masukkan username/email dan password.' });
      return;
    }
    const result = await authService.loginWithEmail({
      identifier: rawId,
      password,
    });
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, user: result.user });
  } catch (err) {
    console.error('[API] /api/auth/login error:', err);
    res.status(500).json({ error: 'Gagal masuk.' });
  }
});

app.post('/api/auth/google', (_req, res) => {
  res.status(501).json({
    error: 'Login Google akan hadir di update berikutnya. Gunakan login Email atau Tamu.',
  });
});

async function requireUser(
  req: express.Request,
  res: express.Response,
): Promise<StoredUser | null> {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  const user = token ? await authService.verifyToken(token) : null;
  if (!user) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan login kembali.' });
    return null;
  }
  return user;
}

async function requireAdmin(
  req: express.Request,
  res: express.Response,
): Promise<StoredUser | null> {
  const user = await requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus Admin.' });
    return null;
  }
  return user;
}

app.get('/api/me', async (req, res) => {
  const user = await requireUser(req, res);
  if (!user) return;
  res.json({ user: db.toPublicProfile(user) });
});

app.patch('/api/me/profile', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const { displayName, username, avatar } = req.body ?? {};
    const result = await db.updateProfile(user.id, {
      displayName: typeof displayName === 'string' ? displayName : undefined,
      username: typeof username === 'string' ? username : undefined,
      avatar: typeof avatar === 'string' ? avatar : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    roomManager.notifyProfileUpdated(
      result.user.id,
      result.user.displayName,
      result.user.avatar,
      result.user.username,
    );
    res.json({ user: db.toPublicProfile(result.user) });
  } catch (err) {
    console.error('[API] PATCH /api/me/profile error:', err);
    res.status(500).json({ error: 'Gagal memperbarui profil.' });
  }
});

app.get('/api/me/transactions', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const transactions = await db.getUserTransactions(user.id, 20);
    res.json({ transactions });
  } catch (err) {
    console.error('[API] GET /api/me/transactions error:', err);
    res.status(500).json({ error: 'Gagal memuat riwayat chip.' });
  }
});

app.post('/api/wallet/daily-bonus', walletRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await db.claimDailyBonus(user.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    roomManager.notifyWalletUpdated(result.user.id, result.user.chips, undefined, {
      xp: result.user.xp,
      level: result.user.level,
      xpDelta: result.xpEarned,
      leveledUp: result.leveledUp,
    });
    res.json({
      user: db.toPublicProfile(result.user),
      added: result.added,
      xpEarned: result.xpEarned,
      leveledUp: result.leveledUp,
    });
  } catch (err) {
    console.error('[API] daily-bonus error:', err);
    res.status(500).json({ error: 'Gagal mengklaim bonus harian.' });
  }
});

app.post('/api/wallet/refill', walletRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await db.claimBankruptcyRefill(user.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    roomManager.notifyWalletUpdated(result.user.id, result.user.chips);
    res.json({ user: db.toPublicProfile(result.user), added: result.added });
  } catch (err) {
    console.error('[API] refill error:', err);
    res.status(500).json({ error: 'Gagal mengisi ulang chip.' });
  }
});

app.post('/api/wallet/bankruptcy-claim', walletRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const result = await db.claimBankruptcyRelief(user.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    roomManager.notifyWalletUpdated(result.user.id, result.user.chips, undefined, {
      bankruptcyClaimAmount: result.user.bankruptcyClaimAmount ?? 0,
    });
    res.json({ user: db.toPublicProfile(result.user), added: result.added });
  } catch (err) {
    console.error('[API] bankruptcy-claim error:', err);
    res.status(500).json({ error: 'Gagal mengklaim bantuan chip bangkrut.' });
  }
});

app.get('/api/players/search', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const onlineOnly = req.query.onlineOnly === 'true' || req.query.onlineOnly === '1';
    const players = await db.searchPlayersByUsername(
      q,
      user.id,
      roomManager.getOnlineUserIds(),
      24,
      (uid) => roomManager.getPlayerRoomPresence(uid),
      onlineOnly,
    );
    res.json({ players });
  } catch (err) {
    console.error('[API] GET /api/players/search error:', err);
    res.status(500).json({ error: 'Failed to search players.' });
  }
});

app.get('/api/players/:userId', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const targetId = String(req.params.userId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Invalid player ID.' });
      return;
    }
    const player = await db.getPublicPlayerProfile(
      targetId,
      user.id,
      roomManager.getOnlineUserIds(),
      (uid) => roomManager.getPlayerRoomPresence(uid),
    );
    if (!player) {
      res.status(404).json({ error: 'Player profile not found.' });
      return;
    }
    res.json({ player });
  } catch (err) {
    console.error('[API] GET /api/players/:userId error:', err);
    res.status(500).json({ error: 'Failed to load player profile.' });
  }
});

app.get('/api/friends', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const friends = await db.listFriends(user.id, roomManager.getOnlineUserIds(), (uid) =>
      roomManager.getPlayerRoomPresence(uid),
    );
    res.json({ friends });
  } catch (err) {
    console.error('[API] GET /api/friends error:', err);
    res.status(500).json({ error: 'Failed to load friends list.' });
  }
});

app.get('/api/rooms/:roomId/invite-candidates', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const roomId = String(req.params.roomId || '').trim();
    const result = await roomManager.getRoomInviteCandidates(roomId, user.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      minChips: result.minChips,
      baseStake: result.baseStake,
      friends: result.friends,
      lobbyPlayers: result.lobbyPlayers,
    });
  } catch (err) {
    console.error('[API] GET /api/rooms/:roomId/invite-candidates error:', err);
    res.status(500).json({ error: 'Failed to load invite candidates.' });
  }
});

app.post('/api/friends/request', socialRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const { targetUserId, username } = req.body ?? {};
    let resolvedTargetId = typeof targetUserId === 'string' ? targetUserId.trim() : '';
    if (!resolvedTargetId && typeof username === 'string' && username.trim()) {
      const target = await db.getUserByUsername(username);
      if (!target) {
        res.status(404).json({ error: `Username @${username.trim().replace(/^@+/, '')} tidak ditemukan.` });
        return;
      }
      resolvedTargetId = target.id;
    }
    if (!resolvedTargetId) {
      res.status(400).json({ error: 'Target pemain tidak valid.' });
      return;
    }

    const result = await db.sendFriendRequest(user.id, resolvedTargetId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    if (result.shouldNotify) {
      roomManager.notifySocialEvent(result.target.id, {
        type: result.autoAccepted ? 'friend_accepted' : 'friend_request',
        fromUserId: user.id,
        fromDisplayName: user.displayName,
        fromUsername: user.username,
      });
    }

    res.json({ status: result.status, autoAccepted: result.autoAccepted });
  } catch (err) {
    console.error('[API] POST /api/friends/request error:', err);
    res.status(500).json({ error: 'Gagal mengirim permintaan pertemanan.' });
  }
});

app.post('/api/friends/respond', socialRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const { requesterId, accept } = req.body ?? {};
    if (typeof requesterId !== 'string' || !requesterId.trim() || typeof accept !== 'boolean') {
      res.status(400).json({ error: 'Permintaan tidak valid.' });
      return;
    }
    const result = await db.respondFriendRequest(user.id, requesterId.trim(), accept);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (accept) {
      roomManager.notifySocialEvent(result.requester.id, {
        type: 'friend_accepted',
        fromUserId: user.id,
        fromDisplayName: user.displayName,
        fromUsername: user.username,
      });
    }
    res.json({ status: result.status });
  } catch (err) {
    console.error('[API] POST /api/friends/respond error:', err);
    res.status(500).json({ error: 'Gagal memproses permintaan pertemanan.' });
  }
});

app.delete('/api/friends/:targetUserId', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const targetId = String(req.params.targetUserId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Target pemain tidak valid.' });
      return;
    }
    await db.removeFriend(user.id, targetId);
    res.json({ status: 'none' });
  } catch (err) {
    console.error('[API] DELETE /api/friends/:targetUserId error:', err);
    res.status(500).json({ error: 'Gagal menghapus teman.' });
  }
});

app.post('/api/reports', socialRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const { targetId, roomId, reason, details } = req.body ?? {};
    if (typeof targetId !== 'string' || !targetId.trim() || targetId.length > 80) {
      res.status(400).json({ error: 'Target pemain tidak valid.' });
      return;
    }
    const cleanTargetId = targetId.trim();
    if (cleanTargetId === user.id) {
      res.status(400).json({ error: 'Tidak dapat melaporkan diri sendiri.' });
      return;
    }
    if (!VALID_REPORT_REASONS.includes(reason as ReportReason)) {
      res.status(400).json({ error: 'Alasan laporan tidak valid.' });
      return;
    }
    const targetUser = await db.getUserById(cleanTargetId);
    if (!targetUser) {
      res.status(404).json({ error: 'Pemain target tidak ditemukan.' });
      return;
    }

    const report = await db.createReport({
      reporterId: user.id,
      reporterName: user.displayName,
      targetId: targetUser.id,
      targetName: targetUser.displayName,
      roomId: typeof roomId === 'string' ? roomId.trim().slice(0, 64) : undefined,
      reason: reason as ReportReason,
      details: typeof details === 'string' ? details.slice(0, 300) : undefined,
    });
    res.json({ report });
  } catch (err) {
    console.error('[API] POST /api/reports error:', err);
    res.status(500).json({ error: 'Gagal mengirim laporan.' });
  }
});

app.post('/api/blocks', socialRateLimit, async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const { targetId } = req.body ?? {};
    if (typeof targetId !== 'string' || !targetId.trim() || targetId.length > 80) {
      res.status(400).json({ error: 'Target pemain tidak valid.' });
      return;
    }
    const blockedUserIds = await db.blockUser(user.id, targetId.trim());
    res.json({ blockedUserIds });
  } catch (err) {
    console.error('[API] POST /api/blocks error:', err);
    res.status(500).json({ error: 'Gagal memblokir pemain.' });
  }
});

app.delete('/api/blocks/:targetId', async (req, res) => {
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    const targetId = String(req.params.targetId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Target pemain tidak valid.' });
      return;
    }
    const blockedUserIds = await db.unblockUser(user.id, targetId);
    res.json({ blockedUserIds });
  } catch (err) {
    console.error('[API] DELETE /api/blocks error:', err);
    res.status(500).json({ error: 'Gagal membuka blokir pemain.' });
  }
});

app.get('/api/admin/users', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const users = await db.listUsers(q, 60);
    res.json({ users });
  } catch (err) {
    console.error('[API] GET /api/admin/users error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
  }
});

app.post('/api/admin/inject-chips', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const { targetUserId, amount, note } = req.body ?? {};
    if (typeof targetUserId !== 'string' || !targetUserId.trim()) {
      res.status(400).json({ error: 'Pilih pengguna target terlebih dahulu.' });
      return;
    }
    if (typeof amount !== 'number' && typeof amount !== 'string') {
      res.status(400).json({ error: 'Nominal chip tidak valid.' });
      return;
    }
    const result = await db.injectChips(
      targetUserId.trim(),
      Number(amount),
      admin.id,
      typeof note === 'string' ? note : undefined,
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    const formattedDelta = `${result.delta >= 0 ? '+' : ''}${result.delta.toLocaleString('id-ID')}`;
    const notice =
      result.delta >= 0
        ? `Admin menyuntikkan ${formattedDelta} chip ke akunmu!`
        : `Saldo chip disesuaikan oleh Admin (${formattedDelta}).`;

    roomManager.notifyWalletUpdated(result.user.id, result.user.chips, notice);

    res.json({
      user: db.toPublicProfile(result.user),
      delta: result.delta,
      transaction: result.transaction,
    });
  } catch (err) {
    console.error('[API] POST /api/admin/inject-chips error:', err);
    res.status(500).json({ error: 'Gagal menyuntikkan chip.' });
  }
});

app.delete('/api/admin/users/:userId', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const targetUserId = String(req.params.userId || '').trim();
    if (!targetUserId) {
      res.status(400).json({ error: 'ID pengguna tidak valid.' });
      return;
    }

    const result = await db.deleteUser(targetUserId, admin.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    roomManager.forceKickUser(
      result.deletedUser.id,
      'Akun kamu telah dihapus oleh Admin.',
    );

    res.json({
      ok: true,
      deletedUserId: result.deletedUser.id,
      displayName: result.deletedUser.displayName,
      username: result.deletedUser.username,
    });
  } catch (err) {
    console.error('[API] DELETE /api/admin/users/:userId error:', err);
    res.status(500).json({ error: 'Gagal menghapus akun pengguna.' });
  }
});

app.get('/api/admin/reports', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const reports = await db.listReports(60);
    res.json({ reports });
  } catch (err) {
    console.error('[API] GET /api/admin/reports error:', err);
    res.status(500).json({ error: 'Gagal memuat daftar laporan.' });
  }
});

app.patch('/api/admin/reports/:id', async (req, res) => {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const status = req.body?.status as PlayerReport['status'];
    if (!VALID_REPORT_STATUSES.includes(status)) {
      res.status(400).json({ error: 'Status laporan tidak valid.' });
      return;
    }
    const updated = await db.updateReportStatus(String(req.params.id), status);
    if (!updated) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    res.json({ report: updated });
  } catch (err) {
    console.error('[API] PATCH /api/admin/reports error:', err);
    res.status(500).json({ error: 'Gagal memperbarui laporan.' });
  }
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: roomManager.listPublicRooms() });
});

app.get('/api/leaderboard', async (req, res) => {
  try {
    const rawPeriod = typeof req.query.period === 'string' ? req.query.period.toLowerCase() : 'all';
    const period: LeaderboardPeriod =
      rawPeriod === 'daily' || rawPeriod === 'weekly' ? rawPeriod : 'all';
    const rawGame = typeof req.query.game === 'string' ? req.query.game.toLowerCase() : 'all';
    const game: 'all' | 'capsa' | 'holdem' =
      rawGame === 'capsa' || rawGame === 'holdem' ? rawGame : 'all';
    const leaderboard = await db.getMultiplayerLeaderboard(25, period, game);
    res.json({ period, game, leaderboard });
  } catch (err) {
    console.error('[API] GET /api/leaderboard error:', err);
    res.status(500).json({ error: 'Gagal memuat papan peringkat.' });
  }
});

function resolveWebDistDir(): string | null {
  const currentFile = fileURLToPath(import.meta.url);
  const serverDir = path.resolve(path.dirname(currentFile), '..');
  const candidates = [
    path.resolve(serverDir, '../web/dist'),
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

const webDistDir = resolveWebDistDir();
if (webDistDir) {
  app.use(
    express.static(webDistDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Service-Worker-Allowed', '/');
        } else if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
  console.log(`[Arxenova Server] Serving static web frontend from ${webDistDir}`);
}

io.use((socket, next) => {
  const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
  if (!token) {
    next(new Error('UNAUTHORIZED'));
    return;
  }
  authService
    .verifyToken(token)
    .then((user) => {
      if (!user) {
        next(new Error('UNAUTHORIZED'));
        return;
      }
      socket.data.user = user;
      next();
    })
    .catch(() => next(new Error('UNAUTHORIZED')));
});

io.on('connection', (socket) => {
  const user = socket.data.user as StoredUser;
  roomManager.handleConnection(socket, user);
});

async function bootstrap(): Promise<void> {
  await db.init();
  await authService.ensureAdminAccount();

  httpServer.listen(PORT, () => {
    console.log(
      `[Arxenova Server] Listening on http://localhost:${PORT} (db=${db.getEngineMode()})`,
    );
  });
}

bootstrap().catch((err) => {
  console.error('[Arxenova Server] Fatal startup error:', err);
  process.exit(1);
});
