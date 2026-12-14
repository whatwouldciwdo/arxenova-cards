import { FormEvent, useState } from 'react';
import { api } from '../lib/api';
import { copy } from '../lib/i18n';
import { useViewportMode } from '../lib/useViewportMode';
import { useAppStore } from '../store/useAppStore';
import { InstallPwaButton } from './InstallPwaButton';

type AuthMode = 'login' | 'register' | 'guest';

export function AuthScreen() {
  const {
    setSession,
    lang,
    setLang,
    tableTheme,
    toggleTableTheme,
    pendingJoinCode,
    clearPendingJoinCode,
  } = useAppStore();
  const viewport = useViewportMode();
  const compact = viewport.isCompactLandscape;
  const isSlate = tableTheme === 'slate';
  const t = copy[lang];

  const [mode, setMode] = useState<AuthMode>('login');
  const [guestName, setGuestName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'guest') {
        const res = await api.loginGuest(guestName || undefined);
        setSession(res.token, res.user);
      } else if (mode === 'register') {
        const res = await api.register({
          displayName: displayName.trim() || username.trim(),
          username,
          email,
          password,
          isAdultConfirmed,
        });
        setSession(res.token, res.user);
      } else {
        const res = await api.login({ identifier, password });
        setSession(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
  }

  const headingText =
    mode === 'register'
      ? lang === 'id'
        ? 'Sign Up'
        : 'Sign Up'
      : mode === 'guest'
        ? lang === 'id'
          ? 'Main Tamu'
          : 'Guest Play'
        : lang === 'id'
          ? 'Sign In'
          : 'Sign In';

  const ctaLabel =
    loading
      ? '...'
      : mode === 'register'
        ? lang === 'id'
          ? 'SIGN UP'
          : 'SIGN UP'
        : mode === 'guest'
          ? lang === 'id'
            ? 'MAIN SEKARANG'
            : 'PLAY NOW'
          : lang === 'id'
            ? 'SIGN IN'
            : 'SIGN IN';

  return (
    <div
      className={`h-[100dvh] max-h-[100dvh] overflow-hidden relative flex flex-col items-center justify-center text-[#f1f5ff] select-none ${
        isSlate ? 'slate-room-bg' : 'emerald-room-bg'
      }`}
    >
      {/* Atmospheric Softly Blurred Oval Card-Table Backdrop (matches reference) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 flex items-center justify-center blur-[22px] scale-105 opacity-75">
          <div
            className={`relative w-[78vw] max-w-[920px] h-[56vh] max-h-[460px] rounded-[220px] border-[14px] ${
              isSlate
                ? 'border-[#333f58] bg-[#2a354b]/85'
                : 'border-[#143d2f] bg-[#0c2e22]/85'
            } shadow-[0_30px_90px_rgba(10,16,28,0.7)]`}
          >
            {/* Soft bokeh player seat glows around the oval */}
            <span className="absolute -top-6 left-[24%] w-16 h-16 rounded-full bg-[#e8b896]/45" />
            <span className="absolute -top-6 right-[24%] w-16 h-16 rounded-full bg-[#e8b896]/45" />
            <span className="absolute top-[42%] -left-7 w-16 h-16 rounded-full bg-[#ff7aa2]/45" />
            <span className="absolute top-[42%] -right-7 w-16 h-16 rounded-full bg-[#74c0fc]/45" />
            <span className="absolute -bottom-6 left-[22%] w-16 h-16 rounded-full bg-[#63e6be]/45" />
            <span className="absolute -bottom-6 right-[22%] w-16 h-16 rounded-full bg-[#b197fc]/45" />
            {/* Soft glowing table chips & cards bokeh */}
            <span className="absolute top-[30%] left-[22%] w-10 h-14 rounded-lg bg-[#b197fc]/45" />
            <span className="absolute top-[28%] right-[24%] w-10 h-14 rounded-lg bg-[#63e6be]/40" />
            <span className="absolute bottom-[28%] left-[38%] w-12 h-16 rounded-lg bg-[#5bb8f6]/40" />
            <span className="absolute bottom-[28%] right-[38%] w-12 h-16 rounded-lg bg-[#ff87a6]/35" />
          </div>
        </div>
        <div
          className={`absolute inset-0 ${
            isSlate
              ? 'bg-gradient-to-b from-[#495877]/35 via-[#3d4b66]/25 to-[#2b354b]/60'
              : 'bg-gradient-to-b from-[#10382b]/35 via-[#0d2d23]/25 to-[#071c15]/60'
          }`}
        />
      </div>

      {/* Minimal Floating Top-Right Utility Controls */}
      <div
        className={`fixed z-20 flex items-center gap-1.5 ${
          compact ? 'top-2 right-2.5' : 'top-4 right-5'
        }`}
      >
        <InstallPwaButton compact={compact} />
        <button
          type="button"
          onClick={toggleTableTheme}
          className={`sculpt-btn rounded-full font-bold text-[#dbe6ff] ${
            compact ? 'min-h-[26px] px-2.5 text-[10px]' : 'min-h-[32px] px-3 text-xs'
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
            className="sculpt-btn min-h-[26px] px-2.5 rounded-full text-[10px] font-bold text-[#63e6be]"
          >
            {viewport.isFullscreen ? 'Exit FS' : 'Full'}
          </button>
        )}
        <div className="flex items-center gap-0.5 rounded-full bg-[#242e42]/75 p-0.5 border border-white/15">
          <button
            type="button"
            onClick={() => setLang('id')}
            className={`px-2 py-0.5 text-[10px] font-black rounded-full transition-colors ${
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
            className={`px-2 py-0.5 text-[10px] font-black rounded-full transition-colors ${
              lang === 'en'
                ? 'bg-gradient-to-r from-[#63e6be] to-[#50b8f7] text-[#0f2033]'
                : 'text-white/70 hover:text-white'
            }`}
          >
            EN
          </button>
        </div>
      </div>

      {/* Centered Vertical Composition (Emblem -> Airy Title -> Frosted Auth Card) */}
      <main
        className={`relative z-10 w-full flex flex-col items-center justify-center px-3 safe-area-x ${
          compact ? 'gap-1.5' : 'gap-4'
        }`}
      >
        {/* Top Orbital Circular Brand Crest */}
        <div className="flex flex-col items-center">
          <div
            className={`relative flex items-center justify-center ${
              compact ? 'w-11 h-11' : 'w-16 h-16'
            }`}
          >
            {/* Segmented tech orbital ring matching reference emblem */}
            <svg
              viewBox="0 0 80 80"
              className="absolute inset-0 w-full h-full text-white/70 drop-shadow-[0_2px_10px_rgba(140,185,255,0.35)]"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="40"
                cy="40"
                r="34"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeDasharray="48 12 28 14 42 12"
                strokeLinecap="round"
              />
              <circle cx="40" cy="40" r="27" stroke="currentColor" strokeWidth="1" opacity="0.4" />
            </svg>
            <div
              className={`rounded-full bg-[#3a4763]/75 backdrop-blur-md flex items-center justify-center overflow-hidden shadow-inner ${
                compact ? 'w-7 h-7 p-1' : 'w-11 h-11 p-1.5'
              }`}
            >
              <img
                src="/icons/chip-gold.png"
                alt="Arxenova Cards"
                width={512}
                height={512}
                className="w-full h-full object-contain drop-shadow"
              />
            </div>
          </div>

          <h1
            className={`font-light tracking-wide text-white/95 drop-shadow-sm ${
              compact ? 'text-lg mt-0.5' : 'text-3xl mt-2'
            }`}
          >
            {headingText}
          </h1>
        </div>

        {/* Centered Frosted Glass Card with Recessed CTA Footer */}
        <form
          onSubmit={handleSubmit}
          className={`ref-glass-card rounded-2xl w-full overflow-hidden ${
            compact ? 'max-w-[460px]' : 'max-w-[400px]'
          }`}
        >
          {/* Upper Form Area */}
          <div className={compact ? 'px-4 pt-2.5 pb-2 space-y-2' : 'px-6 pt-5 pb-4 space-y-3.5'}>
            {pendingJoinCode && (
              <div className="rounded-xl bg-[#63e6be]/16 border border-[#63e6be]/50 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#dffef3]">
                <span className="leading-snug">
                  {lang === 'id' ? 'Undangan meja ' : 'Invited to table '}
                  <strong className="font-mono text-white tracking-wider">{pendingJoinCode}</strong>
                  {lang === 'id'
                    ? ' — masuk atau main Tamu untuk otomatis gabung.'
                    : ' — sign in or play as Guest to join automatically.'}
                </span>
                <button
                  type="button"
                  onClick={clearPendingJoinCode}
                  aria-label="Cancel invite link"
                  className="text-white/70 hover:text-white font-black text-xs px-1 shrink-0"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Subtle Mode Switcher Pills */}
            <div className="flex items-center justify-center gap-1 rounded-full bg-[#263147]/55 border border-white/10 p-0.5">
              {(
                [
                  ['login', lang === 'id' ? 'Masuk' : 'Sign In'],
                  ['register', lang === 'id' ? 'Daftar' : 'Sign Up'],
                  ['guest', lang === 'id' ? 'Tamu (+100K)' : 'Guest (+100K)'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className={`flex-1 rounded-full font-bold transition-all ${
                    compact ? 'py-1 text-[10px]' : 'py-1.5 text-xs'
                  } ${
                    mode === m
                      ? 'bg-white/18 text-white shadow-sm'
                      : 'text-white/60 hover:text-white/90'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-[#d4447c]/28 border border-[#ff87a6]/60 px-3 py-1.5 text-[11px] font-semibold text-[#ffe0eb] text-center"
              >
                {error}
              </div>
            )}

            {/* LOGIN FORM (Username or Email + Password) */}
            {mode === 'login' && (
              <div className={compact ? 'space-y-1.5' : 'space-y-3'}>
                <div>
                  <label htmlFor="auth-identifier" className="sr-only">
                    {lang === 'id' ? 'Username atau Email' : 'Username or Email'}
                  </label>
                  <input
                    id="auth-identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      lang === 'id' ? 'Username atau Email' : 'Username or Email'
                    }
                    className={`w-full ref-input-filled rounded-xl text-center font-medium ${
                      compact ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm'
                    }`}
                  />
                </div>
                <div>
                  <label htmlFor="auth-pass" className="sr-only">
                    Password
                  </label>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={6}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className={`w-full ref-input-outline rounded-xl text-center font-medium ${
                      compact ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm'
                    }`}
                  />
                </div>
                <p
                  className={`text-center text-[#c7d4ec]/80 leading-snug ${
                    compact ? 'text-[10px]' : 'text-xs pt-0.5'
                  }`}
                >
                  {lang === 'id' ? 'Belum punya akun Arxenova? ' : "Don't have an account? "}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-[#69c2ff] hover:text-[#98d8ff] font-semibold hover:underline"
                  >
                    {lang === 'id' ? 'Daftar sekarang' : 'Create one'}
                  </button>
                  {' • '}
                  <button
                    type="button"
                    onClick={() => switchMode('guest')}
                    className="text-[#63e6be] hover:underline font-semibold"
                  >
                    {lang === 'id' ? 'Coba Tamu' : 'Try Guest'}
                  </button>
                </p>
              </div>
            )}

            {/* REGISTER FORM (Username + Display Name + Email + Password) */}
            {mode === 'register' && (
              <div className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="reg-username" className="sr-only">
                      Username
                    </label>
                    <input
                      id="reg-username"
                      type="text"
                      required
                      minLength={3}
                      maxLength={20}
                      autoComplete="username"
                      value={username}
                      onChange={(e) =>
                        setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                      }
                      placeholder="Username"
                      className={`w-full ref-input-filled rounded-xl text-center font-medium ${
                        compact ? 'h-8 px-2.5 text-xs' : 'h-10 px-3 text-sm'
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-name" className="sr-only">
                      {lang === 'id' ? 'Nama Tampilan' : 'Display Name'}
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={24}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={lang === 'id' ? 'Nama Tampilan' : 'Display Name'}
                      className={`w-full ref-input-filled rounded-xl text-center font-medium ${
                        compact ? 'h-8 px-2.5 text-xs' : 'h-10 px-3 text-sm'
                      }`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="reg-email" className="sr-only">
                      Email
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email"
                      className={`w-full ref-input-outline rounded-xl text-center font-medium ${
                        compact ? 'h-8 px-2.5 text-xs' : 'h-10 px-3 text-sm'
                      }`}
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-pass" className="sr-only">
                      Password
                    </label>
                    <input
                      id="reg-pass"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min. 6)"
                      className={`w-full ref-input-outline rounded-xl text-center font-medium ${
                        compact ? 'h-8 px-2.5 text-xs' : 'h-10 px-3 text-sm'
                      }`}
                    />
                  </div>
                </div>
                <label
                  className={`flex items-center justify-center gap-2 text-[#c7d4ec]/85 ${
                    compact ? 'text-[10px]' : 'text-[11px]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isAdultConfirmed}
                    onChange={(e) => setIsAdultConfirmed(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#63e6be] shrink-0"
                  />
                  <span>
                    {lang === 'id' ? (
                      <>
                        Saya 17+ &amp; paham chip bersifat{' '}
                        <span className="text-[#69c2ff] font-semibold">virtual</span>
                      </>
                    ) : (
                      <>
                        I am 17+ &amp; agree chips are{' '}
                        <span className="text-[#69c2ff] font-semibold">virtual only</span>
                      </>
                    )}
                  </span>
                </label>
              </div>
            )}

            {/* GUEST PLAY FORM */}
            {mode === 'guest' && (
              <div className={compact ? 'space-y-1.5' : 'space-y-3'}>
                <div>
                  <label htmlFor="guest-name" className="sr-only">
                    {lang === 'id' ? 'Nama Panggilan (opsional)' : 'Nickname (optional)'}
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    maxLength={20}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={
                      lang === 'id' ? 'Nama panggilan (opsional)' : 'Nickname (optional)'
                    }
                    className={`w-full ref-input-filled rounded-xl text-center font-medium ${
                      compact ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm'
                    }`}
                  />
                </div>
                <p
                  className={`text-center text-[#c7d4ec]/85 leading-snug ${
                    compact ? 'text-[10px]' : 'text-xs'
                  }`}
                >
                  {lang === 'id' ? 'Langsung dapat ' : 'Instant '}
                  <span className="text-[#ffe6a3] font-bold">+100.000 Chips</span>
                  {lang === 'id' ? ' virtual gratis • ' : ' free virtual chips • '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-[#69c2ff] hover:underline font-semibold"
                  >
                    {lang === 'id' ? 'Daftar akun permanen' : 'Register account'}
                  </button>
                </p>
              </div>
            )}
          </div>

          {/* Recessed Frosted Footer Bar with Glowing Centered CTA Button (exact reference layout) */}
          <div
            className={`bg-white/[0.06] border-t border-white/10 flex items-center justify-center ${
              compact ? 'py-2 px-4' : 'py-4 px-6'
            }`}
          >
            <button
              type="submit"
              disabled={loading}
              data-sfx="enter_game"
              className={`ref-cta-btn rounded-xl font-extrabold uppercase tracking-wider text-white drop-shadow-sm disabled:opacity-50 ${
                compact ? 'min-w-[132px] h-8 px-5 text-[11px]' : 'min-w-[152px] h-10 px-6 text-xs'
              }`}
            >
              {ctaLabel}
            </button>
          </div>
        </form>
      </main>

      {/* Subtle Bottom Disclaimer */}
      <footer
        className={`fixed bottom-1.5 inset-x-0 text-center text-white/45 pointer-events-none px-4 ${
          compact ? 'text-[9px]' : 'text-[11px]'
        }`}
      >
        Arxenova Cards • {t.disclaimer}
      </footer>
    </div>
  );
}
