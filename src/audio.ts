// Synthesized sound effects, plus two soundtracks the player picks in Options: the recorded Mozart AI
// soundtrack (recorded-music.ts) and the original adaptive synth soundtrack below, composed in code.
// The synth soundtrack also covers the recorded one until it is decoded, or if it fails.

import { clamp } from './util';
import { RecordedMusic } from './recorded-music';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export type Theme = 'menu' | 'game' | 'alarm' | 'victory' | 'defeat' | 'none';

export class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  musicBus!: GainNode;
  sfxBus!: GainNode;
  voiceBus!: GainNode;
  voiceVol = 1;
  noise!: AudioBuffer;
  private rotorGain?: GainNode;
  private rotorFilter?: BiquadFilterNode;
  private rotorLfo?: OscillatorNode;
  musicVol = 0.55;
  sfxVol = 0.8;
  muted = false;
  music: MusicDirector | null = null;
  /** play the recorded soundtrack (true) or the synth one (false); set before init, or via music.setRecorded */
  recorded = true;
  duck = 1;

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const ctx = this.ctx!;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.musicVol; this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = this.sfxVol; this.sfxBus.connect(this.master);
    this.voiceBus = ctx.createGain(); this.voiceBus.gain.value = this.voiceVol; this.voiceBus.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.music = new MusicDirector(this, this.recorded);
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.t, 0.05);
  }
  setMusicVol(v: number) { this.musicVol = v; if (this.ctx) this.musicBus.gain.setTargetAtTime(v * this.duck, this.t, 0.1); }
  setSfxVol(v: number) { this.sfxVol = v; if (this.ctx) this.sfxBus.gain.setTargetAtTime(v, this.t, 0.05); }
  setVoiceVol(v: number) { this.voiceVol = v; if (this.ctx) this.voiceBus.gain.setTargetAtTime(v, this.t, 0.05); }
  setDuck(on: boolean) {
    this.duck = on ? 0.45 : 1;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(this.musicVol * this.duck, this.t, 0.25);
  }

  private noiseSrc() {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  /** generic enveloped noise burst */
  burst(vol: number, dur: number, type: BiquadFilterType, freq: number, freqEnd?: number, q = 0.8, when = 0, dest?: AudioNode) {
    if (!this.ctx || vol <= 0.002) return;
    const ctx = this.ctx, t = this.t + when;
    const src = this.noiseSrc();
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f); f.connect(g); g.connect(dest ?? this.sfxBus);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  tone(vol: number, dur: number, type: OscillatorType, f0: number, f1?: number, when = 0, dest?: AudioNode, attack = 0.005) {
    if (!this.ctx || vol <= 0.002) return;
    const ctx = this.ctx, t = this.t + when;
    const o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(dest ?? this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // --- effects -------------------------------------------------------------
  gun(v = 1) { this.burst(0.22 * v, 0.07, 'bandpass', 2400, 900, 1.2); this.tone(0.08 * v, 0.05, 'square', 180, 90); }
  bombDrop() { this.tone(0.12, 0.8, 'sine', 1400, 380); }
  explosion(size = 1, vol = 1) {
    if (vol < 0.02) return;
    this.burst(0.7 * vol * Math.min(1.4, size), 0.5 + size * 0.7, 'lowpass', 1800, 80, 0.7);
    this.tone(0.6 * vol * Math.min(1.3, size), 0.4 + size * 0.3, 'sine', 120, 30);
  }
  splash(vol = 1) { this.burst(0.25 * vol, 0.5, 'bandpass', 900, 300, 0.6); }
  flak(vol = 1) { this.burst(0.18 * vol, 0.18, 'lowpass', 1200, 200); }
  enemyShot(vol = 1) { this.burst(0.1 * vol, 0.12, 'highpass', 1800, 900); this.tone(0.05 * vol, 0.1, 'triangle', 420, 200); }
  missile(vol = 1) { this.burst(0.15 * vol, 0.9, 'bandpass', 600, 2500, 2); }
  flare(vol = 1) { this.burst(0.22 * vol, 0.35, 'highpass', 2600, 1400); this.tone(0.08 * vol, 0.25, 'triangle', 900, 1800); this.burst(0.12 * vol, 0.6, 'bandpass', 3000, 900, 1.5, 0.08); }
  hitPlayer() { this.burst(0.3, 0.15, 'highpass', 3000, 800); this.tone(0.1, 0.12, 'square', 120, 60); }
  /** rubber duck squeak */
  squeak() { this.tone(0.09, 0.09, 'square', 1800, 2600, 0); this.tone(0.08, 0.12, 'square', 2400, 1500, 0.1); }
  rearm() { [0, 0.08, 0.16].forEach((w, i) => this.tone(0.1, 0.1, 'square', mtof(76 + i * 4), undefined, w)); }
  pickup() { [0, 0.07, 0.14, 0.21].forEach((w, i) => this.tone(0.12, 0.12, 'triangle', mtof(72 + [0, 4, 7, 12][i]), undefined, w)); }
  warn() { this.tone(0.12, 0.12, 'square', 1320, undefined, 0); this.tone(0.12, 0.12, 'square', 1320, undefined, 0.18); }
  alarm() { for (let i = 0; i < 4; i++) { this.tone(0.14, 0.4, 'sawtooth', 520, 780, i * 0.8); this.tone(0.14, 0.38, 'sawtooth', 780, 520, i * 0.8 + 0.4); } }
  radioClick() { this.burst(0.12, 0.08, 'highpass', 2500); this.burst(0.05, 0.25, 'bandpass', 1800, 1200, 3, 0.05); }
  firework(vol = 1) { this.burst(0.3 * vol, 0.6, 'lowpass', 3000, 300); this.tone(0.1 * vol, 0.3, 'sine', 90, 40); for (let i = 0; i < 5; i++) this.burst(0.06 * vol, 0.06, 'highpass', 5000, undefined, 1, 0.2 + Math.random() * 0.5); }
  thunder(delay = 1, power = 1) {
    this.burst(0.5 * power, 3.2, 'lowpass', 420, 60, 0.9, delay);
    this.burst(0.25 * power, 1.4, 'lowpass', 1600, 200, 0.7, delay + 0.05);
    this.tone(0.25 * power, 2.5, 'sine', 55, 32, delay);
  }
  private rainGain?: GainNode;
  setRain(level: number) {
    if (!this.ctx) return;
    if (!this.rainGain) {
      if (level <= 0) return;
      const ctx = this.ctx, src = this.noiseSrc();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(this.sfxBus); src.start();
      this.rainGain = g;
    }
    this.rainGain.gain.setTargetAtTime(0.16 * level, this.t, 0.3);
  }
  turbo() { this.burst(0.3, 1.4, 'bandpass', 250, 2200, 1.8); this.tone(0.1, 0.9, 'sawtooth', 110, 330); this.tone(0.06, 0.6, 'square', 220, 660, 0.05); }
  achievement() { [0, 0.09, 0.18, 0.3].forEach((w, i) => this.tone(0.11, i === 3 ? 0.5 : 0.14, 'triangle', mtof(79 + [0, 4, 7, 12][i]), undefined, w)); this.tone(0.05, 0.6, 'sine', mtof(91), undefined, 0.3); }
  whoosh(vol = 1) { this.burst(0.2 * vol, 1.2, 'bandpass', 300, 1400, 1.5); }

  startRotor() {
    if (!this.ctx || this.rotorGain) return;
    const ctx = this.ctx;
    const src = this.noiseSrc();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 2;
    const am = ctx.createGain(); am.gain.value = 0.5;
    const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 13;
    const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.5;
    lfo.connect(lfoAmt); lfoAmt.connect(am.gain);
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(am); am.connect(g); g.connect(this.sfxBus);
    src.start(); lfo.start();
    this.rotorGain = g; this.rotorFilter = f; this.rotorLfo = lfo;
  }
  setRotor(level: number, speed: number) {
    if (!this.rotorGain) return;
    const t = this.t;
    this.rotorGain.gain.setTargetAtTime(0.32 * level, t, 0.1);
    this.rotorLfo!.frequency.setTargetAtTime(11 + speed * 4, t, 0.2);
    this.rotorFilter!.frequency.setTargetAtTime(380 + speed * 260, t, 0.2);
  }

  update(dt: number) { this.music?.tick(); }
}

// ---------------------------------------------------------------------------
// Music: a lookahead step sequencer with intensity layers.

interface Song {
  bpm: number;
  root: number;                 // midi root note
  scale: number[];              // scale intervals
  chords: number[][];           // per bar: scale degrees of chord (0-based)
  bass: (number | null)[];      // 16 steps, scale-degree offsets from chord root (null rest)
  lead: (number | null)[][];    // per bar 16 steps of scale degrees (relative to root, 7 = octave)
  arp?: number[];
  drums: { k: string; s: string; h: string };
  padType: OscillatorType;
  leadType: OscillatorType;
  /** optional arrangement: the song plays these sections in order and loops (each section's bar count = its chords) */
  sections?: Section[];
}
interface Section {
  chords: number[][];
  lead?: (number | null)[][];
  bass?: (number | null)[];
  arp?: number[];
  drums?: { k: string; s: string; h: string };
  /** layers silent in this section */
  mute?: Layer[];
  /** play the counter-melody strings and the wider pad voicing */
  lift?: boolean;
  /** shift the lead by octaves */
  leadOct?: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const HARM = [0, 2, 3, 5, 7, 8, 11];

const _ = null;
const SONGS: Record<Exclude<Theme, 'none'>, Song> = {
  menu: {
    bpm: 84, root: 50, scale: MINOR, padType: 'sawtooth', leadType: 'triangle',
    chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]],
    bass: [0, _, _, _, _, _, 0, _, _, _, 4, _, _, _, _, _],
    lead: [
      [7, _, _, _, 9, _, 8, _, 7, _, _, _, 4, _, _, _],
      [5, _, _, _, 7, _, 5, _, 4, _, _, _, 2, _, _, _],
      [3, _, _, _, 4, _, 5, _, 7, _, _, _, 9, _, 8, _],
      [7, _, _, _, _, _, 6, _, 4, _, _, _, _, _, _, _],
    ],
    arp: [0, 2, 4, 7],
    drums: { k: 'x...............', s: '................', h: '................' },
    // about a minute and a half before it repeats: intro, theme, variations, a B section in the relative major,
    // a breakdown, the theme up high and a turnaround back to the top
    sections: [
      { // intro: pads and the arpeggio settle in
        chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], mute: ['lead', 'bass', 'drums'],
      },
      { // theme
        chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]],
        lead: [
          [7, _, _, _, 9, _, 8, _, 7, _, _, _, 4, _, _, _],
          [5, _, _, _, 7, _, 5, _, 4, _, _, _, 2, _, _, _],
          [3, _, _, _, 4, _, 5, _, 7, _, _, _, 9, _, 8, _],
          [7, _, _, _, _, _, 6, _, 4, _, _, _, _, _, _, _],
        ],
      },
      { // theme answered, strings come in
        chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], lift: true,
        lead: [
          [7, _, _, _, 9, _, 10, _, 11, _, _, _, 9, _, _, _],
          [12, _, _, _, 11, _, 9, _, 7, _, _, _, 5, _, _, _],
          [8, _, _, _, 7, _, 5, _, 3, _, _, _, 5, _, 7, _],
          [6, _, _, _, _, _, 5, _, 4, _, _, _, _, _, _, _],
        ],
      },
      { // B: relative major, a slow pulse underneath
        chords: [[2, 4, 6], [5, 7, 9], [6, 8, 10], [2, 4, 6]],
        bass: [0, _, _, _, _, _, _, _, 0, _, _, _, 4, _, _, _],
        arp: [0, 4, 2, 7],
        drums: { k: 'x.......x.......', s: '................', h: '....x.......x...' },
        lead: [
          [9, _, _, _, 11, _, 12, _, 11, _, 9, _, 7, _, _, _],
          [7, _, _, _, 9, _, 7, _, 5, _, _, _, 4, _, _, _],
          [6, _, _, _, 8, _, 10, _, 11, _, _, _, 13, _, 11, _],
          [9, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _],
        ],
      },
      { // B again, lifted
        chords: [[2, 4, 6], [5, 7, 9], [6, 8, 10], [4, 6, 8]], lift: true,
        bass: [0, _, _, _, _, _, 0, _, 0, _, _, _, 4, _, 2, _],
        arp: [0, 4, 2, 7],
        drums: { k: 'x.......x...x...', s: '................', h: '..x...x...x...x.' },
        lead: [
          [11, _, _, _, 12, _, 14, _, 12, _, 11, _, 9, _, _, _],
          [9, _, _, _, 11, _, 9, _, 7, _, _, _, 5, _, _, _],
          [8, _, _, _, 10, _, 11, _, 13, _, _, _, 12, _, 10, _],
          [11, _, _, _, _, _, 10, _, 8, _, _, _, _, _, _, _],
        ],
      },
      { // breakdown: just pads, long bass notes and a few distant notes
        chords: [[3, 5, 7], [0, 2, 4], [3, 5, 7], [4, 6, 8]], mute: ['arp', 'drums'],
        bass: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _],
        lead: [
          [_, _, _, _, _, _, _, _, 5, _, _, _, _, _, _, _],
          [_, _, _, _, _, _, _, _, 4, _, _, _, 2, _, _, _],
          [_, _, _, _, _, _, _, _, 3, _, _, _, _, _, _, _],
          [4, _, _, _, 6, _, _, _, 8, _, _, _, 11, _, _, _],
        ],
      },
      { // theme up an octave, everything in
        chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], lift: true, leadOct: 1,
        drums: { k: 'x.......x.......', s: '................', h: '....x.......x...' },
        lead: [
          [0, _, _, _, 2, _, 1, _, 0, _, _, _, -3, _, _, _],
          [-2, _, _, _, 0, _, -2, _, -3, _, _, _, -5, _, _, _],
          [-4, _, _, _, -3, _, -2, _, 0, _, _, _, 2, _, 1, _],
          [0, _, _, _, _, _, -1, _, -3, _, _, _, _, _, _, _],
        ],
      },
      { // turnaround: the melody winds down into the intro
        chords: [[0, 2, 4], [3, 5, 7], [5, 7, 9], [4, 6, 8]], mute: ['drums'],
        lead: [
          [7, _, _, _, 5, _, _, _, 4, _, _, _, _, _, _, _],
          [5, _, _, _, 3, _, _, _, 2, _, _, _, _, _, _, _],
          [2, _, _, _, 4, _, _, _, 5, _, _, _, 7, _, _, _],
          [6, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _],
        ],
      },
    ],
  },
  game: {
    bpm: 116, root: 50, scale: MINOR, padType: 'sawtooth', leadType: 'square',
    chords: [[0, 2, 4], [5, 7, 9], [2, 4, 6], [6, 8, 10]],
    bass: [0, _, 0, 7, _, 0, _, 0, 0, _, 0, 7, _, 4, _, 6],
    lead: [
      [4, _, 4, 5, 7, _, 4, _, 9, _, 8, 7, 5, _, 4, _],
      [5, _, 5, 7, 9, _, 7, _, 12, _, 11, 9, 7, _, _, _],
      [4, _, 2, 4, 6, _, 4, _, 9, _, 7, _, 6, _, 4, _],
      [6, _, 7, 8, 10, _, 8, _, 11, _, 10, 8, 7, _, 6, _],
    ],
    arp: [0, 4, 7, 9],
    drums: { k: 'x.....x...x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.xx' },
  },
  alarm: {
    bpm: 132, root: 50, scale: HARM, padType: 'sawtooth', leadType: 'sawtooth',
    chords: [[0, 2, 4], [0, 2, 4], [5, 7, 9], [4, 6, 8]],
    bass: [0, 0, 7, 0, 0, 7, 0, 0, 0, 0, 7, 0, 3, 0, 4, 0],
    lead: [
      [7, _, 6, _, 7, _, 4, _, 7, _, 6, _, 7, _, 9, _],
      [8, _, 7, _, 6, _, 4, _, 2, _, 4, _, 6, _, 7, _],
      [12, _, 11, _, 9, _, 8, _, 9, _, 8, _, 7, _, 5, _],
      [11, _, _, _, 9, _, _, _, 8, _, 6, _, 4, _, _, _],
    ],
    arp: [0, 2, 4, 7],
    drums: { k: 'x...x...x...x.x.', s: '....x.......x..x', h: 'xxxxxxxxxxxxxxxx' },
  },
  victory: {
    bpm: 100, root: 53, scale: MAJOR, padType: 'sawtooth', leadType: 'square',
    chords: [[0, 2, 4], [3, 5, 7], [4, 6, 8], [0, 2, 4]],
    bass: [0, _, _, 4, 0, _, _, 4, 0, _, _, 4, 0, _, 4, _],
    lead: [
      [4, _, 4, 4, 7, _, _, _, 9, _, 7, _, 4, _, _, _],
      [5, _, 5, 7, 10, _, _, _, 9, _, 7, _, 5, _, _, _],
      [6, _, 7, 8, 11, _, 9, _, 8, _, 7, _, 6, _, 4, _],
      [7, _, _, _, 11, _, _, _, 14, _, _, _, _, _, _, _],
    ],
    arp: [0, 2, 4, 7],
    drums: { k: 'x.......x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
  },
  defeat: {
    bpm: 70, root: 45, scale: MINOR, padType: 'triangle', leadType: 'triangle',
    chords: [[0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]],
    bass: [0, _, _, _, _, _, _, _, 0, _, _, _, _, _, _, _],
    lead: [
      [7, _, _, _, 6, _, _, _, 4, _, _, _, _, _, _, _],
      [5, _, _, _, 4, _, _, _, 2, _, _, _, _, _, _, _],
      [3, _, _, _, 2, _, _, _, 0, _, _, _, _, _, _, _],
      [-1, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _],
    ],
    drums: { k: '................', s: '................', h: '................' },
  },
};

type Layer = 'pad' | 'bass' | 'arp' | 'lead' | 'counter' | 'drums';
const LAYERS: Layer[] = ['pad', 'bass', 'arp', 'lead', 'counter', 'drums'];

/** layer mix per intensity for the in-game theme (0 calm .. 2 combat); other themes use FULL */
const GAME_MIX: Record<Layer, number>[] = [
  { pad: 1, bass: 0.55, arp: 0.9, lead: 0, counter: 0.7, drums: 0 },
  { pad: 0.85, bass: 1, arp: 0.6, lead: 0, counter: 0.45, drums: 0.75 },
  { pad: 0.75, bass: 1, arp: 0.3, lead: 1, counter: 0.6, drums: 1 },
];
const FULL: Record<Layer, number> = { pad: 1, bass: 1, arp: 0.7, lead: 1, counter: 0.7, drums: 1 };
const REVERB_SEND: Record<Layer, number> = { pad: 0.55, bass: 0.04, arp: 0.4, lead: 0.32, counter: 0.5, drums: 0.12 };

class Music {
  theme: Theme = 'none';
  intensity = 0;
  private appliedIntensity = -1;
  private song: Song | null = null;
  private step = 0;
  private nextTime = 0;
  private bus: GainNode;
  private layers = {} as Record<Layer, GainNode>;
  private padDuck!: GainNode;
  private revIn: GainNode;
  private delayIn: GainNode;
  private delay: DelayNode;
  constructor(private a: Audio) {
    const ctx = a.ctx!;
    // shared effects: a long plate-like reverb and a filtered dotted-eighth echo
    this.revIn = ctx.createGain();
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 200 ? i / 200 : 1);
    }
    conv.buffer = ir;
    const revOut = ctx.createGain(); revOut.gain.value = 0.42;
    const revHp = ctx.createBiquadFilter(); revHp.type = 'highpass'; revHp.frequency.value = 180;
    this.revIn.connect(revHp); revHp.connect(conv); conv.connect(revOut); revOut.connect(a.musicBus);
    this.delayIn = ctx.createGain();
    this.delay = ctx.createDelay(2);
    const fb = ctx.createGain(); fb.gain.value = 0.33;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2400;
    const dOut = ctx.createGain(); dOut.gain.value = 0.28;
    const pan = ctx.createStereoPanner(); pan.pan.value = 0.35;
    this.delayIn.connect(this.delay); this.delay.connect(dlp); dlp.connect(fb); fb.connect(this.delay);
    dlp.connect(pan); pan.connect(dOut); dOut.connect(a.musicBus); dOut.connect(this.revIn);
    this.bus = this.makeBus(0);
  }
  private makeBus(start: number) {
    const ctx = this.a.ctx!;
    const bus = ctx.createGain();
    bus.gain.value = start;
    bus.connect(this.a.musicBus);
    for (const l of LAYERS) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(bus);
      const send = ctx.createGain(); send.gain.value = REVERB_SEND[l];
      g.connect(send); send.connect(this.revIn);
      this.layers[l] = g;
    }
    this.padDuck = ctx.createGain();
    this.padDuck.connect(this.layers.pad);
    return bus;
  }
  play(theme: Theme) {
    if (theme === this.theme) return;
    const ctx = this.a.ctx!;
    this.theme = theme;
    const old = this.bus;
    old.gain.setTargetAtTime(0, ctx.currentTime, 0.5);
    setTimeout(() => old.disconnect(), 4000);
    this.bus = this.makeBus(0);
    this.bus.gain.setTargetAtTime(1, ctx.currentTime + 0.2, 0.7);
    this.song = theme === 'none' ? null : SONGS[theme];
    if (this.song) this.delay.delayTime.setValueAtTime((60 / this.song.bpm) * 0.75, ctx.currentTime);
    this.appliedIntensity = -1;
    this.applyMix(true);
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.35;
  }
  private level(l: Layer) {
    return this.theme === 'game' ? GAME_MIX[Math.min(2, this.intensity)][l] : FULL[l];
  }
  private applyMix(instant = false) {
    if (this.appliedIntensity === this.intensity) return;
    this.appliedIntensity = this.intensity;
    const t = this.a.ctx!.currentTime;
    for (const l of LAYERS) {
      const g = this.layers[l].gain;
      if (instant) g.setValueAtTime(this.level(l), t);
      else g.setTargetAtTime(this.level(l), t, 1.4); // layers fade in and out over a couple of seconds
    }
  }
  tick() {
    const ctx = this.a.ctx;
    if (!ctx || !this.song) return;
    this.applyMix();
    const stepDur = 60 / this.song.bpm / 4;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.2) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.step++;
      this.nextTime += stepDur;
    }
  }
  private note(deg: number, octave: number) {
    const s = this.song!;
    const n = s.scale.length;
    const o = Math.floor(deg / n);
    const idx = ((deg % n) + n) % n;
    return s.root + s.scale[idx] + 12 * (o + octave);
  }
  private on(l: Layer) { return this.level(l) > 0.02; }

  private playStep(step: number, t: number, sd: number) {
    const s = this.song!;
    const barAll = Math.floor(step / 16);
    const i = step % 16;
    // where we are in the song: an arrangement of sections, or the simple A/B loop of 4 bars
    let n = s.chords.length, bar = barAll % n, sectionB = Math.floor(barAll / n) % 2 === 1 && this.theme !== 'defeat';
    let chords = s.chords, leadPat = s.lead, bassPat = s.bass, arpPat = s.arp, drums = s.drums, mute: Layer[] = [], leadOct = 0, sectionStart = bar === 0;
    if (s.sections) {
      const total = s.sections.reduce((a, x) => a + x.chords.length, 0);
      let pos = barAll % total, sec = s.sections[0];
      for (const x of s.sections) { if (pos < x.chords.length) { sec = x; break; } pos -= x.chords.length; }
      n = sec.chords.length; bar = pos; sectionB = !!sec.lift; sectionStart = pos === 0;
      chords = sec.chords; leadPat = sec.lead ?? []; bassPat = sec.bass ?? s.bass; arpPat = sec.arp ?? s.arp;
      drums = sec.drums ?? s.drums; mute = sec.mute ?? []; leadOct = sec.leadOct ?? 0;
    }
    const on = (l: Layer) => this.on(l) && !mute.includes(l);
    const chord = chords[bar];
    const inten = this.theme === 'game' ? this.intensity : this.theme === 'alarm' ? 3 : 2;
    const swing = i % 2 === 1 ? sd * 0.08 : 0;
    // pad: a slow swelling chord each bar (voiced wider in the B section)
    if (i === 0 && on('pad')) {
      const voicing = sectionB ? [chord[0], chord[1] + 7, chord[2]] : chord;
      for (const d of voicing) this.pad(mtof(this.note(d, 1)), t, sd * 16);
      this.pad(mtof(this.note(chord[0], 0)), t, sd * 16, 0.5);
    }
    // counter-melody: long tones moving through chord tones in the B section
    if (sectionB && on('counter') && (i === 0 || i === 8)) {
      const d = i === 0 ? chord[2] + 7 : chord[1] + 7;
      this.strings(mtof(this.note(d, 1)), t, sd * 8);
    }
    // bass
    const b = bassPat[i];
    if (b !== null && on('bass') && (inten >= 1 || i % 8 === 0 || this.theme !== 'game')) this.bass(mtof(this.note(chord[0] + b, -1)), t + swing, sd * 1.7);
    // arpeggio pluck
    if (arpPat && on('arp') && i % 2 === 0) {
      const d = chord[0] + arpPat[(i / 2 + (sectionB ? 1 : 0)) % arpPat.length];
      this.pluck(mtof(this.note(d, 2)), t, i % 4 === 0 ? -0.35 : 0.35);
    }
    // lead melody (answered a third higher in the B section)
    const row = leadPat[bar], l = row ? row[i] : null;
    if (l !== null && l !== undefined && on('lead') && (inten >= 2 || this.theme !== 'game')) {
      const deg = sectionB && this.theme !== 'menu' ? l + 2 : l;
      let len = 1;
      while (len < 6 && i + len < 16 && row[i + len] === null) len++;
      this.lead(mtof(this.note(deg, 1 + leadOct)), t, sd * Math.min(len, 4) * 0.95);
    }
    // drums
    if (on('drums') && (inten >= 1 || this.theme !== 'game')) {
      if (drums.k[i] === 'x') this.kick(t);
      if (drums.s[i] === 'x' && inten >= 1) this.snare(t + swing);
      if (drums.h[i] === 'x' && (inten >= 2 || i % 4 === 0)) this.hat(t + swing, i % 4 === 2 ? 0.06 : 0.035, false);
      if (inten >= 2 && i % 8 === 6) this.hat(t, 0.04, true);
      if (inten >= 2 && i % 2 === 1) this.shaker(t + swing);
      if (inten >= 3 && i % 16 === 12 && barAll % 2 === 1) { this.tom(t, 180); this.tom(t + sd, 140); this.tom(t + sd * 2, 110); }
      if (i === 0 && sectionStart && inten >= 1 && this.theme !== 'menu') this.crash(t);
    }
  }

  // ---- instruments -------------------------------------------------------------
  private env(g: GainNode, t: number, vol: number, a: number, dur: number, r: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, t + Math.max(a, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a, dur) + r);
  }
  private osc(type: OscillatorType, f: number, t: number, end: number, detune = 0) {
    const o = this.a.ctx!.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    o.start(t); o.stop(end);
    return o;
  }
  private pad(f: number, t: number, dur: number, vol = 1) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(1700, t + dur * 0.45);
    lp.frequency.linearRampToValueAtTime(800, t + dur);
    const end = t + dur + 1.6;
    [-14, 0, 14].forEach((dt, k) => {
      const o = this.osc('sawtooth', f, t, end, dt);
      const p = ctx.createStereoPanner(); p.pan.value = (k - 1) * 0.6;
      o.connect(p); p.connect(lp);
    });
    this.env(g, t, 0.032 * vol, 0.7, dur - 0.2, 1.4);
    lp.connect(g); g.connect(this.padDuck);
  }
  private strings(f: number, t: number, dur: number) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    const end = t + dur + 1.2;
    for (const dt of [-6, 6]) { const o = this.osc('sawtooth', f, t, end, dt); o.connect(lp); }
    const tri = this.osc('triangle', f * 2, t, end); const tg = ctx.createGain(); tg.gain.value = 0.4; tri.connect(tg); tg.connect(lp);
    this.env(g, t, 0.028, 0.45, dur - 0.1, 1);
    lp.connect(g); g.connect(this.layers.counter);
  }
  private bass(f: number, t: number, dur: number) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
    lp.frequency.setValueAtTime(1500, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.18);
    const end = t + dur + 0.2;
    this.osc('sawtooth', f, t, end).connect(lp);
    const sub = this.osc('sine', f / 2, t, end); const sg = ctx.createGain(); sg.gain.value = 1.4; sub.connect(sg); sg.connect(g);
    this.env(g, t, 0.13, 0.006, dur * 0.7, 0.12);
    lp.connect(g); g.connect(this.layers.bass);
  }
  private pluck(f: number, t: number, pan: number) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 4;
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 0.22);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const end = t + 0.6;
    this.osc('square', f, t, end).connect(lp);
    const tri = this.osc('triangle', f * 2, t, end); tri.connect(lp);
    this.env(g, t, 0.042, 0.003, 0.02, 0.45);
    lp.connect(g); g.connect(p); p.connect(this.layers.arp);
    const send = ctx.createGain(); send.gain.value = 0.5; g.connect(send); send.connect(this.delayIn);
  }
  private lead(f: number, t: number, dur: number) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 1.5;
    const end = t + dur + 0.5;
    const vib = this.osc('sine', 5.3, t, end);
    const vg = ctx.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(9, t + Math.min(0.35, dur));
    vib.connect(vg);
    const type = this.song!.leadType;
    for (const [tp, dt] of [[type, -5], ['sawtooth', 5]] as [OscillatorType, number][]) {
      const o = this.osc(tp, f, t, end, dt);
      vg.connect(o.detune);
      o.connect(lp);
    }
    this.env(g, t, 0.034, 0.015, dur, 0.28);
    lp.connect(g); g.connect(this.layers.lead);
    const send = ctx.createGain(); send.gain.value = 0.45; g.connect(send); send.connect(this.delayIn);
  }
  private noise(t: number, dur: number, type: BiquadFilterType, freq: number, vol: number, q = 0.7, dest: AudioNode = this.layers.drums) {
    const ctx = this.a.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.a.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
    return g;
  }
  private kick(t: number) {
    const ctx = this.a.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    o.connect(g); g.connect(this.layers.drums); o.start(t); o.stop(t + 0.42);
    this.noise(t, 0.012, 'highpass', 3000, 0.08);
    // sidechain-style pump on the pad
    const d = this.padDuck.gain;
    d.cancelScheduledValues(t); d.setValueAtTime(0.45, t); d.linearRampToValueAtTime(1, t + 0.28);
  }
  private snare(t: number) {
    const g = this.noise(t, 0.2, 'bandpass', 1900, 0.2, 0.6);
    const send = this.a.ctx!.createGain(); send.gain.value = 0.5; g.connect(send); send.connect(this.revIn);
    const ctx = this.a.ctx!;
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.07);
    og.gain.setValueAtTime(0.11, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og); og.connect(this.layers.drums); o.start(t); o.stop(t + 0.12);
  }
  private hat(t: number, vol: number, open: boolean) {
    this.noise(t, open ? 0.28 : 0.045, 'highpass', 8000, vol * (open ? 0.7 : 1), 0.8);
  }
  private shaker(t: number) { this.noise(t, 0.05, 'bandpass', 6500, 0.015, 1.5); }
  private crash(t: number) {
    const g = this.noise(t, 1.8, 'highpass', 5000, 0.05, 0.5);
    const send = this.a.ctx!.createGain(); send.gain.value = 0.6; g.connect(send); send.connect(this.revIn);
  }
  private tom(t: number, f0: number) {
    const ctx = this.a.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.55, t + 0.22);
    g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(this.layers.drums); o.start(t); o.stop(t + 0.32);
    const send = ctx.createGain(); send.gain.value = 0.3; g.connect(send); send.connect(this.revIn);
  }
}

export function distVol(d: number, range = 900) { return clamp(1 - d / range, 0, 1) ** 1.5; }

/** Routes themes to the recorded soundtrack once it is decoded (when chosen), otherwise to the synth soundtrack. */
class MusicDirector {
  theme: Theme = 'none';
  intensity = 0;
  /** past the opening calm (synth soundtrack treats calm as contact then) */
  cruise = false;
  private synth: Music;
  private rec: RecordedMusic | null = null;
  private loading = false;
  constructor(private a: Audio, private want: boolean) {
    this.synth = new Music(a);
    if (want) this.load();
  }
  private load() {
    if (this.rec || this.loading) return;
    this.loading = true;
    const rec = new RecordedMusic(this.a);
    rec.load().then(() => { this.rec = rec; this.route(); });
  }
  private get usingRec() { return this.want && !!this.rec?.ready; }
  private route() {
    if (this.usingRec) { this.synth.play('none'); this.rec!.play(this.theme); }
    else { this.rec?.play('none'); this.synth.play(this.theme); }
  }
  /** switch soundtracks live (from Options) */
  setRecorded(on: boolean) {
    if (on === this.want) return;
    this.want = on;
    if (on) this.load();
    // restart the current theme on the chosen soundtrack
    this.synth.play('none'); this.rec?.play('none');
    this.route();
  }
  play(theme: Theme) {
    if (theme === this.theme) return;
    this.theme = theme;
    this.route();
  }
  tick() {
    this.synth.intensity = this.intensity === 0 && this.cruise ? 1 : this.intensity;
    if (this.rec) this.rec.intensity = this.intensity;
    if (this.usingRec) this.rec!.tick(); else this.synth.tick();
  }
}
