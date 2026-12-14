# Panduan & Prompt Audio ElevenLabs — Arxenova Capsa Banting

Semua file `.mp3` di `apps/web/public/sfx/` sudah dipetakan langsung ke kode `apps/web/src/lib/sound.ts`.

---

## Status File di `apps/web/public/sfx/`

| File | Status | Jenis | Keterangan |
|---|---|---|---|
| `deal.mp3` | Sudah ada | SFX | Membagikan 13 kartu |
| `play.mp3` | Sudah ada | SFX | Lempar kartu Single (dan fallback Pair) |
| `triple.mp3` | Sudah ada | SFX | Triple |
| `straight.mp3` | Sudah ada | Voice Over | Straight |
| `flush.mp3` | Sudah ada | Voice Over | Flush |
| `fullhouse.mp3` | Sudah ada | Voice Over | Full House |
| `4ofakind.mp3` | Sudah ada | Voice Over | 4 of a Kind |
| `straight-flush.mp3` | Sudah ada | Voice Over | Straight Flush |
| `royal-flush.mp3` | Sudah ada | Voice Over | Royal Flush |
| `pass-type-1.mp3` & `pass-type-2.mp3` | Sudah ada | Voice Over (Acak) | Diputar otomatis secara acak saat pemain atau bot melakukan Pass |
| `show-card.mp3` | Sudah ada | **SFX Dramatis / Serem** | Show Kartu spesial |
| `joker.mp3` | Sudah ada | **Voice Over Joker** | Saat kartu Joker dimainkan (kalahkan semua kombinasi) |
| `menu-click.mp3` | Opsional | SFX Klik Menu UI | Bunyi klik lembut setiap tombol menu (fallback synth sudah aktif otomatis) |
| `enter-game.mp3` | Opsional | SFX Masuk Game / Meja | Bunyi berbeda & megah saat klik chip/mulai masuk meja (fallback synth sudah aktif otomatis) |
| `countdown.mp3` | Opsional | SFX Countdown (`5..1`) | Bunyi hitung mundur sebelum mulai (fallback chime bertingkat sudah aktif otomatis) |
| `countdown-go.mp3` | Opsional | SFX Mulai / GO | Bunyi tepat setelah angka `1` selesai (fallback chord cerah sudah aktif otomatis) |
| `table-reset.mp3` | Opsional | Voice Over / SFX | Meja bersih / Banting (fallback synth aktif jika belum ada) |
| `win.mp3` | Opsional | Voice Over / SFX | Menang ronde (fallback synth aktif jika belum ada) |

---

## Prompt ElevenLabs SFX untuk `show-card.mp3` (Durasi Agak Panjang & Nuansa Serem / Intimidatif)

Gunakan tab **ElevenLabs Sound Effects (Text-to-SFX)**:
- **Durasi:** `3.0s` – `3.5s`
- **Prompt Influence:** `0.5` – `0.6`
- **Nama file simpan:** `apps/web/public/sfx/show-card.mp3`

### Opsi 1 — Sinematik Intimidatif / "Boss Card Reveal" (Rekomendasi Utama)
```text
Dark ominous cinematic card reveal sound effect, starting with a tense low sub-bass swell and eerie metallic blade unsheathing shimmer, followed by a heavy thunderous dramatic brass braaam impact hit and lingering chilling dark resonance, sinister boss flex atmosphere, clean studio sound design
```

### Opsi 2 — Horor Misterius / "Cursed Card" (Lebih Serem & Merinding)
```text
Creepy sinister playing card reveal sound effect, eerie suspenseful high-pitched bowed metal screech rising over a deep dark rumble, snapping into a sharp haunting bell toll and heavy ominous bass drop with chilling echoing tail, intense intimidating mood, studio quality SFX
```

### Opsi 3 — Gelap & Elegan (Kasino High-Stakes / Anime Duel)
```text
Dramatic intimidating anime card showdown reveal SFX, rapid sharp metallic card flash whoosh building into a dark resonant gong and deep ominous bass thud with electric dark energy hum trailing off, menacing high-stakes tension, crisp studio mix
```

---

## Prompt Voice Over ElevenLabs untuk `joker.mp3` (Tab Text to Speech)

Simpan hasil generate sebagai **`apps/web/public/sfx/joker.mp3`**.
Setting: gunakan suara announcer yang sama dengan `straight.mp3` – `royal-flush.mp3` (Stability `0.30–0.40`, Style Exaggeration `0.65–0.75` agar lebih ekspresif/tengil).

### Versi Inggris / Global
- **Eleven v3 (dengan tag ekspresi):**
  - Opsi A (Tengil & Serem): `[mischievous, dramatic chuckle] Ha! Joker!!`
  - Opsi B (Tegas & Epik): `[intense, booming, dramatic] The Joker!! Unstoppable!`
  - Opsi C (Singkat & Nendang): `[sinister, excited] Joker!!`
- **Multilingual v2 (teks bersih):**
  - `Joker! Unstoppable!` atau cukup `Joker!!`

### Versi Indonesia (Opsional)
- **Eleven v3:** `[mischievous, hyped] Haha! Kartu Joker!!`
- **Multilingual v2:** `Kartu Joker! Hajar semua!`
