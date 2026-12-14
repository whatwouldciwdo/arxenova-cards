import { useCallback, useEffect, useState } from 'react';

export interface ViewportMode {
  width: number;
  height: number;
  /** Narrow/mobile screen held vertically -> block table gameplay until rotated horizontally */
  isPortraitBlocked: boolean;
  /** Short landscape viewport (phones & small tablets in horizontal mode) */
  isCompactLandscape: boolean;
  isFullscreen: boolean;
  enterLandscapeFullscreen: () => Promise<void>;
  exitFullscreen: () => Promise<void>;
}

function measure() {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return { width: window.innerWidth, height: window.innerHeight };
}

export function useViewportMode(): ViewportMode {
  const [dims, setDims] = useState(measure);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onResize = () => setDims(measure());
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const enterLandscapeFullscreen = useCallback(async () => {
    try {
      const root = document.documentElement;
      if (!document.fullscreenElement && root.requestFullscreen) {
        await root.requestFullscreen();
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
      }
    } catch {
      // iOS Safari or desktop browsers may disallow orientation.lock; CSS guard still guides the user
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }, []);

  const isPortraitBlocked = dims.width < 1024 && dims.height > dims.width;
  const isCompactLandscape =
    !isPortraitBlocked && (dims.height <= 560 || (dims.width < 1024 && dims.width > dims.height));

  return {
    width: dims.width,
    height: dims.height,
    isPortraitBlocked,
    isCompactLandscape,
    isFullscreen,
    enterLandscapeFullscreen,
    exitFullscreen,
  };
}
