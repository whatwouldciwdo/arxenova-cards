import type { CapsaComboType } from '@arxenova/engine';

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
  | 'win';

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
};

class SoundPlayer {
  private ctx: AudioContext | null = null;
  public enabled = true;

  /** URL -> ready HTMLAudioElement | 'missing' | 'loading' */
  private urlCache = new Map<string, HTMLAudioElement | 'missing' | 'loading'>();
  private preloaded = false;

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
    }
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
