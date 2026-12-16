// coded by : arxenovasocial.com
import type {
  FriendEntry,
  FriendshipStatus,
  InviteCandidate,
  LeaderboardEntry,
  LeaderboardPeriod,
  PlayerReport,
  PublicPlayerProfile,
  ReportReason,
  RoomSummary,
  UserProfile,
  WalletTransaction,
} from '@arxenova/engine';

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
    username: string;
    email: string;
    password: string;
    isAdultConfirmed: boolean;
  }) {
    return request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  login(input: { identifier: string; password: string }) {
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
  updateProfile(token: string, input: { displayName?: string; username?: string; avatar?: string }) {
    return request<{ user: UserProfile }>(
      '/api/me/profile',
      { method: 'PATCH', body: JSON.stringify(input) },
      token,
    );
  },
  searchPlayers(token: string, q = '', opts?: { onlineOnly?: boolean }) {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (opts?.onlineOnly) params.set('onlineOnly', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ players: PublicPlayerProfile[] }>(`/api/players/search${qs}`, {}, token);
  },
  getPlayerProfile(token: string, userId: string) {
    return request<{ player: PublicPlayerProfile }>(
      `/api/players/${encodeURIComponent(userId)}`,
      {},
      token,
    );
  },
  listFriends(token: string) {
    return request<{ friends: FriendEntry[] }>('/api/friends', {}, token);
  },
  sendFriendRequest(token: string, input: { targetUserId?: string; username?: string }) {
    return request<{ status: FriendshipStatus; autoAccepted?: boolean }>(
      '/api/friends/request',
      { method: 'POST', body: JSON.stringify(input) },
      token,
    );
  },
  respondFriendRequest(token: string, requesterId: string, accept: boolean) {
    return request<{ status: FriendshipStatus }>(
      '/api/friends/respond',
      { method: 'POST', body: JSON.stringify({ requesterId, accept }) },
      token,
    );
  },
  removeFriend(token: string, targetUserId: string) {
    return request<{ status: 'none' }>(
      `/api/friends/${encodeURIComponent(targetUserId)}`,
      { method: 'DELETE' },
      token,
    );
  },
  getInviteCandidates(token: string, roomId: string) {
    return request<{
      minChips: number;
      baseStake: number;
      friends: InviteCandidate[];
      lobbyPlayers: InviteCandidate[];
    }>(`/api/rooms/${encodeURIComponent(roomId)}/invite-candidates`, {}, token);
  },
  getTransactions(token: string) {
    return request<{ transactions: WalletTransaction[] }>('/api/me/transactions', {}, token);
  },
  claimDailyBonus(token: string) {
    return request<{ user: UserProfile; added: number; xpEarned?: number; leveledUp?: boolean }>(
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
  claimBankruptcyRelief(token: string) {
    return request<{ user: UserProfile; added: number }>(
      '/api/wallet/bankruptcy-claim',
      { method: 'POST' },
      token,
    );
  },
  createReport(
    token: string,
    input: {
      targetId: string;
      targetName: string;
      roomId?: string;
      reason: ReportReason;
      details?: string;
    },
  ) {
    return request<{ report: PlayerReport }>(
      '/api/reports',
      { method: 'POST', body: JSON.stringify(input) },
      token,
    );
  },
  blockUser(token: string, targetId: string) {
    return request<{ blockedUserIds: string[] }>(
      '/api/blocks',
      { method: 'POST', body: JSON.stringify({ targetId }) },
      token,
    );
  },
  unblockUser(token: string, targetId: string) {
    return request<{ blockedUserIds: string[] }>(
      `/api/blocks/${encodeURIComponent(targetId)}`,
      { method: 'DELETE' },
      token,
    );
  },
  adminListUsers(token: string, q = '') {
    const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return request<{ users: UserProfile[] }>(`/api/admin/users${qs}`, {}, token);
  },
  adminInjectChips(
    token: string,
    input: { targetUserId: string; amount: number; note?: string },
  ) {
    return request<{ user: UserProfile; delta: number; transaction: WalletTransaction }>(
      '/api/admin/inject-chips',
      { method: 'POST', body: JSON.stringify(input) },
      token,
    );
  },
  adminDeleteUser(token: string, targetUserId: string) {
    return request<{ ok: true; deletedUserId: string; displayName: string; username: string }>(
      `/api/admin/users/${encodeURIComponent(targetUserId)}`,
      { method: 'DELETE' },
      token,
    );
  },
  adminListReports(token: string) {
    return request<{ reports: PlayerReport[] }>('/api/admin/reports', {}, token);
  },
  adminUpdateReport(token: string, reportId: string, status: PlayerReport['status']) {
    return request<{ report: PlayerReport }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      token,
    );
  },
  listPublicRooms() {
    return request<{ rooms: RoomSummary[] }>('/api/rooms');
  },
  getLeaderboard(period: LeaderboardPeriod = 'all', game: 'all' | 'capsa' | 'holdem' = 'all') {
    const qs = `?period=${encodeURIComponent(period)}&game=${encodeURIComponent(game)}`;
    return request<{ period: LeaderboardPeriod; game: string; leaderboard: LeaderboardEntry[] }>(
      `/api/leaderboard${qs}`,
    );
  },
};
