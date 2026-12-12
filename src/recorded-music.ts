// Recorded in-game soundtrack: "Hollow Chassis" by Tungsten Soldier (Phat Phrog Studio), licensed by the project owner.
// The track was split into stems (Demucs) and grouped into three layers that fade in and out with the action,
// like the synth soundtrack does. It loops seamlessly between analysed loop points. The menu and the
// victory/defeat stingers stay on the synth soundtrack, which also plays until these stems are decoded.
import type { Audio } from './audio';
import padUrl from './music/game-pad.mp3';
import bassUrl from './music/game-bass.mp3';
import drumsUrl from './music/game-drums.mp3';

type Track = { layers: Record<string, string>; loop?: [number, number] };
type T = 'game';
const TRACKS: Record<T, Track> = {
  game: { layers: { pad: padUrl, bass: bassUrl, drums: drumsUrl }, loop: [0.279, 109.993] },
};
/** in-game layer levels per intensity (0 calm patrol, 1 contact, 2 heavy combat, 3 Leviathan alarm) */
const GAME_MIX: Record<string, number>[] = [
  { pad: 1, bass: 0.6, drums: 0 },
  { pad: 1, bass: 1, drums: 0.7 },
  { pad: 1, bass: 1, drums: 1 },
  { pad: 1, bass: 1, drums: 1 },
];
const XF = 0.12;      // loop crossfade, seconds
const LEVEL = 0.62;   // recorded tracks are mastered loud; sit them under the sound effects

interface Playing {
  theme: T;
  bus: GainNode;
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
  private buffers: Record<string, AudioBuffer> = {};
  private cur: Playing | null = null;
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

  play(theme: T | 'none') {
    const ctx = this.a.ctx!;
    if (this.cur?.theme === theme) return;
    if (this.cur) {
      const old = this.cur;
      old.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.5);
      setTimeout(() => { for (const v of old.voices) for (const s of v.srcs) { try { s.stop(); } catch { /* done */ } } old.bus.disconnect(); }, 4000);
      this.cur = null;
    }
    if (theme === 'none') return;
    const tr: Track = TRACKS.game;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.gain.setTargetAtTime(LEVEL, ctx.currentTime + 0.1, 0.6);
    bus.connect(this.a.musicBus);
    const layers: Record<string, GainNode> = {};
    for (const l of Object.keys(tr.layers)) { const g = ctx.createGain(); g.gain.value = this.level("game", l); g.connect(bus); layers[l] = g; }
    const t0 = ctx.currentTime + 0.05;
    this.cur = { theme: "game", bus, layers, voices: [], startT: t0, startPos: 0, nextJump: tr.loop ? t0 + tr.loop[1] : Infinity, scheduled: false };
    this.startVoice(0, t0, false);
    this.applied = this.intensity;
  }

  private level(theme: T, layer: string) {
    return theme === 'game' ? GAME_MIX[Math.min(3, this.intensity)][layer] ?? 1 : 1;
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
      for (const [l, g] of Object.entries(p.layers)) g.gain.setTargetAtTime(this.level('game', l), ctx.currentTime, 1.2);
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
