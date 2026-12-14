import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { InstallPwaButton } from './InstallPwaButton';

export function AuthScreen() {
  const { setSession, lang, setLang, tableTheme, toggleTableTheme } = useAppStore();
  const viewport = useViewportMode();
  const compact = viewport.isCompactLandscape;
  const isSlate = tableTheme === 'slate';
  const t = copy[lang];

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [guestName, setGuestName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGuest() {
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginGuest(guestName || undefined);
      setSession(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk sebagai tamu.');
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailAuth(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (tab === 'register') {
        const res = await api.register({
          displayName,
          email,
          password,
          isAdultConfirmed,
        });
        setSession(res.token, res.user);
      } else {
        const res = await api.login({ email, password });
        setSession(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError(null);
    setLoading(true);
    try {
      const res = await api.loginGoogle();
      setSession(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In belum aktif.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] overflow-hidden flex flex-col text-[#f1f5ff] select-none ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* Sculpted Top Header Bar */}
      <header
        className={`w-full max-w-6xl mx-auto safe-area-x flex items-center justify-between shrink-0 ${
          compact ? 'py-2' : 'px-4 sm:px-6 py-4'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div
            className={`sculpt-orb rounded-full flex items-center justify-center p-1 ${
              compact ? 'w-8 h-8' : 'w-10 h-10'
            }`}
          >
            <img
              src="/icons/chip-gold.png"
              alt=""
              width={512}
              height={512}
              className="w-full h-full object-contain drop-shadow"
            />
          </div>
          <span className={`font-black tracking-tight text-white ${compact ? 'text-sm' : 'text-lg'}`}>
            Arxenova Cards
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <InstallPwaButton compact={compact} />
          <button
            type="button"
            onClick={toggleTableTheme}
            className={`sculpt-btn rounded-full font-bold text-[#dbe6ff] ${
              compact ? 'min-h-[28px] px-2.5 text-[10px]' : 'min-h-[34px] px-3 text-xs'
            }`}
          >
            {isSlate ? 'Slate' : 'Emerald'}
          </button>

          {compact && (
            <button
              type="button"
              onClick={() =>
                void (viewport.isFullscreen
                  ? viewport.exitFullscreen()
                  : viewport.enterLandscapeFullscreen())
              }
              className="sculpt-btn min-h-[28px] px-2.5 rounded-full text-[10px] font-bold text-[#63e6be]"
            >
              {viewport.isFullscreen ? 'Exit FS' : 'Full'}
            </button>
          )}

          <div className="flex items-center gap-0.5 rounded-full bg-[#242e42]/80 p-0.5 border border-white/15">
            <button
              type="button"
              onClick={() => setLang('id')}
              className={`px-2.5 py-1 text-[11px] font-black rounded-full transition-colors ${
                lang === 'id'
                  ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              ID
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 text-[11px] font-black rounded-full transition-colors ${
                lang === 'en'
                  ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* Main Horizontal 2-Column Content (Zero Scroll!) */}
      <main
        className={`flex-1 min-h-0 w-full max-w-6xl mx-auto safe-area-x grid grid-cols-12 items-center ${
          compact ? 'gap-3 py-1' : 'px-4 sm:px-6 gap-8 py-4'
        }`}
      >
        {/* Left: Brand Hero + Instant Sculpted Guest Entry */}
        <section className={`col-span-6 ${compact ? 'space-y-2.5' : 'space-y-6'}`}>
          <div className={compact ? 'space-y-1' : 'space-y-2.5'}>
            <div className="flex items-center gap-2">
              <img
                src="/icons/find-room.png"
                alt=""
                width={512}
                height={512}
                className={`object-contain drop-shadow-md ${compact ? 'w-7 h-7' : 'w-11 h-11'}`}
              />
              <p
                className={`font-extrabold uppercase tracking-widest text-[#74c0fc] ${
                  compact ? 'text-[10px]' : 'text-xs'
                }`}
              >
                Capsa Banting • Web Card Parlor
              </p>
            </div>
            <h1
              className={`font-black leading-tight text-white ${
                compact ? 'text-lg sm:text-xl' : 'text-3xl sm:text-4xl'
              }`}
            >
              {lang === 'id'
                ? 'Main Capsa Banting langsung di browser.'
                : 'Play Capsa Banting right in your browser.'}
            </h1>
            {!compact && (
              <p className="text-[#cfdcf5] text-sm sm:text-base leading-relaxed">
                {lang === 'id'
                  ? 'Masuk meja dalam hitungan detik melawan bot pintar atau buat room privat untuk main bareng teman secara real-time.'
                  : 'Jump into a table in seconds against smart bots or open a private room to play live with friends.'}
              </p>
            )}
          </div>

          <div
            className={`glass-panel rounded-3xl ${
              compact ? 'p-3 space-y-2' : 'p-5 space-y-3.5'
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className={`font-extrabold text-white ${compact ? 'text-xs' : 'text-sm'}`}>
                {lang === 'id' ? 'Mulai Cepat (Mode Tamu)' : 'Quick Start (Guest Mode)'}
              </h2>
              <span className="text-[10px] font-black text-[#ffe399] inline-flex items-center gap-1 rounded-full bg-[#242e42]/80 border border-white/15 px-2 py-0.5">
                <img
                  src="/icons/chip-gold.png"
                  alt=""
                  width={512}
                  height={512}
                  className="w-3.5 h-3.5 object-contain"
                />
                +100K Chips
              </span>
            </div>
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <label htmlFor="guest-name" className="sr-only">
                  {lang === 'id' ? 'Nama Panggilan (opsional)' : 'Nickname (optional)'}
                </label>
                <input
                  id="guest-name"
                  type="text"
                  maxLength={20}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder={lang === 'id' ? 'Nama panggilan (opsional)' : 'Nickname (optional)'}
                  className={`w-full sculpt-input rounded-2xl ${
                    compact ? 'min-h-[34px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm'
                  }`}
                />
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleGuest}
                className={`sculpt-btn-cyan rounded-2xl text-[#0f2033] font-black disabled:opacity-50 shrink-0 ${
                  compact ? 'min-h-[34px] px-3.5 text-xs' : 'min-h-[44px] px-5 text-sm'
                }`}
              >
                {loading ? '...' : t.guestCta}
              </button>
            </div>
          </div>
        </section>

        {/* Right: Sculpted Glass Email / Google Auth Card */}
        <section
          className={`col-span-6 glass-panel rounded-3xl ${
            compact ? 'p-3 space-y-2 max-h-full overflow-y-auto no-scrollbar' : 'p-6 space-y-4'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/15">
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
                className={`font-extrabold border-b-2 transition-colors ${
                  compact ? 'pb-1.5 text-xs' : 'pb-2.5 text-sm'
                } ${
                  tab === 'login'
                    ? 'border-[#63e6be] text-white'
                    : 'border-transparent text-white/55 hover:text-white/90'
                }`}
              >
                {t.loginTab}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`font-extrabold border-b-2 transition-colors ${
                  compact ? 'pb-1.5 text-xs' : 'pb-2.5 text-sm'
                } ${
                  tab === 'register'
                    ? 'border-[#63e6be] text-white'
                    : 'border-transparent text-white/55 hover:text-white/90'
                }`}
              >
                {t.registerTab}
              </button>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogle}
              className={`sculpt-btn rounded-full font-bold text-[#eef3ff] mb-1 ${
                compact ? 'px-2.5 py-1 text-[10px]' : 'px-3.5 py-1.5 text-xs'
              }`}
            >
              Google
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-[#d4447c]/25 border border-[#ff87a6]/60 px-3 py-1.5 text-[11px] font-semibold text-[#ffe0eb]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleEmailAuth} className={compact ? 'space-y-2' : 'space-y-3.5'}>
            <div className={tab === 'register' && compact ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
              {tab === 'register' && (
                <div>
                  <label
                    htmlFor="reg-name"
                    className={`block font-bold text-[#d4e1fb] ${
                      compact ? 'text-[10px] mb-0.5' : 'text-xs mb-1'
                    }`}
                  >
                    {lang === 'id' ? 'Nama' : 'Name'}
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={24}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className={`w-full sculpt-input rounded-2xl ${
                      compact ? 'min-h-[32px] px-3 text-xs' : 'min-h-[42px] px-3.5 text-sm'
                    }`}
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className={`block font-bold text-[#d4e1fb] ${
                    compact ? 'text-[10px] mb-0.5' : 'text-xs mb-1'
                  }`}
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`w-full sculpt-input rounded-2xl ${
                    compact ? 'min-h-[32px] px-3 text-xs' : 'min-h-[42px] px-3.5 text-sm'
                  }`}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-pass"
                className={`block font-bold text-[#d4e1fb] ${
                  compact ? 'text-[10px] mb-0.5' : 'text-xs mb-1'
                }`}
              >
                Password
              </label>
              <input
                id="auth-pass"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`w-full sculpt-input rounded-2xl ${
                  compact ? 'min-h-[32px] px-3 text-xs' : 'min-h-[42px] px-3.5 text-sm'
                }`}
              />
            </div>

            {tab === 'register' && (
              <label
                className={`flex items-start gap-2 text-[#d4e1fb] ${
                  compact ? 'text-[10px] leading-tight' : 'text-xs'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isAdultConfirmed}
                  onChange={(e) => setIsAdultConfirmed(e.target.checked)}
                  className="mt-0.5 w-3.5 h-3.5 accent-[#63e6be] shrink-0"
                />
                <span>
                  {lang === 'id'
                    ? 'Saya berusia 17+ dan paham game ini memakai chip virtual tanpa uang asli.'
                    : 'I am 17+ and understand this uses virtual chips only.'}
                </span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`w-full sculpt-btn rounded-2xl text-white font-black disabled:opacity-50 ${
                compact ? 'min-h-[34px] text-xs' : 'min-h-[44px] text-sm'
              }`}
            >
              {loading ? '...' : tab === 'register' ? t.registerTab : t.loginTab}
            </button>
          </form>
        </section>
      </main>

      <footer
        className={`w-full border-t border-white/10 bg-[#1e2636]/55 text-center text-white/65 shrink-0 ${
          compact ? 'py-1.5 px-3 text-[10px]' : 'py-2.5 px-4 text-xs'
        }`}
      >
        {t.disclaimer}
      </footer>
    </div>
  );
}
