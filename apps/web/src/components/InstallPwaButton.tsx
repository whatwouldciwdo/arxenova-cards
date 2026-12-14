import { useEffect, useState } from 'react';
import { usePwaInstall } from '../lib/usePwaInstall';
import { useAppStore } from '../store/useAppStore';

export function InstallPwaButton({ compact }: { compact: boolean }) {
  const { platform, canPromptNative, shouldShowInstall, triggerInstall } = usePwaInstall();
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
            ? 'Shortcut Arxenova Cards ditambahkan ke Layar Utama!'
            : 'Arxenova Cards shortcut added to your Home Screen!',
        );
      }
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={
          lang === 'id'
            ? 'Pasang Shortcut ke Layar Utama (Android / iOS)'
            : 'Install Home Screen Shortcut (Android / iOS)'
        }
        className={`sculpt-btn-cyan rounded-full font-black text-[#0f2033] flex items-center gap-1 shrink-0 ${
          compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-xs'
        }`}
      >
        <svg
          width={compact ? 12 : 14}
          height={compact ? 12 : 14}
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
        <span>{compact ? 'App' : lang === 'id' ? 'Pasang App' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3"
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
                    {lang === 'id' ? 'Pasang Shortcut di HP' : 'Add Home Screen Shortcut'}
                  </h2>
                  <p className="text-[11px] text-[#63e6be] font-semibold">
                    {platform === 'ios'
                      ? 'Panduan iPhone / iPad (iOS Safari)'
                      : 'Panduan Android (Chrome / Edge)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="sculpt-btn min-h-[30px] px-3 rounded-full text-xs font-bold text-white"
              >
                Tutup
              </button>
            </div>

            {platform === 'ios' ? (
              <ol className="space-y-2 text-xs text-[#e6eeff]">
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Buka halaman ini di <strong>Safari</strong>, lalu ketuk tombol{' '}
                    <strong className="text-[#74c0fc]">Share</strong> (ikon kotak dengan panah ke
                    atas) di bagian bawah/atas layar.
                  </span>
                </li>
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Geser ke bawah dan pilih{' '}
                    <strong className="text-[#ffe6a3]">"Tambah ke Layar Utama"</strong> (
                    <em>Add to Home Screen</em>), lalu ketuk <strong>Tambah</strong>.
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
                    Ketuk ikon menu <strong className="text-[#74c0fc]">⋮</strong> di pojok kanan
                    atas browser <strong>Chrome / Edge</strong>.
                  </span>
                </li>
                <li className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-2.5 flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#63e6be] text-[#0f2033] font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Pilih <strong className="text-[#ffe6a3]">"Instal aplikasi"</strong> atau{' '}
                    <strong className="text-[#ffe6a3]">"Tambahkan ke layar utama"</strong> lalu
                    konfirmasi <strong>Instal</strong>.
                  </span>
                </li>
              </ol>
            )}

            <p className="text-[11px] text-white/70 text-center">
              Setelah terpasang, Arxenova Cards bisa dibuka langsung dari Layar Utama dalam mode
              layar penuh horizontal tanpa address bar!
            </p>
          </div>
        </div>
      )}
    </>
  );
}
