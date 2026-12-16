// Local high-score table: the top 10 final scores, saved on this device (works offline and in every build),
// with arcade-style three-letter initials.
import { store } from './util';
import { t } from './i18n';

export interface ScoreEntry { name: string; score: number; op: string; diff: string; victory: boolean; date: number }

const KEY = 'tidebreaker.scores', LAST = 'tidebreaker.initials';
export const MAX_SCORES = 10;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ';

export function loadScores(): ScoreEntry[] {
  try {
    const v = JSON.parse(store.get(KEY, '[]') || '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.score === 'number').slice(0, MAX_SCORES) : [];
  } catch { return []; }
}
/** where a score would land (0-based), or -1 if it doesn't make the table */
export function placeFor(score: number) {
  if (score <= 0) return -1;
  const list = loadScores();
  const i = list.findIndex((e) => score > e.score);
  return i >= 0 ? i : list.length < MAX_SCORES ? list.length : -1;
}
export function addScore(e: ScoreEntry) {
  const list = loadScores();
  list.push(e);
  list.sort((a, b) => b.score - a.score || a.date - b.date);
  const kept = list.slice(0, MAX_SCORES);
  store.set(KEY, JSON.stringify(kept));
  store.set(LAST, e.name);
  return kept.indexOf(e);
}
export const topScore = () => loadScores()[0] ?? null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** the table as HTML; `mark` highlights one row */
export function scoresTable(mark = -1) {
  const list = loadScores();
  if (!list.length) return `<p class="hs-empty">${t('No scores yet. Fly a mission!')}</p>`;
  return `<table class="hs-table"><tr><th>#</th><th>${t('NAME')}</th><th>${t('SCORE')}</th><th>${t('OPERATION')}</th><th>${t('DIFFICULTY')}</th><th></th></tr>${list.map((e, i) =>
    `<tr class="${i === mark ? 'mark' : ''}"><td>${i + 1}</td><td class="hs-name">${esc(e.name.padEnd(3, ' ')).replace(/ /g, '&nbsp;')}</td><td>${e.score.toLocaleString()}</td><td>${esc(t(e.op))}</td><td>${esc(t(e.diff))}</td><td>${e.victory ? '★' : ''}</td></tr>`).join('')}</table>`;
}

/**
 * Arcade initials entry. Up/down (stick, d-pad, arrow keys or the ▲▼ buttons) change the letter, left/right move,
 * typing a letter fills the slot, A / Enter / OK saves.
 */
export class InitialsEntry {
  active = false;
  private chars: number[] = [0, 0, 0];
  private pos = 0;
  private el: HTMLElement | null = null;
  private done: ((name: string) => void) | null = null;

  open(host: HTMLElement, place: number, onDone: (name: string) => void) {
    const last = (store.get(LAST, 'AAA') || 'AAA').toUpperCase().padEnd(3, 'A').slice(0, 3);
    this.chars = [...last].map((c) => Math.max(0, LETTERS.indexOf(c)));
    this.pos = 0; this.done = onDone; this.active = true;
    host.innerHTML = `<div class="hs-entry">
      <div class="hs-head">${t('NEW HIGH SCORE')} · #${place + 1}</div>
      <div class="hs-sub">${t('ENTER YOUR INITIALS')}</div>
      <div class="hs-slots">${[0, 1, 2].map((i) => `<div class="hs-slot" data-i="${i}"><button class="hs-up" data-i="${i}" tabindex="-1">▲</button><b></b><button class="hs-down" data-i="${i}" tabindex="-1">▼</button></div>`).join('')}
      <button class="hs-ok" tabindex="-1">OK</button></div></div>`;
    this.el = host;
    host.querySelectorAll<HTMLElement>('.hs-up, .hs-down').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); this.pos = Number(b.dataset.i); this.step(b.classList.contains('hs-up') ? 1 : -1);
    }));
    host.querySelectorAll<HTMLElement>('.hs-slot b').forEach((b, i) => b.addEventListener('click', () => { this.pos = i; this.render(); }));
    host.querySelector('.hs-ok')!.addEventListener('click', (e) => { e.stopPropagation(); this.confirm(); });
    this.render();
  }
  private render() {
    if (!this.el) return;
    this.el.querySelectorAll<HTMLElement>('.hs-slot').forEach((s, i) => {
      s.classList.toggle('on', i === this.pos);
      s.querySelector('b')!.textContent = LETTERS[this.chars[i]] === ' ' ? '_' : LETTERS[this.chars[i]];
    });
  }
  step(d: number) { this.chars[this.pos] = (this.chars[this.pos] + d + LETTERS.length) % LETTERS.length; this.render(); }
  move(d: number) { this.pos = Math.max(0, Math.min(2, this.pos + d)); this.render(); }
  type(ch: string) {
    const i = LETTERS.indexOf(ch.toUpperCase());
    if (i < 0) return;
    this.chars[this.pos] = i;
    if (this.pos < 2) this.pos++;
    this.render();
  }
  /** keyboard input while active; returns true if the key was used */
  key(e: KeyboardEvent) {
    if (!this.active) return false;
    if (e.key === 'ArrowUp') this.step(1);
    else if (e.key === 'ArrowDown') this.step(-1);
    else if (e.key === 'ArrowLeft' || e.key === 'Backspace') this.move(-1);
    else if (e.key === 'ArrowRight') this.move(1);
    else if (e.key === 'Enter') this.confirm();
    else if (e.key.length === 1 && /[a-z0-9]/i.test(e.key)) this.type(e.key);
    else return false;
    e.preventDefault(); e.stopImmediatePropagation();
    return true;
  }
  confirm() {
    if (!this.active) return;
    this.active = false;
    const name = this.chars.map((c) => LETTERS[c]).join('').trimEnd() || 'ACE';
    this.done?.(name);
  }
}
export const initials = new InitialsEntry();
