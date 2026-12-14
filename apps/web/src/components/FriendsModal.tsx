import { FormEvent, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FriendshipStatus, PublicPlayerProfile } from '@arxenova/engine';
import { api } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { PlayerProfileModal, PlayerProfileTarget } from './PlayerProfileModal';

type SocialTab = 'search' | 'friends';

interface FriendsModalProps {
  compact: boolean;
  initialTab?: SocialTab;
  onClose: () => void;
}

export function FriendsModal({ compact, initialTab = 'search', onClose }: FriendsModalProps) {
  const { user, token, lang, friends, joinRoom, refreshFriends, showToast } = useAppStore();
  const [tab, setTab] = useState<SocialTab>(initialTab);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicPlayerProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewedPlayer, setViewedPlayer] = useState<PlayerProfileTarget | null>(null);

  const incoming = friends.filter((f) => f.status === 'incoming');
  const accepted = friends.filter((f) => f.status === 'accepted');
  const outgoing = friends.filter((f) => f.status === 'outgoing');

  const runSearch = useCallback(
    async (q: string) => {
      if (!token) return;
      setSearching(true);
      try {
        const res = await api.searchPlayers(token, q);
        setResults(res.players);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal mencari pemain.');
      } finally {
        setSearching(false);
      }
    },
    [token, showToast],
  );

  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  // Debounced live search when on Search tab
  useEffect(() => {
    if (tab !== 'search') return;
    const timer = setTimeout(() => {
      void runSearch(query);
    }, 220);
    return () => clearTimeout(timer);
  }, [tab, query, runSearch]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !viewedPlayer) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, viewedPlayer]);

  function syncResultStatus(userId: string, status: FriendshipStatus) {
    setResults((prev) =>
      prev.map((p) => (p.id === userId ? { ...p, friendshipStatus: status } : p)),
    );
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    await runSearch(query);
  }

  async function handleSendRequest(player: PublicPlayerProfile) {
    if (!token || busyId) return;
    setBusyId(player.id);
    try {
      const res = await api.sendFriendRequest(token, { targetUserId: player.id });
      syncResultStatus(player.id, res.status);
      void refreshFriends();
      showToast(
        res.autoAccepted || res.status === 'friends'
          ? lang === 'id'
            ? `Sekarang kamu berteman dengan ${player.displayName}!`
            : `You are now friends with ${player.displayName}!`
          : lang === 'id'
            ? `Permintaan pertemanan dikirim ke @${player.username}!`
            : `Friend request sent to @${player.username}!`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim permintaan.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRespond(requesterId: string, displayName: string, accept: boolean) {
    if (!token || busyId) return;
    setBusyId(requesterId);
    try {
      const res = await api.respondFriendRequest(token, requesterId, accept);
      syncResultStatus(requesterId, res.status);
      void refreshFriends();
      showToast(
        accept
          ? lang === 'id'
            ? `Sekarang berteman dengan ${displayName}!`
            : `Now friends with ${displayName}!`
          : lang === 'id'
            ? `Permintaan ${displayName} ditolak.`
            : `Declined ${displayName}.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses permintaan.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleJoinFriendRoom(roomId: string) {
    if (busyId) return;
    setBusyId(roomId);
    try {
      await joinRoom({ roomId });
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to join table.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(targetId: string, displayName: string, isPendingCancel = false) {
    if (!token || busyId) return;
    setBusyId(targetId);
    try {
      await api.removeFriend(token, targetId);
      syncResultStatus(targetId, 'none');
      void refreshFriends();
      showToast(
        isPendingCancel
          ? lang === 'id'
            ? 'Permintaan pertemanan dibatalkan.'
            : 'Request cancelled.'
          : lang === 'id'
            ? `${displayName} dihapus dari daftar teman.`
            : `Removed ${displayName}.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui pertemanan.');
    } finally {
      setBusyId(null);
    }
  }

  const modal = (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="friends-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 text-[#f1f5ff]"
      >
        <div
          className={`glass-panel rounded-3xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden ${
            compact ? 'p-3.5 space-y-2' : 'p-5 space-y-3.5'
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div>
              <h2
                id="friends-modal-title"
                className={`font-black text-white ${compact ? 'text-sm' : 'text-lg'}`}
              >
                {lang === 'id' ? 'Cari Pemain & Teman' : 'Find Players & Friends'}
              </h2>
              <p className="text-[10px] text-[#bfd0f0]">
                {lang === 'id'
                  ? 'Cari pemain berdasarkan @username, lihat profil, dan tambahkan sebagai teman'
                  : 'Search players by @username, view profiles, and add friends'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white shrink-0"
            >
              {lang === 'id' ? 'Tutup' : 'Close'}
            </button>
          </div>

          {/* Segmented Tabs */}
          <div className="inline-flex items-center self-start rounded-full bg-[#242e42]/80 border border-white/15 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setTab('search')}
              className={`rounded-full font-black transition-all ${
                compact ? 'min-h-[26px] px-3 text-[10px]' : 'min-h-[32px] px-4 text-xs'
              } ${
                tab === 'search'
                  ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {lang === 'id' ? 'Cari Username' : 'Search Username'}
            </button>
            <button
              type="button"
              onClick={() => setTab('friends')}
              className={`rounded-full font-black transition-all flex items-center gap-1.5 ${
                compact ? 'min-h-[26px] px-3 text-[10px]' : 'min-h-[32px] px-4 text-xs'
              } ${
                tab === 'friends'
                  ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033] shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              <span>
                {lang === 'id' ? 'Teman' : 'Friends'} ({accepted.length})
              </span>
              {incoming.length > 0 && (
                <span className="min-w-[16px] h-4 px-1 rounded-full bg-[#f06595] text-white text-[9px] font-black flex items-center justify-center">
                  {incoming.length}
                </span>
              )}
            </button>
          </div>

          {/* TAB 1: SEARCH BY USERNAME */}
          {tab === 'search' && (
            <div className="flex-1 min-h-0 flex flex-col space-y-2.5 overflow-hidden">
              <form onSubmit={handleSearchSubmit} className="flex gap-2 shrink-0">
                <div className="relative flex-1 min-w-0">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#63e6be] font-black text-xs">
                    @
                  </span>
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      lang === 'id'
                        ? 'Ketik username pemain (mis. budi_capsa)...'
                        : 'Type player username...'
                    }
                    className={`w-full sculpt-input rounded-2xl pl-7 pr-3 font-semibold ${
                      compact ? 'min-h-[32px] text-xs' : 'min-h-[40px] text-sm'
                    }`}
                  />
                </div>
                <button
                  type="submit"
                  className={`sculpt-btn-cyan rounded-2xl font-black text-[#0f2033] shrink-0 ${
                    compact ? 'min-h-[32px] px-3.5 text-xs' : 'min-h-[40px] px-5 text-sm'
                  }`}
                >
                  {lang === 'id' ? 'Cari' : 'Search'}
                </button>
              </form>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                {searching ? (
                  <p className="text-xs text-white/65 text-center py-6">
                    {lang === 'id' ? 'Mencari pemain...' : 'Searching players...'}
                  </p>
                ) : results.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-6 px-4 text-center text-xs text-white/70">
                    {query.trim()
                      ? lang === 'id'
                        ? `Tidak ada pemain dengan username "${query.trim()}".`
                        : `No player found matching "${query.trim()}".`
                      : lang === 'id'
                        ? 'Belum ada pemain lain yang terdaftar.'
                        : 'No other players registered yet.'}
                  </div>
                ) : (
                  results.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2"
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
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
                      >
                        <div className="relative shrink-0">
                          <span className="w-9 h-9 rounded-full sculpt-orb flex items-center justify-center font-black text-xs text-white group-hover:brightness-110">
                            {p.avatar}
                          </span>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#242e42] ${
                              p.isOnline ? 'bg-[#63e6be]' : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-white truncate flex items-center gap-1.5">
                            <span className="truncate">{p.displayName}</span>
                            <span className="text-[10px] font-bold text-[#63e6be] shrink-0">
                              @{p.username}
                            </span>
                          </p>
                          <p className="text-[10px] text-white/65 truncate">
                            Lv.{p.level} •{' '}
                            <span className="text-[#ffe6a3] font-bold">
                              {p.chips.toLocaleString()} chips
                            </span>
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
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
                          className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#dbe6ff]"
                        >
                          {lang === 'id' ? 'Profil' : 'Profile'}
                        </button>

                        {p.friendshipStatus === 'none' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void handleSendRequest(p)}
                            className="sculpt-btn-cyan min-h-[28px] px-3 rounded-full text-[10px] font-black text-[#0f2033] disabled:opacity-50"
                          >
                            + {lang === 'id' ? 'Tambah' : 'Add'}
                          </button>
                        )}
                        {p.friendshipStatus === 'outgoing_pending' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void handleRemove(p.id, p.displayName, true)}
                            className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#ffe6a3] disabled:opacity-50"
                          >
                            {lang === 'id' ? 'Terkirim ✕' : 'Sent ✕'}
                          </button>
                        )}
                        {p.friendshipStatus === 'incoming_pending' && (
                          <button
                            type="button"
                            disabled={busyId === p.id}
                            onClick={() => void handleRespond(p.id, p.displayName, true)}
                            className="sculpt-btn-cyan min-h-[28px] px-3 rounded-full text-[10px] font-black text-[#0f2033] disabled:opacity-50"
                          >
                            {lang === 'id' ? 'Terima' : 'Accept'}
                          </button>
                        )}
                        {p.friendshipStatus === 'friends' && (
                          <span className="px-2.5 py-1 rounded-full bg-[#63e6be]/20 border border-[#63e6be]/50 text-[#63e6be] text-[10px] font-black">
                            ✓ {lang === 'id' ? 'Teman' : 'Friend'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 2: FRIENDS & REQUESTS */}
          {tab === 'friends' && (
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-3 pr-0.5">
              {/* Incoming Requests */}
              {incoming.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#ff87a6]">
                    {lang === 'id'
                      ? `Permintaan Masuk (${incoming.length})`
                      : `Incoming Requests (${incoming.length})`}
                  </p>
                  {incoming.map((f) => (
                    <div
                      key={f.userId}
                      className="rounded-2xl bg-[#63e6be]/10 border border-[#63e6be]/45 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setViewedPlayer({
                            playerId: f.userId,
                            displayName: f.displayName,
                            username: f.username,
                            avatar: f.avatar,
                            chips: f.chips,
                          })
                        }
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <span className="w-8 h-8 rounded-full sculpt-orb flex items-center justify-center font-black text-xs text-white shrink-0">
                          {f.avatar}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-white truncate">
                            {f.displayName}{' '}
                            <span className="text-[#63e6be] font-bold text-[10px]">
                              @{f.username}
                            </span>
                          </p>
                          <p className="text-[10px] text-white/65">
                            Lv.{f.level} • {f.chips.toLocaleString()} chips
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === f.userId}
                          onClick={() => void handleRespond(f.userId, f.displayName, true)}
                          className="sculpt-btn-cyan min-h-[28px] px-3 rounded-full text-[10px] font-black text-[#0f2033]"
                        >
                          {lang === 'id' ? 'Terima' : 'Accept'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === f.userId}
                          onClick={() => void handleRespond(f.userId, f.displayName, false)}
                          className="sculpt-btn-pink min-h-[28px] px-2.5 rounded-full text-[10px] font-black text-white"
                        >
                          {lang === 'id' ? 'Tolak' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Accepted Friends */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#a5d8ff]">
                  {lang === 'id'
                    ? `Daftar Teman (${accepted.length})`
                    : `Friends List (${accepted.length})`}
                </p>
                {accepted.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-5 px-4 text-center text-xs text-white/70">
                    {lang === 'id'
                      ? 'Belum ada teman. Buka tab "Cari Username" untuk menambahkan teman!'
                      : 'No friends yet. Open "Search Username" to add players!'}
                  </div>
                ) : (
                  accepted.map((f) => (
                    <div
                      key={f.userId}
                      className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setViewedPlayer({
                            playerId: f.userId,
                            displayName: f.displayName,
                            username: f.username,
                            avatar: f.avatar,
                            chips: f.chips,
                          })
                        }
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <div className="relative shrink-0">
                          <span className="w-9 h-9 rounded-full sculpt-orb flex items-center justify-center font-black text-xs text-white">
                            {f.avatar}
                          </span>
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#242e42] ${
                              f.isOnline ? 'bg-[#63e6be]' : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-white truncate">
                            {f.displayName}{' '}
                            <span className="text-[#63e6be] font-bold text-[10px]">
                              @{f.username}
                            </span>
                          </p>
                          <p className="text-[10px] text-white/65">
                            <span className={f.isOnline ? 'text-[#63e6be] font-bold' : ''}>
                              {f.currentRoom
                                ? f.currentRoom.status === 'playing'
                                  ? lang === 'id'
                                    ? `Bermain (${f.currentRoom.playerCount}/4)`
                                    : `Playing (${f.currentRoom.playerCount}/4)`
                                  : lang === 'id'
                                    ? `Di Meja (${f.currentRoom.playerCount}/4)`
                                    : `In Table (${f.currentRoom.playerCount}/4)`
                                : f.isOnline
                                  ? 'Online'
                                  : 'Offline'}
                            </span>{' '}
                            • Lv.{f.level} •{' '}
                            <span className="text-[#ffe6a3] font-bold">
                              {f.chips.toLocaleString()}
                            </span>
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {f.currentRoom && f.currentRoom.canJoin && (
                          <button
                            type="button"
                            data-sfx="enter_game"
                            disabled={
                              busyId === f.currentRoom.roomId ||
                              (user?.chips ?? 0) < f.currentRoom.minChips
                            }
                            title={
                              (user?.chips ?? 0) < f.currentRoom.minChips
                                ? `Minimum ${f.currentRoom.minChips.toLocaleString()} chips required`
                                : f.currentRoom.status === 'playing'
                                  ? 'Join table as Waiting for next round'
                                  : 'Join friend table'
                            }
                            onClick={() => void handleJoinFriendRoom(f.currentRoom!.roomId)}
                            className="ref-cta-btn-sm min-h-[28px] px-3 rounded-full text-[10px] font-extrabold uppercase disabled:opacity-35"
                          >
                            {f.currentRoom.status === 'playing'
                              ? lang === 'id'
                                ? 'Gabung (Wait)'
                                : 'Join (Wait)'
                              : lang === 'id'
                                ? 'Gabung'
                                : 'Join'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setViewedPlayer({
                              playerId: f.userId,
                              displayName: f.displayName,
                              username: f.username,
                              avatar: f.avatar,
                              chips: f.chips,
                            })
                          }
                          className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#dbe6ff]"
                        >
                          {lang === 'id' ? 'Profil' : 'Profile'}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === f.userId}
                          onClick={() => void handleRemove(f.userId, f.displayName, false)}
                          className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#ffb8cb]"
                        >
                          {lang === 'id' ? 'Hapus' : 'Remove'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Outgoing Pending */}
              {outgoing.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#ffe6a3]">
                    {lang === 'id'
                      ? `Permintaan Terkirim (${outgoing.length})`
                      : `Sent Requests (${outgoing.length})`}
                  </p>
                  {outgoing.map((f) => (
                    <div
                      key={f.userId}
                      className="rounded-2xl bg-[#242e42]/60 border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {f.displayName}{' '}
                          <span className="text-[#63e6be] text-[10px]">@{f.username}</span>
                        </p>
                        <p className="text-[10px] text-white/55">
                          {lang === 'id' ? 'Menunggu konfirmasi...' : 'Awaiting response...'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === f.userId}
                        onClick={() => void handleRemove(f.userId, f.displayName, true)}
                        className="sculpt-btn min-h-[28px] px-3 rounded-full text-[10px] font-bold text-[#ffb8cb] shrink-0"
                      >
                        {lang === 'id' ? 'Batalkan' : 'Cancel'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {viewedPlayer && (
        <PlayerProfileModal
          target={viewedPlayer}
          compact={compact}
          onClose={() => setViewedPlayer(null)}
          onFriendshipChange={syncResultStatus}
        />
      )}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
