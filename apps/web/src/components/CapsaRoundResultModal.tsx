import { useEffect, useMemo, useState } from 'react';
import type { CapsaRoundMissionType, CapsaRoundResult, CapsaSeatPublic } from '@arxenova/engine';
import { sound } from '../lib/sound';

interface XpGainSummary {
  delta: number;
  level: number;
  leveledUp: boolean;
  ts: number;
}

interface CapsaRoundResultModalProps {
  result: CapsaRoundResult;
  seats: CapsaSeatPublic[];
  currentUserId: string;
  isWaitingSpectator: boolean;
  lastXpGain: XpGainSummary | null;
  lang: 'id' | 'en';
  compact: boolean;
  leaveLabel: string;
  nextRoundLabel: string;
  onLeave: () => void;
  onNextRound: () => void;
  onBankruptExit?: () => void;
}

const GAIN_DELAY_MS = 250;
const GAIN_DURATION_MS = 720;
const LOSS_DELAY_MS = 1020;
const LOSS_DURATION_MS = 760;

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - (1 - clamped) ** 3;
}

export function CapsaRoundResultModal({
  result,
  seats,
  currentUserId,
  isWaitingSpectator,
  lastXpGain,
  lang,
  compact,
  leaveLabel,
  nextRoundLabel,
  onLeave,
  onNextRound,
  onBankruptExit,
}: CapsaRoundResultModalProps) {
  // Always rank winner at the very top (#1) and sort descending by chipDelta so biggest minus is at the bottom
  const sortedSettlements = useMemo(() => {
    return [...result.settlements].sort((a, b) => {
      const aWin = a.seatIndex === result.winnerSeat || a.remainingCount === 0 ? 1 : 0;
      const bWin = b.seatIndex === result.winnerSeat || b.remainingCount === 0 ? 1 : 0;
      if (aWin !== bWin) return bWin - aWin;
      if (b.chipDelta !== a.chipDelta) return b.chipDelta - a.chipDelta;
      if (a.remainingCount !== b.remainingCount) return a.remainingCount - b.remainingCount;
      return a.seatIndex - b.seatIndex;
    });
  }, [result]);

  const avatarByPlayer = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of seats) {
      map.set(s.playerId, s.avatar);
    }
    return map;
  }, [seats]);

  const maxAbsLoss = useMemo(() => {
    let max = 1;
    for (const s of sortedSettlements) {
      if (s.chipDelta < 0) {
        max = Math.max(max, Math.abs(s.chipDelta));
      }
    }
    return max;
  }, [sortedSettlements]);

  const hasGain = useMemo(
    () => sortedSettlements.some((s) => s.chipDelta > 0),
    [sortedSettlements],
  );
  const hasLoss = useMemo(
    () => sortedSettlements.some((s) => s.chipDelta < 0),
    [sortedSettlements],
  );

  const [gainProgress, setGainProgress] = useState(0);
  const [lossProgress, setLossProgress] = useState(0);
  const [gainDone, setGainDone] = useState(false);
  const [lossDone, setLossDone] = useState(false);

  // Two-beat rolling counter from 0 -> target with synced ascending (+) and descending (-) SFX
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setGainProgress(1);
      setLossProgress(1);
      setGainDone(true);
      setLossDone(true);
      return;
    }

    setGainProgress(0);
    setLossProgress(0);
    setGainDone(false);
    setLossDone(false);

    let rafId = 0;
    const startTs = performance.now();
    let lastGainTickTs = 0;
    let lastLossTickTs = 0;
    let gainFinished = !hasGain;
    let lossFinished = !hasLoss;

    if (gainFinished) {
      setGainProgress(1);
      setGainDone(true);
    }
    if (lossFinished) {
      setLossProgress(1);
      setLossDone(true);
    }

    const lossStartOffset = hasGain ? LOSS_DELAY_MS : GAIN_DELAY_MS;

    const frame = (now: number) => {
      const elapsed = now - startTs;

      // Phase 1: Winner's positive chipDelta rolls 0 -> +X with ascending chip/coin SFX
      if (!gainFinished && elapsed >= GAIN_DELAY_MS) {
        const raw = Math.min(1, (elapsed - GAIN_DELAY_MS) / GAIN_DURATION_MS);
        const eased = easeOutCubic(raw);
        setGainProgress(eased);

        if (raw < 1 && now - lastGainTickTs >= 74) {
          lastGainTickTs = now;
          sound.playScoreTick('up', raw);
        }

        if (raw >= 1) {
          gainFinished = true;
          setGainDone(true);
          sound.playScoreFinish('up');
        }
      }

      // Phase 2: Losing players' negative chipDelta rolls 0 -> -X with descending deduct SFX
      if (!lossFinished && elapsed >= lossStartOffset) {
        const raw = Math.min(1, (elapsed - lossStartOffset) / LOSS_DURATION_MS);
        const eased = easeOutCubic(raw);
        setLossProgress(eased);

        if (raw < 1 && now - lastLossTickTs >= 78) {
          lastLossTickTs = now;
          sound.playScoreTick('down', raw);
        }

        if (raw >= 1) {
          lossFinished = true;
          setLossDone(true);
          sound.playScoreFinish('down');
        }
      }

      if (!gainFinished || !lossFinished) {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [result.roundNumber, result.winnerId, hasGain, hasLoss]);

  const iWon = !isWaitingSpectator && result.winnerId === currentUserId;
  const iAmBankrupt = useMemo(
    () =>
      !isWaitingSpectator &&
      sortedSettlements.some(
        (s) =>
          s.playerId === currentUserId &&
          Boolean(s.isBankrupt || (s.seatIndex !== result.winnerSeat && s.newChips <= 0)),
      ),
    [isWaitingSpectator, sortedSettlements, currentUserId, result.winnerSeat],
  );

  // Automatic 3-second countdown & exit straight to Lobby after rolling animation lands when bankrupt
  const [autoExitSec, setAutoExitSec] = useState<number>(3);
  useEffect(() => {
    if (!iAmBankrupt || !lossDone || !onBankruptExit) return;
    setAutoExitSec(3);
    let secs = 3;
    const timer = setInterval(() => {
      secs -= 1;
      if (secs <= 0) {
        clearInterval(timer);
        onBankruptExit();
      } else {
        setAutoExitSec(secs);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [iAmBankrupt, lossDone, onBankruptExit]);

  const showXp = Boolean(
    lastXpGain && Date.now() - lastXpGain.ts < 30_000 && !isWaitingSpectator,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="round-result-title"
      className="fixed inset-0 z-50 bg-black/68 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
    >
      <div
        className={`relative overflow-hidden glass-panel rounded-3xl max-w-lg w-full max-h-[94dvh] overflow-y-auto no-scrollbar animate-result-modal-in ${
          compact ? 'p-3.5 space-y-2.5' : 'p-6 space-y-4'
        }`}
      >
        {/* Subtle Ambient Header Glow */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-72 h-36 rounded-full blur-3xl opacity-35 ${
            iWon ? 'bg-[#63e6be]' : 'bg-[#6cbcf2]'
          }`}
        />

        {/* Header: Round Winner Trophy & Badges */}
        <div className="relative text-center space-y-1">
          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#242f45]/85 border border-white/15 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#98f0e0]">
            <span>👑</span>
            <span>
              {lang === 'id'
                ? `Ronde ${result.roundNumber} Selesai`
                : `Round ${result.roundNumber} Complete`}
            </span>
          </div>

          <h2
            id="round-result-title"
            className={`font-black text-white tracking-tight ${compact ? 'text-base' : 'text-2xl'}`}
          >
            {iWon
              ? lang === 'id'
                ? 'Kamu Menang!'
                : 'Victory!'
              : `${result.winnerName} ${lang === 'id' ? 'Menang!' : 'Wins!'}`}
          </h2>

          <div className="flex items-center justify-center flex-wrap gap-1.5">
            {showXp && lastXpGain && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#6cbcf2]/20 border border-[#6cbcf2]/55 text-[#a5d8ff] text-[10px] font-black">
                <span>+{lastXpGain.delta} EXP</span>
                {lastXpGain.leveledUp && (
                  <span className="text-[#ffe6a3]">• LEVEL UP Lv.{lastXpGain.level}!</span>
                )}
              </span>
            )}
            {result.missionBonus?.triggered && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#ffe399] text-[#1f1503] text-[10px] font-black">
                {lang === 'id' ? 'Bonus Misi' : 'Mission Bonus'}:{' '}
                {formatMissionResultLabel(result.missionBonus.type, lang)} ×
                {result.missionBonus.multiplier}
              </span>
            )}
            {result.instantWinType && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#63e6be]/20 border border-[#63e6be]/60 text-[#98f0e0] text-[10px] font-black">
                {result.instantWinType === 'DRAGON'
                  ? lang === 'id'
                    ? 'Menang Instan: Naga (Dragon)'
                    : 'Instant Win: Dragon'
                  : result.instantWinType === 'BOMB'
                    ? lang === 'id'
                      ? 'Menang Instan: BOMB!'
                      : 'Instant Win: BOMB!'
                    : lang === 'id'
                      ? 'Menang Instan: Empat Kartu 2'
                      : 'Instant Win: Four 2s'}
              </span>
            )}
          </div>
        </div>

        {/* Sorted Animated Leaderboard Rows (#1 Winner on top -> biggest minus at bottom) */}
        <div className={`relative ${compact ? 'space-y-1.5' : 'space-y-2'}`}>
          {sortedSettlements.map((s, rankIdx) => {
            const isWinnerRow = rankIdx === 0 && (s.seatIndex === result.winnerSeat || s.chipDelta >= 0);
            const isMe = s.playerId === currentUserId;
            const isGain = s.chipDelta > 0;
            const isLoss = s.chipDelta < 0;

            const activeProgress = isGain ? gainProgress : isLoss ? lossProgress : 1;
            const isLanded = isGain ? gainDone : isLoss ? lossDone : true;

            const rawAnimatedDelta = Math.round(s.chipDelta * activeProgress);
            const animatedDelta = isLanded
              ? s.chipDelta
              : rawAnimatedDelta === 0
                ? 0
                : rawAnimatedDelta;
            const prevChips = s.newChips - s.chipDelta;
            const animatedChips = isLanded
              ? s.newChips
              : Math.round(prevChips + s.chipDelta * activeProgress);

            const barTargetPct = isGain
              ? 100
              : isLoss
                ? Math.max(14, Math.round((Math.abs(s.chipDelta) / maxAbsLoss) * 100))
                : 0;
            const barWidthPct = barTargetPct * activeProgress;

            const avatarText = avatarByPlayer.get(s.playerId) ?? s.displayName.slice(0, 2).toUpperCase();
            const isBiggestMinus =
              rankIdx === sortedSettlements.length - 1 && isLoss && sortedSettlements.length > 1;
            const isBankruptRow = Boolean(
              s.isBankrupt || (s.seatIndex !== result.winnerSeat && s.newChips <= 0),
            );

            const rankBadgeClass =
              rankIdx === 0
                ? 'bg-gradient-to-br from-[#ffe399] via-[#f5ba57] to-[#d98732] text-[#281603] shadow-[0_2px_8px_rgba(245,186,87,0.45)]'
                : isBankruptRow
                  ? 'bg-gradient-to-br from-[#ff6b8b] to-[#c92a54] text-white shadow-[0_2px_8px_rgba(201,42,84,0.45)]'
                  : rankIdx === 1
                    ? 'bg-[#3d4c68] border border-white/25 text-[#e6eeff]'
                    : rankIdx === 2
                      ? 'bg-[#423a4f] border border-[#d6a98a]/40 text-[#f3d4be]'
                      : 'bg-[#462a3d] border border-[#ff87a6]/40 text-[#ffb8cb]';

            return (
              <div
                key={s.playerId}
                style={{ animationDelay: `${rankIdx * 85}ms` }}
                className={`relative overflow-hidden rounded-2xl border transition-colors animate-result-row-in ${
                  compact ? 'px-2.5 py-1.5' : 'px-3.5 py-2.5'
                } ${
                  isWinnerRow
                    ? 'bg-gradient-to-r from-[#1d4644]/85 via-[#253b52]/85 to-[#243248]/85 border-[#63e6be]/60 shadow-[0_6px_20px_rgba(25,75,70,0.35)]'
                    : isBankruptRow
                      ? 'bg-gradient-to-r from-[#451d2e]/90 via-[#371d2c]/88 to-[#2a1d2b]/88 border-[#ff6b8b]/70 shadow-[0_6px_18px_rgba(190,40,85,0.28)]'
                      : isMe
                        ? 'bg-[#2c3852]/85 border-[#74c0fc]/50'
                        : isBiggestMinus
                          ? 'bg-[#332436]/80 border-[#ff87a6]/35'
                          : 'bg-[#253044]/75 border-white/12'
                }`}
              >
                {/* Winner light sweep sheen */}
                {isWinnerRow && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/18 to-transparent animate-winner-sheen"
                  />
                )}

                <div className="relative flex items-center justify-between gap-2.5">
                  {/* Left: Rank Medal + Avatar + Name & Card Detail */}
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    <span
                      className={`rounded-full font-black tabular-nums flex items-center justify-center shrink-0 ${
                        compact ? 'w-6 h-6 text-[10px]' : 'w-7 h-7 text-xs'
                      } ${rankBadgeClass}`}
                    >
                      {rankIdx === 0 ? '👑' : `#${rankIdx + 1}`}
                    </span>

                    <div
                      className={`rounded-full flex items-center justify-center font-black shrink-0 border ${
                        compact ? 'w-7 h-7 text-[10px]' : 'w-9 h-9 text-xs'
                      } ${
                        isWinnerRow
                          ? 'bg-[#1f4d47] border-[#63e6be]/80 text-[#d3fff1]'
                          : 'bg-[#303d56] border-white/20 text-[#eef3ff]'
                      }`}
                    >
                      {avatarText}
                    </div>

                    <div className="min-w-0 leading-tight">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span
                          className={`font-extrabold text-white truncate max-w-[115px] sm:max-w-[165px] ${
                            compact ? 'text-xs' : 'text-sm'
                          }`}
                        >
                          {s.displayName}
                        </span>
                        {isMe && (
                          <span className="px-1.5 py-[1px] rounded-full bg-[#6cbcf2]/25 border border-[#6cbcf2]/60 text-[#a5d8ff] text-[8px] font-black uppercase">
                            {lang === 'id' ? 'Kamu' : 'You'}
                          </span>
                        )}
                        {s.didShowOff && (
                          <span className="px-1.5 py-[1px] rounded-full bg-[#ffe399]/20 border border-[#ffe399]/75 text-[#ffe399] text-[8px] font-black">
                            SHOW OFF
                          </span>
                        )}
                        {isBankruptRow && (
                          <span className="px-1.5 py-[1px] rounded-full bg-gradient-to-r from-[#ff6b8b] to-[#d4447c] border border-[#ffd0dc]/70 text-white text-[8px] font-black tracking-wider uppercase shadow">
                            {lang === 'id' ? 'BANGKRUT' : 'BANKRUPT'}
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-white/65 truncate mt-0.5 ${
                          compact ? 'text-[9px]' : 'text-[11px]'
                        }`}
                      >
                        {s.remainingCount === 0
                          ? lang === 'id'
                            ? `Habis kartu${
                                s.showOffMultiplier > 1 ? ` • Show Off ×${s.showOffMultiplier}` : ''
                              }${
                                (s.missionMultiplier ?? 1) > 1
                                  ? ` • Misi ×${s.missionMultiplier}`
                                  : s.showOffMultiplier <= 1
                                    ? ' • Juara'
                                    : ''
                              }`
                            : `0 cards left${
                                s.showOffMultiplier > 1 ? ` • Show Off ×${s.showOffMultiplier}` : ''
                              }${
                                (s.missionMultiplier ?? 1) > 1
                                  ? ` • Mission ×${s.missionMultiplier}`
                                  : s.showOffMultiplier <= 1
                                    ? ' • Winner'
                                    : ''
                              }`
                          : lang === 'id'
                            ? `Sisa ${s.remainingCount} kartu${
                                s.multiplier > 1 ? ` (×${s.multiplier})` : ''
                              }${s.showOffMultiplier > 1 ? ` • Show Off ×${s.showOffMultiplier}` : ''}${
                                (s.missionMultiplier ?? 1) > 1 ? ` • Misi ×${s.missionMultiplier}` : ''
                              }${isBankruptRow ? ' • Keluar dari meja' : ''}`
                            : `${s.remainingCount} cards left${
                                s.multiplier > 1 ? ` (×${s.multiplier})` : ''
                              }${s.showOffMultiplier > 1 ? ` • Show Off ×${s.showOffMultiplier}` : ''}${
                                (s.missionMultiplier ?? 1) > 1
                                  ? ` • Mission ×${s.missionMultiplier}`
                                  : ''
                              }${isBankruptRow ? ' • Left table' : ''}`}
                      </p>
                    </div>
                  </div>

                  {/* Right: Animated Rolling Delta (0 -> +X / -X) + Rolling New Chip Balance */}
                  <div className="text-right tabular-nums shrink-0 leading-tight">
                    <p
                      className={`font-black tracking-tight ${
                        compact ? 'text-sm' : 'text-base sm:text-lg'
                      } ${
                        isGain
                          ? 'text-[#63e6be] drop-shadow-[0_0_8px_rgba(99,230,190,0.35)]'
                          : isLoss
                            ? 'text-[#ff87a6] drop-shadow-[0_0_8px_rgba(255,135,166,0.28)]'
                            : 'text-white/75'
                      } ${isLanded && s.chipDelta !== 0 ? 'animate-score-land' : ''}`}
                    >
                      {isGain
                        ? animatedDelta > 0
                          ? `+${animatedDelta.toLocaleString()}`
                          : '0'
                        : isLoss
                          ? animatedDelta < 0
                            ? animatedDelta.toLocaleString()
                            : '0'
                          : '0'}
                    </p>
                    <p
                      className={`font-semibold ${
                        compact ? 'text-[9px]' : 'text-[11px]'
                      } ${
                        isBankruptRow && isLanded
                          ? 'text-[#ff9bb4] font-black'
                          : 'text-white/60'
                      }`}
                    >
                      {animatedChips.toLocaleString()} chips
                      {isBankruptRow && isLanded
                        ? lang === 'id'
                          ? ' • BANGKRUT'
                          : ' • BANKRUPT'
                        : ''}
                    </p>
                  </div>
                </div>

                {/* Animated Magnitude Bar along bottom edge of each row */}
                {s.chipDelta !== 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/25 overflow-hidden"
                  >
                    <div
                      className={`h-full rounded-r-full ${
                        isGain
                          ? 'bg-gradient-to-r from-[#63e6be] via-[#50b8f7] to-[#98f0e0]'
                          : 'bg-gradient-to-r from-[#f3709c] to-[#e04877]'
                      }`}
                      style={{ width: `${barWidthPct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Bankruptcy Self-Notice Banner when viewer's chips hit 0 */}
        {iAmBankrupt && (
          <div
            className={`relative rounded-2xl bg-gradient-to-r from-[#4c1c31]/90 to-[#361c34]/90 border border-[#ff6b8b]/65 text-center space-y-0.5 ${
              compact ? 'px-3 py-1.5' : 'px-4 py-2.5'
            }`}
          >
            <p className={`font-black text-[#ffb8cb] ${compact ? 'text-[11px]' : 'text-xs'}`}>
              {lang === 'id'
                ? 'Chip kamu habis (BANGKRUT) — keluar otomatis dari meja!'
                : 'You went BANKRUPT (0 chips) — automatically exiting table!'}
            </p>
            <p className={`text-[#ffe6a3] font-semibold ${compact ? 'text-[9px]' : 'text-[11px]'}`}>
              {lang === 'id'
                ? 'Klaim bantuan +100.000 chip akibat bangkrut tersedia di Lobi awal.'
                : 'A +100,000 chip bankruptcy relief claim is waiting for you in the Lobby.'}
            </p>
          </div>
        )}

        {/* Footer Actions */}
        <div className="relative flex items-center justify-end gap-2 pt-0.5">
          {iAmBankrupt ? (
            <button
              type="button"
              data-sfx="enter_game"
              onClick={onBankruptExit ?? onLeave}
              className={`w-full ref-cta-btn rounded-2xl font-black uppercase ${
                compact ? 'min-h-[34px] px-4 text-xs' : 'min-h-[42px] px-5 text-sm'
              }`}
            >
              {lang === 'id'
                ? `Keluar ke Lobi & Klaim +100K${lossDone ? ` (${autoExitSec}s)` : ''}`
                : `Exit to Lobby & Claim +100K${lossDone ? ` (${autoExitSec}s)` : ''}`}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onLeave}
                className={`sculpt-btn rounded-2xl font-bold text-white ${
                  compact ? 'min-h-[34px] px-4 text-xs' : 'min-h-[42px] px-5 text-sm'
                }`}
              >
                {leaveLabel}
              </button>
              <button
                type="button"
                data-sfx="enter_game"
                onClick={onNextRound}
                className={`ref-cta-btn rounded-2xl font-black uppercase ${
                  compact ? 'min-h-[34px] px-5 text-xs' : 'min-h-[42px] px-6 text-sm'
                }`}
              >
                {nextRoundLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function formatMissionResultLabel(type: CapsaRoundMissionType, lang: 'id' | 'en'): string {
  switch (type) {
    case 'WIN_ROUND':
      return lang === 'id' ? 'Menang Ronde' : 'Win Round';
    case 'PLAY_TRIPLE':
      return 'Triple';
    case 'PLAY_STRAIGHT':
      return 'Straight';
    case 'PLAY_FLUSH':
      return 'Flush';
    case 'PLAY_FULL_HOUSE':
      return 'Full House';
    case 'PLAY_FOUR_OF_A_KIND':
      return '4 of a Kind';
    case 'PLAY_STRAIGHT_FLUSH':
      return 'Straight Flush';
  }
}
