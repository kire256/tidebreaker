// Recorded soundtrack (made with Mozart AI): the in-game track is split into instrument stems,
// grouped into four layers that fade in and out with the action, like the synth soundtrack did.
// Tracks loop seamlessly between analysed loop points. The synth soundtrack plays until these are decoded.
import type { Audio, Theme } from './audio';
import menuUrl from './music/menu.mp3';
import alarmUrl from './music/alarm.mp3';
import victoryUrl from './music/victory.mp3';
import defeatUrl from './music/defeat.mp3';
import padUrl from './music/game-pad.mp3';
import bassUrl from './music/game-bass.mp3';
import drumsUrl from './music/game-drums.mp3';
import leadUrl from './music/game-lead.mp3';

type Track = { layers: Record<string, string>; loop?: [number, number] };
type T = Exclude<Theme, 'none'>;
const TRACKS: Record<T, Track> = {
  menu: { layers: { main: menuUrl }, loop: [18.739, 97.617] },
  game: { layers: { pad: padUrl, bass: bassUrl, drums: drumsUrl, lead: leadUrl }, loop: [5.155, 67.849] },
  alarm: { layers: { main: alarmUrl }, loop: [11.958, 69.451] },
  victory: { layers: { main: victoryUrl } },
  defeat: { layers: { main: defeatUrl } },
};
/** in-game layer levels per intensity (0 calm patrol, 1 contact, 2 heavy combat). The pad stem is ~8 dB louder
 *  than the others, so drums and brass are boosted above 1 to be heard when they come in. */
const GAME_MIX: Record<string, number>[] = [
  { pad: 0.85, bass: 0.5, drums: 0, lead: 0 },
  { pad: 0.8, bass: 1, drums: 1.5, lead: 0 },
  { pad: 0.9, bass: 1.15, drums: 1.8, lead: 2 },
];
/** in-game low-pass cutoff per intensity: calm patrol sounds muffled and distant, combat opens up */
const GAME_CUTOFF = [1100, 5000, 18000];
/** in-game bus level per intensity */
const GAME_LEVEL = [0.85, 0.95, 1];
const XF = 0.12;      // loop crossfade, seconds
const LEVEL = 0.62;   // recorded tracks are mastered loud; sit them under the sound effects

interface Playing {
  theme: T;
  bus: GainNode;
  filter: BiquadFilterNode;
  layers: Record<string, GainNode>;
  voices: { srcs: AudioBufferSourceNode[]; gains: GainNode[] }[];
  startT: number;     // context time at which timeline position `startPos` plays
  startPos: number;
  nextJump: number;   // context time of the next loop jump (Infinity if none)
  scheduled: boolean;
}

/** inlined builds carry the mp3s as data: URLs; decode them directly, since sandboxed hosts (like the
 *  artifact viewer) can block fetch() of data: URLs. Served builds fetch the file. */
async function bytesOf(url: string): Promise<ArrayBuffer> {
  const m = /^data:[^,]*;base64,/.exec(url);
  if (!m) return (await fetch(url)).arrayBuffer();
  const bin = atob(url.slice(m[0].length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export class RecordedMusic {
  ready = false;
  failed = false;
  intensity = 0;
  private applied = -1;
  private lastI = 0;
  private buffers: Record<string, AudioBuffer> = {};
  private cur: Playing | null = null;
  private trim: GainNode | null = null;
  constructor(private a: Audio) {}

  async load() {
    const ctx = this.a.ctx!;
    try {
      for (const [theme, tr] of Object.entries(TRACKS)) {
        for (const [layer, url] of Object.entries(tr.layers)) {
          const data = await bytesOf(url);
          this.buffers[`${theme}:${layer}`] = await ctx.decodeAudioData(data);
        }
      }
      this.ready = true;
    } catch (err) {
      console.warn('recorded music unavailable, keeping the synth soundtrack', err);
      this.failed = true;
    }
  }

  play(theme: Theme) {
    const ctx = this.a.ctx!;
    if (this.cur?.theme === theme) return;
    if (this.cur) {
      const old = this.cur;
      old.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.5);
      setTimeout(() => { for (const v of old.voices) for (const s of v.srcs) { try { s.stop(); } catch { /* done */ } } old.bus.disconnect(); }, 4000);
      this.cur = null;
    }
    if (theme === 'none') return;
    const tr = TRACKS[theme];
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.gain.setTargetAtTime(LEVEL, ctx.currentTime + 0.1, 0.6);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.Q.value = 0.8;
    filter.frequency.value = theme === 'game' ? GAME_CUTOFF[Math.min(2, this.intensity)] : 20000;
    const trim = ctx.createGain();
    trim.gain.value = theme === 'game' ? GAME_LEVEL[Math.min(2, this.intensity)] : 1;
    bus.connect(filter); filter.connect(trim); trim.connect(this.a.musicBus);
    this.trim = trim;
    const layers: Record<string, GainNode> = {};
    for (const l of Object.keys(tr.layers)) { const g = ctx.createGain(); g.gain.value = this.level(theme, l); g.connect(bus); layers[l] = g; }
    const t0 = ctx.currentTime + 0.05;
    this.cur = { theme, bus, filter, layers, voices: [], startT: t0, startPos: 0, nextJump: tr.loop ? t0 + tr.loop[1] : Infinity, scheduled: false };
    this.startVoice(0, t0, false);
    this.applied = this.intensity; this.lastI = Math.min(2, this.intensity);
  }

  private level(theme: T, layer: string) {
    return theme === 'game' ? GAME_MIX[Math.min(2, this.intensity)][layer] ?? 1 : 1;
  }

  private startVoice(offset: number, at: number, fadeIn: boolean) {
    const ctx = this.a.ctx!, p = this.cur!;
    const v = { srcs: [] as AudioBufferSourceNode[], gains: [] as GainNode[] };
    for (const l of Object.keys(p.layers)) {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers[`${p.theme}:${l}`];
      const g = ctx.createGain();
      if (fadeIn) { g.gain.setValueAtTime(0, at - XF / 2); g.gain.linearRampToValueAtTime(1, at + XF / 2); }
      src.connect(g); g.connect(p.layers[l]);
      src.start(Math.max(at - (fadeIn ? XF / 2 : 0), ctx.currentTime), Math.max(0, offset - (fadeIn ? XF / 2 : 0)));
      v.srcs.push(src); v.gains.push(g);
    }
    p.voices.push(v);
    if (p.voices.length > 3) p.voices.shift();
  }

  tick() {
    const ctx = this.a.ctx, p = this.cur;
    if (!ctx || !p) return;
    if (p.theme === 'game' && this.applied !== this.intensity) {
      this.applied = this.intensity;
      const i = Math.min(2, this.intensity);
      // rising: fast (about a beat); falling: slower, so the music settles after a fight
      const tc = i > this.lastI ? 0.35 : 1.5;
      this.lastI = i;
      for (const [l, g] of Object.entries(p.layers)) g.gain.setTargetAtTime(this.level('game', l), ctx.currentTime, tc);
      p.filter.frequency.setTargetAtTime(GAME_CUTOFF[i], ctx.currentTime, tc);
      this.trim?.gain.setTargetAtTime(GAME_LEVEL[i], ctx.currentTime, tc);
    }
    // schedule the loop jump a little ahead: fade the playing voice out and a new one in at the loop start
    const loop = TRACKS[p.theme].loop;
    if (loop && ctx.currentTime > p.nextJump - 1) {
      const at = p.nextJump;
      const old = p.voices[p.voices.length - 1];
      for (const g of old.gains) { g.gain.setValueAtTime(1, at - XF / 2); g.gain.linearRampToValueAtTime(0, at + XF / 2); }
      for (const s of old.srcs) s.stop(at + XF);
      this.startVoice(loop[0], at, true);
      p.nextJump = at + (loop[1] - loop[0]);
    }
  }
}
