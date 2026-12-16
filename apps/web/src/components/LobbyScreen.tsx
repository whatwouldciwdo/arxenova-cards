import { useCallback, useEffect, useState } from 'react';
import {
  BotDifficulty,
  FriendshipStatus,
  getLevelProgress,
  getMinChipsForStake,
  LeaderboardEntry,
  LeaderboardPeriod,
  PublicPlayerProfile,
  RoomSummary,
} from '@arxenova/engine';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { sound } from '../lib/sound';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { AdminModal } from './AdminModal';
import { CapsaTutorialModal, TUTORIAL_SEEN_KEY } from './CapsaTutorialModal';
import { FriendsModal } from './FriendsModal';
import { InstallPwaButton } from './InstallPwaButton';
import { PlayerProfileModal, PlayerProfileTarget } from './PlayerProfileModal';
import { ProfileModal } from './ProfileModal';

type LobbyView = 'hub' | 'rooms' | 'holdem' | 'bot' | 'private' | 'public' | 'leaderboard';

interface HoldemBlindTier {
  smallBlind: number;
  bigBlind: number;
  label: string;
  maxSeats: 6 | 9;
  tier: 'emerald' | 'sapphire' | 'crimson';
}

const HOLDEM_BLINDS: HoldemBlindTier[] = [
  { smallBlind: 50, bigBlind: 100, label: '50 / 100', maxSeats: 6, tier: 'emerald' },
  { smallBlind: 250, bigBlind: 500, label: '250 / 500', maxSeats: 6, tier: 'emerald' },
  { smallBlind: 500, bigBlind: 1_000, label: '500 / 1K', maxSeats: 9, tier: 'emerald' },
  { smallBlind: 1_000, bigBlind: 2_000, label: '1K / 2K', maxSeats: 6, tier: 'sapphire' },
  { smallBlind: 2_500, bigBlind: 5_000, label: '2.5K / 5K', maxSeats: 9, tier: 'sapphire' },
  { smallBlind: 5_000, bigBlind: 10_000, label: '5K / 10K', maxSeats: 6, tier: 'crimson' },
  { smallBlind: 25_000, bigBlind: 50_000, label: '25K / 50K', maxSeats: 9, tier: 'crimson' },
];

interface StakeChipTier {
  stake: number;
  label: string;
  tier: 'emerald' | 'sapphire' | 'crimson';
  tag: string;
}

const STAKE_CHIPS: StakeChipTier[] = [
  { stake: 1_000, label: '1K', tier: 'emerald', tag: 'Starter' },
  { stake: 3_000, label: '3K', tier: 'emerald', tag: 'Standard' },
  { stake: 5_000, label: '5K', tier: 'emerald', tag: 'Casual' },
  { stake: 20_000, label: '20K', tier: 'sapphire', tag: 'Mid' },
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
    friends,
    createRoom,
    createHoldemRoom,
    joinRoom,
    quickMatch,
    quickMatchHoldem,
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
    if (
      sc === 'rooms' ||
      sc === 'holdem' ||
      sc === 'bot' ||
      sc === 'private' ||
      sc === 'public' ||
      sc === 'leaderboard'
    ) {
      return sc;
    }
    return 'hub';
  });
  const [chipPlayTarget, setChipPlayTarget] = useState<'online' | 'bot'>('online');
  const [holdemPlayTarget, setHoldemPlayTarget] = useState<'online' | 'bot'>('online');
  const [privateGameType, setPrivateGameType] = useState<'capsa' | 'holdem'>('capsa');
  const [holdemPrivateBB, setHoldemPrivateBB] = useState(1_000);
  const [holdemPrivateSeats, setHoldemPrivateSeats] = useState<6 | 9>(6);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [baseStake, setBaseStake] = useState(1_000);
  const [instantWinEnabled, setInstantWinEnabled] = useState(true);
  const [jokerEnabled, setJokerEnabled] = useState(true);
  const [inviteInput, setInviteInput] = useState('');
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<LeaderboardPeriod>('all');
  const [leaderboardGame, setLeaderboardGame] = useState<'all' | 'capsa' | 'holdem'>('all');
  const [loadingList, setLoadingList] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [claimingBankruptcy, setClaimingBankruptcy] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [tutorialSeen, setTutorialSeen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(TUTORIAL_SEEN_KEY) === 'true';
    } catch {
      return true;
    }
  });
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [friendsModalTab, setFriendsModalTab] = useState<'search' | 'friends' | null>(null);
  const [viewedPlayer, setViewedPlayer] = useState<PlayerProfileTarget | null>(null);

  // Room List right-sidebar state (matches reference split-panel room list)
  const [sidebarTab, setSidebarTab] = useState<'players' | 'tables'>('players');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [sidebarPlayers, setSidebarPlayers] = useState<PublicPlayerProfile[]>([]);
  const [loadingSidebarPlayers, setLoadingSidebarPlayers] = useState(false);
  const [addingFriendId, setAddingFriendId] = useState<string | null>(null);

  const incomingFriendCount = friends.filter((f) => f.status === 'incoming').length;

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

  const fetchLeaderboard = useCallback(
    async (period: LeaderboardPeriod, game: 'all' | 'capsa' | 'holdem') => {
      setLoadingList(true);
      try {
        const { leaderboard: rows } = await api.getLeaderboard(period, game);
        setLeaderboard(rows);
      } catch {
        // handled silently
      } finally {
        setLoadingList(false);
      }
    },
    [],
  );

  const fetchSidebarPlayers = useCallback(
    async (q: string, silent = false) => {
      if (!token) return;
      if (!silent) setLoadingSidebarPlayers(true);
      try {
        const res = await api.searchPlayers(token, q, { onlineOnly: true });
        setSidebarPlayers(res.players.filter((p) => p.isOnline));
      } catch {
        // handled silently
      } finally {
        if (!silent) setLoadingSidebarPlayers(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (view === 'public' || view === 'rooms' || view === 'holdem') void fetchPublicRooms();
    if (view === 'leaderboard') void fetchLeaderboard(leaderboardPeriod, leaderboardGame);
  }, [view, leaderboardPeriod, leaderboardGame, fetchPublicRooms, fetchLeaderboard]);

  useEffect(() => {
    if ((view !== 'rooms' && view !== 'holdem') || sidebarTab !== 'players') return;
    const timer = setTimeout(() => {
      void fetchSidebarPlayers(sidebarQuery);
    }, 220);
    const poll = setInterval(() => {
      void fetchSidebarPlayers(sidebarQuery, true);
    }, 12_000);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [view, sidebarTab, sidebarQuery, fetchSidebarPlayers]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (viewedPlayer) setViewedPlayer(null);
        else if (friendsModalTab) setFriendsModalTab(null);
        else if (showAdminModal) setShowAdminModal(false);
        else if (showProfileModal) setShowProfileModal(false);
        else if (showRulesModal) setShowRulesModal(false);
        else if (view !== 'hub') setView('hub');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewedPlayer, friendsModalTab, showAdminModal, showProfileModal, showRulesModal, view]);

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

  async function handleHoldemBlindSelect(tier: HoldemBlindTier) {
    if (actionBusy || !socketConnected) return;
    setActionBusy(true);
    try {
      if (holdemPlayTarget === 'online') {
        await quickMatchHoldem({
          smallBlind: tier.smallBlind,
          bigBlind: tier.bigBlind,
          maxSeats: tier.maxSeats,
        });
      } else {
        await createHoldemRoom({
          mode: 'bot',
          botDifficulty,
          botCount: tier.maxSeats - 1,
          holdemConfig: {
            smallBlind: tier.smallBlind,
            bigBlind: tier.bigBlind,
            minBuyIn: tier.bigBlind * 20,
            maxBuyIn: tier.bigBlind * 100,
            maxSeats: tier.maxSeats,
          },
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to join Poker table.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreatePrivate() {
    setActionBusy(true);
    try {
      if (privateGameType === 'holdem') {
        await createHoldemRoom({
          mode: 'private',
          holdemConfig: {
            smallBlind: Math.floor(holdemPrivateBB / 2),
            bigBlind: holdemPrivateBB,
            minBuyIn: holdemPrivateBB * 20,
            maxBuyIn: holdemPrivateBB * 100,
            maxSeats: holdemPrivateSeats,
          },
        });
      } else {
        await createRoom({
          mode: 'private',
          config: { baseStake, instantWinEnabled, jokerEnabled },
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create private room.');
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
      const xpSuffix = res.xpEarned ? ` & +${res.xpEarned} EXP` : '';
      showToast(
        lang === 'id'
          ? `+${res.added.toLocaleString()} chip${xpSuffix} bonus harian diterima!`
          : `+${res.added.toLocaleString()} chips${xpSuffix} daily bonus claimed!`,
      );
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Daily bonus not available yet.');
    }
  }

  async function handleQuickAddPlayer(player: PublicPlayerProfile) {
    if (!token || addingFriendId) return;
    setAddingFriendId(player.id);
    try {
      const res = await api.sendFriendRequest(token, { targetUserId: player.id });
      setSidebarPlayers((prev) =>
        prev.map((p) => (p.id === player.id ? { ...p, friendshipStatus: res.status } : p)),
      );
      showToast(
        res.autoAccepted || res.status === 'friends'
          ? lang === 'id'
            ? `Sekarang berteman dengan ${player.displayName}!`
            : `Now friends with ${player.displayName}!`
          : lang === 'id'
            ? `Permintaan dikirim ke @${player.username}!`
            : `Request sent to @${player.username}!`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan teman.');
    } finally {
      setAddingFriendId(null);
    }
  }

  function syncSidebarFriendship(userId: string, status: FriendshipStatus) {
    setSidebarPlayers((prev) =>
      prev.map((p) => (p.id === userId ? { ...p, friendshipStatus: status } : p)),
    );
  }

  async function handleRefill() {
    if (!token) return;
    try {
      const res = await api.claimRefill(token);
      showToast(
        lang === 'id'
          ? `+${res.added.toLocaleString()} chip isi ulang gratis diterima!`
          : `+${res.added.toLocaleString()} free refill chips claimed!`,
      );
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Free refill not available yet.');
    }
  }

  async function handleBankruptcyClaim() {
    if (!token || claimingBankruptcy) return;
    setClaimingBankruptcy(true);
    try {
      const res = await api.claimBankruptcyRelief(token);
      sound.play('win');
      showToast(
        lang === 'id'
          ? `Bantuan bangkrut +${res.added.toLocaleString()} chip berhasil diklaim!`
          : `Bankruptcy relief +${res.added.toLocaleString()} chips claimed!`,
      );
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengklaim bantuan bangkrut.');
    } finally {
      setClaimingBankruptcy(false);
    }
  }

  const bankruptcyClaimAmount = Math.max(0, Math.floor(user.bankruptcyClaimAmount ?? 0));
  const xpProgress = getLevelProgress(user.xp ?? 0);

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
            <span className="absolute -bottom-1 -right-1 px-1.5 py-[1px] rounded-full bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] text-[9px] font-black shadow">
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
              <span className="truncate">
                {socketConnected
                  ? `@${user.username}`
                  : lang === 'id'
                    ? 'Menghubungkan...'
                    : 'Connecting...'}
              </span>
            </p>
            {/* Compact EXP Progress Bar */}
            <div
              className={`mt-1 flex items-center gap-1.5 ${compact ? 'w-[86px]' : 'w-[128px]'}`}
              title={`EXP ${xpProgress.currentLevelXp}/${xpProgress.nextLevelXp} (Lv.${xpProgress.level})`}
            >
              <div className="flex-1 h-1.5 rounded-full bg-[#1b2334]/85 overflow-hidden border border-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#98f0e0] via-[#6cbcf2] to-[#5782e6] transition-all duration-300"
                  style={{ width: `${Math.max(4, xpProgress.progressPercent)}%` }}
                />
              </div>
              {!compact && (
                <span className="text-[9px] font-bold text-[#a5d8ff] tabular-nums shrink-0">
                  {xpProgress.progressPercent}%
                </span>
              )}
            </div>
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

          {bankruptcyClaimAmount > 0 ? (
            <button
              type="button"
              disabled={claimingBankruptcy}
              onClick={() => void handleBankruptcyClaim()}
              className={`ref-cta-btn-sm rounded-full font-black animate-pulse disabled:opacity-50 ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
              title={
                lang === 'id'
                  ? `Klaim bantuan chip bangkrut +${bankruptcyClaimAmount.toLocaleString()}`
                  : `Claim +${bankruptcyClaimAmount.toLocaleString()} bankruptcy relief chips`
              }
            >
              {lang === 'id'
                ? `Klaim +${Math.round(bankruptcyClaimAmount / 1000)}K`
                : `Claim +${Math.round(bankruptcyClaimAmount / 1000)}K`}
            </button>
          ) : user.chips < 5_000 ? (
            <button
              type="button"
              onClick={handleRefill}
              className={`sculpt-btn-gold rounded-full font-black ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
            >
              {lang === 'id' ? '+50K Gratis' : '+50K Free'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDailyBonus}
              className={`sculpt-btn rounded-full text-[#ffe6a3] font-extrabold ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3.5 text-xs'
              }`}
              title={lang === 'id' ? 'Klaim Bonus Harian +50K chip' : 'Claim Daily Bonus +50K chips & +15 EXP'}
            >
              +Bonus
            </button>
          )}
        </div>

        {/* Right: Sculpted Utility Pills (no duplicate Rules button; Rules is in bottom Hub strip) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setFriendsModalTab(incomingFriendCount > 0 ? 'friends' : 'search')}
            title={lang === 'id' ? 'Cari Pemain & Daftar Teman' : 'Find Players & Friends'}
            className={`sculpt-btn relative rounded-full font-extrabold text-[#98f0e0] flex items-center gap-1 ${
              compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[36px] px-3.5 text-xs'
            }`}
          >
            <svg
              width={compact ? 12 : 14}
              height={compact ? 12 : 14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="10" cy="8" r="4" />
              <path d="M2 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
              <path d="M19 8v6" />
              <path d="M16 11h6" />
            </svg>
            <span>{compact ? (lang === 'id' ? 'Teman' : 'Friends') : lang === 'id' ? 'Teman' : 'Friends'}</span>
            {incomingFriendCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#f06595] text-white text-[9px] font-black flex items-center justify-center shadow">
                {incomingFriendCount}
              </span>
            )}
          </button>
          <InstallPwaButton compact={compact} />
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className={`sculpt-btn-gold rounded-full font-black ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[36px] px-3.5 text-xs'
              }`}
            >
              👑 Admin
            </button>
          )}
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
        {/* Back Circular Sculpted Button inside sub-views (except split-panel Rooms/Holdem which have their own header Back) */}
        {view !== 'hub' && view !== 'rooms' && view !== 'holdem' && (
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
              compact ? 'gap-2 py-1' : 'gap-6 py-3'
            }`}
          >
            {/* Prominent Bankruptcy Relief Claim Card (+100,000 Chips) shown right in the main Lobby */}
            {bankruptcyClaimAmount > 0 && (
              <div
                role="region"
                aria-label="Bankruptcy Chip Claim"
                className={`w-full max-w-xl glass-panel rounded-2xl border border-[#ff87a6]/60 bg-gradient-to-r from-[#3f2035]/85 via-[#2e2742]/85 to-[#243449]/85 shadow-xl flex items-center justify-between gap-3 animate-result-modal-in ${
                  compact ? 'px-3 py-1.5' : 'px-4 py-3'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/icons/chip-gold.png"
                    alt=""
                    width={512}
                    height={512}
                    className={`object-contain shrink-0 drop-shadow ${compact ? 'w-7 h-7' : 'w-10 h-10'}`}
                  />
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-[1px] rounded-full bg-gradient-to-r from-[#ff6b8b] to-[#d4447c] text-white text-[8px] font-black uppercase tracking-wider">
                        {lang === 'id' ? 'BANGKRUT' : 'BANKRUPT'}
                      </span>
                      <p className={`font-black text-[#ffe6a3] truncate ${compact ? 'text-[11px]' : 'text-sm'}`}>
                        {lang === 'id'
                          ? `Bantuan Chip +${bankruptcyClaimAmount.toLocaleString()}`
                          : `+${bankruptcyClaimAmount.toLocaleString()} Relief Chips`}
                      </p>
                    </div>
                    {!compact && (
                      <p className="text-[11px] text-[#dce6fa] mt-0.5 truncate">
                        {lang === 'id'
                          ? 'Chip kamu habis akibat kalah di meja Capsa. Klaim untuk kembali bermain!'
                          : 'Your chips ran out at the Capsa table. Claim now to jump back in!'}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={claimingBankruptcy}
                  onClick={() => void handleBankruptcyClaim()}
                  className={`ref-cta-btn rounded-xl font-black uppercase shrink-0 disabled:opacity-50 ${
                    compact ? 'min-h-[28px] px-3 text-[10px]' : 'min-h-[38px] px-4 text-xs'
                  }`}
                >
                  {claimingBankruptcy
                    ? '...'
                    : lang === 'id'
                      ? `Klaim +${bankruptcyClaimAmount.toLocaleString()}`
                      : `Claim +${bankruptcyClaimAmount.toLocaleString()}`}
                </button>
              </div>
            )}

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
                sub="6-Max / 9-Max"
                ringColor="border-[#ff87a6]/85"
                badge="LIVE"
                iconSrc="/icons/holdem.png"
                onClick={() => setView('holdem')}
              />
            </div>

            {/* Bottom Quick Action Sculpted Pills (no duplicate Find Player; +Friends is in top HUD) */}
            <div className="flex items-center justify-center flex-wrap gap-2 sm:gap-3">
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
                onClick={() => {
                  setSidebarTab('tables');
                  setView('rooms');
                }}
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
                onClick={() => {
                  setTutorialSeen(true);
                  setShowRulesModal(true);
                }}
                className={`relative sculpt-btn rounded-full font-bold text-[#eef3ff] flex items-center gap-1.5 ${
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
                {!tutorialSeen &&
                  user.stats.capsa.botPlayed + user.stats.capsa.multiplayerPlayed === 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#63e6be] text-[#0f2033] text-[8px] font-black uppercase">
                      Guide
                    </span>
                  )}
              </button>
            </div>
          </div>
        )}

        {/* VIEW 2: REFERENCE SPLIT-PANEL ROOM LIST (Left: Capsa Rooms Table | Right: Players Search & Live Tables) */}
        {view === 'rooms' && (
          <div
            className={`ref-glass-card w-full max-w-5xl rounded-3xl flex overflow-hidden ${
              compact ? 'h-[92%]' : 'h-[86%] max-h-[580px]'
            }`}
          >
            {/* LEFT PANEL: Capsa Rooms Table */}
            <div className="flex-1 min-w-0 flex flex-col">
              {/* Left Header */}
              <div
                className={`flex items-center justify-between gap-2 border-b border-white/10 shrink-0 ${
                  compact ? 'px-3 py-2' : 'px-5 py-3.5'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`relative flex items-center justify-center shrink-0 ${
                      compact ? 'w-8 h-8' : 'w-11 h-11'
                    }`}
                  >
                    <svg
                      viewBox="0 0 80 80"
                      className="absolute inset-0 w-full h-full text-white/70"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="40"
                        cy="40"
                        r="34"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeDasharray="48 12 28 14 42 12"
                        strokeLinecap="round"
                      />
                    </svg>
                    <img
                      src="/icons/find-room.png"
                      alt=""
                      width={512}
                      height={512}
                      className={`object-contain drop-shadow ${compact ? 'w-5 h-5' : 'w-7 h-7'}`}
                    />
                  </div>
                  <h2
                    className={`font-light tracking-wide text-white/95 truncate ${
                      compact ? 'text-sm' : 'text-xl'
                    }`}
                  >
                    {lang === 'id' ? 'Capsa Rooms' : 'Capsa Rooms'}
                  </h2>
                </div>

                {/* Right Controls inside Room Header (Mode Switch + Privat + Refresh + Back) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex items-center rounded-xl bg-[#27334a]/70 border border-white/12 p-0.5">
                    <button
                      type="button"
                      onClick={() => setChipPlayTarget('online')}
                      className={`rounded-lg font-bold transition-all ${
                        compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1 text-xs'
                      } ${
                        chipPlayTarget === 'online'
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      Online
                    </button>
                    <button
                      type="button"
                      onClick={() => setChipPlayTarget('bot')}
                      className={`rounded-lg font-bold transition-all ${
                        compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1 text-xs'
                      } ${
                        chipPlayTarget === 'bot'
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      vs Bot
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPrivateGameType('capsa');
                      setView('private');
                    }}
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-[#dbe6ff] transition-colors ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
                    }`}
                  >
                    {lang === 'id' ? 'Privat' : 'Private'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void fetchPublicRooms();
                      if (sidebarTab === 'players') void fetchSidebarPlayers(sidebarQuery);
                    }}
                    title="Muat ulang"
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-[#dbe6ff] ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-xs'
                    }`}
                  >
                    ↻
                  </button>

                  <button
                    type="button"
                    onClick={() => setView('hub')}
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-white ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
                    }`}
                  >
                    ↩ {lang === 'id' ? 'Hub' : 'Back'}
                  </button>
                </div>
              </div>

              {/* Table Column Headers */}
              <div
                className={`grid grid-cols-[1.05fr_1fr_0.85fr_0.7fr_0.7fr_auto] items-center gap-2 border-b border-white/10 uppercase tracking-wider text-white/50 font-semibold shrink-0 ${
                  compact ? 'px-3 py-1.5 text-[9px]' : 'px-5 py-2.5 text-[10px]'
                }`}
              >
                <span>{lang === 'id' ? 'Taruhan' : 'Stake'}</span>
                <span>{lang === 'id' ? 'Min Chip' : 'Min Chips'}</span>
                <span>{lang === 'id' ? 'Tipe' : 'Type'}</span>
                <span>{lang === 'id' ? 'Meja' : 'Tables'}</span>
                <span>{lang === 'id' ? 'Pemain' : 'Players'}</span>
                <span className="text-right pr-2">{lang === 'id' ? 'Aksi' : 'Action'}</span>
              </div>

              {/* Scrollable Room Rows */}
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                {STAKE_CHIPS.map((chip, idx) => {
                  const matchingRooms = publicRooms.filter(
                    (r) => r.gameType === 'capsa' && r.baseStake === chip.stake,
                  );
                  const tablesCount = matchingRooms.length;
                  const playersCount = matchingRooms.reduce((sum, r) => sum + r.playerCount, 0);
                  const minChips = getMinChipsForStake(chip.stake);
                  const canAfford = user.chips >= minChips;
                  const minLabel =
                    minChips >= 1_000_000
                      ? `${Number.isInteger(minChips / 1_000_000) ? minChips / 1_000_000 : (minChips / 1_000_000).toFixed(1)}M`
                      : `${Math.round(minChips / 1_000)}K`;
                  const isPinkType = chipPlayTarget === 'online' && idx % 2 === 0;

                  return (
                    <div
                      key={chip.stake}
                      className={`grid grid-cols-[1.05fr_1fr_0.85fr_0.7fr_0.7fr_auto] items-center gap-2 hover:bg-white/[0.04] transition-colors ${
                        compact ? 'px-3 py-2 text-xs' : 'px-5 py-3 text-sm'
                      }`}
                    >
                      {/* Stake */}
                      <div className="flex items-center gap-1.5 font-semibold text-white/95 tabular-nums min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            chip.tier === 'emerald'
                              ? 'bg-[#63e6be]'
                              : chip.tier === 'sapphire'
                                ? 'bg-[#5bb8f6]'
                                : 'bg-[#f3709c]'
                          }`}
                        />
                        <span className="truncate">{chip.label}</span>
                      </div>

                      {/* Min Chips (Buy-in) */}
                      <span
                        className={`font-medium tabular-nums truncate ${
                          canAfford ? 'text-white/80' : 'text-[#ff87a6]/85'
                        }`}
                      >
                        {minLabel}
                      </span>

                      {/* Type (Pink vs Sky-Cyan alternating like 9-Max / 6-Max in ref) */}
                      <span
                        className={`font-semibold truncate ${
                          chipPlayTarget === 'bot'
                            ? 'text-[#74c0fc]'
                            : isPinkType
                              ? 'text-[#f38eb0]'
                              : 'text-[#74c0fc]'
                        }`}
                      >
                        {chipPlayTarget === 'bot' ? '3 Bots' : '4-Max'}
                      </span>

                      {/* Tables count with mini table icon */}
                      <span className="inline-flex items-center gap-1.5 text-white/80 tabular-nums">
                        <svg
                          width={compact ? 12 : 14}
                          height={compact ? 12 : 14}
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          className="text-white/65 shrink-0"
                          aria-hidden="true"
                        >
                          <ellipse cx="12" cy="8" rx="9" ry="4" />
                          <path d="M11 12h2v7h-2zM7 19h10v2H7z" />
                        </svg>
                        <span>{chipPlayTarget === 'bot' ? '∞' : tablesCount}</span>
                      </span>

                      {/* Players count with mini person icon */}
                      <span className="inline-flex items-center gap-1.5 text-white/80 tabular-nums">
                        <svg
                          width={compact ? 12 : 14}
                          height={compact ? 12 : 14}
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          className="text-white/65 shrink-0"
                          aria-hidden="true"
                        >
                          <circle cx="12" cy="8" r="4" />
                          <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
                        </svg>
                        <span>{chipPlayTarget === 'bot' ? 3 : playersCount}</span>
                      </span>

                      {/* Soft Claymorphic JOIN button */}
                      <button
                        type="button"
                        data-sfx="enter_game"
                        disabled={actionBusy || !socketConnected || !canAfford}
                        title={
                          canAfford
                            ? `Join ${chip.label} table`
                            : `Requires at least ${minChips.toLocaleString()} chips`
                        }
                        onClick={() => void handleChipSelect(chip.stake)}
                        className={`ref-cta-btn-sm rounded-lg font-extrabold uppercase tracking-wider disabled:opacity-35 shrink-0 ${
                          compact ? 'px-3 py-1 text-[10px]' : 'px-4 py-1.5 text-[11px]'
                        }`}
                      >
                        JOIN
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT DARKER SIDEBAR (Matches reference 2-icon-tab sidebar: Players by Username & Live Tables) */}
            <aside
              className={`bg-[#263147]/65 border-l border-white/10 flex flex-col shrink-0 ${
                compact ? 'w-[37%] min-w-[200px]' : 'w-[33%] min-w-[260px] max-w-[330px]'
              }`}
            >
              {/* Two Icon Tabs with Luminous Sky-Blue Underline */}
              <div className="grid grid-cols-2 border-b border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => setSidebarTab('players')}
                  aria-label="Cari & Daftar Pemain"
                  className={`relative flex items-center justify-center gap-1.5 transition-colors ${
                    compact ? 'py-2.5' : 'py-4'
                  } ${
                    sidebarTab === 'players'
                      ? 'text-white border-b-2 border-[#5bb8f6] bg-white/[0.03]'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  <svg
                    width={compact ? 17 : 20}
                    height={compact ? 17 : 20}
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="9" cy="8" r="3.5" />
                    <path d="M2 19c0-3 3.1-5 7-5s7 2 7 5" />
                    <circle cx="17" cy="9" r="2.7" opacity="0.8" />
                    <path d="M16.5 14.3c2.8.3 5.5 1.8 5.5 4.7h-4.5" opacity="0.8" />
                  </svg>
                  {incomingFriendCount > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#f06595] text-white text-[9px] font-black flex items-center justify-center">
                      {incomingFriendCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarTab('tables');
                    void fetchPublicRooms();
                  }}
                  aria-label="Meja Publik Aktif"
                  className={`relative flex items-center justify-center gap-1.5 transition-colors ${
                    compact ? 'py-2.5' : 'py-4'
                  } ${
                    sidebarTab === 'tables'
                      ? 'text-white border-b-2 border-[#5bb8f6] bg-white/[0.03]'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  <svg
                    width={compact ? 17 : 20}
                    height={compact ? 17 : 20}
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <ellipse cx="12" cy="8" rx="9" ry="4" />
                    <path d="M11 12h2v7h-2zM7 19h10v2H7z" />
                  </svg>
                  {publicRooms.filter((r) => r.gameType === 'capsa').length > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#63e6be] text-[#0f2033] text-[9px] font-black flex items-center justify-center">
                      {publicRooms.filter((r) => r.gameType === 'capsa').length}
                    </span>
                  )}
                </button>
              </div>

              {/* SIDEBAR TAB 1: SEARCH & ADD PLAYERS BY USERNAME */}
              {sidebarTab === 'players' && (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  {/* Inline Username Search Box */}
                  <div className={`border-b border-white/10 shrink-0 ${compact ? 'p-2' : 'p-2.5'}`}>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#63e6be] font-black text-[11px]">
                        @
                      </span>
                      <input
                        type="text"
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        placeholder={
                          lang === 'id' ? 'Cari username pemain...' : 'Search username...'
                        }
                        className={`w-full ref-input-filled rounded-xl pl-6 pr-2.5 font-medium ${
                          compact ? 'h-7 text-[10px]' : 'h-8 text-xs'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Sidebar Column Header (ONLINE PLAYER | CHIPS) */}
                  <div
                    className={`grid grid-cols-[1fr_auto_auto] items-center gap-2 border-b border-white/8 uppercase tracking-wider text-white/55 font-semibold shrink-0 ${
                      compact ? 'px-2.5 py-1.5 text-[8px]' : 'px-3.5 py-2 text-[9px]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#63e6be]" aria-hidden="true" />
                      <span>Online ({sidebarPlayers.length})</span>
                    </span>
                    <span>Chips</span>
                    <span className="w-7 text-right">+</span>
                  </div>

                  {/* Scrollable Online Players List */}
                  <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                    {loadingSidebarPlayers ? (
                      <p className="text-[11px] text-white/55 text-center py-6">
                        {lang === 'id' ? 'Memuat pemain online...' : 'Loading online players...'}
                      </p>
                    ) : sidebarPlayers.length === 0 ? (
                      <p className="text-[11px] text-white/55 text-center py-6 px-3">
                        {sidebarQuery.trim()
                          ? lang === 'id'
                            ? `Tidak ada pemain online "@${sidebarQuery.trim()}".`
                            : `No online player matching "@${sidebarQuery.trim()}".`
                          : lang === 'id'
                            ? 'Belum ada pemain lain yang sedang online.'
                            : 'No other players online right now.'}
                      </p>
                    ) : (
                      sidebarPlayers.map((p) => (
                        <div
                          key={p.id}
                          className={`grid grid-cols-[1fr_auto_auto] items-center gap-2 hover:bg-white/[0.04] transition-colors ${
                            compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2.5'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setViewedPlayer({
                                playerId: p.id,
                                displayName: p.displayName,
                                username: p.username,
                                avatar: p.avatar,
                                chips: p.chips,
                              })
                            }
                            className="flex items-center gap-2 min-w-0 text-left group"
                          >
                            <div className="relative shrink-0">
                              <span
                                className={`rounded-full sculpt-orb flex items-center justify-center font-black text-white group-hover:brightness-110 ${
                                  compact ? 'w-6 h-6 text-[9px]' : 'w-8 h-8 text-[10px]'
                                }`}
                              >
                                {p.avatar}
                              </span>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-[#263147] ${
                                  p.isOnline ? 'bg-[#63e6be]' : 'bg-slate-400'
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <p
                                className={`font-bold text-white/95 truncate leading-tight ${
                                  compact ? 'text-[10px]' : 'text-xs'
                                }`}
                              >
                                {p.displayName}
                              </p>
                              <p className="text-[9px] text-[#63e6be] truncate leading-tight">
                                @{p.username}
                              </p>
                            </div>
                          </button>

                          <span
                            className={`font-semibold tabular-nums text-[#dce6fa] shrink-0 ${
                              compact ? 'text-[9px]' : 'text-[11px]'
                            }`}
                          >
                            {p.chips >= 1_000_000
                              ? `${(p.chips / 1_000_000).toFixed(1)}M`
                              : p.chips >= 1_000
                                ? `${Math.round(p.chips / 1_000)}K`
                                : p.chips}
                          </span>

                          {p.friendshipStatus === 'friends' && p.currentRoom?.canJoin ? (
                            <button
                              type="button"
                              data-sfx="enter_game"
                              disabled={actionBusy || user.chips < p.currentRoom.minChips}
                              onClick={() =>
                                void joinRoom({ roomId: p.currentRoom!.roomId }).catch((err) =>
                                  showToast(err instanceof Error ? err.message : 'Failed to join table.'),
                                )
                              }
                              title={
                                p.currentRoom.status === 'playing'
                                  ? 'Join table (Waiting for next round)'
                                  : 'Join friend table'
                              }
                              className="ref-cta-btn-sm rounded-lg px-2 h-6 text-[9px] font-extrabold uppercase disabled:opacity-35"
                            >
                              {p.currentRoom.status === 'playing' ? 'Wait' : 'Join'}
                            </button>
                          ) : p.friendshipStatus === 'none' ? (
                            <button
                              type="button"
                              disabled={addingFriendId === p.id}
                              onClick={() => void handleQuickAddPlayer(p)}
                              title={`Add @${p.username}`}
                              className="w-7 h-6 rounded-lg bg-[#63e6be]/20 hover:bg-[#63e6be]/35 border border-[#63e6be]/60 text-[#63e6be] font-black text-xs flex items-center justify-center disabled:opacity-40"
                            >
                              +
                            </button>
                          ) : p.friendshipStatus === 'friends' ? (
                            <span
                              title="Friends"
                              className="w-7 h-6 rounded-lg bg-[#63e6be]/15 text-[#63e6be] font-black text-[10px] flex items-center justify-center"
                            >
                              ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setViewedPlayer({
                                  playerId: p.id,
                                  displayName: p.displayName,
                                  username: p.username,
                                  avatar: p.avatar,
                                  chips: p.chips,
                                })
                              }
                              title="View friendship status"
                              className="w-7 h-6 rounded-lg bg-white/10 text-[#ffe6a3] font-black text-[10px] flex items-center justify-center"
                            >
                              ••
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* SIDEBAR TAB 2: OPEN PUBLIC TABLES + QUICK PRIVATE CODE */}
              {sidebarTab === 'tables' && (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                    {loadingList ? (
                      <p className="text-[11px] text-white/55 text-center py-6">Memuat meja...</p>
                    ) : publicRooms.filter((r) => r.gameType === 'capsa').length === 0 ? (
                      <div className="p-4 text-center space-y-1.5">
                        <p className="text-xs font-bold text-white/85">
                          {lang === 'id' ? 'Belum ada meja terbuka' : 'No open tables'}
                        </p>
                        <p className="text-[10px] text-white/55">
                          {lang === 'id'
                            ? 'Klik JOIN di sebelah kiri untuk membuka meja baru.'
                            : 'Click JOIN on the left to open a table.'}
                        </p>
                      </div>
                    ) : (
                      publicRooms
                        .filter((r) => r.gameType === 'capsa')
                        .map((room) => (
                        <div
                          key={room.roomId}
                          className={`flex items-center justify-between gap-2 hover:bg-white/[0.04] ${
                            compact ? 'px-2.5 py-2' : 'px-3.5 py-2.5'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{room.name}</p>
                            <p className="text-[10px] text-[#74c0fc]">
                              {room.playerCount}/4 • {room.baseStake.toLocaleString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            data-sfx="enter_game"
                            disabled={room.playerCount >= 4 || room.status === 'playing' || actionBusy}
                            onClick={() => void joinRoom({ roomId: room.roomId })}
                            className="ref-cta-btn rounded-lg px-2.5 py-1 text-[10px] font-extrabold text-white disabled:opacity-40 shrink-0"
                          >
                            {room.status === 'playing' ? 'MAIN' : 'JOIN'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Quick Private Room Code Bar */}
                  <div className="border-t border-white/10 p-2.5 bg-black/15 shrink-0 flex gap-1.5">
                    <input
                      type="text"
                      maxLength={8}
                      value={inviteInput}
                      onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                      placeholder={lang === 'id' ? 'Kode Privat...' : 'Invite Code...'}
                      className="flex-1 min-w-0 ref-input-outline rounded-xl px-2.5 h-8 text-[11px] font-mono uppercase tracking-wider"
                    />
                    <button
                      type="button"
                      data-sfx="enter_game"
                      disabled={actionBusy || !inviteInput.trim() || !socketConnected}
                      onClick={handleJoinCode}
                      className="ref-cta-btn rounded-xl px-3 h-8 text-[10px] font-extrabold text-white disabled:opacity-40 shrink-0"
                    >
                      {lang === 'id' ? 'MASUK' : 'JOIN'}
                    </button>
                  </div>
                </div>
              )}
            </aside>
          </div>
        )}

        {/* VIEW 2B: TEXAS HOLD'EM POKER ROOMS (Split-Panel matching Reference Poker Rooms!) */}
        {view === 'holdem' && (
          <div
            className={`ref-glass-card w-full max-w-5xl rounded-3xl flex overflow-hidden ${
              compact ? 'h-[92%]' : 'h-[86%] max-h-[580px]'
            }`}
          >
            {/* LEFT PANEL: Poker Rooms Blinds Table */}
            <div className="flex-1 min-w-0 flex flex-col">
              <div
                className={`flex items-center justify-between gap-2 border-b border-white/10 shrink-0 ${
                  compact ? 'px-3 py-2' : 'px-5 py-3.5'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`relative flex items-center justify-center shrink-0 ${
                      compact ? 'w-8 h-8' : 'w-11 h-11'
                    }`}
                  >
                    <svg
                      viewBox="0 0 80 80"
                      className="absolute inset-0 w-full h-full text-white/70"
                      fill="none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="40"
                        cy="40"
                        r="34"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeDasharray="48 12 28 14 42 12"
                        strokeLinecap="round"
                      />
                    </svg>
                    <img
                      src="/icons/holdem.png"
                      alt=""
                      width={512}
                      height={512}
                      className={`object-contain drop-shadow ${compact ? 'w-5 h-5' : 'w-7 h-7'}`}
                    />
                  </div>
                  <h2
                    className={`font-light tracking-wide text-white/95 truncate ${
                      compact ? 'text-sm' : 'text-xl'
                    }`}
                  >
                    Poker Rooms
                  </h2>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex items-center rounded-xl bg-[#27334a]/70 border border-white/12 p-0.5">
                    <button
                      type="button"
                      onClick={() => setHoldemPlayTarget('online')}
                      className={`rounded-lg font-bold transition-all ${
                        compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1 text-xs'
                      } ${
                        holdemPlayTarget === 'online'
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      Online
                    </button>
                    <button
                      type="button"
                      onClick={() => setHoldemPlayTarget('bot')}
                      className={`rounded-lg font-bold transition-all ${
                        compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1 text-xs'
                      } ${
                        holdemPlayTarget === 'bot'
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      vs Bot
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPrivateGameType('holdem');
                      setView('private');
                    }}
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-[#dbe6ff] transition-colors ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
                    }`}
                  >
                    {lang === 'id' ? 'Privat' : 'Private'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void fetchPublicRooms();
                      if (sidebarTab === 'players') void fetchSidebarPlayers(sidebarQuery);
                    }}
                    title="Refresh"
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-[#dbe6ff] ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-2.5 py-1.5 text-xs'
                    }`}
                  >
                    ↻
                  </button>

                  <button
                    type="button"
                    onClick={() => setView('hub')}
                    className={`rounded-xl bg-white/10 hover:bg-white/18 border border-white/12 font-bold text-white ${
                      compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
                    }`}
                  >
                    ↩ Back
                  </button>
                </div>
              </div>

              {/* Column Headers (Blinds | Buy-In | Type | Tables | Players | Action) */}
              <div
                className={`grid grid-cols-[1.15fr_1fr_0.85fr_0.7fr_0.7fr_auto] items-center gap-2 border-b border-white/10 uppercase tracking-wider text-white/50 font-semibold shrink-0 ${
                  compact ? 'px-3 py-1.5 text-[9px]' : 'px-5 py-2.5 text-[10px]'
                }`}
              >
                <span>Blinds</span>
                <span>Buy-In</span>
                <span>Type</span>
                <span>Tables</span>
                <span>Players</span>
                <span className="text-right pr-2">Action</span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                {HOLDEM_BLINDS.map((tier) => {
                  const holdemRooms = publicRooms.filter(
                    (r) => r.gameType === 'holdem' && r.bigBlind === tier.bigBlind,
                  );
                  const tablesCount = holdemRooms.length;
                  const playersCount = holdemRooms.reduce((sum, r) => sum + r.playerCount, 0);
                  const minBuyIn = tier.bigBlind * 20;
                  const canAfford = user.chips >= minBuyIn;
                  const minLabel =
                    minBuyIn >= 1_000_000
                      ? `${minBuyIn / 1_000_000}M`
                      : `${Math.round(minBuyIn / 1_000)}K`;

                  return (
                    <div
                      key={`${tier.smallBlind}-${tier.bigBlind}`}
                      className={`grid grid-cols-[1.15fr_1fr_0.85fr_0.7fr_0.7fr_auto] items-center gap-2 hover:bg-white/[0.04] transition-colors ${
                        compact ? 'px-3 py-2 text-xs' : 'px-5 py-3 text-sm'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-white/95 tabular-nums min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            tier.tier === 'emerald'
                              ? 'bg-[#63e6be]'
                              : tier.tier === 'sapphire'
                                ? 'bg-[#5bb8f6]'
                                : 'bg-[#f3709c]'
                          }`}
                        />
                        <span className="truncate">{tier.label}</span>
                      </div>

                      <span
                        className={`font-medium tabular-nums truncate ${
                          canAfford ? 'text-white/80' : 'text-[#ff87a6]/85'
                        }`}
                      >
                        {minLabel}
                      </span>

                      <span
                        className={`font-semibold truncate ${
                          tier.maxSeats === 9 ? 'text-[#f38eb0]' : 'text-[#74c0fc]'
                        }`}
                      >
                        {tier.maxSeats}-Max
                      </span>

                      <span className="inline-flex items-center gap-1.5 text-white/80 tabular-nums">
                        <span>{holdemPlayTarget === 'bot' ? '∞' : tablesCount}</span>
                      </span>

                      <span className="inline-flex items-center gap-1.5 text-white/80 tabular-nums">
                        <span>{holdemPlayTarget === 'bot' ? tier.maxSeats - 1 : playersCount}</span>
                      </span>

                      <button
                        type="button"
                        data-sfx="enter_game"
                        disabled={actionBusy || !socketConnected || !canAfford}
                        title={
                          canAfford
                            ? `Join ${tier.label} No-Limit Hold'em`
                            : `Requires at least ${minBuyIn.toLocaleString()} chips`
                        }
                        onClick={() => void handleHoldemBlindSelect(tier)}
                        className={`ref-cta-btn-sm rounded-lg font-extrabold uppercase tracking-wider disabled:opacity-35 shrink-0 ${
                          compact ? 'px-3 py-1 text-[10px]' : 'px-4 py-1.5 text-[11px]'
                        }`}
                      >
                        JOIN
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT SIDEBAR: Players Search & Active Poker Tables */}
            <aside
              className={`bg-[#263147]/65 border-l border-white/10 flex flex-col shrink-0 ${
                compact ? 'w-[37%] min-w-[200px]' : 'w-[33%] min-w-[260px] max-w-[330px]'
              }`}
            >
              <div className="grid grid-cols-2 border-b border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => setSidebarTab('players')}
                  className={`py-3 text-xs font-bold transition-colors ${
                    sidebarTab === 'players'
                      ? 'text-white border-b-2 border-[#5bb8f6] bg-white/[0.03]'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#63e6be]" aria-hidden="true" />
                    <span>Online ({sidebarPlayers.length})</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarTab('tables');
                    void fetchPublicRooms();
                  }}
                  className={`py-3 text-xs font-bold transition-colors ${
                    sidebarTab === 'tables'
                      ? 'text-white border-b-2 border-[#5bb8f6] bg-white/[0.03]'
                      : 'text-white/45 hover:text-white/80'
                  }`}
                >
                  Live ({publicRooms.filter((r) => r.gameType === 'holdem').length})
                </button>
              </div>

              {sidebarTab === 'players' ? (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="p-2 border-b border-white/10 shrink-0">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#63e6be] font-black text-[11px]">
                        @
                      </span>
                      <input
                        type="text"
                        value={sidebarQuery}
                        onChange={(e) => setSidebarQuery(e.target.value)}
                        placeholder="Search username..."
                        className="w-full ref-input-filled rounded-xl pl-6 pr-2.5 h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                    {loadingSidebarPlayers ? (
                      <p className="text-[11px] text-white/55 text-center py-6">
                        {lang === 'id' ? 'Memuat pemain online...' : 'Loading online players...'}
                      </p>
                    ) : sidebarPlayers.length === 0 ? (
                      <p className="text-[11px] text-white/55 text-center py-6 px-3">
                        {sidebarQuery.trim()
                          ? lang === 'id'
                            ? `Tidak ada pemain online "@${sidebarQuery.trim()}".`
                            : `No online player matching "@${sidebarQuery.trim()}".`
                          : lang === 'id'
                            ? 'Belum ada pemain lain yang sedang online.'
                            : 'No other players online right now.'}
                      </p>
                    ) : (
                      sidebarPlayers.map((p) => (
                        <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setViewedPlayer({
                                playerId: p.id,
                                displayName: p.displayName,
                                username: p.username,
                                avatar: p.avatar,
                                chips: p.chips,
                              })
                            }
                            className="flex items-center gap-2 min-w-0 text-left group"
                          >
                            <div className="relative shrink-0">
                              <span className="w-7 h-7 rounded-full sculpt-orb flex items-center justify-center font-black text-[10px] text-white group-hover:brightness-110">
                                {p.avatar}
                              </span>
                              <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-[#263147] bg-[#63e6be]" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{p.displayName}</p>
                              <p className="text-[9px] text-[#63e6be] truncate">@{p.username}</p>
                            </div>
                          </button>
                          {p.friendshipStatus === 'friends' && p.currentRoom?.canJoin ? (
                            <button
                              type="button"
                              data-sfx="enter_game"
                              onClick={() =>
                                void joinRoom({ roomId: p.currentRoom!.roomId }).catch((err) =>
                                  showToast(err instanceof Error ? err.message : 'Failed to join.'),
                                )
                              }
                              className="ref-cta-btn-sm rounded-lg px-2.5 h-6 text-[9px] font-extrabold uppercase"
                            >
                              {p.currentRoom.status === 'playing' ? 'Wait' : 'Join'}
                            </button>
                          ) : p.friendshipStatus === 'none' ? (
                            <button
                              type="button"
                              onClick={() => void handleQuickAddPlayer(p)}
                              className="w-7 h-6 rounded-lg bg-[#63e6be]/20 border border-[#63e6be]/60 text-[#63e6be] font-black text-xs"
                            >
                              +
                            </button>
                          ) : (
                            <span className="text-[10px] text-[#63e6be] font-bold">✓</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar divide-y divide-white/8">
                    {publicRooms.filter((r) => r.gameType === 'holdem').length === 0 ? (
                      <p className="text-[11px] text-white/55 text-center py-6 px-3">
                        No open Poker tables yet. Tap JOIN on the left to open one!
                      </p>
                    ) : (
                      publicRooms
                        .filter((r) => r.gameType === 'holdem')
                        .map((room) => (
                          <div
                            key={room.roomId}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{room.name}</p>
                              <p className="text-[10px] text-[#74c0fc]">
                                {room.playerCount}/{room.maxPlayers} • Min{' '}
                                {(room.minBuyIn ?? room.baseStake * 20).toLocaleString()}
                              </p>
                            </div>
                            <button
                              type="button"
                              data-sfx="enter_game"
                              onClick={() =>
                                void joinRoom({ roomId: room.roomId }).catch((err) =>
                                  showToast(err instanceof Error ? err.message : 'Failed to join.'),
                                )
                              }
                              className="ref-cta-btn-sm rounded-lg px-2.5 py-1 text-[10px] font-extrabold uppercase shrink-0"
                            >
                              {room.status === 'playing' ? 'Wait' : 'Join'}
                            </button>
                          </div>
                        ))
                    )}
                  </div>
                  <div className="border-t border-white/10 p-2.5 bg-black/15 shrink-0 flex gap-1.5">
                    <input
                      type="text"
                      maxLength={8}
                      value={inviteInput}
                      onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                      placeholder="Invite Code..."
                      className="flex-1 min-w-0 ref-input-outline rounded-xl px-2.5 h-8 text-[11px] font-mono uppercase tracking-wider"
                    />
                    <button
                      type="button"
                      data-sfx="enter_game"
                      disabled={actionBusy || !inviteInput.trim() || !socketConnected}
                      onClick={handleJoinCode}
                      className="ref-cta-btn-sm rounded-xl px-3 h-8 text-[10px] font-extrabold shrink-0"
                    >
                      JOIN
                    </button>
                  </div>
                </div>
              )}
            </aside>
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
                <div className="flex items-center justify-between gap-2">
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
                  <div className="inline-flex rounded-full bg-[#242e42]/80 border border-white/15 p-0.5">
                    <button
                      type="button"
                      onClick={() => setPrivateGameType('capsa')}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        privateGameType === 'capsa' ? 'bg-white/18 text-white' : 'text-white/60'
                      }`}
                    >
                      Capsa
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrivateGameType('holdem')}
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        privateGameType === 'holdem' ? 'bg-white/18 text-white' : 'text-white/60'
                      }`}
                    >
                      Hold&apos;em
                    </button>
                  </div>
                </div>
                <p className={`text-white/75 ${compact ? 'text-[11px]' : 'text-xs'}`}>
                  {lang === 'id'
                    ? 'Bagikan link atau kode 6 karakter ke teman. Kursi kosong bisa diisi bot.'
                    : 'Share a link or 6-character code with friends. Bots can fill empty seats.'}
                </p>
              </div>
              {privateGameType === 'capsa' ? (
                <div className="flex flex-wrap gap-3 text-xs text-[#eef3ff]">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={instantWinEnabled}
                      onChange={(e) => setInstantWinEnabled(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#63e6be]"
                    />
                    <span className={compact ? 'text-[11px]' : 'text-xs'}>Instant Win</span>
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={jokerEnabled}
                      onChange={(e) => setJokerEnabled(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#63e6be]"
                    />
                    <span className={compact ? 'text-[11px]' : 'text-xs'}>Rare Joker</span>
                  </label>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <select
                    value={holdemPrivateBB}
                    onChange={(e) => setHoldemPrivateBB(Number(e.target.value))}
                    className="sculpt-input rounded-xl px-2.5 py-1.5 text-xs font-bold"
                  >
                    {HOLDEM_BLINDS.map((b) => (
                      <option key={b.bigBlind} value={b.bigBlind} className="bg-[#232c3f]">
                        Blinds {b.label}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1">
                    {([6, 9] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setHoldemPrivateSeats(sz)}
                        className={`rounded-xl text-xs font-bold ${
                          holdemPrivateSeats === sz
                            ? 'bg-white/20 text-white border border-white/30'
                            : 'bg-[#242e42]/70 text-white/60 border border-white/10'
                        }`}
                      >
                        {sz}-Max
                      </button>
                    ))}
                  </div>
                </div>
              )}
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
            <div className="flex items-center justify-between gap-2 pr-12 flex-wrap">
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
                    {leaderboardPeriod === 'daily'
                      ? lang === 'id'
                        ? 'Pertandingan multiplayer 24 jam terakhir.'
                        : 'Human multiplayer matches in the last 24 hours.'
                      : leaderboardPeriod === 'weekly'
                        ? lang === 'id'
                          ? 'Pertandingan multiplayer 7 hari terakhir.'
                          : 'Human multiplayer matches in the last 7 days.'
                        : lang === 'id'
                          ? 'Hanya menghitung kemenangan multiplayer manusia sepanjang masa.'
                          : 'Counts all-time human multiplayer matches only.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="inline-flex items-center rounded-full bg-[#242e42]/80 border border-white/15 p-0.5">
                  {(
                    [
                      ['all', 'All'],
                      ['capsa', 'Capsa'],
                      ['holdem', "Hold'em"],
                    ] as const
                  ).map(([gKey, label]) => (
                    <button
                      key={gKey}
                      type="button"
                      onClick={() => setLeaderboardGame(gKey)}
                      className={`rounded-full font-bold transition-all ${
                        compact ? 'min-h-[26px] px-2 text-[10px]' : 'min-h-[30px] px-2.5 text-xs'
                      } ${
                        leaderboardGame === gKey
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center rounded-full bg-[#242e42]/80 border border-white/15 p-0.5">
                  {(
                    [
                      ['daily', lang === 'id' ? 'Harian' : 'Daily'],
                      ['weekly', lang === 'id' ? 'Mingguan' : 'Weekly'],
                      ['all', lang === 'id' ? 'Semua' : 'All-Time'],
                    ] as const
                  ).map(([periodKey, label]) => (
                    <button
                      key={periodKey}
                      type="button"
                      onClick={() => setLeaderboardPeriod(periodKey)}
                      className={`rounded-full font-bold transition-all ${
                        compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[30px] px-3 text-xs'
                      } ${
                        leaderboardPeriod === periodKey
                          ? 'bg-white/18 text-white shadow-sm'
                          : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void fetchLeaderboard(leaderboardPeriod, leaderboardGame)}
                  className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white"
                >
                  ↻
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar">
              {loadingList ? (
                <p className="text-xs text-white/70 py-6 text-center">
                  {lang === 'id' ? 'Memuat peringkat...' : 'Loading leaderboard...'}
                </p>
              ) : leaderboard.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-6 px-4 text-center text-xs text-white/70">
                  {leaderboardPeriod === 'daily'
                    ? lang === 'id'
                      ? 'Belum ada pertandingan multiplayer dalam 24 jam terakhir.'
                      : 'No multiplayer matches finished in the last 24 hours.'
                    : leaderboardPeriod === 'weekly'
                      ? lang === 'id'
                        ? 'Belum ada pertandingan multiplayer dalam 7 hari terakhir.'
                        : 'No multiplayer matches finished in the last 7 days.'
                      : lang === 'id'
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
                      {leaderboardPeriod !== 'all' && (
                        <th className="py-1.5 pr-2 text-right">
                          {lang === 'id' ? 'Net Chip' : 'Net Chips'}
                        </th>
                      )}
                      <th className="py-1.5 text-right">Chips</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {leaderboard.map((row) => (
                      <tr
                        key={row.userId}
                        onClick={() =>
                          setViewedPlayer({
                            playerId: row.userId,
                            displayName: row.displayName,
                            username: row.username,
                            avatar: row.avatar,
                            chips: row.chips,
                          })
                        }
                        className="hover:bg-white/10 cursor-pointer transition-colors"
                      >
                        <td className="py-2 pr-2 font-black text-[#63e6be] tabular-nums">
                          {row.rank}
                        </td>
                        <td className="py-2 pr-2">
                          <span className="font-bold text-white">{row.displayName}</span>
                          {row.username && (
                            <span className="ml-1.5 text-[10px] font-semibold text-[#63e6be]">
                              @{row.username}
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">
                          {row.wins}/{row.played}
                        </td>
                        <td className="py-2 pr-2 tabular-nums">{row.winRate}%</td>
                        {leaderboardPeriod !== 'all' && (
                          <td
                            className={`py-2 pr-2 text-right font-bold tabular-nums ${
                              (row.netChips ?? 0) >= 0 ? 'text-[#63e6be]' : 'text-[#ff87a6]'
                            }`}
                          >
                            {(row.netChips ?? 0) >= 0
                              ? `+${(row.netChips ?? 0).toLocaleString()}`
                              : (row.netChips ?? 0).toLocaleString()}
                          </td>
                        )}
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

      {friendsModalTab && (
        <FriendsModal
          compact={compact}
          initialTab={friendsModalTab}
          onClose={() => setFriendsModalTab(null)}
        />
      )}

      {viewedPlayer && (
        <PlayerProfileModal
          target={viewedPlayer}
          compact={compact}
          onClose={() => setViewedPlayer(null)}
          onFriendshipChange={syncSidebarFriendship}
        />
      )}

      {showAdminModal && user.role === 'admin' && (
        <AdminModal
          compact={compact}
          onClose={() => {
            setShowAdminModal(false);
            if ((view === 'rooms' || view === 'holdem') && sidebarTab === 'players') {
              void fetchSidebarPlayers(sidebarQuery, true);
            }
          }}
        />
      )}

      {/* Interactive Capsa Banting Tutorial & Quick Rules Modal */}
      {showRulesModal && (
        <CapsaTutorialModal
          compact={compact}
          initialTab="tutorial"
          onClose={() => setShowRulesModal(false)}
          onStartBotPractice={() => void handleStartBot()}
        />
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
