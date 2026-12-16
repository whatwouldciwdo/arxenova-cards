import type { CapsaComboType, HoldemActionType, ThrowableItemId } from '@arxenova/engine';

export type SfxKey =
  | 'deal'
  | 'play'
  | 'pair'
  | 'triple'
  | 'straight'
  | 'flush'
  | 'full_house'
  | 'four_of_a_kind'
  | 'straight_flush'
  | 'royal_flush'
  | 'joker'
  | 'pass'
  | 'table_reset'
  | 'show_card'
  | 'countdown'
  | 'countdown_go'
  | 'menu_click'
  | 'enter_game'
  | 'card_select'
  | 'win'
  | 'poker_deal'
  | 'poker_flop'
  | 'poker_turn_card'
  | 'poker_river_card'
  | 'poker_check'
  | 'poker_call'
  | 'poker_bet'
  | 'poker_raise'
  | 'poker_all_in'
  | 'poker_fold'
  | 'poker_your_turn'
  | 'poker_other_turn'
  | 'poker_pot_win'
  | 'capsa_your_turn'
  | 'capsa_other_turn'
  | 'turn_timer_tick';

/**
 * Each key either maps to:
 * - `randomPool`: randomly chooses one of the listed files every time it plays (e.g., pass-type-1 & pass-type-2)
 * - `candidates`: tries filenames in order, using the first one that exists in `public/sfx/`
 */
const SFX_FILES: Record<SfxKey, { randomPool?: string[]; candidates?: string[] }> = {
  deal: { candidates: ['/sfx/deal.mp3'] },
  play: { candidates: ['/sfx/play.mp3'] },
  pair: { candidates: ['/sfx/pair.mp3', '/sfx/play.mp3'] },
  triple: { candidates: ['/sfx/triple.mp3'] },
  straight: { candidates: ['/sfx/straight.mp3'] },
  flush: { candidates: ['/sfx/flush.mp3'] },
  full_house: { candidates: ['/sfx/fullhouse.mp3', '/sfx/full_house.mp3'] },
  four_of_a_kind: { candidates: ['/sfx/4ofakind.mp3', '/sfx/four_of_a_kind.mp3'] },
  straight_flush: { candidates: ['/sfx/straight-flush.mp3', '/sfx/straight_flush.mp3'] },
  royal_flush: { candidates: ['/sfx/royal-flush.mp3', '/sfx/royal_flush.mp3'] },
  joker: { candidates: ['/sfx/joker.mp3'] },
  pass: { randomPool: ['/sfx/pass-type-1.mp3', '/sfx/pass-type-2.mp3'] },
  show_card: { candidates: ['/sfx/show-card.mp3', '/sfx/show_card.mp3'] },
  table_reset: { candidates: ['/sfx/table-reset.mp3', '/sfx/table_reset.mp3'] },
  countdown: { candidates: ['/sfx/countdown.mp3'] },
  countdown_go: { candidates: ['/sfx/countdown-go.mp3'] },
  menu_click: { candidates: ['/sfx/menu-click.mp3'] },
  enter_game: { candidates: ['/sfx/enter-game.mp3'] },
  card_select: { candidates: ['/sfx/card-select.mp3'] },
  win: { candidates: ['/sfx/win.mp3'] },
  poker_deal: { candidates: [] },
  poker_flop: { candidates: [] },
  poker_turn_card: { candidates: [] },
  poker_river_card: { candidates: [] },
  poker_check: { candidates: [] },
  poker_call: { candidates: [] },
  poker_bet: { candidates: [] },
  poker_raise: { candidates: [] },
  poker_all_in: { candidates: [] },
  poker_fold: { candidates: [] },
  poker_your_turn: { candidates: [] },
  poker_other_turn: { candidates: [] },
  poker_pot_win: { candidates: [] },
  capsa_your_turn: { candidates: ['/sfx/your-turn.mp3'] },
  capsa_other_turn: { candidates: ['/sfx/player-turn.mp3'] },
  turn_timer_tick: { candidates: ['/sfx/timer-tick.mp3'] },
};

class SoundPlayer {
  private ctx: AudioContext | null = null;
  public enabled = true;

  /** URL -> ready HTMLAudioElement | 'missing' | 'loading' */
  private urlCache = new Map<string, HTMLAudioElement | 'missing' | 'loading'>();
  private preloaded = false;
  private noiseBuffer: AudioBuffer | null = null;

  /**
   * Unlocks WebAudio on first user gesture so opponent/bot sounds never get blocked by autoplay policies.
   */
  unlock(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    this.ensurePreloaded();
    this.ensureContext();
  }

  private ensurePreloaded(): void {
    if (this.preloaded || typeof window === 'undefined') return;
    this.preloaded = true;

    for (const cfg of Object.values(SFX_FILES)) {
      const urls = cfg.randomPool ?? cfg.candidates ?? [];
      for (const url of urls) {
        this.loadUrl(url);
      }
    }
  }

  private loadUrl(url: string): void {
    if (this.urlCache.has(url)) return;
    this.urlCache.set(url, 'loading');
    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.addEventListener(
      'canplaythrough',
      () => {
        this.urlCache.set(url, audio);
      },
      { once: true },
    );
    audio.addEventListener(
      'error',
      () => {
        this.urlCache.set(url, 'missing');
      },
      { once: true },
    );
    audio.load();
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  play(key: SfxKey): void {
    if (!this.enabled || typeof window === 'undefined') return;
    this.ensurePreloaded();

    const cfg = SFX_FILES[key];

    if (cfg.randomPool && cfg.randomPool.length > 0) {
      const readyPool = cfg.randomPool
        .map((url) => this.urlCache.get(url))
        .filter((el): el is HTMLAudioElement => el instanceof HTMLAudioElement);

      if (readyPool.length > 0) {
        const picked = readyPool[Math.floor(Math.random() * readyPool.length)]!;
        this.playAudioElement(picked, key);
        return;
      }

      // If still loading on very first click, play directly from a randomly chosen URL
      const randomUrl = cfg.randomPool[Math.floor(Math.random() * cfg.randomPool.length)]!;
      if (this.urlCache.get(randomUrl) !== 'missing') {
        const direct = new Audio(randomUrl);
        direct.volume = 0.88;
        void direct.play().catch(() => this.playSynth(key));
        return;
      }

      this.playSynth(key);
      return;
    }

    const candidates = cfg.candidates ?? [];
    for (const url of candidates) {
      const cached = this.urlCache.get(url);
      if (cached instanceof HTMLAudioElement) {
        this.playAudioElement(cached, key);
        return;
      }
      if (cached === 'loading') {
        const direct = new Audio(url);
        direct.volume = 0.88;
        void direct.play().catch(() => this.playSynth(key));
        return;
      }
    }

    this.playSynth(key);
  }

  private playAudioElement(source: HTMLAudioElement, fallbackKey: SfxKey): void {
    const clone = source.cloneNode(true) as HTMLAudioElement;
    clone.volume = 0.88;
    void clone.play().catch(() => this.playSynth(fallbackKey));
  }

  playCombo(type: CapsaComboType): void {
    switch (type) {
      case 'SINGLE':
        this.play('play');
        break;
      case 'PAIR':
        this.play('pair');
        break;
      case 'TRIPLE':
        this.play('triple');
        break;
      case 'STRAIGHT':
        this.play('straight');
        break;
      case 'FLUSH':
        this.play('flush');
        break;
      case 'FULL_HOUSE':
        this.play('full_house');
        break;
      case 'FOUR_OF_A_KIND':
        this.play('four_of_a_kind');
        break;
      case 'STRAIGHT_FLUSH':
        this.play('straight_flush');
        break;
      case 'ROYAL_FLUSH':
        this.play('royal_flush');
        break;
      case 'JOKER':
        this.play('joker');
        break;
    }
  }

  playCardSlap(): void {
    this.play('play');
  }

  playPass(): void {
    this.play('pass');
  }

  playWin(): void {
    this.play('win');
  }

  playPokerAction(action: HoldemActionType): void {
    switch (action) {
      case 'check':
        this.play('poker_check');
        break;
      case 'call':
        this.play('poker_call');
        break;
      case 'bet':
        this.play('poker_bet');
        break;
      case 'raise':
        this.play('poker_raise');
        break;
      case 'all_in':
        this.play('poker_all_in');
        break;
      case 'fold':
        this.play('poker_fold');
        break;
    }
  }

  /**
   * Plays realistic staggered card-slide swooshes synced to dealing 2 hole cards to each active seat.
   */
  playPokerDeal(seatCount: number): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const totalCards = Math.max(4, Math.min(14, seatCount * 2));
    for (let i = 0; i < totalCards; i++) {
      const delay = i * 0.068;
      this.synthCardFlipSwoosh(ctx, delay, 1650 + (i % 4) * 180, 0.12);
    }
  }

  /**
   * Plays staggered card-flip swooshes for multi-card community reveals (e.g., Flop 3 cards or All-In runout).
   */
  playPokerBoardReveal(prevCount: number, nextCount: number): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const added = nextCount - prevCount;
    if (added <= 0) return;

    if (prevCount === 0 && nextCount === 3) {
      // Classic Flop: 3 smooth staggered flips (0ms, 150ms, 300ms)
      this.synthCardFlipSwoosh(ctx, 0, 1750, 0.16);
      this.synthCardFlipSwoosh(ctx, 0.15, 1920, 0.16);
      this.synthCardFlipSwoosh(ctx, 0.3, 2100, 0.17);
      return;
    }

    if (added === 1 && nextCount === 4) {
      this.play('poker_turn_card');
      return;
    }
    if (added === 1 && nextCount === 5) {
      this.play('poker_river_card');
      return;
    }

    // All-in runout revealing multiple streets at once
    for (let i = 0; i < added; i++) {
      this.synthCardFlipSwoosh(ctx, i * 0.14, 1700 + i * 160, 0.16);
    }
  }

  /**
   * Plays pre-game countdown sound for 5, 4, 3, 2, 1.
   * Uses `/sfx/countdown.mp3` if present, otherwise a crisp pitched countdown chime
   * that rises subtly as it approaches 1.
   */
  playCountdown(seconds: number): void {
    if (!this.enabled || typeof window === 'undefined') return;
    this.ensurePreloaded();

    const cached = this.urlCache.get('/sfx/countdown.mp3');
    if (cached instanceof HTMLAudioElement) {
      this.playAudioElement(cached, 'countdown');
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    const freqMap: Record<number, number> = {
      5: 523.25, // C5
      4: 587.33, // D5
      3: 659.25, // E5
      2: 783.99, // G5
      1: 987.77, // B5 (heightened tension before start!)
    };
    const freq = freqMap[seconds] ?? 659.25;
    this.synthTone(ctx, freq, 0, 0.14, 'triangle', 0.16);
    this.synthTone(ctx, freq * 2, 0.015, 0.08, 'sine', 0.06);
  }

  /**
   * Plays a crisp per-second timer warning tick when a player's turn has <= 10 seconds remaining.
   * Escalates subtly at <= 5s and becomes an urgent double-tick in the final 3 seconds.
   */
  playTurnTimerTick(secondsLeft: number, isMyTurn: boolean): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const clamped = Math.max(1, Math.min(10, Math.round(secondsLeft)));
    const gainScale = isMyTurn ? 1.0 : 0.45;

    if (clamped <= 3) {
      // Final 3 seconds: urgent double-tick with rising pitch
      const urgentFreq = clamped === 3 ? 1046.5 : clamped === 2 ? 1174.66 : 1318.51;
      this.synthTone(ctx, urgentFreq, 0, 0.065, 'triangle', 0.16 * gainScale);
      this.synthTone(ctx, urgentFreq * 1.5, 0.006, 0.035, 'sine', 0.07 * gainScale);
      this.synthTone(ctx, urgentFreq * 1.06, 0.125, 0.06, 'triangle', 0.12 * gainScale);
      return;
    }

    if (clamped <= 5) {
      // 5..4 seconds: heightened crisp clock tick + metallic ping
      const freq = clamped === 5 ? 880 : 932.33;
      this.synthTone(ctx, freq, 0, 0.075, 'triangle', 0.135 * gainScale);
      this.synthTone(ctx, freq * 2, 0.008, 0.035, 'sine', 0.05 * gainScale);
      return;
    }

    // 10..6 seconds: clean alternating mechanical clock "tik-tok"
    const isEven = clamped % 2 === 0;
    const baseFreq = isEven ? 784 : 698.46;
    this.synthTone(ctx, baseFreq, 0, 0.055, 'triangle', 0.1 * gainScale);
    this.synthTone(ctx, baseFreq * 1.5, 0.005, 0.025, 'sine', 0.035 * gainScale);
  }

  /**
   * Plays a crisp rolling score tick during animated 0 -> target chip counting.
   * `direction === 'up'` produces bright ascending chip/coin clinks;
   * `direction === 'down'` produces soft descending deduction ticks.
   */
  playScoreTick(direction: 'up' | 'down', progress: number): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const p = Math.max(0, Math.min(1, progress));
    if (direction === 'up') {
      // Ascending bright coin/chip tally
      const baseFreq = 620 + p * 520;
      this.synthTone(ctx, baseFreq, 0, 0.042, 'triangle', 0.085);
      this.synthTone(ctx, baseFreq * 2, 0.005, 0.028, 'sine', 0.04);
      this.synthChipClink(ctx, 0, 0.92 + p * 0.32, 0.045);
    } else {
      // Descending soft chip deduction tick
      const baseFreq = 460 - p * 190;
      this.synthTone(ctx, baseFreq, 0, 0.048, 'triangle', 0.075);
      this.synthTone(ctx, baseFreq * 0.75, 0.01, 0.035, 'sine', 0.04);
    }
  }

  /**
   * Plays a clean landing accent when an animated score counter finishes rolling.
   */
  playScoreFinish(direction: 'up' | 'down'): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (direction === 'up') {
      this.synthChipClink(ctx, 0, 1.18, 0.1);
      this.synthArpeggio(ctx, [783.99, 1046.5, 1318.51], 0.045, 0.22, 'sine', 0.11);
    } else {
      this.synthTone(ctx, 261.63, 0, 0.11, 'triangle', 0.09);
      this.synthTone(ctx, 196.0, 0.06, 0.16, 'sine', 0.09);
    }
  }

  /**
   * Subtle crisp bubble pop when a player fires a quick reaction speech bubble.
   */
  playEmoteBubble(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.synthTone(ctx, 520, 0, 0.055, 'sine', 0.08);
    this.synthTone(ctx, 780, 0.032, 0.065, 'sine', 0.09);
  }

  /**
   * Light air-whoosh when a throwable prop launches across the table.
   */
  playThrowLaunch(): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.synthCardFlipSwoosh(ctx, 0, 1150, 0.13);
    this.synthTone(ctx, 320, 0.01, 0.08, 'sine', 0.05);
  }

  /**
   * Distinct comical/celebratory impact sound tailored to each throwable tabletop item.
   */
  playThrowImpact(item: ThrowableItemId): void {
    if (!this.enabled || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    switch (item) {
      case 'tomato': {
        // Juicy wet tomato splat
        this.synthSlap(ctx, 240, 58, 0.24, 0.14);
        this.synthCardFlipSwoosh(ctx, 0.015, 760, 0.2);
        this.synthTone(ctx, 185, 0.04, 0.12, 'triangle', 0.11);
        break;
      }
      case 'egg': {
        // Crisp shell crack + soft yolk splash
        this.synthWoodKnock(ctx, 0, 480, 0.22);
        this.synthCardFlipSwoosh(ctx, 0.035, 1350, 0.18);
        this.synthSlap(ctx, 210, 75, 0.14, 0.1);
        break;
      }
      case 'rose': {
        // Warm romantic harp glissando
        this.synthArpeggio(ctx, [523.25, 659.25, 783.99, 987.77, 1318.51], 0.048, 0.34, 'sine', 0.12);
        break;
      }
      case 'coffee': {
        // Crisp ceramic saucer clink + cozy steam
        this.synthChipClink(ctx, 0, 1.35, 0.18);
        this.synthTone(ctx, 1046.5, 0.02, 0.14, 'sine', 0.08);
        this.synthCardFlipSwoosh(ctx, 0.05, 2200, 0.08);
        break;
      }
      case 'confetti': {
        // Party popper crack + festive triple chime
        this.synthSlap(ctx, 310, 90, 0.22, 0.09);
        this.synthCardFlipSwoosh(ctx, 0.01, 2400, 0.16);
        this.synthArpeggio(ctx, [659.25, 880, 1046.5, 1318.51], 0.04, 0.24, 'triangle', 0.12);
        break;
      }
      case 'prank': {
        // Comical cartoon spring boing + squelch
        const start = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(160, start);
        osc.frequency.exponentialRampToValueAtTime(420, start + 0.09);
        osc.frequency.exponentialRampToValueAtTime(115, start + 0.24);
        gain.gain.setValueAtTime(0.14, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.27);
        this.synthCardFlipSwoosh(ctx, 0.02, 620, 0.17);
        break;
      }
    }
  }

  private playSynth(key: SfxKey): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    switch (key) {
      case 'deal':
        this.synthDealBurst(ctx);
        break;
      case 'play':
        this.synthSlap(ctx, 210, 70, 0.16, 0.09);
        break;
      case 'pair':
        this.synthSlap(ctx, 230, 75, 0.17, 0.09);
        this.synthTone(ctx, 440, 0.04, 0.11, 'triangle', 0.1);
        break;
      case 'triple':
        this.synthSlap(ctx, 240, 68, 0.2, 0.11);
        this.synthArpeggio(ctx, [392, 493.88, 587.33], 0.045, 0.14, 'triangle', 0.12);
        break;
      case 'straight':
        this.synthSlap(ctx, 220, 65, 0.2, 0.1);
        this.synthArpeggio(ctx, [329.63, 392, 440, 523.25, 659.25], 0.045, 0.16, 'triangle', 0.13);
        break;
      case 'flush':
        this.synthSlap(ctx, 200, 60, 0.2, 0.11);
        this.synthArpeggio(ctx, [440, 554.37, 659.25, 880], 0.055, 0.2, 'sine', 0.14);
        break;
      case 'full_house':
        this.synthSlap(ctx, 180, 52, 0.24, 0.14);
        this.synthChord(ctx, [261.63, 329.63, 392, 523.25], 0.03, 0.32, 'triangle', 0.12);
        break;
      case 'four_of_a_kind':
        this.synthSlap(ctx, 140, 38, 0.28, 0.18);
        this.synthArpeggio(ctx, [220, 329.63, 440, 659.25], 0.05, 0.28, 'sawtooth', 0.09);
        break;
      case 'straight_flush':
        this.synthSlap(ctx, 150, 42, 0.28, 0.18);
        this.synthArpeggio(
          ctx,
          [329.63, 415.3, 493.88, 659.25, 830.61, 987.77],
          0.05,
          0.32,
          'triangle',
          0.14,
        );
        break;
      case 'royal_flush':
        this.synthSlap(ctx, 120, 34, 0.3, 0.22);
        this.synthArpeggio(
          ctx,
          [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5],
          0.055,
          0.45,
          'triangle',
          0.15,
        );
        this.synthChord(ctx, [523.25, 659.25, 783.99, 1046.5], 0.28, 0.55, 'sine', 0.11);
        break;
      case 'joker':
        this.synthSlap(ctx, 130, 32, 0.3, 0.28);
        this.synthArpeggio(ctx, [311.13, 369.99, 466.16, 622.25, 932.33], 0.05, 0.35, 'sawtooth', 0.1);
        break;
      case 'pass':
        this.synthSlap(ctx, 250, 165, 0.09, 0.08);
        break;
      case 'table_reset':
        this.synthArpeggio(ctx, [392, 523.25], 0.06, 0.15, 'sine', 0.1);
        break;
      case 'show_card':
        // Ominous low drone + sharp metallic reveal hit (fallback until show-card.mp3 is dropped in)
        this.synthSlap(ctx, 110, 38, 0.25, 0.55);
        this.synthChord(ctx, [110, 116.54, 164.81, 220], 0.05, 0.9, 'sawtooth', 0.07);
        this.synthTone(ctx, 880, 0.22, 0.5, 'sine', 0.1);
        break;
      case 'countdown':
        this.synthTone(ctx, 659.25, 0, 0.14, 'triangle', 0.15);
        break;
      case 'countdown_go':
        this.synthArpeggio(ctx, [523.25, 659.25, 1046.5], 0.04, 0.24, 'triangle', 0.15);
        break;
      case 'menu_click':
        // Crisp, light glass/wooden UI tap (never harsh)
        this.synthTone(ctx, 640, 0, 0.045, 'sine', 0.09);
        this.synthTone(ctx, 960, 0.012, 0.035, 'triangle', 0.045);
        break;
      case 'card_select':
        // Ultra-subtle tactile paper lift tick
        this.synthSlap(ctx, 480, 260, 0.055, 0.032);
        break;
      case 'enter_game':
        // Distinct, rewarding game-entry launch shimmer + punchy low pop
        this.synthSlap(ctx, 180, 62, 0.16, 0.12);
        this.synthArpeggio(ctx, [440, 554.37, 659.25, 880], 0.045, 0.24, 'triangle', 0.12);
        this.synthTone(ctx, 1318.51, 0.14, 0.28, 'sine', 0.07);
        break;
      case 'win':
        this.synthArpeggio(ctx, [523.25, 659.25, 783.99, 1046.5], 0.085, 0.32, 'triangle', 0.14);
        break;
      case 'poker_deal':
        this.playPokerDeal(6);
        break;
      case 'poker_flop':
        this.synthCardFlipSwoosh(ctx, 0, 1750, 0.16);
        this.synthCardFlipSwoosh(ctx, 0.15, 1920, 0.16);
        this.synthCardFlipSwoosh(ctx, 0.3, 2100, 0.17);
        break;
      case 'poker_turn_card':
        this.synthCardFlipSwoosh(ctx, 0, 1950, 0.18);
        this.synthTone(ctx, 330, 0.05, 0.1, 'triangle', 0.06);
        break;
      case 'poker_river_card':
        this.synthCardFlipSwoosh(ctx, 0, 2150, 0.2);
        this.synthTone(ctx, 392, 0.04, 0.16, 'triangle', 0.08);
        this.synthTone(ctx, 523.25, 0.08, 0.18, 'sine', 0.06);
        break;
      case 'poker_check':
        // Authentic poker table double-knock (tok-tok on wood/felt)
        this.synthWoodKnock(ctx, 0, 175, 0.22);
        this.synthWoodKnock(ctx, 0.115, 160, 0.19);
        break;
      case 'poker_call':
        // Crisp 2-chip clay clink
        this.synthChipClink(ctx, 0, 1.0, 0.16);
        this.synthChipClink(ctx, 0.055, 1.08, 0.14);
        break;
      case 'poker_bet':
        // Confident 3-chip stack drop
        this.synthChipClink(ctx, 0, 0.96, 0.16);
        this.synthChipClink(ctx, 0.048, 1.05, 0.15);
        this.synthChipClink(ctx, 0.095, 1.14, 0.14);
        break;
      case 'poker_raise':
        // Ascending 5-chip splash + bright raise cue so players immediately hear a raise!
        this.synthChipClink(ctx, 0, 0.94, 0.15);
        this.synthChipClink(ctx, 0.04, 1.04, 0.16);
        this.synthChipClink(ctx, 0.08, 1.15, 0.16);
        this.synthChipClink(ctx, 0.12, 1.26, 0.15);
        this.synthTone(ctx, 523.25, 0.03, 0.13, 'triangle', 0.08);
        this.synthTone(ctx, 659.25, 0.095, 0.16, 'triangle', 0.09);
        break;
      case 'poker_all_in':
        // Heavy full-stack push: low felt thump + rapid 7-chip ceramic cascade + tension shimmer
        this.synthSlap(ctx, 140, 38, 0.26, 0.16);
        for (let i = 0; i < 7; i++) {
          this.synthChipClink(ctx, 0.03 + i * 0.036, 0.9 + i * 0.07, 0.15);
        }
        this.synthArpeggio(ctx, [440, 554.37, 659.25, 880], 0.045, 0.26, 'triangle', 0.09);
        break;
      case 'poker_fold':
        // Soft card muck slide across felt
        this.synthFoldSlide(ctx);
        break;
      case 'poker_your_turn':
        // Unmistakable warm two-note bell chime alerting YOU it's your turn!
        this.synthTone(ctx, 587.33, 0, 0.18, 'sine', 0.16);
        this.synthTone(ctx, 1174.66, 0.005, 0.11, 'triangle', 0.05);
        this.synthTone(ctx, 880, 0.105, 0.28, 'sine', 0.18);
        this.synthTone(ctx, 1760, 0.11, 0.14, 'triangle', 0.05);
        break;
      case 'poker_other_turn':
        // Soft, crisp low-volume table turn tick so you feel opponent turns advancing
        this.synthTone(ctx, 430, 0, 0.055, 'sine', 0.065);
        this.synthTone(ctx, 645, 0.015, 0.04, 'triangle', 0.03);
        break;
      case 'poker_pot_win':
        // Chip rake cascade + warm victory arpeggio
        for (let i = 0; i < 5; i++) {
          this.synthChipClink(ctx, i * 0.045, 0.95 + i * 0.06, 0.12);
        }
        this.synthArpeggio(ctx, [523.25, 659.25, 783.99, 1046.5], 0.075, 0.34, 'triangle', 0.14);
        break;
      case 'capsa_your_turn':
        // Clear, bright two-note crystal chime alerting YOU it's your turn to act in Capsa!
        this.synthTone(ctx, 659.25, 0, 0.16, 'sine', 0.18); // E5
        this.synthTone(ctx, 1318.51, 0.006, 0.1, 'triangle', 0.06); // E6 shimmer
        this.synthTone(ctx, 987.77, 0.1, 0.28, 'sine', 0.2); // B5
        this.synthTone(ctx, 1975.53, 0.106, 0.15, 'triangle', 0.065); // B6 sparkle
        break;
      case 'capsa_other_turn':
        // Gentle, subtle table turn tick when another player's turn starts
        this.synthTone(ctx, 440, 0, 0.055, 'sine', 0.06);
        this.synthTone(ctx, 660, 0.015, 0.038, 'triangle', 0.028);
        break;
      case 'turn_timer_tick':
        this.playTurnTimerTick(8, true);
        break;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private synthCardFlipSwoosh(
    ctx: AudioContext,
    delay: number,
    centerFreq: number,
    volume: number,
  ): void {
    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(1.8, start);
    filter.frequency.setValueAtTime(centerFreq * 0.65, start);
    filter.frequency.exponentialRampToValueAtTime(centerFreq * 1.4, start + 0.045);
    filter.frequency.exponentialRampToValueAtTime(centerFreq * 0.5, start + 0.11);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.115);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + 0.13);

    // Subtle crisp paper snap as card settles on felt
    this.synthTone(ctx, 260, delay + 0.04, 0.038, 'triangle', volume * 0.35);
  }

  private synthWoodKnock(ctx: AudioContext, delay: number, baseFreq: number, volume: number): void {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, start);
    osc.frequency.exponentialRampToValueAtTime(62, start + 0.065);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.075);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.085);

    // Subtle short felt/wood transient
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, start);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(volume * 0.35, start);
    ng.gain.exponentialRampToValueAtTime(0.001, start + 0.032);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(ctx.destination);
    src.start(start);
    src.stop(start + 0.04);
  }

  private synthChipClink(
    ctx: AudioContext,
    delay: number,
    pitchMul: number,
    volume: number,
  ): void {
    const start = ctx.currentTime + delay;
    // Ceramic clay poker chip resonant overtones
    const partials = [
      { freq: 2380 * pitchMul, dur: 0.055, vol: volume },
      { freq: 3620 * pitchMul, dur: 0.042, vol: volume * 0.65 },
      { freq: 5150 * pitchMul, dur: 0.028, vol: volume * 0.35 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, start);
      osc.frequency.exponentialRampToValueAtTime(p.freq * 0.96, start + p.dur);
      g.gain.setValueAtTime(p.vol, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + p.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + p.dur + 0.01);
    }
    // Tiny solid click impact
    this.synthTone(ctx, 420 * pitchMul, delay, 0.025, 'triangle', volume * 0.4);
  }

  private synthFoldSlide(ctx: AudioContext): void {
    const start = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(1.4, start);
    bp.frequency.setValueAtTime(1400, start);
    bp.frequency.exponentialRampToValueAtTime(340, start + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(0.14, start + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.17);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(start);
    src.stop(start + 0.18);
  }

  private synthDealBurst(ctx: AudioContext): void {
    for (let i = 0; i < 6; i++) {
      const start = ctx.currentTime + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 + i * 35, start);
      osc.frequency.exponentialRampToValueAtTime(190, start + 0.04);
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.05);
    }
  }

  private synthSlap(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    peakGain: number,
    dur: number,
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur + 0.01);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  private synthTone(
    ctx: AudioContext,
    freq: number,
    delay: number,
    dur: number,
    type: OscillatorType,
    volume: number,
  ): void {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private synthArpeggio(
    ctx: AudioContext,
    notes: number[],
    step: number,
    dur: number,
    type: OscillatorType,
    volume: number,
  ): void {
    notes.forEach((freq, idx) => {
      this.synthTone(ctx, freq, idx * step, dur, type, volume);
    });
  }

  private synthChord(
    ctx: AudioContext,
    notes: number[],
    delay: number,
    dur: number,
    type: OscillatorType,
    volume: number,
  ): void {
    notes.forEach((freq) => {
      this.synthTone(ctx, freq, delay, dur, type, volume / Math.sqrt(notes.length));
    });
  }
}

export const sound = new SoundPlayer();
