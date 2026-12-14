import { Database } from '../store/database.js';
import { AuthService } from '../auth/authService.js';

/**
 * Standalone database initializer:
 * - Creates the target PostgreSQL database (default: arxenova_cards) if it does not exist yet
 * - Creates all tables & indexes (users, wallet_transactions, reports, user_blocks)
 * - Seeds the Admin account from ADMIN_EMAIL / ADMIN_PASSWORD
 */
async function main(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    console.error('[DB:INIT] DATABASE_URL belum diset. Contoh:');
    console.error('  DATABASE_URL=postgresql://postgres:<PASSWORD>@10.8.140.69:5432/arxenova_cards');
    process.exit(1);
  }

  const db = new Database();
  const auth = new AuthService(db);

  try {
    await db.init();
    await auth.ensureAdminAccount();
    console.log(`[DB:INIT] Selesai! Database "${db.getDatabaseName()}" siap digunakan.`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[DB:INIT] Gagal inisialisasi database:', err);
  process.exit(1);
});
