import { useEffect, useRef } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { CapsaTable } from './components/CapsaTable';
import { HoldemTable } from './components/HoldemTable';
import { LandscapeGuard } from './components/LandscapeGuard';
import { LobbyScreen } from './components/LobbyScreen';
import { useViewportMode } from './lib/useViewportMode';
import { sound } from './lib/sound';
import { useAppStore } from './store/useAppStore';

export function App() {
  const {
    user,
    authLoading,
    socketConnected,
    activeRoom,
    activeHoldemRoom,
    pendingJoinCode,
    incomingInvite,
    lang,
    tableTheme,
    toast,
    clearToast,
    clearPendingJoinCode,
    dismissIncomingInvite,
    joinRoom,
    showToast,
    hydrateAuth,
    leaveRoom,
  } = useAppStore();
  const viewport = useViewportMode();
  const isSlate = tableTheme === 'slate';
  const attemptedJoinRef = useRef<string | null>(null);

  useEffect(() => {
    void hydrateAuth();
  }, [hydrateAuth]);

  // Auto-join room when opened via shareable invite link (?join=CODE)
  useEffect(() => {
    if (!user || !socketConnected || !pendingJoinCode) return;
    if (attemptedJoinRef.current === pendingJoinCode) return;
    attemptedJoinRef.current = pendingJoinCode;

    const code = pendingJoinCode;
    clearPendingJoinCode();

    const payload = code.startsWith('room_') ? { roomId: code } : { inviteCode: code };
    void joinRoom(payload)
      .then(() => {
        showToast(
          lang === 'id'
            ? `Berhasil bergabung ke meja (${code})!`
            : `Joined table via invite link (${code})!`,
        );
      })
      .catch((err) => {
        showToast(
          err instanceof Error
            ? err.message
            : lang === 'id'
              ? `Gagal masuk meja ${code}.`
              : `Could not join table ${code}.`,
        );
      })
      .finally(() => {
        attemptedJoinRef.current = null;
      });
  }, [user, socketConnected, pendingJoinCode, clearPendingJoinCode, joinRoom, showToast, lang]);

  // Unlock WebAudio on the very first user gesture so turn/bot sounds are never muted by autoplay policy
  useEffect(() => {
    const unlockOnce = () => {
      sound.unlock();
      window.removeEventListener('pointerdown', unlockOnce, true);
      window.removeEventListener('keydown', unlockOnce, true);
    };
    window.addEventListener('pointerdown', unlockOnce, true);
    window.addEventListener('keydown', unlockOnce, true);
    return () => {
      window.removeEventListener('pointerdown', unlockOnce, true);
      window.removeEventListener('keydown', unlockOnce, true);
    };
  }, []);

  // Global UI SFX handler: plays crisp menu_click on every menu button,
  // distinct enter_game sound when entering a game table, and soft card_select on cards.
  useEffect(() => {
    const onDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest('button');
      if (!btn || btn.disabled) return;

      const sfxAttr = btn.getAttribute('data-sfx');
      if (sfxAttr === 'none') return;
      if (sfxAttr === 'enter_game') {
        sound.play('enter_game');
      } else if (sfxAttr === 'card_select') {
        sound.play('card_select');
      } else {
        sound.play('menu_click');
      }
    };
    document.addEventListener('click', onDocumentClick, true);
    return () => document.removeEventListener('click', onDocumentClick, true);
  }, []);

  // Enforce horizontal (landscape) experience on mobile portrait screens across Login, Lobby, and Table
  if (viewport.isPortraitBlocked) {
    return (
      <LandscapeGuard
        lang={lang}
        tableTheme={tableTheme}
        onRequestLandscape={() => void viewport.enterLandscapeFullscreen()}
        onLeaveTable={activeRoom || activeHoldemRoom ? () => void leaveRoom() : undefined}
      />
    );
  }

  return (
    <>
      {authLoading ? (
        <div
          className={`h-[100dvh] flex flex-col items-center justify-center gap-3 text-[#e8effd] text-sm font-semibold ${
            isSlate ? 'slate-room-bg' : 'emerald-room-bg'
          }`}
        >
          <img
            src="/icons/chip-gold.png"
            alt=""
            width={512}
            height={512}
            className="w-12 h-12 object-contain animate-pulse drop-shadow-lg"
          />
          <span>
            {lang === 'id' ? 'Memuat sesi Arxenova Cards...' : 'Loading Arxenova Cards...'}
          </span>
        </div>
      ) : !user ? (
        <AuthScreen />
      ) : activeHoldemRoom ? (
        <HoldemTable />
      ) : activeRoom ? (
        <CapsaTable />
      ) : (
        <LobbyScreen />
      )}

      {/* Incoming Real-Time Table Invite Popup */}
      {incomingInvite && (
        <div
          key={incomingInvite.inviteId}
          role="dialog"
          aria-label="Table Invitation"
          className="fixed top-3 right-3 z-[85] w-[300px] sm:w-[340px] glass-panel rounded-2xl p-3 text-xs text-[#f1f5ff] space-y-2.5 animate-toast-in border border-[#6cbcf2]/50"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-9 h-9 rounded-full sculpt-orb flex items-center justify-center font-black text-xs text-white shrink-0">
                {incomingInvite.fromAvatar}
              </span>
              <div className="min-w-0">
                <p className="font-extrabold text-white truncate">
                  {incomingInvite.fromDisplayName}{' '}
                  <span className="text-[#98f0e0] font-semibold text-[10px]">
                    @{incomingInvite.fromUsername}
                  </span>
                </p>
                <p className="text-[11px] text-[#bfd0f0] truncate">
                  {lang === 'id' ? 'Mengundangmu ke' : 'Invited you to'}{' '}
                  <strong className="text-white">{incomingInvite.roomName}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissIncomingInvite}
              className="sculpt-btn w-6 h-6 rounded-full text-white/75 text-[10px] font-black flex items-center justify-center shrink-0"
              aria-label="Dismiss invite"
            >
              ✕
            </button>
          </div>

          <div className="flex items-center justify-between text-[10px] text-[#cfe0ff] bg-[#242e42]/70 rounded-xl px-2.5 py-1.5">
            <span>
              {incomingInvite.gameType === 'holdem' ? (
                <>
                  Blinds:{' '}
                  <strong className="text-[#ffe6a3]">
                    {(incomingInvite.smallBlind ?? 500).toLocaleString()}/
                    {(incomingInvite.bigBlind ?? incomingInvite.baseStake).toLocaleString()}
                  </strong>
                </>
              ) : (
                <>
                  {lang === 'id' ? 'Taruhan' : 'Stake'}:{' '}
                  <strong className="text-[#ffe6a3]">
                    {incomingInvite.baseStake.toLocaleString()}
                  </strong>
                </>
              )}
            </span>
            <span>
              {incomingInvite.playerCount}/{incomingInvite.maxPlayers}{' '}
              {lang === 'id' ? 'pemain' : 'players'}
            </span>
          </div>

          {incomingInvite.isGameInProgress && (
            <p className="text-[10px] text-[#ffe6a3] font-semibold">
              {lang === 'id'
                ? 'Ronde sedang berlangsung — kamu akan masuk dengan status WAITING.'
                : 'Round in progress — you will join as WAITING for next round.'}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={dismissIncomingInvite}
              className="sculpt-btn min-h-[32px] rounded-xl text-[11px] font-bold text-white/85"
            >
              {lang === 'id' ? 'Tolak' : 'Decline'}
            </button>
            <button
              type="button"
              data-sfx="enter_game"
              onClick={() => {
                const targetRoomId = incomingInvite.roomId;
                dismissIncomingInvite();
                void joinRoom({ roomId: targetRoomId }).catch((err) =>
                  showToast(err instanceof Error ? err.message : 'Failed to join table.'),
                );
              }}
              className="ref-cta-btn-sm min-h-[32px] rounded-xl text-[11px] font-extrabold uppercase"
            >
              {incomingInvite.isGameInProgress
                ? lang === 'id'
                  ? 'Gabung (Wait)'
                  : 'Join (Wait)'
                : lang === 'id'
                  ? 'Gabung Meja'
                  : 'Join Table'}
            </button>
          </div>
        </div>
      )}

      {/* Sculpted Glass Notification Popup (Top-Right Corner, unified with Table UI) */}
      {toast && !incomingInvite && (
        <div
          key={toast}
          role="status"
          aria-live="polite"
          className="fixed top-3 right-3 z-[70] max-w-[300px] sm:max-w-sm glass-panel rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#f1f5ff] flex items-center gap-2.5 animate-toast-in"
        >
          <span
            className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-[#63e6be] to-[#50b8f7] shadow-[0_0_8px_rgba(99,230,190,0.8)] shrink-0"
            aria-hidden="true"
          />
          <span className="leading-snug flex-1">{toast}</span>
          <button
            type="button"
            onClick={clearToast}
            className="sculpt-btn w-6 h-6 rounded-full text-white/80 hover:text-white text-[10px] font-black flex items-center justify-center shrink-0"
            aria-label="Tutup notifikasi"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
}

export default App;
