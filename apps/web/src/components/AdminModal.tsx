import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { PlayerReport, ReportReason, UserProfile } from '@arxenova/engine';
import { api } from '../lib/api';
import { useAppStore } from '../store/useAppStore';
import { SlidingTabs } from './SlidingTabs';

type AdminTab = 'inject' | 'reports';

const QUICK_AMOUNTS = [
  { label: '+100K', amount: 100_000 },
  { label: '+500K', amount: 500_000 },
  { label: '+1M', amount: 1_000_000 },
  { label: '+5M', amount: 5_000_000 },
  { label: '+10M', amount: 10_000_000 },
  { label: '-100K', amount: -100_000 },
];

export function AdminModal({ compact, onClose }: { compact: boolean; onClose: () => void }) {
  const { user: currentUser, token, showToast, refreshUser } = useAppStore();
  const [tab, setTab] = useState<AdminTab>('inject');
  const [tabDir, setTabDir] = useState<'forward' | 'backward' | null>(null);

  // Users / Chip Injection & Account Deletion state
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('500000');
  const [noteInput, setNoteInput] = useState<string>('');
  const [injecting, setInjecting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Reports state
  const [reports, setReports] = useState<PlayerReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  const fetchUsers = useCallback(
    async (query = '') => {
      if (!token) return;
      setLoadingUsers(true);
      try {
        const res = await api.adminListUsers(token, query);
        setUsers(res.users);
        if (!selectedUserId && res.users.length > 0) {
          setSelectedUserId(res.users[0]!.id);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat pengguna.');
      } finally {
        setLoadingUsers(false);
      }
    },
    [token, selectedUserId, showToast],
  );

  const fetchReports = useCallback(async () => {
    if (!token) return;
    setLoadingReports(true);
    try {
      const res = await api.adminListReports(token);
      setReports(res.reports);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat laporan.');
    } finally {
      setLoadingReports(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    if (tab === 'inject') void fetchUsers(search);
    else void fetchReports();
  }, [tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    setConfirmDeleteId(null);
  }, [selectedUserId]);

  const selectedUser = users.find((u) => u.id === selectedUserId) ?? null;
  const canDeleteSelected =
    Boolean(selectedUser) &&
    selectedUser!.role !== 'admin' &&
    selectedUser!.id !== currentUser?.id;

  async function handleDeleteUser() {
    if (!token || !selectedUser || !canDeleteSelected || deleting) return;
    setDeleting(true);
    try {
      const res = await api.adminDeleteUser(token, selectedUser.id);
      const remaining = users.filter((u) => u.id !== res.deletedUserId);
      setUsers(remaining);
      setSelectedUserId(remaining[0]?.id ?? '');
      setConfirmDeleteId(null);
      showToast(`Akun ${res.displayName} (@${res.username}) berhasil dihapus.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus akun pemain.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    await fetchUsers(search);
  }

  async function handleInject(e: FormEvent) {
    e.preventDefault();
    if (!token || !selectedUser || injecting) return;
    const num = Math.trunc(Number(amountInput));
    if (!Number.isFinite(num) || num === 0) {
      showToast('Masukkan nominal chip valid (tidak boleh 0).');
      return;
    }

    setInjecting(true);
    try {
      const res = await api.adminInjectChips(token, {
        targetUserId: selectedUser.id,
        amount: num,
        note: noteInput.trim() || undefined,
      });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      const sign = res.delta >= 0 ? '+' : '';
      showToast(
        `Berhasil! ${res.user.displayName} (${sign}${res.delta.toLocaleString()} chip → ${res.user.chips.toLocaleString()})`,
      );
      setNoteInput('');
      void refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyuntik chip.');
    } finally {
      setInjecting(false);
    }
  }

  async function handleUpdateReportStatus(reportId: string, status: PlayerReport['status']) {
    if (!token) return;
    try {
      const res = await api.adminUpdateReport(token, reportId, status);
      setReports((prev) => prev.map((r) => (r.id === reportId ? res.report : r)));
      showToast(`Status laporan diperbarui ke "${status}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui status.');
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 animate-backdrop-fade"
    >
      <div
        className={`glass-panel rounded-3xl w-full max-w-3xl flex flex-col overflow-hidden animate-modal-enter ${
          compact ? 'h-[88dvh] p-3.5 space-y-2' : 'h-[min(560px,88dvh)] p-5 space-y-3.5'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full sculpt-btn-gold text-[#1d1404] font-black flex items-center justify-center text-sm">
              👑
            </span>
            <div>
              <h2 id="admin-modal-title" className={`font-black text-[#ffe6a3] ${compact ? 'text-sm' : 'text-lg'}`}>
                Panel Admin Arxenova
              </h2>
              <p className="text-[10px] text-white/70">
                Kelola chip, akun pemain, &amp; tinjau laporan secara real-time
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="sculpt-btn min-h-[32px] px-3 rounded-full text-xs font-bold text-white"
          >
            Tutup
          </button>
        </div>

        {/* Tabs */}
        <SlidingTabs<AdminTab>
          value={tab}
          compact={compact}
          accent="gold"
          ariaLabel="Navigasi Admin"
          items={[
            { id: 'inject', label: 'Kelola Pemain' },
            {
              id: 'reports',
              label: 'Laporan Pemain',
              badge: reports.filter((r) => r.status === 'open').length,
            },
          ]}
          onChange={(next, dir) => {
            setTabDir(dir);
            setTab(next);
          }}
        />

        {/* Body */}
        {tab === 'inject' ? (
          <div
            key="inject"
            role="tabpanel"
            className={`flex-1 min-h-0 grid grid-cols-2 gap-3 overflow-hidden ${
              tabDir === 'forward'
                ? 'animate-tab-from-right'
                : tabDir === 'backward'
                  ? 'animate-tab-from-left'
                  : ''
            }`}
          >
            {/* Left: User Search & List */}
            <div className="flex flex-col min-h-0 space-y-2">
              <form onSubmit={handleSearchSubmit} className="flex gap-1.5 shrink-0">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari username / nama / email / ID..."
                  className={`flex-1 min-w-0 sculpt-input rounded-xl ${
                    compact ? 'min-h-[30px] px-2.5 text-[11px]' : 'min-h-[36px] px-3 text-xs'
                  }`}
                />
                <button
                  type="submit"
                  className={`sculpt-btn rounded-xl font-bold text-white shrink-0 ${
                    compact ? 'min-h-[30px] px-2.5 text-[10px]' : 'min-h-[36px] px-3 text-xs'
                  }`}
                >
                  Cari
                </button>
              </form>

              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5">
                {loadingUsers ? (
                  <p className="text-xs text-white/60 text-center py-4">Memuat pengguna...</p>
                ) : users.length === 0 ? (
                  <p className="text-xs text-white/60 text-center py-4">Tidak ada pengguna ditemukan.</p>
                ) : (
                  users.map((u) => {
                    const isSelected = u.id === selectedUserId;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setSelectedUserId(u.id)}
                        className={`w-full text-left rounded-2xl border px-2.5 py-2 flex items-center justify-between gap-2 transition-all ${
                          isSelected
                            ? 'bg-[#63e6be]/20 border-[#63e6be] shadow-sm'
                            : 'bg-[#242e42]/75 border-white/10 hover:bg-[#2c3850]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                            <span>{u.displayName}</span>
                            {u.role === 'admin' && (
                              <span className="text-[9px] text-[#ffe6a3] font-black">★</span>
                            )}
                          </p>
                          <p className="text-[10px] text-white/55 truncate">
                            @{u.username} • {u.email || u.id}
                          </p>
                        </div>
                        <span className="text-xs font-black tabular-nums text-[#ffe6a3] shrink-0">
                          {u.chips.toLocaleString()}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Inject Form */}
            <form
              onSubmit={handleInject}
              className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-3 flex flex-col justify-between gap-2 overflow-y-auto no-scrollbar"
            >
              {selectedUser ? (
                <>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/12">
                      <div className="min-w-0">
                        <p className="text-[10px] text-[#a5d8ff] uppercase font-bold">Target Pemain</p>
                        <p className="text-sm font-black text-white truncate">
                          {selectedUser.displayName}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[10px] text-white/60">Saldo Saat Ini</p>
                        <p className="text-sm font-black tabular-nums text-[#ffe6a3]">
                          {selectedUser.chips.toLocaleString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {QUICK_AMOUNTS.map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() => setAmountInput(String(q.amount))}
                          className={`rounded-full font-extrabold text-[10px] px-2.5 py-1 border transition-all ${
                            Number(amountInput) === q.amount
                              ? 'bg-[#ffe399] text-[#1d1404] border-white'
                              : q.amount < 0
                                ? 'bg-[#d4447c]/25 border-[#ff87a6]/45 text-[#ffb8cb]'
                                : 'bg-white/10 border-white/15 text-[#eef3ff] hover:bg-white/20'
                          }`}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label
                        htmlFor="admin-chip-amount"
                        className="block text-[10px] font-bold text-[#d4e1fb] mb-0.5"
                      >
                        Nominal Chip (gunakan minus untuk mengurangi)
                      </label>
                      <input
                        id="admin-chip-amount"
                        type="number"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        className={`w-full sculpt-input rounded-xl font-black tabular-nums ${
                          compact ? 'min-h-[30px] px-2.5 text-xs' : 'min-h-[38px] px-3 text-sm'
                        }`}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="admin-chip-note"
                        className="block text-[10px] font-bold text-[#d4e1fb] mb-0.5"
                      >
                        Catatan (opsional)
                      </label>
                      <input
                        id="admin-chip-note"
                        type="text"
                        maxLength={120}
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Contoh: Hadiah turnamen / top-up teman"
                        className={`w-full sculpt-input rounded-xl ${
                          compact ? 'min-h-[30px] px-2.5 text-[11px]' : 'min-h-[36px] px-3 text-xs'
                        }`}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="submit"
                      disabled={injecting || deleting}
                      className={`w-full sculpt-btn-gold rounded-2xl text-[#1d1404] font-black disabled:opacity-50 ${
                        compact ? 'min-h-[34px] text-xs' : 'min-h-[42px] text-sm'
                      }`}
                    >
                      {injecting ? 'Memproses...' : 'Suntik Chip Sekarang'}
                    </button>

                    <div className="pt-2 border-t border-white/10">
                      {!canDeleteSelected ? (
                        <p className="text-[10px] text-white/50 text-center">
                          Akun Admin dilindungi dan tidak dapat dihapus.
                        </p>
                      ) : confirmDeleteId === selectedUser.id ? (
                        <div className="rounded-xl bg-[#c2255c]/20 border border-[#ff87a6]/45 p-2 space-y-1.5">
                          <p className="text-[10px] font-bold text-[#ffe3ec] leading-snug">
                            Hapus permanen <span className="text-white">@{selectedUser.username}</span>? Semua chip &amp; riwayat akun ini akan hilang.
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="sculpt-btn min-h-[28px] rounded-xl text-[11px] font-bold text-white disabled:opacity-50"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => void handleDeleteUser()}
                              className="min-h-[28px] rounded-xl bg-[#c2255c] hover:bg-[#a61e4d] text-white text-[11px] font-black transition-colors disabled:opacity-50"
                            >
                              {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={injecting || deleting}
                          onClick={() => setConfirmDeleteId(selectedUser.id)}
                          className={`w-full rounded-xl border border-[#ff87a6]/40 bg-[#c2255c]/20 hover:bg-[#c2255c]/35 text-[#ffd6e3] font-bold transition-colors disabled:opacity-50 ${
                            compact ? 'min-h-[28px] text-[10px]' : 'min-h-[32px] text-xs'
                          }`}
                        >
                          Hapus Akun Pemain
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-white/65 text-center my-auto">
                  Pilih pengguna di sebelah kiri untuk mengelola chip atau menghapus akun.
                </p>
              )}
            </form>
          </div>
        ) : (
          <div
            key="reports"
            role="tabpanel"
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar space-y-2 ${
              tabDir === 'forward'
                ? 'animate-tab-from-right'
                : tabDir === 'backward'
                  ? 'animate-tab-from-left'
                  : ''
            }`}
          >
            {loadingReports ? (
              <div className="min-h-[220px] flex items-center justify-center">
                <p className="text-xs text-white/65 text-center">Memuat laporan...</p>
              </div>
            ) : reports.length === 0 ? (
              <div className="min-h-[220px] flex items-center justify-center">
                <p className="text-xs text-white/65 text-center">
                  Belum ada laporan pemain masuk.
                </p>
              </div>
            ) : (
              reports.map((rep) => (
                <div
                  key={rep.id}
                  className="rounded-2xl bg-[#242e42]/75 border border-white/12 p-3 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                          rep.status === 'open'
                            ? 'bg-[#d4447c]/30 text-[#ff9bb6] border border-[#ff87a6]/50'
                            : rep.status === 'reviewed'
                              ? 'bg-[#ffe399]/20 text-[#ffe6a3] border border-[#ffe399]/50'
                              : 'bg-[#63e6be]/20 text-[#63e6be] border border-[#63e6be]/50'
                        }`}
                      >
                        {rep.status}
                      </span>
                      <span className="font-bold text-white">{rep.targetName}</span>
                      <span className="text-white/55">dilaporkan oleh</span>
                      <span className="text-[#74c0fc] font-semibold">{rep.reporterName}</span>
                    </div>
                    <p className="text-[#ffe6a3] font-bold text-[11px]">
                      Alasan: {formatReportReason(rep.reason)}
                    </p>
                    {rep.details && <p className="text-white/80 text-[11px]">"{rep.details}"</p>}
                    <p className="text-[10px] text-white/50">
                      {new Date(rep.createdAt).toLocaleString('id-ID')}
                      {rep.roomId ? ` • Room ${rep.roomId}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    {rep.status !== 'reviewed' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateReportStatus(rep.id, 'reviewed')}
                        className="sculpt-btn min-h-[26px] px-2.5 rounded-full text-[10px] font-bold text-[#ffe6a3]"
                      >
                        Tinjau
                      </button>
                    )}
                    {rep.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateReportStatus(rep.id, 'resolved')}
                        className="sculpt-btn-cyan min-h-[26px] px-2.5 rounded-full text-[10px] font-black text-[#0f2033]"
                      >
                        Selesai
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function formatReportReason(reason: ReportReason): string {
  switch (reason) {
    case 'abusive_chat':
      return 'Chat Kasar / Toxic';
    case 'cheating_collusion':
      return 'Curang / Kolusi';
    case 'stalling':
      return 'Sengaja Lama (Stalling)';
    case 'inappropriate_name':
      return 'Nama Tidak Pantas';
  }
}
