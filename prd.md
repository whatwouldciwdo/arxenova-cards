# PRD — Platform Game Kartu Web: Texas Hold'em & Capsa Banting

| Item | Detail |
|---|---|
| Versi | 0.1 (Draft) |
| Tanggal | 14 Desember 2026 |
| Platform | Web (desktop & mobile browser, responsif) |
| Status | Draft untuk review |

---

## 1. Ringkasan

Membangun aplikasi game kartu berbasis web yang memuat dua game:

1. **Texas Hold'em Poker**
2. **Capsa Banting** (gameplay mengacu pada game "New Big2": 13 kartu per pemain, siapa yang habis kartu lebih dulu menang)

Setiap game bisa dimainkan melawan **bot** (single-player) maupun **pemain lain secara real-time** (multiplayer). Seluruh chip/koin bersifat **virtual** tanpa nilai uang.

## 2. Latar Belakang & Tujuan

**Masalah:** Pemain game kartu kasual di Indonesia umumnya bermain lewat aplikasi mobile. Belum banyak opsi berbasis web yang ringan, tanpa instalasi, dan bisa langsung dimainkan bersama teman.

**Tujuan produk**
- Pemain bisa mulai bermain kurang dari 30 detik setelah membuka situs (termasuk mode tamu).
- Pengalaman bermain mulus, adil, dan tidak bisa dicurangi.
- Bot cukup pintar dan menyenangkan, sehingga pemain tidak pernah menunggu lobi kosong.
- Fondasi arsitektur mudah ditambah game kartu baru (Domino, Remi, dll.).

**Non-goals (v1)**
- Taruhan uang asli, top-up uang nyata, atau penarikan hadiah dalam bentuk apa pun.
- Aplikasi native iOS/Android (v1 cukup PWA).
- Turnamen berskala besar dan streaming/spectator publik.
- Voice chat.

## 3. Catatan Hukum & Kepatuhan

- Di Indonesia, perjudian dilarang. Produk ini **hanya memakai chip virtual**: tidak ada pembelian chip dengan uang asli, tidak ada penukaran chip menjadi uang/barang bernilai.
- Tampilkan disclaimer "Game hiburan, tanpa taruhan uang asli" di footer, halaman daftar, dan lobi.
- Batas usia: 17+ (konfirmasi saat registrasi).
- Kebijakan privasi mengikuti UU PDP (UU No. 27/2022).
- **Perlu konsultasi hukum** sebelum menambah monetisasi apa pun (lihat bagian 14).

## 4. Target Pengguna

| Persona | Deskripsi | Kebutuhan |
|---|---|---|
| **Pemain Kasual** | 17–40 th, main saat santai di HP | Mulai cepat, aturan jelas, bot untuk latihan |
| **Pemain Sosial** | Main bersama teman/keluarga | Room privat dengan kode, chat, emoji |
| **Pemain Kompetitif** | Suka peringkat dan statistik | Leaderboard, level, statistik, matchmaking adil |

## 5. Lingkup Produk

### 5.1 Fitur Umum (Platform)

| ID | Kebutuhan | Prioritas |
|---|---|---|
| P-01 | Login sebagai **tamu** (tanpa daftar) | P0 |
| P-02 | Registrasi/login email + password, serta Google Sign-In | P0 |
| P-03 | Profil: nama, avatar, level, saldo chip, statistik | P0 |
| P-04 | Lobi: pilih game, pilih mode (Bot / Online / Room Privat) | P0 |
| P-05 | Saldo chip awal (mis. 10.000) + bonus harian + isi ulang gratis jika bangkrut (dengan cooldown) | P0 |
| P-06 | Room privat dengan kode/link undangan | P0 |
| P-07 | Matchmaking cepat (quick match) | P1 |
| P-08 | Chat teks di meja + emoji/reaksi cepat (dengan filter kata kasar) | P1 |
| P-09 | Leaderboard harian/mingguan/all-time per game | P1 |
| P-10 | Daftar teman dan undang teman | P2 |
| P-11 | Misi harian & achievement | P2 |
| P-12 | Pengaturan: suara, animasi, bahasa (ID/EN), tema meja | P1 |
| P-13 | Lapor pemain & blokir | P1 |
| P-14 | Reconnect otomatis ke meja setelah koneksi putus | P0 |
| P-15 | PWA (bisa "Add to Home Screen") | P1 |

### 5.2 Game A — Texas Hold'em Poker

**Format:** Cash game, 2–9 pemain per meja (default 6), blind tetap per meja.

**Alur ronde:** Blind → Hole cards (2 kartu) → Pre-flop → Flop (3) → Turn (1) → River (1) → Showdown.

**Aksi pemain:** Fold, Check, Call, Bet, Raise, All-in.

**Aturan inti (wajib diimplementasikan)**
- Posisi dealer button berputar searah jarum jam; small blind & big blind otomatis.
- Format taruhan: **No-Limit** (v1). Pot-Limit/Fixed-Limit di versi berikutnya.
- Minimal raise = besar bet/raise sebelumnya pada ronde tersebut.
- Dukungan **side pot** untuk situasi multi all-in.
- Penilaian tangan terbaik 5 kartu dari 7: Royal Flush > Straight Flush > Four of a Kind > Full House > Flush > Straight > Three of a Kind > Two Pair > One Pair > High Card. Seri → pot dibagi; kickers dihitung.
- Heads-up (2 pemain): dealer = small blind.
- Timer giliran (default 20 detik + time bank 30 detik). Timeout → auto check/fold.
- Pemain bisa **sit out**, top-up chip, dan leave table kapan saja di antara ronde.
- Buy-in min/maks per meja (mis. 20–100 big blind).

| ID | Kebutuhan | Prioritas |
|---|---|---|
| TH-01 | Mesin aturan Hold'em lengkap (blind, taruhan, side pot, showdown) | P0 |
| TH-02 | Evaluator tangan teruji (unit test dengan kasus edge: split pot, kicker, wheel straight A-2-3-4-5) | P0 |
| TH-03 | UI meja: kartu komunal, pot, posisi kursi, tombol aksi, slider bet, tombol cepat (½ pot, pot, all-in) | P0 |
| TH-04 | Kartu lawan tersembunyi sampai showdown; server tidak pernah mengirim kartu lawan sebelum waktunya | P0 |
| TH-05 | Riwayat tangan (hand history) terakhir | P1 |
| TH-06 | Opsi "run it twice" | P3 |
| TH-07 | Mode Sit & Go / turnamen kecil | P2 |

### 5.3 Game B — Capsa Banting

> **Asumsi:** "Capsa Banting" di sini adalah varian shedding game ala **Big Two** (seperti di New Big2), bukan Capsa Susun (3-5-5). Jika yang dimaksud berbeda, lihat bagian 15 (Pertanyaan Terbuka).

**Format:** 4 pemain per meja (kombinasi manusia dan bot). Satu dek 52 kartu, tiap pemain mendapat 13 kartu.

**Tujuan:** Menjadi pemain pertama yang menghabiskan seluruh kartu.

**Urutan kartu (rendah → tinggi):** 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, **2** (2 tertinggi).

**Urutan jenis (rendah → tinggi):** ♦ Wajik < ♣ Keriting < ♥ Hati < ♠ Sekop (dapat dikonfigurasi, lihat bagian 15).

**Kombinasi yang sah**
| Kombinasi | Jumlah kartu | Keterangan |
|---|---|---|
| Single | 1 | Kartu tunggal |
| Pair | 2 | Dua kartu angka sama |
| Triple | 3 | Tiga kartu angka sama |
| Straight | 5 | Lima kartu berurutan (aturan A-2 mengikuti konfigurasi) |
| Flush | 5 | Lima kartu satu jenis |
| Full House | 5 | Triple + pair |
| Four of a Kind | 5 | Empat kartu sama + 1 kartu bebas |
| Straight Flush | 5 | Straight sekaligus flush (tertinggi) |

Urutan kombinasi 5 kartu: Straight < Flush < Full House < Four of a Kind < Straight Flush.

**Alur permainan**
1. Pemain yang memegang **3♦** memulai ronde pertama (wajib memasukkan 3♦ dalam kombinasi pertama). Ronde berikutnya: pemenang ronde sebelumnya memulai.
2. Pemain berikutnya (searah jarum jam) harus **mengalahkan** kombinasi di meja dengan jenis kombinasi dan jumlah kartu yang sama, tetapi nilai lebih tinggi, atau **pass**.
3. Jika semua pemain lain pass, pemain terakhir yang bermain "membanting" (menguasai meja) dan memulai putaran baru dengan kombinasi bebas.
4. Pemain yang pass tidak bisa masuk lagi sampai putaran meja berganti (aturan standar; dapat dikonfigurasi).
5. Ronde berakhir ketika satu pemain kehabisan kartu.

**Skor & chip (default, dapat dikonfigurasi)**
- Pemenang menerima chip dari tiap pemain lain sesuai jumlah **sisa kartu** mereka × nilai dasar meja.
- Pengali penalti: sisa ≥ 10 kartu ×2, sisa 13 kartu (tidak pernah main) ×3.
- Bonus **instan menang** (mis. Naga/Dragon: 13 kartu berurutan, empat kartu "2") sebagai aturan opsional, bisa diaktifkan per meja.

| ID | Kebutuhan | Prioritas |
|---|---|---|
| CB-01 | Mesin aturan Capsa Banting lengkap (validasi kombinasi, perbandingan, giliran, pass, reset meja) | P0 |
| CB-02 | Validator & pembanding kombinasi dengan unit test menyeluruh | P0 |
| CB-03 | UI tangan pemain: sort otomatis, multi-select kartu, tombol Play / Pass / Hint / Sort | P0 |
| CB-04 | Tombol **Hint** (sarankan kombinasi valid terkecil yang bisa mengalahkan) | P1 |
| CB-05 | Auto-pass jika tidak ada kombinasi yang bisa mengalahkan (opsional di pengaturan) | P1 |
| CB-06 | Animasi kartu dibanting ke tengah meja + efek suara | P1 |
| CB-07 | Aturan variasi per meja (urutan jenis, A-2-3 straight, bonus instan) | P2 |
| CB-08 | Replay ronde | P3 |

### 5.4 Mode Permainan

| Mode | Deskripsi | Prioritas |
|---|---|---|
| **vs Bot** | Main offline-like melawan 1–3 bot (Capsa) atau 1–8 bot (Poker); pilih tingkat kesulitan. Tidak mempengaruhi leaderboard online (atau leaderboard terpisah). | P0 |
| **Quick Match** | Dimasukkan otomatis ke meja online sesuai tier chip; kursi kosong diisi bot setelah timeout (mis. 15 detik) dengan label jelas "BOT" | P1 |
| **Room Privat** | Buat room, bagikan kode, atur aturan, bot bisa mengisi kursi kosong | P0 |
| **Meja Publik** | Daftar meja terbuka dengan filter blind/buy-in | P1 |

### 5.5 Sistem Bot

- **Transparansi:** Bot selalu diberi label di UI. Tidak ada bot yang menyamar sebagai manusia.
- **Tingkat kesulitan:** Mudah, Sedang, Sulit.
- **Karakter:** Nama dan avatar unik; gaya main berbeda (agresif, konservatif) agar variatif.
- **Waktu berpikir:** Delay acak 0,8–3 detik supaya terasa natural.
- **Fairness:** Bot **tidak boleh melihat** kartu pemain lain maupun urutan dek; hanya memakai informasi publik + kartunya sendiri.
- **Bot Texas Hold'em**
  - Mudah: aturan heuristik sederhana (kekuatan tangan awal, kadang bluff acak).
  - Sedang: perhitungan equity (Monte Carlo ringan), pot odds, posisi.
  - Sulit: equity + range lawan sederhana, bluff terkontrol, size taruhan adaptif.
- **Bot Capsa Banting**
  - Mudah: main kombinasi valid terendah secara acak.
  - Sedang: merencanakan pemecahan tangan (hand partition), menyimpan kombinasi kuat.
  - Sulit: menghitung kartu yang sudah keluar, memperkirakan sisa kartu lawan, mengatur kapan membanting atau pass.
- Bot dijalankan di **server** (agar konsisten, tidak bisa dimanipulasi klien), dan sebagai modul terpisah sehingga bisa di-upgrade (heuristik → Monte Carlo/ISMCTS).
- Bot menggantikan pemain yang **disconnect** terlalu lama (mode "autopilot" sementara).

## 6. Pengalaman Pengguna (UX)

**Alur utama**
1. Buka situs → "Main sebagai Tamu" atau Login.
2. Lobi → pilih **Texas Hold'em** atau **Capsa Banting**.
3. Pilih mode (vs Bot / Online / Room Privat) → atur meja → masuk.
4. Bermain → hasil ronde → lanjut / keluar meja.

**Prinsip desain**
- Mobile-first (landscape untuk meja, portrait tetap bisa dipakai di lobi).
- Tombol aksi besar dan mudah dijangkau jempol.
- Animasi cepat (<300 ms per aksi) dan bisa dimatikan.
- Aksesibilitas: kontras warna memadai, ukuran kartu bisa diperbesar, mode buta warna untuk jenis kartu (pola/ikon), dukungan keyboard di desktop.
- Tutorial singkat interaktif untuk setiap game (aturan + contoh tangan) dan halaman "Cara Bermain".
- Bahasa: Indonesia (default) dan Inggris.

**Layar utama:** Splash/Login, Lobi, Daftar Meja, Meja Poker, Meja Capsa, Profil, Leaderboard, Pengaturan, Tutorial.

## 7. Arsitektur Teknis (Usulan)

| Lapisan | Usulan |
|---|---|
| Frontend | React + TypeScript (Next.js atau Vite), Tailwind CSS, rendering meja dengan Canvas/PixiJS **atau** DOM+CSS animation (Framer Motion) |
| State klien | Zustand / Redux Toolkit; klien hanya menampilkan state yang dikirim server |
| Realtime | WebSocket (Socket.IO atau **Colyseus** sebagai framework room-based) |
| Backend | Node.js + TypeScript (NestJS/Fastify) |
| Game engine | Paket TypeScript terpisah (pure logic, tanpa I/O) dipakai bersama oleh server dan tes; deterministik dengan seed untuk replay/debug |
| Database | PostgreSQL (user, saldo, riwayat, statistik) |
| Cache/Pub-Sub | Redis (sesi, presence, matchmaking, rate limiting, skalabilitas multi-instance) |
| Auth | JWT + refresh token; OAuth Google; sesi tamu dengan token anonim |
| Infrastruktur | Docker, CI/CD (GitHub Actions), deploy ke cloud (mis. AWS/GCP/Fly.io), CDN untuk aset |
| Observability | Logging terstruktur, metrik (Prometheus/Grafana), error tracking (Sentry) |

**Prinsip arsitektur**
- **Server-authoritative:** semua aturan, validasi aksi, pengocokan, dan pembagian kartu terjadi di server. Klien hanya mengirim *intent* ("raise 400", "play [3♦,3♣]").
- **Information hiding:** server hanya mengirim data yang boleh dilihat tiap pemain (kartu sendiri + info publik).
- **Pengocokan:** Fisher–Yates dengan CSPRNG (`crypto.randomInt`/`crypto.getRandomValues`), bukan `Math.random()`.
- **State machine** eksplisit per game (mis. XState) agar transisi giliran mudah diuji.
- **Idempotensi & urutan:** setiap aksi membawa `actionId` dan nomor versi state; aksi usang ditolak.
- **Reconnect:** state meja bisa dipulihkan dari server dalam hitungan detik; grace period 60 detik sebelum diganti bot/auto-fold.
- **Event sourcing ringan:** simpan log aksi tiap tangan untuk audit, replay, dan penanganan sengketa.

**Contoh kontrak pesan WebSocket (ringkas)**
```
C→S  { type: "join_table", tableId }
C→S  { type: "poker.action", actionId, action: "raise", amount: 400 }
C→S  { type: "capsa.play", actionId, cards: ["3D","3C"] }
C→S  { type: "capsa.pass", actionId }
S→C  { type: "state", version, tableState }   // sudah difilter per pemain
S→C  { type: "event", name: "hand_result", data: {...} }
```

## 8. Model Data (Ringkas)

- **users**: id, tipe (guest/registered), display_name, avatar, email, created_at, last_login
- **wallets**: user_id, chips, updated_at
- **wallet_transactions**: id, user_id, delta, reason (win/loss/bonus/refill), ref_id, created_at
- **tables**: id, game_type, config (blind/aturan), visibility, status
- **hands/rounds**: id, table_id, seed_commit, action_log (JSON), result (JSON), started_at, ended_at
- **player_stats**: user_id, game_type, rounds_played, rounds_won, biggest_win, win_rate, elo/rating
- **reports**: id, reporter_id, target_id, reason, status
- **friends**, **achievements**, **daily_missions** (P2)

## 9. Kebutuhan Non-Fungsional

| Kategori | Target |
|---|---|
| Latensi aksi (klien → server → broadcast) | p95 < 150 ms dalam satu region |
| Waktu muat awal | < 3 dtk di 4G, bundle awal < 1 MB (gzip) |
| FPS animasi | 60 fps di perangkat menengah (target 30 fps minimum di low-end) |
| Ketersediaan | 99,5% (v1) |
| Skalabilitas | v1: 2.000 pemain bersamaan; desain horizontal scaling untuk 20.000+ |
| Keamanan | HTTPS/WSS, validasi input sisi server, rate limiting, proteksi XSS/CSRF, hashing password (argon2/bcrypt) |
| Anti-curang | Server-authoritative, deteksi multi-akun/kolusi dasar, pelaporan pemain, log audit |
| Kompatibilitas | Chrome, Safari, Firefox, Edge (2 versi terakhir); iOS 15+, Android 9+ |
| Privasi | Minimasi data pribadi, opsi hapus akun, persetujuan kebijakan privasi |
| Testing | Unit test engine ≥ 90% coverage; test simulasi ribuan ronde bot-vs-bot; e2e (Playwright); load test (k6) |

## 10. Anti-Curang & Fair Play

- Kartu tidak pernah dikirim ke klien yang tidak berhak melihatnya.
- Validasi setiap aksi di server (giliran, jumlah chip, kombinasi sah).
- Deteksi kolusi dasar: pola chip dumping antar akun, akun kembar dari IP/perangkat sama di satu meja.
- Batasi kecepatan aksi (rate limit) dan pembuatan akun tamu.
- Tombol lapor + moderasi manual; sanksi bertahap (peringatan → mute → ban).
- (Opsional lanjut) Provably fair: publikasikan hash seed sebelum ronde, buka seed setelah ronde.

## 11. Metrik Keberhasilan

| Metrik | Target 3 bulan pertama |
|---|---|
| Waktu hingga tangan/ronde pertama (new user) | < 60 dtk |
| Retensi D1 / D7 | 35% / 15% |
| Rata-rata durasi sesi | ≥ 12 menit |
| Ronde per pengguna per sesi | ≥ 6 |
| Rasio pemain yang mencoba mode multiplayer | ≥ 40% |
| Disconnect-induced abandon | < 3% |
| Crash/error rate | < 0,5% sesi |
| Aduan kecurangan terverifikasi | < 0,2% dari pemain aktif |

## 12. Rencana Rilis & Milestone

| Fase | Durasi (estimasi) | Cakupan |
|---|---|---|
| **M0 — Fondasi** | 2 minggu | Setup repo monorepo, CI/CD, desain UI/UX awal, definisi kontrak pesan, paket engine kartu (dek, shuffle, evaluator) |
| **M1 — Engine & Bot** | 4 minggu | Engine Hold'em + Capsa lengkap dengan unit test; bot level Mudah/Sedang; simulator bot-vs-bot |
| **M2 — Single-Player MVP** | 4 minggu | UI meja kedua game, mode vs Bot, login tamu, profil, saldo chip, tutorial |
| **M3 — Multiplayer** | 5 minggu | Server realtime, room privat, reconnect, chat/emoji, akun terdaftar + Google login |
| **M4 — Polish & Beta Tertutup** | 3 minggu | Quick match, lobi/meja publik, bot level Sulit, leaderboard, PWA, performa & keamanan, load test |
| **M5 — Rilis Publik v1.0** | 1 minggu | Hardening, monitoring, kebijakan hukum/privasi, peluncuran |

Total estimasi: **± 19 minggu** (tim kecil: 2 FE, 2 BE, 1 desainer, 1 QA). Estimasi perlu divalidasi setelah M0.

**Rilis pasca-v1:** teman & undangan, misi/achievement, turnamen Sit & Go, variasi aturan Capsa, Pot-Limit poker, event musiman, tema kartu/meja kosmetik.

## 13. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Status hukum perjudian/chip virtual | Tinggi | Chip tanpa nilai uang, tanpa jual-beli/penukaran; konsultasi hukum sebelum monetisasi |
| Lobi sepi pada awal peluncuran | Tinggi | Bot pengisi kursi dengan label jelas, room privat, quick match dengan fallback bot |
| Kecurangan/kolusi | Tinggi | Server-authoritative, log aksi, moderasi, deteksi pola |
| Latensi & koneksi seluler tidak stabil | Sedang | Reconnect cepat, timer toleran, autopilot bot, optimasi payload (delta state) |
| Bug aturan (side pot, tie-break, kombinasi) | Tinggi | Test berbasis properti, simulasi massal, kasus uji dari aturan resmi |
| Skala WebSocket | Sedang | Colyseus/Redis pub-sub, sticky session, load test sejak M3 |
| Isu hak cipta/IP dari referensi New Big2 | Sedang | Gunakan aturan umum (tidak dilindungi), **aset, nama, UI, dan audio orisinal**; jangan menyalin aset game referensi |
| Toksisitas di chat | Sedang | Filter kata, mute/blokir/lapor, opsi nonaktifkan chat |

## 14. Monetisasi (Opsional, Dibahas Terpisah)

Untuk v1 **tanpa monetisasi**. Opsi masa depan yang aman secara konsep (setelah tinjauan hukum): kosmetik non-kompetitif (tema meja, sampul kartu, avatar), langganan tanpa iklan, iklan reward non-intrusif. **Tidak ada** pembelian chip dengan uang asli atau fitur penukaran chip.

## 15. Keputusan Produk (Final dari Pertanyaan Terbuka)

1. **Definisi "Capsa Banting":** Big Two / shedding game (13 kartu, habis duluan menang). Fokus pembangunan awal di Capsa Banting dulu, baru Texas Hold'em.
2. **Urutan jenis kartu, putaran & Straight:** ♦ < ♣ < ♥ < ♠, putaran giliran **berlawanan arah jarum jam** (counter-clockwise). Straight yang sah adalah `3-4-5-6-7` sampai `J-Q-K-A-2` (termasuk `10-J-Q-K-A`). **Tidak ada** aturan straight `A-2-3-4-5` maupun `2-3-4-5-6`.
3. **Bonus instan menang & aturan khusus New Big2:** **Aktif** secara default — **Naga/Dragon** (13 kartu berurutan), **Empat kartu `2`**, **Bomb** (`Pair 2` melawan `Four of a Kind` ke atas langsung menang ronde), **Kartu Joker langka** (maks. 1 di meja, mengalahkan kombinasi apa pun), dan **Pre-Play Show Off ×2**.
4. **Poker turnamen:** v1 cash game; menu turnamen bisa disiapkan nanti.
5. **Login & Auth:** Mode tamu + registrasi email & password (tanpa OTP email) + opsi Google Sign-In.
6. **Wilayah operasi:** Global (dukungan bahasa ID & EN).
7. **Leaderboard:** Hanya dari pertandingan **multiplayer** (tidak termasuk vs bot).
8. **Target tim/anggaran/tenggat:** Fleksibel, dibangun bertahap full-stack (monorepo: Vite + React + Tailwind, Node.js + Socket.IO, Shared TypeScript Engine).

## 16. Lampiran

### A. Peringkat Tangan Poker (Tinggi → Rendah)
1. Royal Flush
2. Straight Flush
3. Four of a Kind
4. Full House
5. Flush
6. Straight
7. Three of a Kind
8. Two Pair
9. One Pair
10. High Card

### B. Kriteria Penerimaan Umum (Definition of Done)
- Seluruh kebutuhan P0 lulus uji fungsional dan e2e.
- Engine game lulus simulasi ≥ 100.000 ronde tanpa pelanggaran aturan/inkonsistensi chip (total chip konstan).
- Tidak ada kebocoran kartu tersembunyi pada payload jaringan (diverifikasi lewat inspeksi paket otomatis).
- Pemulihan koneksi berhasil dalam < 5 detik pada pengujian jaringan buruk (throttling).
- Tutorial dapat diselesaikan oleh pemain baru tanpa bantuan pada uji kegunaan (≥ 80% berhasil).
