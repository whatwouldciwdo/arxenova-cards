// coded by : arxenovasocial.com
const PENDING_JOIN_KEY = 'arxenova_pending_join';

export function sanitizeJoinToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(trimmed)) return null;
  return trimmed.startsWith('room_') ? trimmed : trimmed.toUpperCase();
}

export function buildRoomInviteUrl(inviteCode?: string, roomId?: string): string {
  const token = inviteCode?.trim().toUpperCase() || roomId?.trim() || '';
  if (typeof window === 'undefined') return token ? `/?join=${encodeURIComponent(token)}` : '/';
  const url = new URL('/', window.location.origin);
  if (token) url.searchParams.set('join', token);
  return url.toString();
}

export function readInitialPendingJoin(): string | null {
  if (typeof window === 'undefined') return null;
  const fromUrl = sanitizeJoinToken(new URLSearchParams(window.location.search).get('join'));
  if (fromUrl) {
    try {
      sessionStorage.setItem(PENDING_JOIN_KEY, fromUrl);
    } catch {
      // ignore storage failure
    }
    return fromUrl;
  }
  try {
    return sanitizeJoinToken(sessionStorage.getItem(PENDING_JOIN_KEY));
  } catch {
    return null;
  }
}

export function clearPendingJoinStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(PENDING_JOIN_KEY);
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('join')) {
    url.searchParams.delete('join');
    const cleanPath = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', cleanPath || '/');
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function canUseNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
