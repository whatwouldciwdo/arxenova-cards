import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __arxenovaInstallPrompt?: BeforeInstallPromptEvent | null;
    __arxenovaPwaInstalled?: boolean;
  }
}

export type PwaPlatform = 'ios' | 'android' | 'desktop';

// Capture beforeinstallprompt early (including any event caught in index.html <head> before React loaded)
let savedPrompt: BeforeInstallPromptEvent | null =
  typeof window !== 'undefined' ? (window.__arxenovaInstallPrompt ?? null) : null;
let installedInSession =
  typeof window !== 'undefined' ? Boolean(window.__arxenovaPwaInstalled) : false;

const promptListeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of promptListeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    savedPrompt = e as BeforeInstallPromptEvent;
    window.__arxenovaInstallPrompt = savedPrompt;
    notifyListeners();
  });

  window.addEventListener('arxenova:pwa-prompt', () => {
    if (window.__arxenovaInstallPrompt) {
      savedPrompt = window.__arxenovaInstallPrompt;
      notifyListeners();
    }
  });

  const markInstalled = () => {
    savedPrompt = null;
    window.__arxenovaInstallPrompt = null;
    installedInSession = true;
    window.__arxenovaPwaInstalled = true;
    notifyListeners();
  };

  window.addEventListener('appinstalled', markInstalled);
  window.addEventListener('arxenova:pwa-installed', markInstalled);
}

function detectPlatform(): PwaPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const isIos =
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'desktop';
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|WhatsApp|Telegram|TikTok|BytedanceWebview|;\s*wv\)/i.test(ua);
}

function detectChromiumDesktop(platform: PwaPlatform): boolean {
  if (platform !== 'desktop' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Chrome|Edg\/|Chromium|OPR\/|Brave/i.test(ua) && !/Firefox/i.test(ua);
}

function detectIosNonSafari(platform: PwaPlatform): boolean {
  if (platform !== 'ios' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  // Programmatic DOM Fullscreen (e.g. from LandscapeGuard "Layar Penuh") also triggers
  // (display-mode: fullscreen) in Chrome, so exclude it when document.fullscreenElement is active.
  const isDomFullscreen =
    typeof document !== 'undefined' && Boolean(document.fullscreenElement);
  const mediaStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.matchMedia('(display-mode: fullscreen)').matches && !isDomFullscreen);
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return mediaStandalone || iosStandalone;
}

export function usePwaInstall() {
  const [platform] = useState<PwaPlatform>(() => detectPlatform());
  const [isInAppBrowser] = useState<boolean>(() => detectInAppBrowser());
  const [isChromiumDesktop] = useState<boolean>(() => detectChromiumDesktop(detectPlatform()));
  const [isIosNonSafari] = useState<boolean>(() => detectIosNonSafari(detectPlatform()));
  const [isSecureContext] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? Boolean(
          window.isSecureContext ||
            window.location.hostname === 'localhost' ||
            window.location.hostname === '127.0.0.1',
        )
      : true,
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => installedInSession);
  const [canPromptNative, setCanPromptNative] = useState<boolean>(
    () => (savedPrompt ?? window.__arxenovaInstallPrompt ?? null) !== null,
  );

  useEffect(() => {
    const sync = () => {
      if (!savedPrompt && window.__arxenovaInstallPrompt) {
        savedPrompt = window.__arxenovaInstallPrompt;
      }
      if (window.__arxenovaPwaInstalled) {
        installedInSession = true;
      }
      setCanPromptNative(savedPrompt !== null);
      setIsInstalled(installedInSession);
      setIsStandalone(detectStandalone());
    };

    sync();
    promptListeners.add(sync);

    const mqStandalone = window.matchMedia('(display-mode: standalone)');
    const mqFullscreen = window.matchMedia('(display-mode: fullscreen)');
    const onDisplayChange = () => setIsStandalone(detectStandalone());
    mqStandalone.addEventListener?.('change', onDisplayChange);
    mqFullscreen.addEventListener?.('change', onDisplayChange);
    document.addEventListener('fullscreenchange', onDisplayChange);

    return () => {
      promptListeners.delete(sync);
      mqStandalone.removeEventListener?.('change', onDisplayChange);
      mqFullscreen.removeEventListener?.('change', onDisplayChange);
      document.removeEventListener('fullscreenchange', onDisplayChange);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual'> => {
    const promptEvent = savedPrompt ?? window.__arxenovaInstallPrompt ?? null;
    if (!promptEvent) return 'manual';

    try {
      // Exit DOM Fullscreen first so Android Chrome's native install sheet is never suppressed
      if (typeof document !== 'undefined' && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen().catch(() => {});
      }

      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      savedPrompt = null;
      window.__arxenovaInstallPrompt = null;
      if (choice.outcome === 'accepted') {
        installedInSession = true;
        window.__arxenovaPwaInstalled = true;
      }
      notifyListeners();
      return choice.outcome;
    } catch {
      savedPrompt = null;
      window.__arxenovaInstallPrompt = null;
      notifyListeners();
      return 'manual';
    }
  }, []);

  // Show install button on Android, iOS, Chromium desktop, or whenever native prompt is ready
  const shouldShowInstall =
    !isStandalone &&
    !isInstalled &&
    (platform === 'ios' || platform === 'android' || canPromptNative || isChromiumDesktop);

  return {
    platform,
    isStandalone,
    isInstalled,
    isInAppBrowser,
    isIosNonSafari,
    isSecureContext,
    canPromptNative,
    shouldShowInstall,
    triggerInstall,
  };
}
