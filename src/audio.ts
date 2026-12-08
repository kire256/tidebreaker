// Fully synthesized audio: sound effects + an adaptive, procedurally sequenced soundtrack.
// All music below is original, composed in code.

import { clamp } from './util';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export type Theme = 'menu' | 'game' | 'alarm' | 'victory' | 'defeat' | 'none';

export class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  musicBus!: GainNode;
  sfxBus!: GainNode;
  noise!: AudioBuffer;
  private rotorGain?: GainNode;
  private rotorFilter?: BiquadFilterNode;
  private rotorLfo?: OscillatorNode;
  musicVol = 0.55;
  sfxVol = 0.8;
  muted = false;
  music: Music | null = null;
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
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.music = new Music(this);
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.t, 0.05);
  }
  setMusicVol(v: number) { this.musicVol = v; if (this.ctx) this.musicBus.gain.setTargetAtTime(v * this.duck, this.t, 0.1); }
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
  hitPlayer() { this.burst(0.3, 0.15, 'highpass', 3000, 800); this.tone(0.1, 0.12, 'square', 120, 60); }
  rearm() { [0, 0.08, 0.16].forEach((w, i) => this.tone(0.1, 0.1, 'square', mtof(76 + i * 4), undefined, w)); }
  pickup() { [0, 0.07, 0.14, 0.21].forEach((w, i) => this.tone(0.12, 0.12, 'triangle', mtof(72 + [0, 4, 7, 12][i]), undefined, w)); }
  warn() { this.tone(0.12, 0.12, 'square', 1320, undefined, 0); this.tone(0.12, 0.12, 'square', 1320, undefined, 0.18); }
  alarm() { for (let i = 0; i < 4; i++) { this.tone(0.14, 0.4, 'sawtooth', 520, 780, i * 0.8); this.tone(0.14, 0.38, 'sawtooth', 780, 520, i * 0.8 + 0.4); } }
  radioClick() { this.burst(0.12, 0.08, 'highpass', 2500); this.burst(0.05, 0.25, 'bandpass', 1800, 1200, 3, 0.05); }
  firework(vol = 1) { this.burst(0.3 * vol, 0.6, 'lowpass', 3000, 300); this.tone(0.1 * vol, 0.3, 'sine', 90, 40); for (let i = 0; i < 5; i++) this.burst(0.06 * vol, 0.06, 'highpass', 5000, undefined, 1, 0.2 + Math.random() * 0.5); }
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

class Music {
  theme: Theme = 'none';
  intensity = 0;        // 0..3
  private song: Song | null = null;
  private step = 0;
  private nextTime = 0;
  private out: GainNode;
  private fadeGain: GainNode;
  constructor(private a: Audio) {
    const ctx = a.ctx!;
    this.fadeGain = ctx.createGain();
    this.fadeGain.connect(a.musicBus);
    this.out = this.fadeGain;
  }
  play(theme: Theme) {
    if (theme === this.theme) return;
    const ctx = this.a.ctx!;
    this.theme = theme;
    // crossfade: fade old bus out, start a fresh one
    const old = this.fadeGain;
    old.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
    setTimeout(() => old.disconnect(), 3000);
    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = 0;
    this.fadeGain.gain.setTargetAtTime(1, ctx.currentTime + 0.3, 0.6);
    this.fadeGain.connect(this.a.musicBus);
    this.out = this.fadeGain;
    this.song = theme === 'none' ? null : SONGS[theme];
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.35;
  }
  tick() {
    const ctx = this.a.ctx;
    if (!ctx || !this.song) return;
    const s = this.song;
    const stepDur = 60 / s.bpm / 4;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.15) {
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
  private playStep(step: number, t: number, sd: number) {
    const s = this.song!;
    const bar = Math.floor(step / 16) % s.chords.length;
    const i = step % 16;
    const chord = s.chords[bar];
    const inten = this.theme === 'game' ? this.intensity : this.theme === 'alarm' ? 3 : 2;
    // pad on bar start
    if (i === 0) for (const d of chord) this.voice(mtof(this.note(d, 1)), t, sd * 16, s.padType, 0.035, 0.4, 900 + inten * 300, 0.6);
    // bass
    const b = s.bass[i];
    if (b !== null && (inten >= 1 || i % 8 === 0 || this.theme !== 'game')) this.voice(mtof(this.note(chord[0] + b, -1)), t, sd * 1.8, 'sawtooth', 0.11, 0.005, 500 + inten * 150, 0.05);
    // arp (calm layer)
    if (s.arp && (inten <= 1 || this.theme === 'menu') && i % 2 === 0) {
      const d = chord[0] + s.arp[(i / 2) % s.arp.length];
      this.voice(mtof(this.note(d, 2)), t, sd * 1.5, 'triangle', 0.03, 0.005, 3000, 0.05);
    }
    // lead
    const l = s.lead[bar][i];
    if (l !== null && (inten >= 2 || this.theme !== 'game')) this.voice(mtof(this.note(l, 1)), t, sd * 2.2, s.leadType, this.theme === 'menu' ? 0.035 : 0.045, 0.01, 2400, 0.1);
    // drums
    if (inten >= 1 || this.theme !== 'game') {
      if (s.drums.k[i] === 'x') this.kick(t);
      if (s.drums.s[i] === 'x' && inten >= 1) this.snare(t);
      if (s.drums.h[i] === 'x' && (inten >= 2 || i % 4 === 0)) this.hat(t, i % 4 === 2 ? 0.05 : 0.03);
    }
    if (inten >= 3 && i % 16 === 14) { this.tom(t, 140); this.tom(t + sd, 110); }
  }
  private voice(freq: number, t: number, dur: number, type: OscillatorType, vol: number, attack: number, cutoff: number, release: number) {
    const ctx = this.a.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack + 0.001);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    const oscs: OscillatorNode[] = [];
    const detunes = type === 'sawtooth' ? [-8, 8] : [0];
    for (const dt of detunes) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = freq; o.detune.value = dt;
      o.connect(f); oscs.push(o);
      o.start(t); o.stop(t + dur + release + 0.05);
    }
    f.connect(g); g.connect(this.out);
  }
  private kick(t: number) {
    const ctx = this.a.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.3);
  }
  private snare(t: number) {
    const ctx = this.a.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.a.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(f); f.connect(g); g.connect(this.out); src.start(t, Math.random()); src.stop(t + 0.2);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    og.gain.setValueAtTime(0.08, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og); og.connect(this.out); o.start(t); o.stop(t + 0.12);
  }
  private hat(t: number, vol: number) {
    const ctx = this.a.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.a.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f); f.connect(g); g.connect(this.out); src.start(t, Math.random()); src.stop(t + 0.06);
  }
  private tom(t: number, f0: number) {
    const ctx = this.a.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.5, t + 0.2);
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + 0.3);
  }
}

export function distVol(d: number, range = 900) { return clamp(1 - d / range, 0, 1) ** 1.5; }
