# Panduan Deploy Self-Hosting + PostgreSQL Eksternal + Cloudflare Tunnel (`cloudflared`)

Dokumen ini menjelaskan cara menjalankan **Arxenova Cards** di server self-hosting dengan domain **`arxenovasocial.com`**, **PostgreSQL eksternal (`10.8.140.69:5432`)**, dan **Cloudflare Tunnel (`cloudflared`)**.

---

## 1. Berapa Subdomain yang Dibutuhkan?

**Cukup 1 subdomain saja**, misalnya:
- **`https://cards.arxenovasocial.com`** (atau `play.arxenovasocial.com`)

Backend Express (`apps/server`) melayani **frontend React (`apps/web/dist`)**, **REST API (`/api/*`)**, dan **Socket.IO WebSocket (`/socket.io/*`)** sekaligus dari 1 port (`4000`).

---

## 2. Persiapan `.env` & Database Baru (`arxenova_cards`)

Server sudah mendukung **auto-create database PostgreSQL**:
- Begitu aplikasi dijalankan di server yang bisa mengakses `10.8.140.69:5432`, aplikasi akan mengecek apakah database `arxenova_cards` sudah ada.
- Jika belum ada (error `3D000`), aplikasi otomatis terhubung ke database `postgres` pada server yang sama, menjalankan `CREATE DATABASE "arxenova_cards"`, lalu membuat seluruh tabel (`users`, `wallet_transactions`, `reports`, `user_blocks`) dan membuat akun Admin bawaan.

### Langkah di server:
1. Clone / pull repo:
   ```bash
   git clone https://github.com/whatwouldciwdo/arxenova-cards.git
   cd arxenova-cards
   ```
2. Salin `.env.example` menjadi `.env` (atau upload file `.env` lokal Anda):
   ```bash
   cp .env.example .env
   ```
3. Pastikan isi `.env` di server sudah benar:
   - `DATABASE_URL=postgresql://postgres:<PASSWORD>@10.8.140.69:5432/arxenova_cards`
   - `JWT_SECRET` → ganti dengan string acak panjang (`openssl rand -hex 32`)
   - `ADMIN_EMAIL` & `ADMIN_PASSWORD` → kredensial Admin untuk suntik chip
   - `CORS_ORIGIN=https://cards.arxenovasocial.com`

*(Jika ingin menginisialisasi database baru secara manual sebelum menjalankan server, tersedia juga perintah `npm run db:init` atau referensi SQL manual di `docs/create-database.sql`.)*

---

## 3. Setup Cloudflare Tunnel (`cloudflared`)

### Opsi A — Jika `cloudflared` Sudah Terpasang di Host Server
1. Buka **Cloudflare Zero Trust** → **Networks** → **Tunnels** → pilih tunnel Anda → tab **Public Hostname** → **Add a public hostname**:
   - **Subdomain**: `cards`
   - **Domain**: `arxenovasocial.com`
   - **Service Type**: `HTTP`
   - **URL**: `http://127.0.0.1:4000`
2. Jalankan aplikasi via Docker Compose:
   ```bash
   docker compose up -d --build
   ```

### Opsi B — Menjalankan `cloudflared` di Dalam Docker
1. Isi `CLOUDFLARE_TUNNEL_TOKEN=...` di `.env`.
2. Di Public Hostname Cloudflare Tunnel, arahkan `cards.arxenovasocial.com` ke **`http://app:4000`**.
3. Jalankan:
   ```bash
   docker compose --profile tunnel up -d --build
   ```

---

## 4. Verifikasi Setelah Migrasi ke Server

1. Cek log startup (pastikan terlihat pesan pembuatan database `arxenova_cards` + schema & admin ready):
   ```bash
   docker compose logs -f app
   ```
2. Cek healthcheck:
   ```bash
   curl http://127.0.0.1:4000/api/health
   ```
   Respons normal menampilkan `"ok": true` dan `"db": "postgres"`.
3. Buka **`https://cards.arxenovasocial.com`**, lalu login sebagai Admin untuk menguji panel **`👑 Admin`** (Suntik Chip & Laporan Pemain).

---

## 5. Update Aplikasi & Backup PostgreSQL

### Update dari GitHub
```bash
git pull origin main
docker compose up -d --build
```

### Backup database `arxenova_cards`
```bash
pg_dump "postgresql://postgres:<PASSWORD>@10.8.140.69:5432/arxenova_cards" > backup_arxenova_cards_$(date +%Y%m%d).sql
```
