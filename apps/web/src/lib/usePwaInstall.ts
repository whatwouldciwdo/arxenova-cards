import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PwaPlatform = 'ios' | 'android' | 'desktop';

// Capture beforeinstallprompt at module load so we never miss it during route/screen transitions
let savedPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of promptListeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    savedPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    savedPrompt = null;
    notifyListeners();
  });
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

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return mediaStandalone || iosStandalone;
}

export function usePwaInstall() {
  const [platform] = useState<PwaPlatform>(() => detectPlatform());
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [canPromptNative, setCanPromptNative] = useState<boolean>(() => savedPrompt !== null);

  useEffect(() => {
    const sync = () => {
      setCanPromptNative(savedPrompt !== null);
      setIsStandalone(detectStandalone());
    };
    promptListeners.add(sync);

    const mq = window.matchMedia('(display-mode: standalone)');
    const onMqChange = () => setIsStandalone(detectStandalone());
    mq.addEventListener?.('change', onMqChange);

    return () => {
      promptListeners.delete(sync);
      mq.removeEventListener?.('change', onMqChange);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'manual'> => {
    if (!savedPrompt) return 'manual';
    try {
      await savedPrompt.prompt();
      const choice = await savedPrompt.userChoice;
      savedPrompt = null;
      notifyListeners();
      return choice.outcome;
    } catch {
      return 'manual';
    }
  }, []);

  // Show shortcut button on Android & iOS (when not yet installed), or on Desktop when Chrome/Edge supports native install
  const shouldShowInstall =
    !isStandalone && (platform === 'ios' || platform === 'android' || canPromptNative);

  return {
    platform,
    isStandalone,
    canPromptNative,
    shouldShowInstall,
    triggerInstall,
  };
}
