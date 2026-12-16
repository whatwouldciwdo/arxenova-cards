import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { canBeatCombo, CardId, evaluateCombo } from '@arxenova/engine';
import { useAppStore } from '../store/useAppStore';
import { PlayingCard } from './PlayingCard';
import { SlidingTabs } from './SlidingTabs';

export const TUTORIAL_SEEN_KEY = 'arxenova_tutorial_seen';

interface CapsaTutorialModalProps {
  compact: boolean;
  initialTab?: 'tutorial' | 'rules';
  onClose: () => void;
  onStartBotPractice?: () => void;
}

interface InteractiveStepConfig {
  id: string;
  tableCards?: CardId[];
  hand: CardId[];
  hintCards: CardId[];
}

const STEPS: InteractiveStepConfig[] = [
  {
    id: 'rank',
    hand: ['3D', 'AS', '2D', '2S'],
    hintCards: ['2S'],
  },
  {
    id: 'opening',
    hand: ['3D', '3C', '7H', '9S', 'KD'],
    hintCards: ['3D', '3C'],
  },
  {
    id: 'beat',
    tableCards: ['8D', '8H'],
    hand: ['6C', '6S', 'JD', 'JS', '2C'],
    hintCards: ['JD', 'JS'],
  },
  {
    id: 'fivecard',
    tableCards: ['4D', '5C', '6H', '7S', '8D'],
    hand: ['9D', '9C', '9S', 'KH', 'KD', '4S'],
    hintCards: ['9D', '9C', '9S', 'KH', 'KD'],
  },
  {
    id: 'specials',
    hand: [],
    hintCards: [],
  },
];

export function CapsaTutorialModal({
  compact,
  initialTab = 'tutorial',
  onClose,
  onStartBotPractice,
}: CapsaTutorialModalProps) {
  const { lang, cardStyle, fourColorDeck } = useAppStore();
  const [tab, setTab] = useState<'tutorial' | 'rules'>(initialTab);
  const [tabDir, setTabDir] = useState<'forward' | 'backward' | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [stepDir, setStepDir] = useState<'forward' | 'backward' | null>(null);
  const [selected, setSelected] = useState<CardId[]>([]);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [stepCompleted, setStepCompleted] = useState<Record<number, boolean>>({ 4: true });

  useEffect(() => {
    try {
      localStorage.setItem(TUTORIAL_SEEN_KEY, 'true');
    } catch {
      // ignore storage error
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const step = STEPS[stepIdx]!;
  const isCompleted = Boolean(stepCompleted[stepIdx]);

  function goToStep(next: number) {
    const clamped = Math.max(0, Math.min(STEPS.length - 1, next));
    if (clamped !== stepIdx) {
      setStepDir(clamped > stepIdx ? 'forward' : 'backward');
    }
    setStepIdx(clamped);
    setSelected([]);
    setFeedback(null);
  }

  function toggleCard(cardId: CardId) {
    if (step.id === 'rank') {
      // Single-tap instant check on Step 1
      setSelected([cardId]);
      if (cardId === '2S') {
        setStepCompleted((prev) => ({ ...prev, [stepIdx]: true }));
        setFeedback({
          kind: 'ok',
          text:
            lang === 'id'
              ? 'Tepat! 2♠ adalah kartu tunggal terkuat di Capsa Banting (angka 2 paling tinggi, lalu ♠ Sekop paling tinggi).'
              : 'Spot on! 2♠ is the single strongest card in Capsa Banting (2 is highest rank, ♠ Spades is highest suit).',
        });
      } else {
        setFeedback({
          kind: 'err',
          text:
            lang === 'id'
              ? 'Belum tepat — ingat: 2 lebih tinggi dari As, dan ♠ lebih kuat dari ♦.'
              : 'Not quite — remember: 2 beats Ace, and ♠ Spades beats ♦ Diamonds.',
        });
      }
      return;
    }

    setFeedback(null);
    setSelected((prev) =>
      prev.includes(cardId) ? prev.filter((c) => c !== cardId) : [...prev, cardId],
    );
  }

  function handleCheckPlay() {
    if (selected.length === 0) return;
    const combo = evaluateCombo(selected);

    if (step.id === 'opening') {
      if (!selected.includes('3D')) {
        setFeedback({
          kind: 'err',
          text:
            lang === 'id'
              ? 'Pembukaan ronde 1 WAJIB menyertakan 3♦!'
              : 'Round 1 opening play MUST include 3♦!',
        });
        return;
      }
      if (!combo) {
        setFeedback({
          kind: 'err',
          text:
            lang === 'id'
              ? 'Kartu yang dipilih bukan kombinasi sah. Coba Single 3♦ atau Pair 3♦ + 3♣.'
              : 'Selected cards are not a valid combo. Try Single 3♦ or Pair 3♦ + 3♣.',
        });
        return;
      }
      setStepCompleted((prev) => ({ ...prev, [stepIdx]: true }));
      setFeedback({
        kind: 'ok',
        text:
          lang === 'id'
            ? `Mantap! Pembukaan ${combo.type === 'PAIR' ? 'Pair 3 (3♦ 3♣)' : 'Single 3♦'} sah dan memulai permainan.`
            : `Nice! Opening with ${combo.type === 'PAIR' ? 'Pair of 3s (3♦ 3♣)' : 'Single 3♦'} is legal and kicks off the round.`,
      });
      return;
    }

    if (step.id === 'beat' || step.id === 'fivecard') {
      const targetCombo = step.tableCards ? evaluateCombo(step.tableCards) : null;
      if (!combo) {
        setFeedback({
          kind: 'err',
          text:
            lang === 'id'
              ? 'Kombinasi tidak valid. Gunakan tombol Petunjuk jika butuh bantuan.'
              : 'Invalid combination. Tap Hint if you want to see the winning hand.',
        });
        return;
      }
      if (!targetCombo || !canBeatCombo(combo, targetCombo)) {
        setFeedback({
          kind: 'err',
          text:
            step.id === 'beat'
              ? lang === 'id'
                ? 'Harus melawan Pair 8 dengan Pair yang lebih tinggi (J♦ + J♠).'
                : 'You must beat a Pair of 8s with a higher Pair (J♦ + J♠).'
              : lang === 'id'
                ? 'Pilih 5 kartu Full House (tiga 9 + dua K) untuk mengalahkan Straight.'
                : 'Select a 5-card Full House (three 9s + two Ks) to beat the Straight.',
        });
        return;
      }
      setStepCompleted((prev) => ({ ...prev, [stepIdx]: true }));
      setFeedback({
        kind: 'ok',
        text:
          step.id === 'beat'
            ? lang === 'id'
              ? 'Berhasil! Pair Jack (J♦ J♠) mengalahkan Pair 8. Jika tidak ada kartu lawan, tekan PASS.'
              : 'Great play! Pair of Jacks beats Pair of 8s. If you cannot beat the table, press PASS.'
            : lang === 'id'
              ? 'Sempurna! Full House (9-9-9-K-K) berada di atas Straight dan langsung mengambil alih meja.'
              : 'Perfect! Full House (9-9-9-K-K) outranks a Straight and wins table control.',
      });
    }
  }

  function handleHint() {
    setSelected(step.hintCards);
    if (step.id === 'rank') {
      setStepCompleted((prev) => ({ ...prev, [stepIdx]: true }));
      setFeedback({
        kind: 'ok',
        text:
          lang === 'id'
            ? '2♠ dipilih! 2 adalah angka tertinggi dan ♠ Sekop adalah jenis tertinggi.'
            : '2♠ selected! 2 is the highest rank and ♠ Spades is the highest suit.',
      });
    } else {
      setFeedback({
        kind: 'ok',
        text:
          lang === 'id'
            ? 'Kartu petunjuk dipilih — sekarang tekan tombol Banting!'
            : 'Hint cards selected — now press Play Cards!',
      });
    }
  }

  const stepMeta = [
    {
      title: lang === 'id' ? '1. Urutan Angka & Jenis' : '1. Card Ranks & Suits',
      desc:
        lang === 'id'
          ? 'Angka terendah 3 hingga tertinggi 2 (3 < 4 < ... < A < 2). Jenis: ♦ < ♣ < ♥ < ♠. Tap kartu terkuat di bawah:'
          : 'Ranks go from 3 (lowest) to 2 (highest). Suits: ♦ < ♣ < ♥ < ♠. Tap the strongest card below:',
    },
    {
      title: lang === 'id' ? '2. Pembukaan Wajib 3♦' : '2. Opening with 3♦',
      desc:
        lang === 'id'
          ? 'Pemegang 3♦ jalan pertama dan wajib menyertakan 3♦ (boleh Single, Pair, atau 5 kartu). Pilih 3♦ + 3♣ lalu tekan Banting:'
          : 'The 3♦ holder leads Round 1 and must include 3♦ (Single, Pair, or 5-card). Select 3♦ + 3♣ then press Play:',
    },
    {
      title: lang === 'id' ? '3. Mengalahkan Meja & Pass' : '3. Beating the Table & Pass',
      desc:
        lang === 'id'
          ? 'Lawan melempar Pair 8. Balas dengan jumlah kartu sama yang lebih kuat (Pair Jack), atau tekan Pass jika tidak ada lawan.'
          : 'Opponent played Pair of 8s. Beat it with the same card count (Pair of Jacks), or Pass if you have no higher combo.',
    },
    {
      title: lang === 'id' ? '4. Kombinasi 5 Kartu' : '4. 5-Card Hierarchy',
      desc:
        lang === 'id'
          ? 'Urutan 5 kartu: Straight < Flush < Full House < 4 of a Kind < Straight Flush < Royal Flush. Kalahkan Straight dengan Full House:'
          : '5-card order: Straight < Flush < Full House < 4 of a Kind < Straight Flush < Royal Flush. Beat this Straight with a Full House:',
    },
    {
      title: lang === 'id' ? '5. Jurus Spesial & Kontrol Cepat' : '5. Special Rules & Pro Tips',
      desc:
        lang === 'id'
          ? 'Siap turun ke meja! Kuasai 3 jurus spesial dan tombol pintas di bawah ini:'
          : 'You are table-ready! Keep these 3 special rules and quick controls in mind:',
    },
  ][stepIdx]!;

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 text-[#f1f5ff] animate-backdrop-fade"
    >
      <div
        className={`glass-panel rounded-3xl w-full max-w-2xl flex flex-col overflow-hidden animate-modal-enter ${
          compact ? 'h-[90dvh] p-3.5 space-y-2' : 'h-[min(600px,90dvh)] p-5 space-y-3.5'
        }`}
      >
        {/* Header + Mode Switch */}
        <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/icons/rules.png"
              alt=""
              width={512}
              height={512}
              className={compact ? 'w-6 h-6 object-contain' : 'w-7 h-7 object-contain'}
            />
            <h2
              id="tutorial-modal-title"
              className={`font-black text-white truncate ${compact ? 'text-sm' : 'text-lg'}`}
            >
              {lang === 'id' ? 'Panduan Capsa Banting' : 'Capsa Banting Guide'}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <SlidingTabs<'tutorial' | 'rules'>
              value={tab}
              compact={compact}
              accent="subtle"
              ariaLabel={lang === 'id' ? 'Mode Panduan' : 'Guide Mode'}
              items={[
                {
                  id: 'tutorial',
                  label: lang === 'id' ? 'Tutorial Interaktif' : 'Interactive Tutorial',
                },
                {
                  id: 'rules',
                  label: lang === 'id' ? 'Ringkasan Aturan' : 'Quick Rules',
                },
              ]}
              onChange={(next, dir) => {
                setTabDir(dir);
                setStepDir(null);
                setTab(next);
              }}
            />
            <button
              type="button"
              onClick={onClose}
              className="sculpt-btn min-h-[28px] px-3 rounded-full text-xs font-bold text-white"
            >
              {lang === 'id' ? 'Tutup' : 'Close'}
            </button>
          </div>
        </div>

        {/* TAB 1: INTERACTIVE TUTORIAL */}
        {tab === 'tutorial' ? (
          <div
            key="tutorial"
            role="tabpanel"
            className={`flex-1 min-h-0 flex flex-col justify-between gap-2.5 overflow-y-auto overflow-x-hidden no-scrollbar ${
              tabDir === 'forward'
                ? 'animate-tab-from-right'
                : tabDir === 'backward'
                  ? 'animate-tab-from-left'
                  : ''
            }`}
          >
            {/* Step Progress Dots */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                {STEPS.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goToStep(idx)}
                    aria-label={`Step ${idx + 1}`}
                    className={`h-2 rounded-full transition-all ${
                      idx === stepIdx
                        ? 'w-7 bg-gradient-to-r from-[#98f0e0] to-[#5782e6]'
                        : stepCompleted[idx]
                          ? 'w-2.5 bg-[#63e6be]'
                          : 'w-2.5 bg-white/25 hover:bg-white/45'
                    }`}
                  />
                ))}
              </div>
              <span className="text-[10px] font-bold text-[#a5d8ff]">
                {stepIdx + 1} / {STEPS.length}
              </span>
            </div>

            {/* Step Content (slides smoothly between steps) */}
            <div
              key={step.id}
              className={`space-y-2.5 ${
                stepDir === 'forward'
                  ? 'animate-tab-from-right'
                  : stepDir === 'backward'
                    ? 'animate-tab-from-left'
                    : ''
              }`}
            >
              {/* Step Explanation */}
              <div className="rounded-2xl bg-[#242e42]/75 border border-white/12 px-3.5 py-2.5 space-y-1">
                <h3 className={`font-black text-[#98f0e0] ${compact ? 'text-xs' : 'text-sm'}`}>
                  {stepMeta.title}
                </h3>
                <p className={`text-[#e3ecff] leading-snug ${compact ? 'text-[11px]' : 'text-xs'}`}>
                  {stepMeta.desc}
                </p>
              </div>

              {/* Interactive Board Stage */}
              {step.id !== 'specials' ? (
              <div className="rounded-2xl bg-[#1f283b]/70 border border-white/12 p-3 flex flex-col items-center gap-3">
                {/* Opponent Table Play (Steps 3 & 4) */}
                {step.tableCards && (
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[9px] font-extrabold uppercase tracking-widest text-[#ffe6a3]">
                      {lang === 'id' ? 'Kartu di Meja' : 'Current Table Play'}
                    </span>
                    <div className="flex items-center justify-center gap-1">
                      {step.tableCards.map((cid) => (
                        <PlayingCard
                          key={cid}
                          cardId={cid}
                          size="sm"
                          cardStyle={cardStyle}
                          fourColor={fourColorDeck}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Practice Hand */}
                <div className="flex flex-col items-center gap-1.5">
                  <span className="text-[9px] font-extrabold uppercase tracking-widest text-[#a5d8ff]">
                    {step.id === 'rank'
                      ? lang === 'id'
                        ? 'Pilih 1 Kartu Terkuat'
                        : 'Tap the Strongest Card'
                      : lang === 'id'
                        ? 'Kartu Tanganmu (Tap untuk Pilih)'
                        : 'Your Practice Hand (Tap to Select)'}
                  </span>
                  <div className="flex items-end justify-center gap-1.5 pt-2">
                    {step.hand.map((cid) => (
                      <PlayingCard
                        key={cid}
                        cardId={cid}
                        interactive
                        size={compact ? 'sm' : 'md'}
                        cardStyle={cardStyle}
                        fourColor={fourColorDeck}
                        selected={selected.includes(cid)}
                        onClick={() => toggleCard(cid)}
                      />
                    ))}
                  </div>
                </div>

                {/* Practice Actions */}
                {step.id !== 'rank' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleHint}
                      className="sculpt-btn min-h-[30px] px-3 rounded-xl text-[11px] font-bold text-[#98f0e0]"
                    >
                      {lang === 'id' ? 'Petunjuk' : 'Hint'}
                    </button>
                    <button
                      type="button"
                      disabled={selected.length === 0}
                      onClick={handleCheckPlay}
                      className="ref-cta-btn-sm min-h-[30px] px-4 rounded-xl text-[11px] font-extrabold uppercase disabled:opacity-40"
                    >
                      {lang === 'id' ? 'Banting Kartu' : 'Play Cards'}
                    </button>
                  </div>
                )}

                {/* Feedback Banner */}
                {feedback && (
                  <div
                    role="status"
                    className={`w-full rounded-xl px-3 py-1.5 text-center text-[11px] font-bold border ${
                      feedback.kind === 'ok'
                        ? 'bg-[#63e6be]/16 border-[#63e6be]/55 text-[#d9fff2]'
                        : 'bg-[#d4447c]/22 border-[#ff87a6]/55 text-[#ffdce8]'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}
              </div>
            ) : (
              /* Step 5: Special Rules & Pro Tips Summary */
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#242e42]/75 border border-[#ff87a6]/35 p-3 space-y-1">
                  <p className="text-xs font-black text-[#ffb8cb]">BOMB (Pair 2)</p>
                  <p className="text-[11px] text-[#dce6fa] leading-snug">
                    {lang === 'id'
                      ? 'Lawan Four of a Kind / Straight Flush / Royal Flush memakai Pair 2 → langsung MENANG ronde!'
                      : 'Beat Four of a Kind, Straight Flush, or Royal Flush with a Pair of 2s for an INSTANT WIN!'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#242e42]/75 border border-[#ffe399]/40 p-3 space-y-1">
                  <p className="text-xs font-black text-[#ffe6a3]">Joker &amp; Show Off ×2</p>
                  <p className="text-[11px] text-[#dce6fa] leading-snug">
                    {lang === 'id'
                      ? 'Joker mengalahkan kombinasi apa pun. Show Off ×2 di awal menggandakan hadiah menang (dan penalti jika kalah).'
                      : 'Rare Joker beats any combo. Pre-Play Show Off ×2 doubles winnings (and doubles penalty if you lose).'}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#242e42]/75 border border-[#6cbcf2]/40 p-3 space-y-1">
                  <p className="text-xs font-black text-[#98f0e0]">
                    {lang === 'id' ? 'Auto-Pass & Pintasan' : 'Auto-Pass & Shortcuts'}
                  </p>
                  <p className="text-[11px] text-[#dce6fa] leading-snug">
                    {lang === 'id'
                      ? 'Auto-Pass selalu aktif otomatis saat sama sekali tidak ada kartu yang bisa melawan. Di desktop: Enter (Banting), P (Pass), H (Petunjuk), S (Urut).'
                      : 'Auto-Pass is always active and triggers automatically when zero cards can beat the table. Desktop keys: Enter (Play), P (Pass), H (Hint), S (Sort).'}
                  </p>
                </div>
              </div>
              )}
            </div>

            {/* Footer Step Navigation */}
            <div className="flex items-center justify-between gap-2 pt-1 shrink-0">
              <button
                type="button"
                disabled={stepIdx === 0}
                onClick={() => goToStep(stepIdx - 1)}
                className="sculpt-btn min-h-[32px] px-3.5 rounded-xl text-xs font-bold text-white disabled:opacity-35"
              >
                ← {lang === 'id' ? 'Sebelumnya' : 'Back'}
              </button>

              <div className="flex items-center gap-2">
                {stepIdx < STEPS.length - 1 ? (
                  <>
                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={() => goToStep(stepIdx + 1)}
                        className="sculpt-btn min-h-[32px] px-3 rounded-xl text-xs font-semibold text-white/75"
                      >
                        {lang === 'id' ? 'Lewati' : 'Skip'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => goToStep(stepIdx + 1)}
                      className="ref-cta-btn-sm min-h-[32px] px-4 rounded-xl text-xs font-extrabold uppercase"
                    >
                      {lang === 'id' ? 'Lanjut →' : 'Next →'}
                    </button>
                  </>
                ) : (
                  <>
                    {onStartBotPractice && (
                      <button
                        type="button"
                        data-sfx="enter_game"
                        onClick={() => {
                          onClose();
                          onStartBotPractice();
                        }}
                        className="sculpt-btn min-h-[32px] px-3.5 rounded-xl text-xs font-bold text-[#98f0e0]"
                      >
                        {lang === 'id' ? 'Latihan vs Bot' : 'Practice vs Bot'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="ref-cta-btn-sm min-h-[32px] px-4 rounded-xl text-xs font-extrabold uppercase"
                    >
                      {lang === 'id' ? 'Selesai & Main' : 'Done & Play'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* TAB 2: QUICK FULL RULES */
          <div
            key="rules"
            role="tabpanel"
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar pr-1 ${
              tabDir === 'forward'
                ? 'animate-tab-from-right'
                : tabDir === 'backward'
                  ? 'animate-tab-from-left'
                  : ''
            }`}
          >
            <ul className="space-y-1.5 text-xs sm:text-sm text-[#e1ebff] list-disc pl-5">
              {lang === 'id' ? (
                <>
                  <li>
                    4 pemain, masing-masing 13 kartu, putaran{' '}
                    <strong>berlawanan jarum jam</strong> (Bawah → Kanan → Atas → Kiri).
                  </li>
                  <li>Urutan angka: 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, <strong>2</strong>.</li>
                  <li>Urutan jenis: ♦ Wajik &lt; ♣ Keriting &lt; ♥ Hati &lt; ♠ Sekop.</li>
                  <li>Ronde 1 dimulai pemegang <strong>3♦</strong> (wajib sertakan 3♦).</li>
                  <li>
                    Kombinasi 5 kartu: Straight &lt; Flush &lt; Full House &lt; Four of a Kind &lt;
                    Straight Flush &lt; Royal Flush (10-J-Q-K-A &amp; J-Q-K-A-2).
                  </li>
                  <li>Straight sah 3-4-5-6-7 sampai <strong>J-Q-K-A-2</strong> (tanpa A-2-3-4-5).</li>
                  <li>
                    <strong>Bomb:</strong> lawan Four of a Kind ke atas dengan <strong>Pair 2</strong>{' '}
                    langsung menang ronde!
                  </li>
                  <li>
                    <strong>Joker Langka:</strong> maks. 1 di meja, mengalahkan kombinasi apa pun.
                  </li>
                  <li>
                    <strong>Pre-Play Show Off ×2:</strong> tunjukkan Joker, 2♠, 4oK, SF, atau RF sebelum
                    mulai → menang ×2 semua lawan, kalah kena penalti ×2.
                  </li>
                  <li>
                    Bonus instan menang: Naga (13 kartu urut) &amp; Empat 2. Penalti sisa ≥10 (×2), 13 (×3).
                  </li>
                </>
              ) : (
                <>
                  <li>
                    4 players, 13 cards each, turns move <strong>counter-clockwise</strong> (Bottom → Right → Top → Left).
                  </li>
                  <li>Rank order: 3, 4, 5, 6, 7, 8, 9, 10, J, Q, K, A, <strong>2</strong> (highest).</li>
                  <li>Suit order: ♦ Diamonds &lt; ♣ Clubs &lt; ♥ Hearts &lt; ♠ Spades.</li>
                  <li>Round 1 opens with the <strong>3♦</strong> holder (opening play must include 3♦).</li>
                  <li>
                    5-card combos: Straight &lt; Flush &lt; Full House &lt; Four of a Kind &lt;
                    Straight Flush &lt; Royal Flush (10-J-Q-K-A &amp; J-Q-K-A-2).
                  </li>
                  <li>Valid straights run from 3-4-5-6-7 up to <strong>J-Q-K-A-2</strong> (no A-2-3-4-5).</li>
                  <li>
                    <strong>Bomb:</strong> beat Four of a Kind or higher using a <strong>Pair of 2s</strong> for an instant round win!
                  </li>
                  <li>
                    <strong>Rare Joker:</strong> max 1 per round, beats any combination on the table.
                  </li>
                  <li>
                    <strong>Pre-Play Show Off ×2:</strong> reveal Joker, 2♠, 4oK, SF, or RF before Round start → win ×2 from all, lose ×2 penalty.
                  </li>
                  <li>
                    Instant Win hands: Dragon (13 sequential ranks) &amp; Four 2s. Remaining card penalty: ≥10 (×2), all 13 (×3).
                  </li>
                </>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
