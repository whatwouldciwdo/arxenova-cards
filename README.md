# Arxenova Card Games

Platform game kartu berbasis web (**Capsa Banting** gaya Big Two, dengan fondasi siap untuk **Texas Hold'em Poker**). Seluruh chip bersifat virtual tanpa taruhan uang asli.

## Struktur Monorepo

- `packages/engine` (`@arxenova/engine`): Pure TypeScript game engine, CSPRNG Fisher-Yates shuffle, validator & pembanding kombinasi Capsa Banting, generator Petunjuk (Hint), Bot AI (Mudah/Sedang/Sulit), dan kontrak protokol WebSocket/REST.
- `apps/server` (`@arxenova/server`): Backend Express + Socket.IO server-authoritative (validasi aksi, *information hiding* kartu lawan, room vs Bot, Room Privat dengan kode undangan, Meja Publik / Quick Match, reconnect grace period, chat & filter kata, autentikasi Tamu & Email/Password).
- `apps/web` (`@arxenova/web`): Frontend Vite + React + TypeScript + Tailwind CSS (Lobi, Login/Daftar, Meja Capsa Banting interaktif, Grup Kombinasi & Petunjuk Combo, Gauge Timeout animasi, Show Kartu spesial, animasi bagikan & lempar kartu, 4-Color Deck, SFX + drop-in MP3 ElevenLabs di `apps/web/public/sfx/`, bilingual ID/EN).

## SFX ElevenLabs

Lihat panduan lengkap dan daftar prompt siap pakai di [docs/elevenlabs-sfx-prompts.md](docs/elevenlabs-sfx-prompts.md). Taruh hasil file `.mp3` di `apps/web/public/sfx/` dan aplikasi otomatis memutarnya.

## Menjalankan Lokal

```bash
npm install
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend API & WebSocket: `http://localhost:4000`

## Testing & Build

```bash
npm test       # Unit test engine + simulasi 200 ronde bot-vs-bot
npm run build  # Build engine, server, dan web
```
