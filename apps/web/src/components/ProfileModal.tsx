import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getLevelProgress, WalletTransaction } from '@arxenova/engine';
import { api } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { SlidingTabs } from './SlidingTabs';

const AVATAR_PRESETS = ['♠', '♥', '♦', '♣', '👑', '🃏', '🔥', '⚡', '🦁', '🐉', '💎'];

type ProfileTab = 'stats' | 'history' | 'blocked';

export function ProfileModal({ compact, onClose }: { compact: boolean; onClose: () => void }) {
  const { user, token, lang, setUserProfile, setBlockedUserIds, showToast } = useAppStore();
  const [tab, setTab] = useState<ProfileTab>('stats');
  const [tabDir, setTabDir] = useState<'forward' | 'backward' | null>(null);
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [avatar, setAvatar] = useState(user?.avatar ?? '');
  const [saving, setSaving] = useState(false);

  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [loadingTx, setLoadingTx] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setUsername(user.username);
      setAvatar(user.avatar);
    }
  }, [user?.id]);

  useEffect(() => {
    if (tab !== 'history' || !token) return;
    setLoadingTx(true);
    api
      .getTransactions(token)
      .then((res) => setTransactions(res.transactions))
      .catch(() => {})
      .finally(() => setLoadingTx(false));
  }, [tab, token]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!user || !token) return null;

  const mpPlayed = user.stats.capsa.multiplayerPlayed;
  const mpWon = user.stats.capsa.multiplayerWon;
  const mpWinRate = mpPlayed > 0 ? Math.round((mpWon / mpPlayed) * 100) : 0;

  const botPlayed = user.stats.capsa.botPlayed;
  const botWon = user.stats.capsa.botWon;
  const botWinRate = botPlayed > 0 ? Math.round((botWon / botPlayed) * 100) : 0;

  const totalPlayed = mpPlayed + botPlayed;
  const totalWon = mpWon + botWon;
  const totalWinRate = totalPlayed > 0 ? Math.round((totalWon / totalPlayed) * 100) : 0;

  const hStats = user.stats.holdem ?? {
    multiplayerPlayed: 0,
    multiplayerWon: 0,
    botPlayed: 0,
    botWon: 0,
    biggestWin: 0,
  };
  const hTotalPlayed = hStats.multiplayerPlayed + hStats.botPlayed;
  const hTotalWon = hStats.multiplayerWon + hStats.botWon;
  const hWinRate = hTotalPlayed > 0 ? Math.round((hTotalWon / hTotalPlayed) * 100) : 0;

  const xpProgress = getLevelProgress(user.xp ?? 0);

  const initialsOption = (displayName.trim() || user.displayName).slice(0, 2).toUpperCase();

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!token || saving) return;
    setSaving(true);
    try {
      const res = await api.updateProfile(token, { displayName, username, avatar });
      setUserProfile(res.user);
      showToast(lang === 'id' ? 'Profil berhasil diperbarui!' : 'Profile updated!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnblock(targetId: string) {
    if (!token) return;
    try {
      const res = await api.unblockUser(token, targetId);
      setBlockedUserIds(res.blockedUserIds);
      showToast(lang === 'id' ? 'Blokir pemain dibuka.' : 'Player unblocked.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuka blokir.');
    }
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-2.5 text-[#f1f5ff] animate-backdrop-fade"
    >
      <div
        className={`glass-panel rounded-3xl w-full max-w-2xl flex flex-col overflow-hidden animate-modal-enter ${
          compact ? 'h-[88dvh] p-3.5 space-y-2.5' : 'h-[min(580px,88dvh)] p-5 space-y-4'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`sculpt-orb rounded-full flex items-center justify-center font-black text-white shrink-0 ${
                compact ? 'w-9 h-9 text-sm' : 'w-12 h-12 text-lg'
              }`}
            >
              {avatar || user.avatar}
            </span>
            <div className="min-w-0">
              <h2
                id="profile-modal-title"
                className={`font-black text-white truncate flex items-center gap-1.5 ${
                  compact ? 'text-sm' : 'text-lg'
                }`}
              >
                <span>{user.displayName}</span>
                {user.role === 'admin' && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#ffe399]/25 border border-[#ffe399] text-[#ffe399] text-[9px] font-black">
                    ADMIN
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-[#bfd0f0] truncate">
                <span className="text-[#63e6be] font-bold">@{user.username}</span> • Lv.{user.level}{' '}
                • {user.type === 'registered' ? user.email : 'Akun Tamu'} •{' '}
                <span className="text-[#ffe6a3] font-bold">{user.chips.toLocaleString()} chips</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="sculpt-btn min-h-[32px] px-3 rounded-full text-xs font-bold text-white shrink-0"
          >
            {lang === 'id' ? 'Tutup' : 'Close'}
          </button>
        </div>

        {/* Sculpted Sliding Tabs */}
        <SlidingTabs<ProfileTab>
          value={tab}
          compact={compact}
          accent="cyan"
          ariaLabel={lang === 'id' ? 'Navigasi Profil' : 'Profile Navigation'}
          items={[
            { id: 'stats', label: lang === 'id' ? 'Profil & Statistik' : 'Profile & Stats' },
            { id: 'history', label: lang === 'id' ? 'Riwayat Chip' : 'Chip History' },
            {
              id: 'blocked',
              label: `${lang === 'id' ? 'Blokir' : 'Blocked'} (${user.blockedUserIds.length})`,
            },
          ]}
          onChange={(next, dir) => {
            setTabDir(dir);
            setTab(next);
          }}
        />

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar">
          <div
            key={tab}
            role="tabpanel"
            className={`min-h-full ${
              tabDir === 'forward'
                ? 'animate-tab-from-right'
                : tabDir === 'backward'
                  ? 'animate-tab-from-left'
                  : ''
            }`}
          >
          {tab === 'stats' && (
            <div className={`grid ${compact ? 'grid-cols-2 gap-3' : 'grid-cols-1 sm:grid-cols-2 gap-4'}`}>
              {/* Left: EXP Progress + Detailed Stats */}
              <div className="space-y-2">
                {/* EXP & Level Bar Card */}
                <div className="rounded-2xl bg-[#242e42]/80 border border-white/12 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-black text-white">
                      Lv.{xpProgress.level}{' '}
                      <span className="text-[#98f0e0] font-semibold">
                        → Lv.{xpProgress.level + 1}
                      </span>
                    </span>
                    <span className="text-[10px] font-bold text-[#a5d8ff] tabular-nums">
                      {xpProgress.currentLevelXp.toLocaleString()} /{' '}
                      {xpProgress.nextLevelXp.toLocaleString()} EXP ({xpProgress.progressPercent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#1a2232] overflow-hidden border border-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#98f0e0] via-[#6cbcf2] to-[#5782e6] transition-all duration-300"
                      style={{ width: `${Math.max(3, xpProgress.progressPercent)}%` }}
                    />
                  </div>
                  <p className="text-[9px] text-white/55">
                    {lang === 'id'
                      ? `Total ${xpProgress.totalXp.toLocaleString()} EXP • Bot +20/+45 • Multiplayer +40/+90 • Harian +15`
                      : `Total ${xpProgress.totalXp.toLocaleString()} EXP • Bot +20/+45 • Multiplayer +40/+90 • Daily +15`}
                  </p>
                </div>

                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#a5d8ff]">
                  {lang === 'id' ? 'Statistik Capsa Banting' : 'Capsa Banting Statistics'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <StatBox
                    compact={compact}
                    label="Win Rate Total"
                    value={`${totalWinRate}%`}
                    sub={`${totalWon}/${totalPlayed} ronde`}
                    accent="text-[#63e6be]"
                  />
                  <StatBox
                    compact={compact}
                    label="Biggest Win"
                    value={user.stats.capsa.biggestWin.toLocaleString()}
                    sub="chips / ronde"
                    accent="text-[#ffe6a3]"
                  />
                  <StatBox
                    compact={compact}
                    label="Multiplayer"
                    value={`${mpWinRate}%`}
                    sub={`${mpWon} menang / ${mpPlayed}`}
                    accent="text-[#74c0fc]"
                  />
                  <StatBox
                    compact={compact}
                    label="Lawan Bot"
                    value={`${botWinRate}%`}
                    sub={`${botWon} menang / ${botPlayed}`}
                    accent="text-[#c0a6ff]"
                  />
                </div>

                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#98f0e0] pt-1">
                  Texas Hold&apos;em Statistics
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <StatBox
                    compact={compact}
                    label="Hold'em Win Rate"
                    value={`${hWinRate}%`}
                    sub={`${hTotalWon}/${hTotalPlayed} hands`}
                    accent="text-[#63e6be]"
                  />
                  <StatBox
                    compact={compact}
                    label="Biggest Pot Won"
                    value={hStats.biggestWin.toLocaleString()}
                    sub="chips / hand"
                    accent="text-[#ffe6a3]"
                  />
                </div>
              </div>

              {/* Right: Edit Name, Username & Avatar Picker */}
              <form onSubmit={handleSaveProfile} className="space-y-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#a5d8ff]">
                  {lang === 'id' ? 'Ubah Nama, Username & Avatar' : 'Edit Profile & Avatar'}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label htmlFor="profile-name-input" className="block text-[9px] text-white/65 mb-0.5 font-bold">
                      {lang === 'id' ? 'Nama Tampilan' : 'Display Name'}
                    </label>
                    <input
                      id="profile-name-input"
                      type="text"
                      minLength={2}
                      maxLength={24}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Nama tampilan"
                      className={`w-full sculpt-input rounded-2xl font-bold ${
                        compact ? 'min-h-[30px] px-2.5 text-xs' : 'min-h-[38px] px-3 text-sm'
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="profile-username-input" className="block text-[9px] text-white/65 mb-0.5 font-bold">
                      Username (@)
                    </label>
                    <input
                      id="profile-username-input"
                      type="text"
                      minLength={3}
                      maxLength={20}
                      value={username}
                      onChange={(e) =>
                        setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                      }
                      placeholder="username_unik"
                      className={`w-full sculpt-input rounded-2xl font-bold ${
                        compact ? 'min-h-[30px] px-2.5 text-xs' : 'min-h-[38px] px-3 text-sm'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <p className="text-[10px] text-white/70 mb-1">
                    {lang === 'id' ? 'Pilih Avatar:' : 'Choose Avatar:'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAvatar(initialsOption)}
                      className={`rounded-full font-black flex items-center justify-center transition-transform hover:scale-105 ${
                        compact ? 'w-7 h-7 text-[10px]' : 'w-9 h-9 text-xs'
                      } ${
                        avatar === initialsOption
                          ? 'bg-gradient-to-br from-[#63e6be] to-[#50b8f7] text-[#0f2033] ring-2 ring-white'
                          : 'sculpt-btn text-white'
                      }`}
                      title="Inisial Nama"
                    >
                      {initialsOption}
                    </button>
                    {AVATAR_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAvatar(preset)}
                        className={`rounded-full font-bold flex items-center justify-center transition-transform hover:scale-105 ${
                          compact ? 'w-7 h-7 text-xs' : 'w-9 h-9 text-sm'
                        } ${
                          avatar === preset
                            ? 'bg-gradient-to-br from-[#63e6be] to-[#50b8f7] text-[#0f2033] ring-2 ring-white'
                            : 'sculpt-btn text-white'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || displayName.trim().length < 2 || username.trim().length < 3}
                  className={`w-full sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 ${
                    compact ? 'min-h-[32px] text-xs' : 'min-h-[40px] text-sm'
                  }`}
                >
                  {saving ? 'Menyimpan...' : lang === 'id' ? 'Simpan Perubahan' : 'Save Changes'}
                </button>
              </form>
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-1.5 min-h-full">
              {loadingTx ? (
                <div className="min-h-[220px] flex items-center justify-center">
                  <p className="text-xs text-white/65 text-center">Memuat riwayat...</p>
                </div>
              ) : transactions.length === 0 ? (
                <div className="min-h-[220px] flex items-center justify-center">
                  <p className="text-xs text-white/65 text-center">
                    Belum ada riwayat transaksi chip.
                  </p>
                </div>
              ) : (
                transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[9px] uppercase tracking-wide text-[#a5d8ff]">
                          {formatTxReason(tx.reason)}
                        </span>
                        <span className="truncate text-white/85">{tx.note || '-'}</span>
                      </p>
                      <p className="text-[10px] text-white/55 mt-0.5">
                        {new Date(tx.createdAt).toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p
                        className={`font-black ${
                          tx.delta >= 0 ? 'text-[#63e6be]' : 'text-[#ff87a6]'
                        }`}
                      >
                        {tx.delta >= 0
                          ? `+${tx.delta.toLocaleString()}`
                          : tx.delta.toLocaleString()}
                      </p>
                      <p className="text-[10px] text-white/60">
                        Saldo: {tx.balanceAfter.toLocaleString()}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'blocked' && (
            <div className="space-y-2 min-h-full">
              {user.blockedUserIds.length === 0 ? (
                <div className="min-h-[240px] flex items-center justify-center">
                  <p className="text-xs text-white/65 text-center">
                    {lang === 'id'
                      ? 'Tidak ada pemain yang kamu blokir.'
                      : 'You have not blocked any players.'}
                  </p>
                </div>
              ) : (
                user.blockedUserIds.map((blockedId) => (
                  <div
                    key={blockedId}
                    className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-mono text-white/85 truncate">{blockedId}</span>
                    <button
                      type="button"
                      onClick={() => void handleUnblock(blockedId)}
                      className="sculpt-btn min-h-[28px] px-3 rounded-full text-[11px] font-bold text-[#63e6be] shrink-0"
                    >
                      Buka Blokir
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

function StatBox({
  compact,
  label,
  value,
  sub,
  accent,
}: {
  compact: boolean;
  label: string;
  value: string;
  sub: string;
  accent: string;
}) {
  return (
    <div
      className={`rounded-2xl bg-[#242e42]/75 border border-white/12 ${
        compact ? 'p-2' : 'p-3'
      }`}
    >
      <p className="text-[10px] text-white/65 font-semibold">{label}</p>
      <p className={`font-black tabular-nums leading-tight mt-0.5 ${accent} ${compact ? 'text-sm' : 'text-lg'}`}>
        {value}
      </p>
      <p className="text-[10px] text-white/55 mt-0.5">{sub}</p>
    </div>
  );
}

function formatTxReason(reason: WalletTransaction['reason']): string {
  switch (reason) {
    case 'initial':
      return 'Awal';
    case 'round_win':
      return 'Menang';
    case 'round_loss':
      return 'Kalah';
    case 'daily_bonus':
      return 'Bonus';
    case 'refill':
      return 'Refill';
    case 'admin_inject':
      return 'Admin';
  }
}
