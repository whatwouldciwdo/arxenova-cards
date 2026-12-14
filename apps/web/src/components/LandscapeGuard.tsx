import { InstallPwaButton } from './InstallPwaButton';

interface LandscapeGuardProps {
  lang: 'id' | 'en';
  tableTheme?: 'slate' | 'emerald';
  onRequestLandscape: () => void;
  onLeaveTable?: () => void;
}

/**
 * Full-screen blocker shown on mobile portrait orientation across the app,
 * styled with the unified sculpted slate-blue (or emerald) glass aesthetic.
 */
export function LandscapeGuard({
  lang,
  tableTheme = 'slate',
  onRequestLandscape,
  onLeaveTable,
}: LandscapeGuardProps) {
  const isSlate = tableTheme === 'slate';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="landscape-guard-title"
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center p-6 text-center text-[#f1f5ff] ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      <div className="max-w-xs w-full glass-panel rounded-3xl p-6 space-y-5">
        {/* Animated Rotating Phone SVG Icon inside Sculpted Orb */}
        <div className="flex justify-center py-1" aria-hidden="true">
          <div className="w-20 h-20 rounded-full sculpt-orb flex items-center justify-center">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#63e6be"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-rotate-phone drop-shadow"
            >
              <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
              <line x1="10.5" y1="18.5" x2="13.5" y2="18.5" />
            </svg>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-black uppercase tracking-widest text-[#74c0fc]">
            {lang === 'id' ? 'Mode Horizontal Wajib' : 'Landscape Mode Required'}
          </p>
          <h2 id="landscape-guard-title" className="text-lg font-extrabold leading-snug text-white">
            {lang === 'id'
              ? 'Putar HP ke posisi mendatar (Landscape)'
              : 'Rotate your phone to Landscape'}
          </h2>
          <p className="text-xs text-[#cfdcf5] leading-relaxed">
            {lang === 'id'
              ? 'Arxenova Cards dirancang khusus untuk layar horizontal agar meja dan 13 kartu nyaman dimainkan tanpa scroll.'
              : 'Arxenova Cards is crafted for horizontal view so the table and all 13 cards fit comfortably without scrolling.'}
          </p>
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={onRequestLandscape}
            className="w-full min-h-[44px] rounded-2xl sculpt-btn-cyan text-[#0f2033] font-black text-sm"
          >
            {lang === 'id' ? 'Layar Penuh & Putar Horizontal' : 'Fullscreen & Lock Landscape'}
          </button>
          <InstallPwaButton compact={false} variant="full" />
          {onLeaveTable && (
            <button
              type="button"
              onClick={onLeaveTable}
              className="w-full min-h-[40px] rounded-2xl sculpt-btn text-xs font-bold text-[#e5eeff]"
            >
              {lang === 'id' ? 'Kembali ke Lobi' : 'Back to Lobby'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
