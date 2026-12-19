// Radio voice-overs (browser speech synthesis), subtitles and the scrolling news ticker.
import type { Audio } from './audio';
import { pick } from './util';
import { t } from './i18n';
import { VOICE_CLIPS } from './voice-clips';

/** must match tools/lines.mjs */
export function lineId(speaker: string, text: string) {
  let h = 0x811c9dc5;
  const s = `${speaker}|${text}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export type Speaker = 'control' | 'pilot' | 'enemy' | 'narrator' | 'admiral';

export const SPEAKERS: Record<Speaker, { name: string; color: string; pitch: number; rate: number; pref: RegExp[] }> = {
  control: { name: 'MERIDIAN CONTROL', color: '#7fd3ff', pitch: 1.0, rate: 1.08, pref: [/female|samantha|zira|susan|karen|moira|tessa|serena|victoria|google uk english female/i] },
  pilot: { name: 'KESTREL', color: '#ffd27f', pitch: 1.05, rate: 1.12, pref: [/daniel|alex|david|guy|google us english|male|fred|aaron/i] },
  enemy: { name: 'COMBINE BROADCAST', color: '#ff8a6a', pitch: 0.45, rate: 0.88, pref: [/george|rishi|daniel|male|google uk english male/i] },
  narrator: { name: 'BRIEFING', color: '#e8f0f6', pitch: 0.95, rate: 0.98, pref: [/google uk english male|daniel|arthur|oliver|male/i] },
  admiral: { name: 'ADMIRAL HALVORSEN', color: '#b4f7c4', pitch: 0.8, rate: 0.95, pref: [/arthur|daniel|google uk english male|male|alex/i] },
};

interface Line { speaker: Speaker; text: string; prio: number }

export class Comms {
  voices = true;
  queue: Line[] = [];
  speaking = false;
  private voiceList: SpeechSynthesisVoice[] = [];
  private lastSaid = new Map<string, number>();
  subtitleEl: HTMLElement;
  tickerStrip: HTMLElement;
  tickerItems: { el: HTMLElement; x: number; w: number }[] = [];
  tickerQueue: string[] = [];
  idleTimer = 6;
  speechOk: boolean;
  private subtitleTimer = 0;
  private clipCache = new Map<string, AudioBuffer>();
  private currentSrc: AudioBufferSourceNode | null = null;
  /** bumps on every new line and on stopAll, so late callbacks from an old line are ignored */
  private seq = 0;
  /** pending start of the next queued line (the short gap between transmissions) */
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  get hasClips() { return Object.keys(VOICE_CLIPS).length > 0; }
  constructor(private audio: Audio) {
    this.subtitleEl = document.getElementById('subtitle')!;
    this.tickerStrip = document.getElementById('ticker-strip')!;
    this.speechOk = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (this.speechOk) {
      const load = () => { this.voiceList = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)); };
      load();
      speechSynthesis.onvoiceschanged = load;
    }
  }

  private pickVoice(sp: Speaker): SpeechSynthesisVoice | null {
    if (!this.voiceList.length) return null;
    for (const re of SPEAKERS[sp].pref) {
      const v = this.voiceList.find((v) => re.test(v.name));
      if (v) return v;
    }
    return this.voiceList[0];
  }

  /** queue a voiced line; prio 0 = chatter (dropped when busy), 1 = normal, 2 = critical (jumps the queue) */
  say(speaker: Speaker, text: string | string[], prio = 1, cooldownKey?: string, cooldown = 12) {
    const now = performance.now() / 1000;
    if (cooldownKey) {
      const last = this.lastSaid.get(cooldownKey) ?? -999;
      if (now - last < cooldown) return;
      this.lastSaid.set(cooldownKey, now);
    }
    const t = Array.isArray(text) ? pick(text) : text;
    if (prio === 0 && (this.speaking || this.queue.length)) return;
    if (prio >= 2) { this.queue = this.queue.filter((l) => l.prio >= 2); this.queue.unshift({ speaker, text: t, prio }); }
    else { if (this.queue.length > 3) this.queue = this.queue.filter((l) => l.prio > 0).slice(-2); this.queue.push({ speaker, text: t, prio }); }
    if (!this.speaking && !this.gapTimer) this.next();
  }

  /** hard guarantee that nothing else is audible before a new line starts */
  private silenceCurrent() {
    if (this.speechOk && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
    if (this.currentSrc) { try { this.currentSrc.onended = null; this.currentSrc.stop(); } catch { /* already stopped */ } this.currentSrc = null; }
  }

  stopAll() {
    this.queue = [];
    this.seq++;
    if (this.gapTimer) { clearTimeout(this.gapTimer); this.gapTimer = null; }
    if (this.speechOk) speechSynthesis.cancel();
    if (this.currentSrc) { try { this.currentSrc.onended = null; this.currentSrc.stop(); } catch { /* already stopped */ } this.currentSrc = null; }
    this.speaking = false;
    this.subtitleEl.classList.remove('show');
    this.audio.setDuck(false);
  }

  private next() {
    if (this.gapTimer) { clearTimeout(this.gapTimer); this.gapTimer = null; }
    const line = this.queue.shift();
    if (!line) { this.speaking = false; this.audio.setDuck(false); return; }
    this.silenceCurrent();
    const seq = ++this.seq;
    this.speaking = true;
    const sp = SPEAKERS[line.speaker];
    this.subtitleEl.innerHTML = `<b style="color:${sp.color}">${t(sp.name)}:</b> ${t(line.text)}`;
    this.subtitleEl.classList.add('show');
    if (line.speaker !== 'narrator') this.audio.radioClick();
    const fallbackDur = 1.2 + line.text.length * 0.065;
    const done = () => {
      if (seq !== this.seq || !this.speaking) return; // a stale callback from a line that was cut off
      this.speaking = false;
      this.subtitleTimer = 1.2;
      this.gapTimer = setTimeout(() => { this.gapTimer = null; this.next(); }, 250);
    };
    const clip = VOICE_CLIPS[lineId(line.speaker, line.text)];
    if (this.voices && clip && this.audio.ctx) {
      this.audio.setDuck(true);
      this.playClip(lineId(line.speaker, line.text), clip, line.speaker, seq, done).catch(() => setTimeout(done, fallbackDur * 1000));
    } else if (this.voices && this.speechOk) {
      this.audio.setDuck(true);
      const u = new SpeechSynthesisUtterance(line.text);
      const v = this.pickVoice(line.speaker);
      if (v) u.voice = v;
      u.pitch = sp.pitch; u.rate = sp.rate; u.volume = Math.max(0, Math.min(1, this.audio.voiceVol));
      let finished = false;
      const fin = () => { if (!finished) { finished = true; done(); } };
      u.onend = fin; u.onerror = fin;
      // safety in case the engine never fires onend: cut the utterance so it can't talk over the next line
      setTimeout(() => {
        if (finished || seq !== this.seq) return;
        speechSynthesis.cancel(); fin();
      }, (fallbackDur + 4) * 1000);
      speechSynthesis.speak(u);
    } else {
      setTimeout(done, fallbackDur * 1000);
    }
  }

  /** play a pre-recorded ElevenLabs clip; radio chatter goes through a band-limited "radio" chain */
  private async playClip(id: string, b64: string, speaker: Speaker, seq: number, done: () => void) {
    const ctx = this.audio.ctx!;
    let buf = this.clipCache.get(id);
    if (!buf) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      buf = await ctx.decodeAudioData(bytes.buffer);
      this.clipCache.set(id, buf);
    }
    if (!this.speaking || seq !== this.seq) return; // cut off (or replaced) while decoding
    this.silenceCurrent();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const out = ctx.createGain();
    const radio = speaker !== 'narrator';
    if (radio) {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = speaker === 'enemy' ? 220 : 320;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = speaker === 'admiral' ? 5200 : 3600;
      const peak = ctx.createBiquadFilter(); peak.type = 'peaking'; peak.frequency.value = 1800; peak.gain.value = 4;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); }
      shaper.curve = curve;
      out.gain.value = 1.25;
      src.connect(hp); hp.connect(peak); peak.connect(lp); lp.connect(shaper); shaper.connect(out);
      // faint static bed under the transmission
      this.audio.burst(0.012, buf.duration + 0.2, 'bandpass', 2600, 2400, 0.5, 0, this.audio.voiceBus);
    } else {
      out.gain.value = 1.1;
      src.connect(out);
    }
    out.connect(this.audio.voiceBus);
    this.currentSrc = src;
    src.onended = () => { if (this.currentSrc === src) this.currentSrc = null; if (radio) this.audio.radioClick(); done(); };
    src.start();
  }

  // ---- ticker -------------------------------------------------------------
  ticker(text: string, kind: 'info' | 'alert' | 'good' | 'enemy' = 'info') {
    this.tickerQueue.push(`<span class="tk-${kind}">${text}</span>`);
    if (this.tickerQueue.length > 8) this.tickerQueue.shift();
  }

  update(dt: number, idleLines: () => string) {
    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0 && !this.speaking) this.subtitleEl.classList.remove('show');
    }
    const speed = 95;
    const W = this.tickerStrip.parentElement!.clientWidth;
    let rightmost = 0;
    for (const it of this.tickerItems) {
      it.x -= speed * dt;
      it.el.style.transform = `translateX(${it.x}px)`;
      rightmost = Math.max(rightmost, it.x + it.w);
    }
    this.tickerItems = this.tickerItems.filter((it) => {
      if (it.x + it.w < -20) { it.el.remove(); return false; }
      return true;
    });
    if (rightmost < W - 40) {
      let html = this.tickerQueue.shift();
      if (!html) {
        this.idleTimer -= dt;
        if (this.idleTimer <= 0) { html = `<span class="tk-idle">${idleLines()}</span>`; this.idleTimer = 7; }
      }
      if (html) {
        const el = document.createElement('div');
        el.className = 'tk-item';
        el.innerHTML = `<span class="tk-dot">◆</span>${html}`;
        this.tickerStrip.appendChild(el);
        const w = el.offsetWidth + 60;
        const x = Math.max(W, rightmost + 40);
        el.style.transform = `translateX(${x}px)`;
        this.tickerItems.push({ el, x, w });
      }
    }
  }
  clearTicker() {
    for (const it of this.tickerItems) it.el.remove();
    this.tickerItems = [];
    this.tickerQueue = [];
  }
}
