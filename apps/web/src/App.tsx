import { useEffect } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { CapsaTable } from './components/CapsaTable';
import { LandscapeGuard } from './components/LandscapeGuard';
import { LobbyScreen } from './components/LobbyScreen';
import { useViewportMode } from './lib/useViewportMode';
import { sound } from './lib/sound';
import { useAppStore } from './store/useAppStore';

export function App() {
  const {
    user,
    authLoading,
    activeRoom,
    lang,
    tableTheme,
    toast,
    clearToast,
    hydrateAuth,
    leaveRoom,
  } = useAppStore();
  const viewport = useViewportMode();
  const isSlate = tableTheme === 'slate';

  useEffect(() => {
    void hydrateAuth();
  }, [hydrateAuth]);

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
        onLeaveTable={activeRoom ? () => void leaveRoom() : undefined}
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
          <span>Memuat sesi Arxenova Cards...</span>
        </div>
      ) : !user ? (
        <AuthScreen />
      ) : activeRoom ? (
        <CapsaTable />
      ) : (
        <LobbyScreen />
      )}

      {/* Sculpted Glass Notification Popup (Top-Right Corner, unified with Table UI) */}
      {toast && (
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
