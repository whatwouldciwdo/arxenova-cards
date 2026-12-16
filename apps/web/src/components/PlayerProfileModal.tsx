import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BotDifficulty,
  FriendshipStatus,
  getLevelProgress,
  PublicPlayerProfile,
} from '@arxenova/engine';
import { api } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { THROWABLE_ITEMS, ThrowablePropSvg } from './TableReactions';

export interface PlayerProfileTarget {
  playerId: string;
  displayName: string;
  username?: string;
  avatar?: string;
  chips?: number;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
}

interface PlayerProfileModalProps {
  target: PlayerProfileTarget;
  compact: boolean;
  onClose: () => void;
  onReport?: (target: { playerId: string; displayName: string }) => void;
  onFriendshipChange?: (userId: string, status: FriendshipStatus) => void;
}

export function PlayerProfileModal({
  target,
  compact,
  onClose,
  onReport,
  onFriendshipChange,
}: PlayerProfileModalProps) {
  const {
    user,
    token,
    lang,
    activeRoom,
    activeHoldemRoom,
    joinRoom,
    throwItem,
    setBlockedUserIds,
    refreshFriends,
    showToast,
  } = useAppStore();
  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [loading, setLoading] = useState(!target.isBot);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isMe = user?.id === target.playerId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (target.isBot || !token) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getPlayerProfile(token, target.playerId)
      .then((res) => {
        if (!cancelled) setProfile(res.player);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat profil pemain.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target.playerId, target.isBot, token]);

  async function handleAddFriend() {
    if (!token || !profile || busy) return;
    setBusy(true);
    try {
      const res = await api.sendFriendRequest(token, { targetUserId: profile.id });
      setProfile((p) => (p ? { ...p, friendshipStatus: res.status } : p));
      onFriendshipChange?.(profile.id, res.status);
      void refreshFriends();
      showToast(
        res.autoAccepted || res.status === 'friends'
          ? lang === 'id'
            ? `Sekarang kamu berteman dengan ${profile.displayName}!`
            : `You are now friends with ${profile.displayName}!`
          : lang === 'id'
            ? `Permintaan pertemanan dikirim ke @${profile.username}!`
            : `Friend request sent to @${profile.username}!`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambahkan teman.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRespond(accept: boolean) {
    if (!token || !profile || busy) return;
    setBusy(true);
    try {
      const res = await api.respondFriendRequest(token, profile.id, accept);
      setProfile((p) => (p ? { ...p, friendshipStatus: res.status } : p));
      onFriendshipChange?.(profile.id, res.status);
      void refreshFriends();
      showToast(
        accept
          ? lang === 'id'
            ? `Permintaan ${profile.displayName} diterima!`
            : `Accepted ${profile.displayName}'s request!`
          : lang === 'id'
            ? `Permintaan ${profile.displayName} ditolak.`
            : `Declined ${profile.displayName}'s request.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses permintaan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFriend() {
    if (!token || !profile || busy) return;
    setBusy(true);
    try {
      await api.removeFriend(token, profile.id);
      const wasPending = profile.friendshipStatus === 'outgoing_pending';
      setProfile((p) => (p ? { ...p, friendshipStatus: 'none' } : p));
      onFriendshipChange?.(profile.id, 'none');
      void refreshFriends();
      showToast(
        wasPending
          ? lang === 'id'
            ? 'Permintaan pertemanan dibatalkan.'
            : 'Friend request cancelled.'
          : lang === 'id'
            ? `${profile.displayName} dihapus dari daftar teman.`
            : `Removed ${profile.displayName} from friends.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus teman.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleBlock() {
    if (!token || !profile || busy) return;
    setBusy(true);
    try {
      const nextBlocked = !profile.isBlocked;
      const res = nextBlocked
        ? await api.blockUser(token, profile.id)
        : await api.unblockUser(token, profile.id);
      setBlockedUserIds(res.blockedUserIds);
      setProfile((p) => (p ? { ...p, isBlocked: nextBlocked } : p));
      showToast(
        nextBlocked
          ? `${profile.displayName} diblokir.`
          : `Blokir ${profile.displayName} dibuka.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status blokir.');
    } finally {
      setBusy(false);
    }
  }

  const displayName = profile?.displayName ?? target.displayName;
  const username = profile?.username ?? target.username;
  const avatar = profile?.avatar ?? target.avatar ?? displayName.slice(0, 2).toUpperCase();
  const chips = profile?.chips ?? target.chips ?? 0;

  const mpPlayed = profile?.stats.capsa.multiplayerPlayed ?? 0;
  const mpWon = profile?.stats.capsa.multiplayerWon ?? 0;
  const mpWinRate = mpPlayed > 0 ? Math.round((mpWon / mpPlayed) * 100) : 0;

  const botPlayed = profile?.stats.capsa.botPlayed ?? 0;
  const botWon = profile?.stats.capsa.botWon ?? 0;
  const botWinRate = botPlayed > 0 ? Math.round((botWon / botPlayed) * 100) : 0;

  const totalPlayed = mpPlayed + botPlayed;
  const totalWon = mpWon + botWon;
  const totalWinRate = totalPlayed > 0 ? Math.round((totalWon / totalPlayed) * 100) : 0;
  const xpProgress = getLevelProgress(profile?.xp ?? 0);

  async function handleJoinPlayerRoom() {
    if (!profile?.currentRoom || busy) return;
    setBusy(true);
    try {
      await joinRoom({ roomId: profile.currentRoom.roomId });
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to join table.');
    } finally {
      setBusy(false);
    }
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-profile-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 text-[#f1f5ff] animate-backdrop-fade"
    >
      <div
        className={`glass-panel rounded-3xl w-full max-w-md max-h-[90dvh] overflow-y-auto no-scrollbar animate-modal-enter ${
          compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-4'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <span
                className={`sculpt-orb rounded-full flex items-center justify-center font-black text-white ${
                  compact ? 'w-11 h-11 text-sm' : 'w-14 h-14 text-lg'
                }`}
              >
                {avatar}
              </span>
              {!target.isBot && profile && (
                <span
                  title={profile.isOnline ? 'Online' : 'Offline'}
                  className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-[#2a3448] ${
                    profile.isOnline
                      ? 'bg-[#63e6be] shadow-[0_0_8px_rgba(99,230,190,0.9)]'
                      : 'bg-slate-400'
                  }`}
                />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="player-profile-title"
                className={`font-black text-white truncate flex items-center gap-1.5 ${
                  compact ? 'text-sm' : 'text-lg'
                }`}
              >
                <span className="truncate">{displayName}</span>
                {target.isBot && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#74c0fc]/20 border border-[#74c0fc]/60 text-[#a5d8ff] text-[9px] font-black shrink-0">
                    BOT
                  </span>
                )}
                {profile?.role === 'admin' && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#ffe399]/25 border border-[#ffe399] text-[#ffe399] text-[9px] font-black shrink-0">
                    ADMIN
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-[#bfd0f0] truncate">
                {target.isBot ? (
                  <>
                    AI Capsa Banting •{' '}
                    <span className="text-[#63e6be] font-bold uppercase">
                      {target.botDifficulty ?? 'medium'}
                    </span>
                  </>
                ) : (
                  <>
                    {username && <span className="text-[#63e6be] font-bold">@{username}</span>}
                    {profile && (
                      <>
                        {username ? ' • ' : ''}Lv.{profile.level} •{' '}
                        <span className={profile.isOnline ? 'text-[#63e6be]' : 'text-white/55'}>
                          {profile.isOnline ? 'Online' : 'Offline'}
                        </span>
                      </>
                    )}
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white shrink-0"
          >
            {lang === 'id' ? 'Tutup' : 'Close'}
          </button>
        </div>

        {/* Chips Pill */}
        <div className="rounded-2xl bg-[#242e42]/80 border border-white/12 px-3 py-2 flex items-center justify-between">
          <span className="text-[11px] font-bold text-[#bfd0f0]">
            {lang === 'id' ? 'Saldo Chip' : 'Chip Balance'}
          </span>
          <span className="inline-flex items-center gap-1.5 font-black tabular-nums text-sm text-[#ffe6a3]">
            <img src="/icons/chip-gold.png" alt="" width={512} height={512} className="w-4 h-4 object-contain" />
            {chips.toLocaleString()}
          </span>
        </div>

        {/* Throwable Tabletop Props Bar (available in both Capsa & Hold'em against humans & bots) */}
        {!isMe && Boolean(activeRoom || activeHoldemRoom) && (
          <div className="rounded-2xl bg-[#242e42]/80 border border-white/12 px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#ffe399]">
                {lang === 'id' ? 'Lempar Item ke Pemain' : 'Throw Tabletop Item'}
              </span>
              <span className="text-[10px] text-white/60">
                {lang === 'id' ? 'Gratis • Real-time' : 'Free • Live'}
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {THROWABLE_ITEMS.map((prop) => {
                const label = lang === 'id' ? prop.labelId : prop.labelEn;
                return (
                  <button
                    key={prop.id}
                    type="button"
                    data-sfx="none"
                    onClick={() => {
                      void throwItem(target.playerId, prop.id);
                      onClose();
                    }}
                    title={`${lang === 'id' ? 'Lempar' : 'Throw'} ${label}`}
                    className="rounded-xl bg-[#2f3c56] hover:bg-[#3a4a69] border border-white/12 py-1.5 px-1 flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95"
                  >
                    <ThrowablePropSvg item={prop.id} size={compact ? 22 : 26} />
                    <span className="text-[9px] font-bold text-[#e6eeff] leading-none truncate max-w-full">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Body */}
        {target.isBot ? (
          <p className="rounded-2xl bg-[#242e42]/65 border border-white/10 p-3 text-xs text-white/75 text-center leading-relaxed">
            {lang === 'id'
              ? 'Ini adalah pemain AI (Bot) untuk mengisi meja latihan atau kursi kosong. Bot tidak dapat ditambahkan ke daftar teman.'
              : 'This is an AI Bot seat. Bots cannot be added to your friends list.'}
          </p>
        ) : loading ? (
          <p className="text-xs text-white/65 text-center py-6">
            {lang === 'id' ? 'Memuat profil pemain...' : 'Loading player profile...'}
          </p>
        ) : error ? (
          <p className="rounded-2xl bg-[#d4447c]/20 border border-[#ff87a6]/50 p-3 text-xs text-[#ffd2df] text-center">
            {error}
          </p>
        ) : profile ? (
          <>
            {/* EXP Progress Bar */}
            <div className="rounded-2xl bg-[#242e42]/80 border border-white/12 px-3 py-2 space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-black text-white">Lv.{xpProgress.level}</span>
                <span className="text-[#a5d8ff] font-bold tabular-nums">
                  {xpProgress.currentLevelXp.toLocaleString()} /{' '}
                  {xpProgress.nextLevelXp.toLocaleString()} EXP ({xpProgress.progressPercent}%)
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#1a2232] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#98f0e0] via-[#6cbcf2] to-[#5782e6]"
                  style={{ width: `${Math.max(3, xpProgress.progressPercent)}%` }}
                />
              </div>
            </div>

            {/* Join Friend's Table Banner (when viewer is in Lobby and player is in a table) */}
            {!isMe && !activeRoom && profile.currentRoom && profile.currentRoom.canJoin && (
              <div className="rounded-2xl bg-[#5bb8f6]/12 border border-[#6cbcf2]/40 px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    {profile.currentRoom.roomName}
                  </p>
                  <p className="text-[10px] text-[#a5d8ff]">
                    {profile.currentRoom.status === 'playing'
                      ? lang === 'id'
                        ? 'Sedang bermain • Gabung sebagai Waiting'
                        : 'Game in progress • Join as Waiting'
                      : lang === 'id'
                        ? `Menunggu di meja (${profile.currentRoom.playerCount}/4)`
                        : `Open seat (${profile.currentRoom.playerCount}/4)`}
                  </p>
                </div>
                <button
                  type="button"
                  data-sfx="enter_game"
                  disabled={busy || (user?.chips ?? 0) < profile.currentRoom.minChips}
                  onClick={() => void handleJoinPlayerRoom()}
                  className="ref-cta-btn-sm rounded-xl px-3 py-1.5 text-[11px] font-extrabold uppercase shrink-0 disabled:opacity-40"
                >
                  {profile.currentRoom.status === 'playing'
                    ? lang === 'id'
                      ? 'Gabung (Wait)'
                      : 'Join (Wait)'
                    : lang === 'id'
                      ? 'Gabung'
                      : 'Join'}
                </button>
              </div>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-2 gap-2">
              <MiniStat
                compact={compact}
                label="Win Rate Total"
                value={`${totalWinRate}%`}
                sub={`${totalWon}/${totalPlayed} ronde`}
                accent="text-[#63e6be]"
              />
              <MiniStat
                compact={compact}
                label="Biggest Win"
                value={profile.stats.capsa.biggestWin.toLocaleString()}
                sub="chips / ronde"
                accent="text-[#ffe6a3]"
              />
              <MiniStat
                compact={compact}
                label="Multiplayer"
                value={`${mpWinRate}%`}
                sub={`${mpWon} menang / ${mpPlayed}`}
                accent="text-[#74c0fc]"
              />
              <MiniStat
                compact={compact}
                label="Lawan Bot"
                value={`${botWinRate}%`}
                sub={`${botWon} menang / ${botPlayed}`}
                accent="text-[#c0a6ff]"
              />
            </div>

            {/* Social Actions */}
            {!isMe && (
              <div className="space-y-2 pt-1">
                {profile.friendshipStatus === 'none' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAddFriend()}
                    className={`w-full sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 ${
                      compact ? 'min-h-[34px] text-xs' : 'min-h-[42px] text-sm'
                    }`}
                  >
                    + {lang === 'id' ? 'Tambah Teman' : 'Add Player'}
                  </button>
                )}

                {profile.friendshipStatus === 'outgoing_pending' && (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 rounded-2xl bg-[#63e6be]/15 border border-[#63e6be]/40 px-3 py-2 text-center text-xs font-bold text-[#a9f5dc]">
                      {lang === 'id' ? 'Permintaan Terkirim' : 'Request Sent'}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveFriend()}
                      className="sculpt-btn min-h-[36px] px-3.5 rounded-2xl text-xs font-bold text-[#ffb8cb] disabled:opacity-50"
                    >
                      {lang === 'id' ? 'Batalkan' : 'Cancel'}
                    </button>
                  </div>
                )}

                {profile.friendshipStatus === 'incoming_pending' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRespond(true)}
                      className={`sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 ${
                        compact ? 'min-h-[34px] text-xs' : 'min-h-[40px] text-sm'
                      }`}
                    >
                      {lang === 'id' ? 'Terima Teman' : 'Accept'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRespond(false)}
                      className={`sculpt-btn-pink rounded-2xl text-white font-black disabled:opacity-50 ${
                        compact ? 'min-h-[34px] text-xs' : 'min-h-[40px] text-sm'
                      }`}
                    >
                      {lang === 'id' ? 'Tolak' : 'Decline'}
                    </button>
                  </div>
                )}

                {profile.friendshipStatus === 'friends' && (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 rounded-2xl bg-[#63e6be]/20 border border-[#63e6be]/60 px-3 py-2 text-center text-xs font-black text-[#63e6be]">
                      ✓ {lang === 'id' ? 'Sudah Berteman' : 'Friends'}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveFriend()}
                      className="sculpt-btn min-h-[36px] px-3.5 rounded-2xl text-xs font-bold text-[#ffb8cb] disabled:opacity-50"
                    >
                      {lang === 'id' ? 'Hapus' : 'Unfriend'}
                    </button>
                  </div>
                )}

                <div className={`grid gap-2 ${onReport ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleBlock()}
                    className={`sculpt-btn rounded-2xl font-bold text-[#eef3ff] disabled:opacity-50 ${
                      compact ? 'min-h-[30px] text-[11px]' : 'min-h-[36px] text-xs'
                    }`}
                  >
                    {profile.isBlocked
                      ? lang === 'id'
                        ? 'Buka Blokir'
                        : 'Unblock'
                      : lang === 'id'
                        ? 'Blokir Pemain'
                        : 'Block Player'}
                  </button>
                  {onReport && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onClose();
                        onReport({ playerId: profile.id, displayName: profile.displayName });
                      }}
                      className={`rounded-2xl bg-[#d4447c]/30 hover:bg-[#d4447c]/45 border border-[#ff87a6]/45 font-bold text-[#ffd2df] disabled:opacity-50 ${
                        compact ? 'min-h-[30px] text-[11px]' : 'min-h-[36px] text-xs'
                      }`}
                    >
                      {lang === 'id' ? 'Lapor Pemain' : 'Report'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

function MiniStat({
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
    <div className={`rounded-2xl bg-[#242e42]/75 border border-white/12 ${compact ? 'p-2' : 'p-2.5'}`}>
      <p className="text-[10px] text-white/65 font-semibold">{label}</p>
      <p className={`font-black tabular-nums leading-tight mt-0.5 ${accent} ${compact ? 'text-sm' : 'text-base'}`}>
        {value}
      </p>
      <p className="text-[10px] text-white/55 mt-0.5">{sub}</p>
    </div>
  );
}
