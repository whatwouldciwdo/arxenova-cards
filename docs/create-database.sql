-- ============================================================================
-- Arxenova Cards — Inisialisasi Database PostgreSQL (Referensi Manual)
-- Catatan: Server Node.js & `npm run db:init` sebenarnya sudah OTOMATIS
-- membuat database `arxenova_cards` beserta semua tabel di bawah ini saat startup.
-- File ini disediakan jika ingin membuat secara manual lewat psql / pgAdmin.
-- ============================================================================

-- 1. Jalankan saat terhubung ke database default `postgres`:
CREATE DATABASE arxenova_cards;

-- 2. Setelah pindah koneksi ke database `arxenova_cards` (\c arxenova_cards):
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
  chips BIGINT NOT NULL DEFAULT 100000,
  level INT NOT NULL DEFAULT 1,
  xp INT NOT NULL DEFAULT 0,
  stats JSONB NOT NULL,
  last_daily_bonus_at TIMESTAMPTZ,
  last_refill_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username)) WHERE username IS NOT NULL;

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
CREATE INDEX IF NOT EXISTS idx_match_records_lb ON match_records (is_multiplayer, game_type, played_at DESC);
