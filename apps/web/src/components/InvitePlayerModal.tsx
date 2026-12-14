import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { InviteCandidate } from '@arxenova/engine';
import { api } from '../lib/api';
import {
  buildRoomInviteUrl,
  canUseNativeShare,
  copyTextToClipboard,
} from '../lib/roomLink';
import { useAppStore } from '../store/useAppStore';

type InviteTab = 'friends' | 'lobby';

interface InvitePlayerModalProps {
  roomId: string;
  roomName: string;
  inviteCode?: string;
  compact: boolean;
  onClose: () => void;
}

export function InvitePlayerModal({
  roomId,
  roomName,
  inviteCode,
  compact,
  onClose,
}: InvitePlayerModalProps) {
  const { token, lang, invitePlayerToRoom, showToast } = useAppStore();
  const [tab, setTab] = useState<InviteTab>('friends');
  const [minChips, setMinChips] = useState(0);
  const [baseStake, setBaseStake] = useState(0);
  const [friends, setFriends] = useState<InviteCandidate[]>([]);
  const [lobbyPlayers, setLobbyPlayers] = useState<InviteCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());

  const loadCandidates = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await api.getInviteCandidates(token, roomId);
      setMinChips(res.minChips);
      setBaseStake(res.baseStake);
      setFriends(res.friends);
      setLobbyPlayers(res.lobbyPlayers);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load players.');
    } finally {
      setLoading(false);
    }
  }, [token, roomId, showToast]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function handleInvite(candidate: InviteCandidate) {
    if (sendingId || !candidate.canAfford || !candidate.isOnline || candidate.alreadyInRoom) return;
    setSendingId(candidate.userId);
    try {
      const res = await invitePlayerToRoom(candidate.userId);
      if (res.ok) {
        setSentIds((prev) => new Set(prev).add(candidate.userId));
        showToast(
          lang === 'id'
            ? `Undangan meja dikirim ke ${candidate.displayName} (@${candidate.username})!`
            : `Table invite sent to ${candidate.displayName} (@${candidate.username})!`,
        );
      } else {
        showToast(res.error || 'Failed to send invite.');
      }
    } finally {
      setSendingId(null);
    }
  }

  async function handleCopyCode() {
    if (!inviteCode) return;
    const ok = await copyTextToClipboard(inviteCode);
    showToast(
      ok
        ? lang === 'id'
          ? `Kode ${inviteCode} disalin!`
          : `Room code ${inviteCode} copied!`
        : `Room code: ${inviteCode}`,
    );
  }

  const shareUrl = buildRoomInviteUrl(inviteCode, roomId);

  async function handleCopyLink() {
    const ok = await copyTextToClipboard(shareUrl);
    showToast(
      ok
        ? lang === 'id'
          ? 'Link undangan meja disalin! Tempel ke WhatsApp/Discord.'
          : 'Invite link copied! Paste into WhatsApp or Discord.'
        : shareUrl,
    );
  }

  async function handleNativeShare() {
    if (!canUseNativeShare()) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: `Arxenova Cards — ${roomName}`,
        text:
          lang === 'id'
            ? `Ayo gabung main Capsa Banting di meja "${roomName}"!`
            : `Join my Capsa Banting table "${roomName}" on Arxenova Cards!`,
        url: shareUrl,
      });
    } catch {
      // User cancelled native share sheet
    }
  }

  const q = search.trim().replace(/^@+/, '').toLowerCase();
  const rawList = tab === 'friends' ? friends : lobbyPlayers;
  const visibleList = q
    ? rawList.filter(
        (c) =>
          c.username.toLowerCase().includes(q) || c.displayName.toLowerCase().includes(q),
      )
    : rawList;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 text-[#f1f5ff]"
    >
      <div
        className={`glass-panel rounded-3xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden ${
          compact ? 'p-3.5 space-y-2' : 'p-5 space-y-3.5'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2
              id="invite-modal-title"
              className={`font-black text-white truncate ${compact ? 'text-sm' : 'text-lg'}`}
            >
              {lang === 'id' ? 'Undang Pemain ke Meja' : 'Invite Players to Table'}
            </h2>
            <p className="text-[10px] text-[#bfd0f0] truncate">
              {roomName} •{' '}
              <span className="text-[#98f0e0] font-bold">
                {lang === 'id' ? 'Taruhan' : 'Stake'} {baseStake.toLocaleString()}
              </span>{' '}
              •{' '}
              <span className="text-[#ffe6a3] font-bold">
                {lang === 'id' ? 'Min Chip' : 'Min Chips'}: {minChips.toLocaleString()}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {inviteCode && (
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="sculpt-btn min-h-[30px] px-2.5 rounded-full text-[11px] font-mono font-bold text-[#74c0fc]"
              >
                {inviteCode}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadCandidates()}
              title={lang === 'id' ? 'Muat ulang' : 'Refresh'}
              className="sculpt-btn min-h-[30px] px-2.5 rounded-full text-xs font-bold text-white"
            >
              ↻
            </button>
            <button
              type="button"
              onClick={onClose}
              className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white"
            >
              {lang === 'id' ? 'Tutup' : 'Close'}
            </button>
          </div>
        </div>

        {/* Shareable Room Link Bar (WhatsApp / Discord) */}
        <div className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#98f0e0]">
              {lang === 'id' ? 'Link Undangan Meja' : 'Shareable Table Link'}
            </p>
            <p className="text-[11px] font-mono text-white/85 truncate">{shareUrl}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="ref-cta-btn-sm min-h-[28px] px-3 rounded-full text-[10px] font-extrabold uppercase"
            >
              {lang === 'id' ? 'Salin Link' : 'Copy Link'}
            </button>
            {canUseNativeShare() && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#98f0e0]"
              >
                {lang === 'id' ? 'Bagikan' : 'Share'}
              </button>
            )}
          </div>
        </div>

        {/* Tabs + Search */}
        <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="inline-flex items-center rounded-full bg-[#242e42]/80 border border-white/15 p-0.5">
            <button
              type="button"
              onClick={() => setTab('friends')}
              className={`rounded-full font-bold transition-all ${
                compact ? 'min-h-[26px] px-3 text-[10px]' : 'min-h-[32px] px-4 text-xs'
              } ${
                tab === 'friends'
                  ? 'bg-white/18 text-white shadow-sm'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              {lang === 'id' ? 'Teman' : 'Friends'} ({friends.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('lobby')}
              className={`rounded-full font-bold transition-all ${
                compact ? 'min-h-[26px] px-3 text-[10px]' : 'min-h-[32px] px-4 text-xs'
              } ${
                tab === 'lobby'
                  ? 'bg-white/18 text-white shadow-sm'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              {lang === 'id' ? 'Pemain di Lobi' : 'Lobby Players'} ({lobbyPlayers.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[150px] max-w-[240px]">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#98f0e0] font-bold text-xs">
              @
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'id' ? 'Filter username...' : 'Filter username...'}
              className={`w-full ref-input-filled rounded-xl pl-6 pr-2.5 font-medium ${
                compact ? 'h-7 text-[10px]' : 'h-8 text-xs'
              }`}
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
          {loading ? (
            <p className="text-xs text-white/65 text-center py-6">
              {lang === 'id' ? 'Memuat daftar pemain...' : 'Loading players...'}
            </p>
          ) : visibleList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/20 bg-black/15 py-6 px-4 text-center text-xs text-white/70">
              {tab === 'friends'
                ? lang === 'id'
                  ? 'Belum ada teman yang tersedia untuk diundang.'
                  : 'No friends available to invite right now.'
                : lang === 'id'
                  ? 'Tidak ada pemain lain yang sedang online di Lobi saat ini.'
                  : 'No other online players are currently in the Lobby.'}
            </div>
          ) : (
            visibleList.map((c) => {
              const wasSent = sentIds.has(c.userId);
              const canSend = c.isOnline && c.canAfford && !c.alreadyInRoom && !wasSent;

              return (
                <div
                  key={c.userId}
                  className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative shrink-0">
                      <span className="w-9 h-9 rounded-full sculpt-orb flex items-center justify-center font-black text-xs text-white">
                        {c.avatar}
                      </span>
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#242e42] ${
                          c.isOnline ? 'bg-[#63e6be]' : 'bg-slate-400'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{c.displayName}</span>
                        <span className="text-[10px] font-semibold text-[#98f0e0] shrink-0">
                          @{c.username}
                        </span>
                        {c.isFriend && tab === 'lobby' && (
                          <span className="px-1.5 py-0.2 rounded-full bg-[#63e6be]/20 text-[#98f0e0] text-[8px] font-black shrink-0">
                            {lang === 'id' ? 'Teman' : 'Friend'}
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-white/65 truncate">
                        Lv.{c.level} •{' '}
                        <span
                          className={`font-bold tabular-nums ${
                            c.canAfford ? 'text-[#ffe6a3]' : 'text-[#ff87a6]'
                          }`}
                        >
                          {c.chips.toLocaleString()} chips
                        </span>{' '}
                        •{' '}
                        {c.alreadyInRoom
                          ? lang === 'id'
                            ? 'Di meja ini'
                            : 'In this table'
                          : c.inLobby
                            ? lang === 'id'
                              ? 'Di Lobi'
                              : 'In Lobby'
                            : c.isOnline
                              ? lang === 'id'
                                ? 'Di meja lain'
                                : 'In another table'
                              : 'Offline'}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {c.alreadyInRoom ? (
                      <span className="px-2.5 py-1 rounded-full bg-white/10 text-white/65 text-[10px] font-bold">
                        {lang === 'id' ? 'Di Meja' : 'Joined'}
                      </span>
                    ) : !c.canAfford ? (
                      <span
                        title={`Requires at least ${minChips.toLocaleString()} chips`}
                        className="px-2.5 py-1 rounded-full bg-[#d4447c]/25 border border-[#ff87a6]/45 text-[#ffb8cb] text-[10px] font-bold"
                      >
                        {lang === 'id' ? 'Chip Kurang' : 'Low Chips'}
                      </span>
                    ) : !c.isOnline ? (
                      <span className="px-2.5 py-1 rounded-full bg-white/8 text-white/45 text-[10px] font-bold">
                        Offline
                      </span>
                    ) : wasSent ? (
                      <span className="px-2.5 py-1 rounded-full bg-[#63e6be]/20 border border-[#63e6be]/50 text-[#98f0e0] text-[10px] font-black">
                        {lang === 'id' ? 'Terkirim ✓' : 'Invited ✓'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!canSend || sendingId === c.userId}
                        onClick={() => void handleInvite(c)}
                        className="ref-cta-btn-sm min-h-[28px] px-3.5 rounded-full text-[10px] font-extrabold uppercase disabled:opacity-45"
                      >
                        {sendingId === c.userId
                          ? '...'
                          : lang === 'id'
                            ? 'Undang'
                            : 'Invite'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
