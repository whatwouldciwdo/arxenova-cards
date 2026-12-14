import { useCallback, useEffect, useState } from 'react';
import type { BotDifficulty, LeaderboardEntry, RoomSummary } from '@arxenova/engine';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { AdminModal } from './AdminModal';
import { InstallPwaButton } from './InstallPwaButton';
import { ProfileModal } from './ProfileModal';

type LobbyView = 'hub' | 'rooms' | 'bot' | 'private' | 'public' | 'leaderboard';

interface StakeChipTier {
  stake: number;
  label: string;
  tier: 'emerald' | 'sapphire' | 'crimson';
  tag: string;
}

const STAKE_CHIPS: StakeChipTier[] = [
  { stake: 1_000, label: '1K', tier: 'emerald', tag: 'Pemula' },
  { stake: 3_000, label: '3K', tier: 'emerald', tag: 'Standar' },
  { stake: 5_000, label: '5K', tier: 'emerald', tag: 'Kasual' },
  { stake: 20_000, label: '20K', tier: 'sapphire', tag: 'Menengah' },
  { stake: 50_000, label: '50K', tier: 'sapphire', tag: 'Pro' },
  { stake: 100_000, label: '100K', tier: 'sapphire', tag: 'Master' },
  { stake: 250_000, label: '250K', tier: 'crimson', tag: 'Elite' },
  { stake: 1_000_000, label: '1M', tier: 'crimson', tag: 'High' },
  { stake: 5_000_000, label: '5M', tier: 'crimson', tag: 'VIP' },
];

export function LobbyScreen() {
  const {
    user,
    token,
    lang,
    setLang,
    tableTheme,
    toggleTableTheme,
    socketConnected,
    createRoom,
    joinRoom,
    quickMatch,
    logout,
    refreshUser,
    showToast,
  } = useAppStore();

  const viewport = useViewportMode();
  const compact = viewport.isCompactLandscape;
  const isSlate = tableTheme === 'slate';
  const t = copy[lang];

  const [view, setView] = useState<LobbyView>(() => {
    const sc = new URLSearchParams(window.location.search).get('shortcut');
    if (sc === 'rooms' || sc === 'bot' || sc === 'private' || sc === 'public' || sc === 'leaderboard') {
      return sc;
    }
    return 'hub';
  });
  const [chipPlayTarget, setChipPlayTarget] = useState<'online' | 'bot'>('online');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [baseStake, setBaseStake] = useState(1_000);
  const [instantWinEnabled, setInstantWinEnabled] = useState(true);
  const [jokerEnabled, setJokerEnabled] = useState(true);
  const [inviteInput, setInviteInput] = useState('');
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);

  const fetchPublicRooms = useCallback(async () => {
    setLoadingList(true);
    try {
      const { rooms } = await api.listPublicRooms();
      setPublicRooms(rooms);
    } catch {
      // handled silently
    } finally {
      setLoadingList(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    setLoadingList(true);
    try {
      const { leaderboard: rows } = await api.getLeaderboard();
      setLeaderboard(rows);
    } catch {
      // handled silently
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (view === 'public' || view === 'rooms') void fetchPublicRooms();
    if (view === 'leaderboard') void fetchLeaderboard();
  }, [view, fetchPublicRooms, fetchLeaderboard]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (showAdminModal) setShowAdminModal(false);
        else if (showProfileModal) setShowProfileModal(false);
        else if (showRulesModal) setShowRulesModal(false);
        else if (view !== 'hub') setView('hub');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAdminModal, showProfileModal, showRulesModal, view]);

  if (!user) return null;

  async function handleChipSelect(stake: number) {
    if (actionBusy || !socketConnected) return;
    setActionBusy(true);
    try {
      if (chipPlayTarget === 'online') {
        await quickMatch(stake);
      } else {
        await createRoom({
          mode: 'bot',
          botDifficulty,
          config: { baseStake: stake, instantWinEnabled, jokerEnabled },
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal masuk meja.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleStartBot() {
    setActionBusy(true);
    try {
      await createRoom({
        mode: 'bot',
        botDifficulty,
        config: { baseStake, instantWinEnabled, jokerEnabled },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat meja bot.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreatePrivate() {
    setActionBusy(true);
    try {
      await createRoom({
        mode: 'private',
        config: { baseStake, instantWinEnabled, jokerEnabled },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat room privat.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleJoinCode() {
    if (!inviteInput.trim()) return;
    setActionBusy(true);
    try {
      await joinRoom({ inviteCode: inviteInput.trim().toUpperCase() });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Kode room tidak ditemukan.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDailyBonus() {
    if (!token) return;
    try {
      const res = await api.claimDailyBonus(token);
      showToast(`+${res.added.toLocaleString()} chip bonus harian diterima!`);
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bonus belum tersedia.');
    }
  }

  async function handleRefill() {
    if (!token) return;
    try {
      const res = await api.claimRefill(token);
      showToast(`+${res.added.toLocaleString()} chip isi ulang gratis diterima!`);
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Isi ulang belum tersedia.');
    }
  }

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col text-[#f1f5ff] select-none ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* Top Sculpted Glass Game HUD Bar */}
      <header
        className={`shrink-0 safe-area-x bg-[#252f44]/60 backdrop-blur-md border-b border-white/12 flex items-center justify-between gap-2 ${
          compact ? 'py-1.5' : 'px-5 py-2.5'
        }`}
      >
        {/* Left: Clickable Sculpted Avatar Orb + Level + Name (opens Profile & Stats) */}
        <button
          type="button"
          onClick={() => setShowProfileModal(true)}
          title={lang === 'id' ? 'Buka Profil & Statistik' : 'Open Profile & Stats'}
          className="group flex items-center gap-2 min-w-0 text-left rounded-full pr-2 py-0.5 hover:bg-white/10 transition-colors"
        >
          <div className="relative shrink-0">
            <span
              className={`sculpt-orb rounded-full text-white font-black flex items-center justify-center group-hover:brightness-110 transition-all ${
                compact ? 'w-8 h-8 text-xs' : 'w-11 h-11 text-sm'
              }`}
            >
              {user.avatar}
            </span>
            <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded-full bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] text-[9px] font-black shadow">
              Lv.{user.level}
            </span>
          </div>
          <div className="min-w-0">
            <p
              className={`font-extrabold text-white truncate leading-tight flex items-center gap-1 ${
                compact ? 'text-xs max-w-[115px]' : 'text-sm max-w-[180px]'
              }`}
            >
              <span className="truncate">{user.displayName}</span>
            </p>
            <p className="text-[10px] text-white/70 flex items-center gap-1">
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  socketConnected
                    ? 'bg-[#63e6be] shadow-[0_0_6px_rgba(99,230,190,0.9)]'
                    : 'bg-[#ffe399]'
                }`}
              />
              <span>
                {socketConnected
                  ? lang === 'id'
                    ? 'Profil & Statistik'
                    : 'Profile & Stats'
                  : lang === 'id'
                    ? 'Menghubungkan...'
                    : 'Connecting...'}
              </span>
            </p>
          </div>
        </button>

        {/* Center: Sculpted Recessed Chip Vault */}
        <div className="flex items-center gap-1.5">
          <div
            className={`sculpt-input rounded-full flex items-center gap-1.5 border border-white/20 ${
              compact ? 'px-2.5 py-0.5' : 'px-3.5 py-1'
            }`}
          >
            <img
              src="/icons/chip-gold.png"
              alt=""
              width={512}
              height={512}
              className={`object-contain drop-shadow shrink-0 ${
                compact ? 'w-5 h-5' : 'w-6 h-6'
              }`}
            />
            <span
              className={`font-black tabular-nums text-[#ffe6a3] ${
                compact ? 'text-xs' : 'text-base'
              }`}
            >
              {user.chips.toLocaleString()}
            </span>
          </div>

          {user.chips < 5_000 ? (
            <button
              type="button"
              onClick={handleRefill}
              className={`sculpt-btn-gold rounded-full text-[#1d1404] font-black ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
            >
              +50K Gratis
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDailyBonus}
              className={`sculpt-btn rounded-full text-[#ffe6a3] font-extrabold ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
              title="Klaim Bonus Harian +50K chip"
            >
              +Bonus
            </button>
          )}
        </div>

        {/* Right: Sculpted Utility Pills */}
        <div className="flex items-center gap-1.5 shrink-0">
          <InstallPwaButton compact={compact} />
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className={`sculpt-btn-gold rounded-full font-black text-[#1d1404] ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[36px] px-3.5 text-xs'
              }`}
            >
              👑 Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className={`sculpt-btn rounded-full font-bold text-[#eef3ff] ${
              compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[36px] px-3.5 text-xs'
            }`}
          >
            {compact ? 'Aturan' : t.howToPlay}
          </button>
          <button
            type="button"
            onClick={toggleTableTheme}
            className={`sculpt-btn rounded-full font-bold text-[#74c0fc] ${
              compact ? 'min-h-[28px] px-2 text-[10px]' : 'min-h-[36px] px-3 text-xs'
            }`}
            title="Ganti tema Slate / Emerald"
          >
            {isSlate ? 'Slate' : 'Emerald'}
          </button>
          <button
            type="button"
            onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
            className={`sculpt-btn rounded-full font-black text-[#63e6be] ${
              compact ? 'min-h-[28px] px-2 text-[10px]' : 'min-h-[36px] px-3 text-xs'
            }`}
            aria-label="Toggle language"
          >
            {lang.toUpperCase()}
          </button>
          {compact && (
            <button
              type="button"
              onClick={() =>
                void (viewport.isFullscreen
                  ? viewport.exitFullscreen()
                  : viewport.enterLandscapeFullscreen())
              }
              className="sculpt-btn min-h-[28px] px-2 rounded-full text-[10px] font-bold text-[#ffe6a3]"
            >
              {viewport.isFullscreen ? 'Exit' : 'Full'}
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className={`sculpt-btn-pink rounded-full font-black text-white ${
              compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[36px] px-3.5 text-xs'
            }`}
          >
            {t.logout}
          </button>
        </div>
      </header>

      {/* Main Zero-Scroll Sculpted Canvas */}
      <main className="flex-1 min-h-0 relative safe-area-x flex flex-col justify-center items-center overflow-hidden">
        {/* Back Circular Sculpted Button inside sub-views */}
        {view !== 'hub' && (
          <button
            type="button"
            onClick={() => setView('hub')}
            className={`sculpt-btn absolute z-20 rounded-full text-white font-extrabold flex flex-col items-center justify-center ${
              compact
                ? 'top-2 right-3 w-11 h-11 text-[10px]'
                : 'top-4 right-6 w-14 h-14 text-xs'
            }`}
            aria-label="Kembali ke Lobi Utama"
          >
            <span className="leading-none text-sm">↩</span>
            <span className="leading-tight">{lang === 'id' ? 'Balik' : 'Back'}</span>
          </button>
        )}

        {/* VIEW 1: MAIN HORIZONTAL LOBBY HUB (Zero Scroll!) */}
        {view === 'hub' && (
          <div
            className={`w-full max-w-5xl flex flex-col items-center justify-center ${
              compact ? 'gap-2.5 py-1' : 'gap-8 py-4'
            }`}
          >
            {/* Central 5-Medallion Horizontal Row */}
            <div
              className={`w-full flex items-center justify-center ${
                compact ? 'gap-3' : 'gap-5 sm:gap-8'
              }`}
            >
              <HubMedallion
                compact={compact}
                label={lang === 'id' ? 'LAWAN BOT' : 'VS BOT'}
                sub={lang === 'id' ? 'Latihan' : 'Practice'}
                ringColor="border-[#63e6be]/70"
                iconSrc="/icons/vs-bot.png"
                onClick={() => setView('bot')}
              />

              <HubMedallion
                compact={compact}
                label={lang === 'id' ? 'PERINGKAT' : 'RANKING'}
                sub="Multiplayer"
                ringColor="border-[#ffe399]/75"
                iconSrc="/icons/rangking.png"
                onClick={() => setView('leaderboard')}
              />

              {/* HERO CENTER MEDALLION: FIND ROOM / CAPSA BANTING */}
              <button
                type="button"
                onClick={() => setView('rooms')}
                className={`group relative sculpt-orb rounded-full border-[3px] border-[#63e6be]/85 flex flex-col items-center justify-center transition-transform duration-150 hover:scale-105 active:scale-95 shrink-0 ${
                  compact ? 'w-32 h-32 px-2' : 'w-48 h-48 sm:w-52 sm:h-52 px-4'
                }`}
              >
                <img
                  src="/icons/find-room.png"
                  alt=""
                  width={512}
                  height={512}
                  draggable={false}
                  className={`object-contain drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)] pointer-events-none ${
                    compact ? 'w-20 h-20 -mt-2' : 'w-32 h-32 -mt-3'
                  }`}
                />
                <span
                  className={`font-black tracking-wide text-[#ffe6a3] drop-shadow leading-none ${
                    compact ? 'text-xs mt-0.5' : 'text-lg mt-1'
                  }`}
                >
                  {lang === 'id' ? 'CARI MEJA' : 'FIND ROOM'}
                </span>
                <span className="text-[9px] font-bold text-[#a5d8ff] mt-0.5">
                  Capsa Banting
                </span>
              </button>

              <HubMedallion
                compact={compact}
                label={lang === 'id' ? 'PRIVAT' : 'PRIVATE'}
                sub={lang === 'id' ? 'Kode Teman' : 'Invite Code'}
                ringColor="border-[#74c0fc]/75"
                iconSrc="/icons/private-room.png"
                onClick={() => setView('private')}
              />

              <HubMedallion
                compact={compact}
                label="HOLD'EM"
                sub={t.comingSoon}
                ringColor="border-[#ff87a6]/75"
                badge={lang === 'id' ? 'Segera' : 'Soon'}
                iconSrc="/icons/holdem.png"
                onClick={() =>
                  showToast(
                    lang === 'id'
                      ? "Texas Hold'em Poker akan hadir di fase berikutnya!"
                      : "Texas Hold'em Poker is coming in the next phase!",
                  )
                }
              />
            </div>

            {/* Bottom Quick Action Sculpted Pills */}
            <div className="flex items-center justify-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={handleDailyBonus}
                className={`sculpt-btn rounded-full font-bold text-[#ffe6a3] flex items-center gap-1.5 ${
                  compact ? 'min-h-[32px] px-3 text-[11px]' : 'min-h-[42px] px-4 text-xs'
                }`}
              >
                <img
                  src="/icons/daily-bonus.png"
                  alt=""
                  width={512}
                  height={512}
                  className={`object-contain drop-shadow ${compact ? 'w-5 h-5' : 'w-7 h-7'}`}
                />
                <span>{t.dailyBonus} (+50K)</span>
              </button>
              <button
                type="button"
                onClick={() => setView('public')}
                className={`sculpt-btn rounded-full font-bold text-[#eef3ff] flex items-center gap-1.5 ${
                  compact ? 'min-h-[32px] px-3 text-[11px]' : 'min-h-[42px] px-4 text-xs'
                }`}
              >
                <img
                  src="/icons/public-tables.png"
                  alt=""
                  width={512}
                  height={512}
                  className={`object-contain drop-shadow ${compact ? 'w-5 h-5' : 'w-7 h-7'}`}
                />
                <span>
                  {t.publicTables}
                  {publicRooms.length > 0 ? ` (${publicRooms.length})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className={`sculpt-btn rounded-full font-bold text-[#eef3ff] flex items-center gap-1.5 ${
                  compact ? 'min-h-[32px] px-3 text-[11px]' : 'min-h-[42px] px-4 text-xs'
                }`}
              >
                <img
                  src="/icons/rules.png"
                  alt=""
                  width={512}
                  height={512}
                  className={`object-contain drop-shadow ${compact ? 'w-5 h-5' : 'w-7 h-7'}`}
                />
                <span>{t.howToPlay}</span>
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: FIND ROOM / 3x3 POKER-CHIP STAKE GRID (1K..5M — Zero Scroll!) */}
        {view === 'rooms' && (
          <div
            className={`w-full max-w-4xl flex flex-col items-center justify-center ${
              compact ? 'gap-2 py-1' : 'gap-5 py-3'
            }`}
          >
            {/* Sculpted Mode Switch Pill */}
            <div className="inline-flex items-center rounded-full bg-[#242e42]/80 border border-white/15 p-0.5 shadow-inner">
              <button
                type="button"
                onClick={() => setChipPlayTarget('online')}
                className={`rounded-full font-black transition-all ${
                  compact ? 'min-h-[28px] px-3.5 text-[11px]' : 'min-h-[36px] px-5 text-xs'
                } ${
                  chipPlayTarget === 'online'
                    ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] shadow'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                Online Quick Match
              </button>
              <button
                type="button"
                onClick={() => setChipPlayTarget('bot')}
                className={`rounded-full font-black transition-all ${
                  compact ? 'min-h-[28px] px-3.5 text-[11px]' : 'min-h-[36px] px-5 text-xs'
                } ${
                  chipPlayTarget === 'bot'
                    ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] shadow'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                {lang === 'id' ? 'Main vs Bot' : 'Play vs Bot'}
              </button>
            </div>

            {/* 3x3 Glossy Poker-Chip Grid + Right Side Sculpted Medallions */}
            <div className="flex items-center justify-center gap-4 sm:gap-8">
              <div
                className={`grid grid-cols-3 ${
                  compact ? 'gap-x-3.5 gap-y-2' : 'gap-x-7 gap-y-4'
                }`}
              >
                {STAKE_CHIPS.map((chip) => (
                  <StakeChipButton
                    key={chip.stake}
                    chip={chip}
                    compact={compact}
                    disabled={actionBusy || !socketConnected}
                    onClick={() => void handleChipSelect(chip.stake)}
                  />
                ))}
              </div>

              <div className={`flex flex-col ${compact ? 'gap-2' : 'gap-4'}`}>
                <button
                  type="button"
                  onClick={() => setView('public')}
                  className={`sculpt-orb rounded-full border-2 border-[#ffe399]/80 flex flex-col items-center justify-center hover:scale-105 transition-transform ${
                    compact ? 'w-[74px] h-[74px]' : 'w-24 h-24'
                  }`}
                >
                  <img
                    src="/icons/public-tables.png"
                    alt=""
                    width={512}
                    height={512}
                    className={`object-contain drop-shadow ${compact ? 'w-9 h-9' : 'w-12 h-12'}`}
                  />
                  <span className={`font-black text-[#ffe6a3] leading-none ${compact ? 'text-[9px]' : 'text-[11px]'}`}>
                    PUBLIK ({publicRooms.length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setView('private')}
                  className={`sculpt-orb rounded-full border-2 border-[#74c0fc]/80 flex flex-col items-center justify-center hover:scale-105 transition-transform ${
                    compact ? 'w-[74px] h-[74px]' : 'w-24 h-24'
                  }`}
                >
                  <img
                    src="/icons/private-room.png"
                    alt=""
                    width={512}
                    height={512}
                    className={`object-contain drop-shadow ${compact ? 'w-9 h-9' : 'w-12 h-12'}`}
                  />
                  <span className={`font-black text-[#a5d8ff] leading-none ${compact ? 'text-[9px]' : 'text-[11px]'}`}>
                    PRIVAT
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 3: COMPACT VS BOT CONFIG (Sculpted Glass Card — Zero Scroll) */}
        {view === 'bot' && (
          <div
            className={`w-full max-w-xl glass-panel rounded-3xl ${
              compact ? 'p-3.5 space-y-2.5' : 'p-6 space-y-4'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/icons/vs-bot.png"
                  alt=""
                  width={512}
                  height={512}
                  className={compact ? 'w-6 h-6 object-contain' : 'w-8 h-8 object-contain'}
                />
                <h2 className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}>
                  {lang === 'id' ? 'Atur Meja Lawan Bot' : 'Configure vs Bot Match'}
                </h2>
              </div>
              <span className="text-[11px] font-bold text-[#74c0fc]">3 Bot • Capsa Banting</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['easy', 'medium', 'hard'] as const).map((diff) => (
                <button
                  key={diff}
                  type="button"
                  onClick={() => setBotDifficulty(diff)}
                  className={`rounded-2xl font-extrabold transition-all ${
                    compact ? 'min-h-[34px] text-xs' : 'min-h-[42px] text-sm'
                  } ${
                    botDifficulty === diff
                      ? 'sculpt-btn-cyan text-[#0f2033]'
                      : 'sculpt-btn text-white/80'
                  }`}
                >
                  {diff === 'easy'
                    ? lang === 'id'
                      ? 'Mudah'
                      : 'Easy'
                    : diff === 'medium'
                      ? lang === 'id'
                        ? 'Sedang'
                        : 'Medium'
                      : lang === 'id'
                        ? 'Sulit'
                        : 'Hard'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 items-center">
              <div>
                <label
                  htmlFor="bot-stake-sel"
                  className="block text-[10px] font-bold text-[#d4e1fb] mb-1"
                >
                  {lang === 'id' ? 'Taruhan / Kartu' : 'Stake / Card'}
                </label>
                <select
                  id="bot-stake-sel"
                  value={baseStake}
                  onChange={(e) => setBaseStake(Number(e.target.value))}
                  className={`w-full sculpt-input rounded-2xl ${
                    compact ? 'min-h-[34px] px-2.5 text-xs' : 'min-h-[42px] px-3 text-sm'
                  }`}
                >
                  {STAKE_CHIPS.map((c) => (
                    <option key={c.stake} value={c.stake} className="bg-[#232c3f] text-white">
                      {c.label} chips
                    </option>
                  ))}
                </select>
              </div>

              <label
                className={`flex items-center gap-2 sculpt-input rounded-2xl text-[#eef3ff] font-bold ${
                  compact ? 'min-h-[34px] px-2.5 text-[10px] mt-4' : 'min-h-[42px] px-3 text-xs mt-5'
                }`}
              >
                <input
                  type="checkbox"
                  checked={instantWinEnabled}
                  onChange={(e) => setInstantWinEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#63e6be]"
                />
                <span>Naga &amp; 4×2</span>
              </label>

              <label
                className={`flex items-center gap-2 sculpt-input rounded-2xl text-[#eef3ff] font-bold ${
                  compact ? 'min-h-[34px] px-2.5 text-[10px] mt-4' : 'min-h-[42px] px-3 text-xs mt-5'
                }`}
              >
                <input
                  type="checkbox"
                  checked={jokerEnabled}
                  onChange={(e) => setJokerEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#63e6be]"
                />
                <span>Joker Langka</span>
              </label>
            </div>

            <button
              type="button"
              data-sfx="enter_game"
              disabled={actionBusy || !socketConnected}
              onClick={handleStartBot}
              className={`w-full sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 ${
                compact ? 'min-h-[38px] text-xs' : 'min-h-[46px] text-sm'
              }`}
            >
              {actionBusy ? '...' : lang === 'id' ? 'Mulai Main vs Bot' : 'Start Bot Match'}
            </button>
          </div>
        )}

        {/* VIEW 4: COMPACT PRIVATE ROOM CREATE / JOIN (Sculpted Glass — Zero Scroll) */}
        {view === 'private' && (
          <div className={`w-full max-w-3xl grid grid-cols-2 ${compact ? 'gap-3' : 'gap-5'}`}>
            <div
              className={`glass-panel rounded-3xl flex flex-col justify-between ${
                compact ? 'p-3.5 space-y-2' : 'p-6 space-y-4'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <img
                    src="/icons/private-room.png"
                    alt=""
                    width={512}
                    height={512}
                    className={compact ? 'w-6 h-6 object-contain' : 'w-8 h-8 object-contain'}
                  />
                  <h2 className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}>
                    {lang === 'id' ? 'Buat Room Privat' : 'Create Private Room'}
                  </h2>
                </div>
                <p className={`text-white/75 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                  {lang === 'id'
                    ? 'Bagikan kode 6 karakter ke teman. Kursi kosong bisa diisi bot.'
                    : 'Share a 6-character code with friends. Bots can fill empty seats.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-[#eef3ff]">
                <label className="flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={instantWinEnabled}
                    onChange={(e) => setInstantWinEnabled(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#63e6be]"
                  />
                  <span className={compact ? 'text-[11px]' : 'text-xs'}>Instan Menang</span>
                </label>
                <label className="flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={jokerEnabled}
                    onChange={(e) => setJokerEnabled(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#63e6be]"
                  />
                  <span className={compact ? 'text-[11px]' : 'text-xs'}>Joker Langka</span>
                </label>
              </div>
              <button
                type="button"
                data-sfx="enter_game"
                disabled={actionBusy || !socketConnected}
                onClick={handleCreatePrivate}
                className={`w-full sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 ${
                  compact ? 'min-h-[36px] text-xs' : 'min-h-[44px] text-sm'
                }`}
              >
                {lang === 'id' ? 'Buat Room & Ambil Kode' : 'Create Room'}
              </button>
            </div>

            <div
              className={`glass-panel rounded-3xl flex flex-col justify-between ${
                compact ? 'p-3.5 space-y-2' : 'p-6 space-y-4'
              }`}
            >
              <div className="space-y-1.5">
                <h2 className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}>
                  {lang === 'id' ? 'Gabung dengan Kode' : 'Join with Code'}
                </h2>
                <label
                  htmlFor="invite-code"
                  className={`block text-white/75 ${compact ? 'text-[11px]' : 'text-xs'}`}
                >
                  {lang === 'id' ? 'Masukkan kode undangan teman:' : 'Enter invite code:'}
                </label>
                <input
                  id="invite-code"
                  type="text"
                  maxLength={8}
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                  placeholder="ARX7K2"
                  className={`w-full sculpt-input rounded-2xl font-mono tracking-widest uppercase text-center font-black ${
                    compact ? 'min-h-[36px] text-sm' : 'min-h-[44px] text-base'
                  }`}
                />
              </div>
              <button
                type="button"
                data-sfx="enter_game"
                disabled={actionBusy || !inviteInput.trim() || !socketConnected}
                onClick={handleJoinCode}
                className={`w-full sculpt-btn rounded-2xl text-white font-black disabled:opacity-50 ${
                  compact ? 'min-h-[36px] text-xs' : 'min-h-[44px] text-sm'
                }`}
              >
                {lang === 'id' ? 'Masuk Room' : 'Join Room'}
              </button>
            </div>
          </div>
        )}

        {/* VIEW 5: PUBLIC TABLES LIST (Sculpted Glass) */}
        {view === 'public' && (
          <div
            className={`w-full max-w-3xl glass-panel rounded-3xl flex flex-col max-h-[82%] ${
              compact ? 'p-3.5 space-y-2' : 'p-5 space-y-3.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2 pr-12">
              <div className="flex items-center gap-2">
                <img
                  src="/icons/public-tables.png"
                  alt=""
                  width={512}
                  height={512}
                  className={compact ? 'w-6 h-6 object-contain' : 'w-8 h-8 object-contain'}
                />
                <h2 className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}>
                  {lang === 'id' ? 'Daftar Meja Publik' : 'Public Tables'}
                </h2>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void fetchPublicRooms()}
                  className="sculpt-btn min-h-[32px] px-3 rounded-full text-xs font-bold text-white"
                >
                  {lang === 'id' ? 'Muat Ulang' : 'Refresh'}
                </button>
                <button
                  type="button"
                  data-sfx="enter_game"
                  disabled={actionBusy || !socketConnected}
                  onClick={() => void handleChipSelect(1_000)}
                  className="sculpt-btn-cyan min-h-[32px] px-3.5 rounded-full text-[#0f2033] text-xs font-black"
                >
                  Quick Match (1K)
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar">
              {loadingList ? (
                <p className="text-xs text-white/70 py-6 text-center">Memuat meja...</p>
              ) : publicRooms.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-6 px-4 text-center space-y-1">
                  <p className="text-xs font-bold text-white">
                    {lang === 'id'
                      ? 'Belum ada meja publik terbuka.'
                      : 'No open public tables right now.'}
                  </p>
                  <p className="text-[11px] text-white/65">
                    {lang === 'id'
                      ? 'Tekan Quick Match untuk langsung membuat meja baru.'
                      : 'Tap Quick Match to open a fresh table.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {publicRooms.map((room) => (
                    <div
                      key={room.roomId}
                      className="rounded-2xl bg-[#242e42]/75 border border-white/15 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-xs truncate text-white">{room.name}</p>
                        <p className="text-[10px] text-[#74c0fc] font-semibold">
                          {room.playerCount}/4 • {room.baseStake.toLocaleString()} chip
                        </p>
                      </div>
                      <button
                        type="button"
                        data-sfx="enter_game"
                        disabled={room.playerCount >= 4 || room.status === 'playing' || actionBusy}
                        onClick={() => void joinRoom({ roomId: room.roomId })}
                        className="sculpt-btn-cyan min-h-[32px] px-3 rounded-full text-[#0f2033] text-[11px] font-black disabled:opacity-40 shrink-0"
                      >
                        {room.status === 'playing' ? 'Main' : 'Gabung'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW 6: MULTIPLAYER LEADERBOARD (Sculpted Glass) */}
        {view === 'leaderboard' && (
          <div
            className={`w-full max-w-3xl glass-panel rounded-3xl flex flex-col max-h-[82%] ${
              compact ? 'p-3.5 space-y-2' : 'p-5 space-y-3.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2 pr-12">
              <div className="flex items-center gap-2">
                <img
                  src="/icons/rangking.png"
                  alt=""
                  width={512}
                  height={512}
                  className={compact ? 'w-6 h-6 object-contain' : 'w-8 h-8 object-contain'}
                />
                <div>
                  <h2 className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}>
                    {lang === 'id' ? 'Peringkat Multiplayer' : 'Multiplayer Hall of Fame'}
                  </h2>
                  <p className="text-[10px] text-white/65">
                    {lang === 'id'
                      ? 'Hanya menghitung kemenangan multiplayer manusia.'
                      : 'Counts human multiplayer matches only.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void fetchLeaderboard()}
                className="sculpt-btn min-h-[32px] px-3 rounded-full text-xs font-bold text-white"
              >
                Refresh
              </button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar">
              {loadingList ? (
                <p className="text-xs text-white/70 py-6 text-center">Memuat peringkat...</p>
              ) : leaderboard.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-6 px-4 text-center text-xs text-white/70">
                  {lang === 'id'
                    ? 'Belum ada pertandingan multiplayer selesai. Ajak teman di Room Privat atau Meja Publik!'
                    : 'No multiplayer matches finished yet. Invite friends in a Private Room!'}
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-[10px] uppercase text-[#a5d8ff] border-b border-white/15">
                    <tr>
                      <th className="py-1.5 pr-2">#</th>
                      <th className="py-1.5 pr-2">{lang === 'id' ? 'Pemain' : 'Player'}</th>
                      <th className="py-1.5 pr-2">{lang === 'id' ? 'Menang' : 'Wins'}</th>
                      <th className="py-1.5 pr-2">WR</th>
                      <th className="py-1.5 text-right">Chips</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {leaderboard.map((row) => (
                      <tr key={row.userId}>
                        <td className="py-2 pr-2 font-black text-[#63e6be] tabular-nums">
                          {row.rank}
                        </td>
                        <td className="py-2 pr-2 font-bold text-white">{row.displayName}</td>
                        <td className="py-2 pr-2 tabular-nums">
                          {row.wins}/{row.played}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">{row.winRate}%</td>
                        <td className="py-2 text-right font-extrabold tabular-nums text-[#ffe6a3]">
                          {row.chips.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Slim Bottom Disclaimer Strip */}
      <footer
        className={`shrink-0 border-t border-white/10 bg-[#1e2636]/55 text-center text-white/65 ${
          compact ? 'py-1 px-3 text-[10px]' : 'py-2.5 px-4 text-xs'
        }`}
      >
        {t.disclaimer}
      </footer>

      {showProfileModal && (
        <ProfileModal compact={compact} onClose={() => setShowProfileModal(false)} />
      )}

      {showAdminModal && user.role === 'admin' && (
        <AdminModal compact={compact} onClose={() => setShowAdminModal(false)} />
      )}

      {/* Sculpted Glass Rules Modal */}
      {showRulesModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rules-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3"
        >
          <div className="glass-panel rounded-3xl max-w-lg w-full p-5 space-y-3 max-h-[88dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img
                  src="/icons/rules.png"
                  alt=""
                  width={512}
                  height={512}
                  className="w-7 h-7 object-contain"
                />
                <h2 id="rules-title" className="text-base font-black text-white">
                  {lang === 'id' ? 'Aturan Capsa Banting (New Big2)' : 'Capsa Banting Rules (New Big2)'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="sculpt-btn min-h-[32px] px-3 rounded-full text-xs font-bold text-white"
              >
                Tutup
              </button>
            </div>
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#e1ebff] list-disc pl-5">
              <li>
                4 pemain, masing-masing 13 kartu, putaran{' '}
                <strong>berlawanan jarum jam</strong> (Bawah → Kanan → Atas → Kiri).
              </li>
              <li>Urutan angka: 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, <strong>2</strong>.</li>
              <li>Urutan jenis: ♦ Wajik &lt; ♣ Keriting &lt; ♥ Hati &lt; ♠ Sekop.</li>
              <li>Ronde 1 dimulai pemegang <strong>3♦</strong> (wajib sertakan 3♦).</li>
              <li>
                Kombinasi 5 kartu: Straight &lt; Flush &lt; Full House &lt; Four of a Kind &lt;
                Straight Flush &lt; Royal Flush (10-J-Q-K-A &amp; J-Q-K-A-2).
              </li>
              <li>Straight sah 3-4-5-6-7 sampai <strong>J-Q-K-A-2</strong> (tanpa A-2-3-4-5).</li>
              <li>
                <strong>Bomb:</strong> lawan Four of a Kind ke atas dengan <strong>Pair 2</strong>{' '}
                langsung menang ronde!
              </li>
              <li>
                <strong>Joker Langka:</strong> maks. 1 di meja, mengalahkan kombinasi apa pun.
              </li>
              <li>
                <strong>Pre-Play Show Off ×2:</strong> tunjukkan Joker, 2♠, 4oK, SF, atau RF sebelum
                mulai → menang ×2 semua lawan, kalah kena penalti ×2.
              </li>
              <li>Bonus instan menang: Naga (13 kartu urut) &amp; Empat 2. Penalti sisa ≥10 (×2), 13 (×3).</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function HubMedallion({
  compact,
  label,
  sub,
  ringColor,
  badge,
  iconSrc,
  onClick,
}: {
  compact: boolean;
  label: string;
  sub: string;
  ringColor: string;
  badge?: string;
  iconSrc: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col items-center gap-1 transition-transform duration-150 hover:scale-105 active:scale-95 shrink-0"
    >
      <div
        className={`relative sculpt-orb rounded-full border-2 flex items-center justify-center p-1.5 ${ringColor} ${
          compact ? 'w-16 h-16' : 'w-24 h-24'
        }`}
      >
        <img
          src={iconSrc}
          alt=""
          width={512}
          height={512}
          draggable={false}
          className="w-full h-full object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)] pointer-events-none"
        />
        {badge && (
          <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#f3709c] to-[#d4447c] text-white text-[9px] font-black shadow">
            {badge}
          </span>
        )}
      </div>
      <div className="text-center leading-tight">
        <p className={`font-black tracking-wide text-white ${compact ? 'text-[10px]' : 'text-xs'}`}>
          {label}
        </p>
        <p className="text-[9px] text-[#bfd0f0]">{sub}</p>
      </div>
    </button>
  );
}

function StakeChipButton({
  chip,
  compact,
  disabled,
  onClick,
}: {
  chip: StakeChipTier;
  compact: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const chipSrc =
    chip.tier === 'emerald'
      ? '/icons/chip-green.png'
      : chip.tier === 'sapphire'
        ? '/icons/chip-blue.png'
        : '/icons/chip-red.png';

  return (
    <button
      type="button"
      data-sfx="enter_game"
      disabled={disabled}
      onClick={onClick}
      aria-label={`Meja taruhan ${chip.label} (${chip.tag})`}
      className={`group relative rounded-full transition-transform duration-150 hover:scale-105 active:scale-95 disabled:opacity-45 flex items-center justify-center ${
        compact ? 'w-[72px] h-[72px]' : 'w-24 h-24 sm:w-28 sm:h-28'
      }`}
    >
      <img
        src={chipSrc}
        alt=""
        width={512}
        height={512}
        draggable={false}
        className="absolute inset-0 w-full h-full object-contain drop-shadow-[0_8px_14px_rgba(12,18,32,0.65)] pointer-events-none"
      />
      <div className="relative z-10 flex flex-col items-center justify-center text-center leading-none">
        <span
          className={`font-black tabular-nums text-[#ffe6a3] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${
            compact ? 'text-xs' : 'text-lg sm:text-xl'
          }`}
        >
          {chip.label}
        </span>
        <span
          className={`font-bold text-[#dbe7ff] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] mt-0.5 ${
            compact ? 'text-[7px]' : 'text-[10px]'
          }`}
        >
          {chip.tag}
        </span>
      </div>
    </button>
  );
}
