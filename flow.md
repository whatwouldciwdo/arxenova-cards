# Flow Diagram — Platform Game Kartu Web

Diagram dalam format Mermaid, mengacu pada `prd.md`.

---

## 1. User Flow Utama

```mermaid
flowchart TD
    A([Buka Situs]) --> B{Sudah login?}
    B -- Belum --> C[Pilih: Main sebagai Tamu / Login / Daftar]
    C --> D[Autentikasi]
    B -- Sudah --> E
    D --> E[Lobi]
    E --> F{Pilih Game}
    F -- Texas Hold'em --> G[Pilih Mode]
    F -- Capsa Banting --> G
    G --> H{Mode?}
    H -- vs Bot --> I[Atur bot: jumlah dan level]
    H -- Quick Match --> J[Matchmaking]
    H -- Room Privat --> K[Buat Room atau Masukkan Kode]
    H -- Meja Publik --> L[Daftar Meja dan Filter]
    I --> M[Masuk Meja]
    J --> M
    K --> M
    L --> M
    M --> N[Bermain]
    N --> O[Hasil Ronde]
    O --> P{Lanjut?}
    P -- Ya --> N
    P -- Tidak --> Q[Keluar Meja]
    Q --> E
```

---

## 2. Alur Satu Tangan Texas Hold'em

```mermaid
flowchart TD
    A([Mulai Tangan]) --> B[Putar dealer button]
    B --> C[Pasang Small Blind dan Big Blind]
    C --> D[Server kocok dek dan bagikan 2 hole cards]
    D --> E[Ronde taruhan Pre-flop]
    E --> F{Tersisa lebih dari 1 pemain?}
    F -- Tidak --> Z[Pemain terakhir menang pot]
    F -- Ya --> G[Flop: buka 3 kartu]
    G --> H[Ronde taruhan Flop]
    H --> I{Tersisa lebih dari 1 pemain?}
    I -- Tidak --> Z
    I -- Ya --> J[Turn: buka 1 kartu]
    J --> K[Ronde taruhan Turn]
    K --> L{Tersisa lebih dari 1 pemain?}
    L -- Tidak --> Z
    L -- Ya --> M[River: buka 1 kartu]
    M --> N[Ronde taruhan River]
    N --> O{Tersisa lebih dari 1 pemain?}
    O -- Tidak --> Z
    O -- Ya --> P[Showdown: buka kartu dan evaluasi tangan]
    P --> Q[Bagi main pot dan side pot]
    Q --> R
    Z --> R[Update chip dan simpan hand history]
    R --> S([Tangan Berikutnya])
```

### 2a. Giliran Aksi Pemain Poker

```mermaid
flowchart TD
    A([Giliran pemain]) --> B[Mulai timer 20 detik]
    B --> C{Ada bet aktif?}
    C -- Tidak --> D[Pilihan: Check / Bet / All-in / Fold]
    C -- Ya --> E[Pilihan: Call / Raise / All-in / Fold]
    D --> F{Aksi diterima sebelum timeout?}
    E --> F
    F -- Ya --> G[Server validasi aksi]
    F -- Tidak --> H{Time bank tersedia?}
    H -- Ya --> I[Pakai time bank 30 detik] --> F
    H -- Tidak --> J[Auto Check atau Fold]
    G --> K{Valid?}
    K -- Tidak --> L[Tolak dan minta aksi ulang] --> B
    K -- Ya --> M[Update pot dan state, broadcast]
    J --> M
    M --> N([Giliran pemain berikutnya])
```

---

## 3. Alur Satu Ronde Capsa Banting

```mermaid
flowchart TD
    A([Mulai Ronde]) --> B[Server kocok dek 52 kartu]
    B --> C[Bagikan 13 kartu ke tiap dari 4 pemain]
    C --> D{Ronde pertama?}
    D -- Ya --> E[Pemegang 3 Wajik mulai, wajib pakai 3 Wajik]
    D -- Tidak --> F[Pemenang ronde sebelumnya mulai]
    E --> G[Pemain mainkan kombinasi bebas]
    F --> G
    G --> H{Kartu habis?}
    H -- Ya --> Z
    H -- Tidak --> I[Giliran pemain berikutnya]
    I --> J{Pemain masih aktif di putaran ini?}
    J -- Tidak --> I
    J -- Ya --> K{Bisa dan mau mengalahkan kombinasi di meja?}
    K -- Ya --> L[Mainkan kombinasi sejenis yang lebih tinggi]
    K -- Tidak --> M[Pass]
    L --> N{Kartu habis?}
    N -- Ya --> Z
    N -- Tidak --> O{Semua pemain lain sudah pass?}
    M --> O
    O -- Ya --> P[Banting: pemain terakhir menguasai meja, kombinasi bebas]
    O -- Tidak --> I
    P --> G
    Z[Ronde selesai: hitung sisa kartu] --> AA[Hitung skor dan penalti, update chip]
    AA --> AB([Ronde Berikutnya atau Keluar])
```

### 3a. Validasi Kombinasi Kartu (Capsa Banting)

```mermaid
flowchart TD
    A([Pemain pilih kartu lalu tekan Play]) --> B{Jumlah kartu?}
    B -- 1 --> C[Single]
    B -- 2 --> D{Angka sama?}
    D -- Ya --> E[Pair]
    D -- Tidak --> X
    B -- 3 --> F{Angka sama?}
    F -- Ya --> G[Triple]
    F -- Tidak --> X
    B -- 5 --> H[Cek kombinasi 5 kartu]
    B -- Lainnya --> X
    H --> I{Straight Flush?}
    I -- Ya --> R5[Straight Flush]
    I -- Tidak --> J{Four of a Kind?}
    J -- Ya --> R4[Four of a Kind]
    J -- Tidak --> K{Full House?}
    K -- Ya --> R3[Full House]
    K -- Tidak --> L{Flush?}
    L -- Ya --> R2[Flush]
    L -- Tidak --> M{Straight?}
    M -- Ya --> R1[Straight]
    M -- Tidak --> X
    C --> V
    E --> V
    G --> V
    R1 --> V
    R2 --> V
    R3 --> V
    R4 --> V
    R5 --> V
    V{Meja kosong atau jenis sama dan lebih tinggi?}
    V -- Ya --> OK([Aksi diterima])
    V -- Tidak --> X([Ditolak: kombinasi tidak valid])
```

---

## 4. Matchmaking, Bot Pengisi, dan Reconnect

```mermaid
flowchart TD
    A([Pemain tekan Quick Match]) --> B[Masuk antrean sesuai game dan tier chip]
    B --> C{Meja cocok dengan kursi kosong?}
    C -- Ya --> D[Masukkan ke meja]
    C -- Tidak --> E[Tunggu hingga 15 detik]
    E --> F{Ada pemain lain?}
    F -- Ya --> D
    F -- Tidak --> G[Buat meja baru dan isi kursi kosong dengan bot berlabel BOT]
    G --> D
    D --> H([Game Berjalan])

    H --> I{Koneksi pemain putus?}
    I -- Tidak --> H
    I -- Ya --> J[Tandai disconnected, mulai grace period 60 detik]
    J --> K{Reconnect dalam 60 detik?}
    K -- Ya --> L[Pulihkan state meja ke pemain] --> H
    K -- Tidak --> M[Bot autopilot ambil alih atau auto fold]
    M --> N{Pemain kembali nanti?}
    N -- Ya --> O[Tawarkan ambil alih kursi lagi] --> H
    N -- Tidak --> P[Kursi dilepas, chip dikembalikan ke wallet]
```

---

## 5. Sequence Server-Authoritative

```mermaid
sequenceDiagram
    autonumber
    participant C as Klien Pemain
    participant S as Game Server
    participant E as Game Engine
    participant B as Bot Module
    participant D as Database
    participant O as Klien Pemain Lain

    C->>S: Kirim aksi (actionId, intent)
    S->>E: Validasi aksi terhadap state
    alt Aksi tidak valid
        E-->>S: Error
        S-->>C: Tolak aksi
    else Aksi valid
        E-->>S: State baru dan event
        S->>D: Simpan action log
        S-->>C: State terfilter untuk pemain ini
        S-->>O: State terfilter untuk pemain lain
        opt Giliran berikutnya adalah bot
            S->>B: Minta keputusan (info publik dan kartu bot saja)
            B-->>S: Aksi bot setelah delay 0.8 sampai 3 detik
            S->>E: Validasi dan terapkan aksi bot
            E-->>S: State baru
            S-->>C: Broadcast state
            S-->>O: Broadcast state
        end
        opt Ronde selesai
            S->>D: Simpan hasil, update wallet dan statistik
            S-->>C: Hasil ronde
            S-->>O: Hasil ronde
        end
    end
```

---

## 6. Arsitektur Tingkat Tinggi

```mermaid
flowchart LR
    subgraph Client["Klien Web / PWA"]
        UI[React UI]
        WS[WebSocket Client]
    end

    subgraph Backend["Backend Node.js"]
        API[REST API: Auth, Profil, Leaderboard]
        RT[Realtime Server: Room Manager]
        ENG[Game Engine: Poker dan Capsa]
        BOT[Bot Module]
        MM[Matchmaking]
    end

    subgraph Data["Data Layer"]
        PG[(PostgreSQL)]
        RD[(Redis)]
    end

    UI --> API
    UI <--> WS
    WS <--> RT
    RT --> ENG
    RT --> BOT
    RT --> MM
    BOT --> ENG
    API --> PG
    RT --> PG
    RT <--> RD
    MM <--> RD
```
