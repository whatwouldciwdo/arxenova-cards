import type { LeaderboardEntry, RoomSummary, UserProfile } from '@arxenova/engine';

const API_BASE = import.meta.env.VITE_API_URL || '';

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request gagal (${res.status})`);
  }
  return data as T;
}

export const api = {
  loginGuest(displayName?: string) {
    return request<{ token: string; user: UserProfile }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    });
  },
  register(input: {
    displayName: string;
    email: string;
    password: string;
    isAdultConfirmed: boolean;
  }) {
    return request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  login(input: { email: string; password: string }) {
    return request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  loginGoogle() {
    return request<{ token: string; user: UserProfile }>('/api/auth/google', {
      method: 'POST',
    });
  },
  getMe(token: string) {
    return request<{ user: UserProfile }>('/api/me', {}, token);
  },
  claimDailyBonus(token: string) {
    return request<{ user: UserProfile; added: number }>(
      '/api/wallet/daily-bonus',
      { method: 'POST' },
      token,
    );
  },
  claimRefill(token: string) {
    return request<{ user: UserProfile; added: number }>(
      '/api/wallet/refill',
      { method: 'POST' },
      token,
    );
  },
  listPublicRooms() {
    return request<{ rooms: RoomSummary[] }>('/api/rooms');
  },
  getLeaderboard() {
    return request<{ leaderboard: LeaderboardEntry[] }>('/api/leaderboard');
  },
};
