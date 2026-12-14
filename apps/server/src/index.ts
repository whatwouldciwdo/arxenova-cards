import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { ClientToServerEvents, ServerToClientEvents } from '@arxenova/engine';
import { Database } from './store/database.js';
import { AuthService } from './auth/authService.js';
import { RoomManager } from './rooms/roomManager.js';

const PORT = Number(process.env.PORT || 4000);
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

const app = express();
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

const db = new Database();
const authService = new AuthService(db);

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: CORS_ORIGIN },
});

const roomManager = new RoomManager(io, db);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'arxenova-card-games-server', timestamp: Date.now() });
});

// Auth routes
app.post('/api/auth/guest', (req, res) => {
  const { displayName } = req.body ?? {};
  const result = authService.loginAsGuest(typeof displayName === 'string' ? displayName : undefined);
  res.json(result);
});

app.post('/api/auth/register', (req, res) => {
  const { displayName, email, password, isAdultConfirmed } = req.body ?? {};
  const result = authService.registerWithEmail({
    displayName: String(displayName ?? ''),
    email: String(email ?? ''),
    password: String(password ?? ''),
    isAdultConfirmed: Boolean(isAdultConfirmed),
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ token: result.token, user: result.user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  const result = authService.loginWithEmail({
    email: String(email ?? ''),
    password: String(password ?? ''),
  });
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }
  res.json({ token: result.token, user: result.user });
});

app.post('/api/auth/google', (_req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) {
    res.status(501).json({
      error:
        'Google Sign-In belum dikonfigurasi di server (set GOOGLE_CLIENT_ID di .env). Gunakan login Tamu atau Email.',
    });
    return;
  }
  res.status(501).json({ error: 'Google token verification placeholder.' });
});

// Helper to authenticate REST bearer token
function requireUser(req: express.Request, res: express.Response) {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : '';
  const user = token ? authService.verifyToken(token) : null;
  if (!user) {
    res.status(401).json({ error: 'Sesi tidak valid. Silakan login kembali.' });
    return null;
  }
  return user;
}

app.get('/api/me', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  res.json({ user: db.toPublicProfile(user) });
});

app.post('/api/wallet/daily-bonus', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const result = db.claimDailyBonus(user.id);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ user: db.toPublicProfile(result.user), added: result.added });
});

app.post('/api/wallet/refill', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const result = db.claimBankruptcyRefill(user.id);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ user: db.toPublicProfile(result.user), added: result.added });
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: roomManager.listPublicRooms() });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({ leaderboard: db.getMultiplayerLeaderboard(25) });
});

// Socket.IO auth middleware
io.use((socket, next) => {
  const token = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
  const user = token ? authService.verifyToken(token) : null;
  if (!user) {
    next(new Error('UNAUTHORIZED'));
    return;
  }
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user;
  roomManager.handleConnection(socket, user);
});

httpServer.listen(PORT, () => {
  console.log(`[Arxenova Server] Listening on http://localhost:${PORT}`);
});
