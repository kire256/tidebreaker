// Radio voice-overs (browser speech synthesis), subtitles and the scrolling news ticker.
import type { Audio } from './audio';
import { pick } from './util';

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
    if (!this.speaking) this.next();
  }

  stopAll() {
    this.queue = [];
    if (this.speechOk) speechSynthesis.cancel();
    this.speaking = false;
    this.subtitleEl.classList.remove('show');
    this.audio.setDuck(false);
  }

  private next() {
    const line = this.queue.shift();
    if (!line) { this.speaking = false; this.audio.setDuck(false); return; }
    this.speaking = true;
    const sp = SPEAKERS[line.speaker];
    this.subtitleEl.innerHTML = `<b style="color:${sp.color}">${sp.name}:</b> ${line.text}`;
    this.subtitleEl.classList.add('show');
    if (line.speaker !== 'narrator') this.audio.radioClick();
    const fallbackDur = 1.2 + line.text.length * 0.065;
    const done = () => {
      if (!this.speaking) return;
      this.speaking = false;
      this.subtitleTimer = 1.2;
      setTimeout(() => this.next(), 250);
    };
    if (this.voices && this.speechOk) {
      this.audio.setDuck(true);
      const u = new SpeechSynthesisUtterance(line.text);
      const v = this.pickVoice(line.speaker);
      if (v) u.voice = v;
      u.pitch = sp.pitch; u.rate = sp.rate; u.volume = 1;
      let finished = false;
      const fin = () => { if (!finished) { finished = true; done(); } };
      u.onend = fin; u.onerror = fin;
      // safety in case the engine never fires onend
      setTimeout(fin, (fallbackDur + 4) * 1000);
      speechSynthesis.speak(u);
    } else {
      setTimeout(done, fallbackDur * 1000);
    }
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
