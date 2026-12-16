// coded by : arxenovasocial.com
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePwaInstall } from '../lib/usePwaInstall';
import { useAppStore } from '../store/useAppStore';

interface InstallPwaButtonProps {
  compact: boolean;
  variant?: 'pill' | 'full';
}

export function InstallPwaButton({ compact, variant = 'pill' }: InstallPwaButtonProps) {
  const {
    platform,
    isInAppBrowser,
    isIosNonSafari,
    isSecureContext,
    canPromptNative,
    shouldShowInstall,
    triggerInstall,
  } = usePwaInstall();
  const { lang, showToast } = useAppStore();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGuide]);

  if (!shouldShowInstall) return null;

  async function handleClick() {
    if (canPromptNative) {
      const outcome = await triggerInstall();
      if (outcome === 'accepted') {
        showToast(
          lang === 'id'
            ? 'Arxenova Cards sedang dipasang ke Layar Utama!'
            : 'Installing Arxenova Cards to your Home Screen!',
        );
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
      // If outcome === 'manual' (native prompt failed or unavailable), fall through to show guide
    }
    setShowGuide(true);
  }

  const platformSubtitle =
    platform === 'ios'
      ? lang === 'id'
        ? 'Panduan iPhone / iPad (iOS Safari)'
        : 'iPhone / iPad Guide (iOS Safari)'
      : platform === 'android'
        ? lang === 'id'
          ? 'Panduan Android (Chrome / Edge)'
          : 'Android Guide (Chrome / Edge)'
        : lang === 'id'
          ? 'Panduan Desktop (Chrome / Edge)'
          : 'Desktop Guide (Chrome / Edge)';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={
          lang === 'id'
            ? 'Pasang Aplikasi Arxenova Cards ke Layar Utama'
            : 'Install Arxenova Cards App to Home Screen'
        }
        className={
          variant === 'full'
            ? 'w-full min-h-[42px] px-4 rounded-2xl sculpt-btn text-xs font-extrabold text-[#63e6be] flex items-center justify-center gap-2'
            : `sculpt-btn-cyan rounded-full font-black text-[#0f2033] flex items-center gap-1 shrink-0 ${
                compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-xs'
              }`
        }
      >
        <svg
          width={variant === 'full' ? 16 : compact ? 12 : 14}
          height={variant === 'full' ? 16 : compact ? 12 : 14}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 20h14" />
        </svg>
        <span>
          {variant === 'full'
            ? lang === 'id'
              ? 'Pasang Aplikasi (PWA)'
              : 'Install App (PWA)'
            : compact
              ? 'App'
              : lang === 'id'
                ? 'Pasang App'
                : 'Install App'}
        </span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-guide-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowGuide(false);
            }}
            className="fixed inset-0 z-[90] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 text-left text-[#f1f5ff]"
          >
            <div
              className={`glass-panel rounded-3xl w-full max-w-md max-h-[90dvh] overflow-y-auto ${
                compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-4'
              }`}
            >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa/apple-touch-icon.png"
                  alt="Arxenova Cards"
                  width={180}
                  height={180}
                  className="w-11 h-11 rounded-2xl shadow-md border border-white/20 shrink-0"
                />
                <div>
                  <h2 id="pwa-guide-title" className="text-sm sm:text-base font-black text-white">
                    {lang === 'id' ? 'Pasang Aplikasi Arxenova' : 'Install Arxenova App'}
                  </h2>
                  <p className="text-[11px] text-[#63e6be] font-semibold">{platformSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white"
              >
                {lang === 'id' ? 'Tutup' : 'Close'}
              </button>
            </div>

            {!isSecureContext && (
              <div className="rounded-2xl bg-[#d4447c]/25 border border-[#ff87a6]/60 p-2.5 text-[11px] text-[#ffe0eb] leading-snug">
                {lang === 'id'
                  ? 'Instalasi PWA memerlukan alamat HTTPS (mis. https://cards.arxenovasocial.com). Alamat HTTP biasa tidak mengizinkan pemasangan aplikasi.'
                  : 'PWA installation requires HTTPS. Plain HTTP addresses cannot install web apps.'}
              </div>
            )}

            {isInAppBrowser && (
              <div className="rounded-2xl bg-[#f59f00]/20 border border-[#ffe399]/60 p-2.5 text-[11px] text-[#fff3cf] leading-snug">
                {lang === 'id'
                  ? 'Kamu membuka dari browser dalam aplikasi (WhatsApp/Instagram/Telegram). Ketuk menu ⋮ lalu pilih "Buka di Chrome / Safari" terlebih dahulu agar tombol Instal muncul.'
                  : 'You are in an in-app browser. Open this link in Chrome or Safari first to install the app.'}
              </div>
            )}

            {platform === 'ios' ? (
              <ol className="space-y-2 text-xs text-[#e6eeff]">
                {isIosNonSafari && (
                  <li className="rounded-2xl bg-[#f59f00]/20 border border-[#ffe399]/50 p-2.5 text-[11px] text-[#fff3cf]">
                    {lang === 'id'
                      ? 'Disarankan buka di Safari untuk pengalaman PWA terbaik di iOS.'
                      : 'Open in Safari for the best iOS PWA installation experience.'}
                  </li>
                )}
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Buka halaman ini di <strong>Safari</strong>, lalu ketuk tombol{' '}
                        <strong className="text-[#74c0fc]">Share</strong> (ikon kotak dengan panah
                        ke atas) di bagian bawah/atas layar.
                      </>
                    ) : (
                      <>
                        Open this page in <strong>Safari</strong>, then tap the{' '}
                        <strong className="text-[#74c0fc]">Share</strong> button (box with upward
                        arrow).
                      </>
                    )}
                  </span>
                </li>
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Geser ke bawah dan pilih{' '}
                        <strong className="text-[#ffe6a3]">"Tambah ke Layar Utama"</strong> (
                        <em>Add to Home Screen</em>), lalu ketuk <strong>Tambah</strong>.
                      </>
                    ) : (
                      <>
                        Scroll down, tap{' '}
                        <strong className="text-[#ffe6a3]">"Add to Home Screen"</strong>, then tap{' '}
                        <strong>Add</strong>.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            ) : platform === 'android' ? (
              <ol className="space-y-2 text-xs text-[#e6eeff]">
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Ketuk ikon menu <strong className="text-[#74c0fc]">⋮</strong> di pojok kanan
                        atas browser <strong>Chrome / Edge</strong> (keluar dari mode layar penuh
                        terlebih dahulu jika address bar tersembunyi).
                      </>
                    ) : (
                      <>
                        Tap the <strong className="text-[#74c0fc]">⋮</strong> menu icon at the top
                        right of <strong>Chrome / Edge</strong>.
                      </>
                    )}
                  </span>
                </li>
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Pilih <strong className="text-[#ffe6a3]">"Instal aplikasi"</strong> atau{' '}
                        <strong className="text-[#ffe6a3]">"Tambahkan ke layar utama"</strong> lalu
                        konfirmasi <strong>Instal</strong>.
                      </>
                    ) : (
                      <>
                        Tap <strong className="text-[#ffe6a3]">"Install app"</strong> or{' '}
                        <strong className="text-[#ffe6a3]">"Add to Home screen"</strong>, then
                        confirm <strong>Install</strong>.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs text-[#e6eeff]">
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Klik ikon <strong className="text-[#74c0fc]">Instal (layar + panah)</strong>{' '}
                        di ujung kanan address bar <strong>Chrome / Edge</strong>, atau buka menu{' '}
                        <strong className="text-[#74c0fc]">⋮</strong>.
                      </>
                    ) : (
                      <>
                        Click the <strong className="text-[#74c0fc]">Install</strong> icon at the
                        right edge of the <strong>Chrome / Edge</strong> address bar, or open menu{' '}
                        <strong className="text-[#74c0fc]">⋮</strong>.
                      </>
                    )}
                  </span>
                </li>
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    {lang === 'id' ? (
                      <>
                        Pilih <strong className="text-[#ffe6a3]">"Instal Arxenova Cards"</strong>{' '}
                        (di menu: <em>Simpan dan bagikan → Instal halaman sebagai aplikasi</em>).
                      </>
                    ) : (
                      <>
                        Choose <strong className="text-[#ffe6a3]">"Install Arxenova Cards"</strong>{' '}
                        to run it as a standalone app window.
                      </>
                    )}
                  </span>
                </li>
              </ol>
            )}

            <p className="text-[11px] text-white/70 text-center">
              {lang === 'id'
                ? 'Setelah terpasang, Arxenova Cards bisa dibuka langsung dari Layar Utama dalam mode layar penuh horizontal tanpa address bar!'
                : 'Once installed, launch Arxenova Cards directly from your Home Screen in fullscreen landscape mode!'}
            </p>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
