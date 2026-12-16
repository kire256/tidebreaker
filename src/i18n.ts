// Localization. English text in the code is the key ("gettext" style): t('Out of bombs') looks the English up in the
// current language's table and falls back to English when there is no entry. Placeholders use {name}:
//   t('Convoy departs {from} bound for {to}', { from, to })
// Tables live in src/locales/<lang>.json as { "<English>": "<translation>" }. `node tools/i18n.mjs` lists every
// string the game shows (locales/strings.json) and reports what each language is missing.
// Static text in index.html is translated by walking its text nodes once at startup (translateStatic).
// Voice-over audio stays English; subtitles are translated.
import { store } from './util';

const TABLES = import.meta.glob(['./locales/*.json', '!./locales/strings.json'], { eager: true, import: 'default' }) as Record<string, Record<string, string>>;
const DICTS: Record<string, Record<string, string>> = {};
for (const [path, table] of Object.entries(TABLES)) DICTS[path.replace(/^.*\/(.+)\.json$/, '$1')] = table;

/** languages offered in Options: code -> name in that language */
export const LANGUAGES: Record<string, string> = {
  en: 'English', es: 'Español', 'pt-BR': 'Português (Brasil)', de: 'Deutsch', fr: 'Français', ru: 'Русский',
  ja: '日本語', 'zh-CN': '简体中文', ko: '한국어',
};
/** only languages with a table (plus English) are offered */
export const available = () => Object.keys(LANGUAGES).filter((l) => l === 'en' || DICTS[l]);

const KEY = 'tidebreaker.lang';
function detect(): string {
  const saved = store.get(KEY, '');
  if (saved === 'auto' || !saved) {
    for (const n of navigator.languages ?? [navigator.language]) {
      const exact = available().find((l) => l.toLowerCase() === n.toLowerCase());
      if (exact) return exact;
      const base = available().find((l) => l.split('-')[0] === n.split('-')[0].toLowerCase());
      if (base) return base;
    }
    return 'en';
  }
  return available().includes(saved) ? saved : 'en';
}
let lang = detect();
const listeners: (() => void)[] = [];

export const getLang = () => lang;
/** the saved choice: 'auto' (follow the system) or a language code */
export const getLangSetting = () => store.get(KEY, '') || 'auto';
export function setLang(choice: string) {
  store.set(KEY, choice);
  lang = detect();
  document.documentElement.lang = lang;
  applyStatic();
  for (const f of listeners) f();
}
export function onLangChange(f: () => void) { listeners.push(f); }

// Keys with placeholders double as patterns for text built elsewhere (an entity label like "Kiln Isle Foundry" or
// "Tank Mk II" matches "{island} Foundry" / "{unit} Mk II"); the captured parts are translated too.
const PATTERNS: Record<string, { re: RegExp; names: string[]; out: string }[]> = {};
function patterns(l: string) {
  if (PATTERNS[l]) return PATTERNS[l];
  const list: { re: RegExp; names: string[]; out: string }[] = [];
  for (const [k, out] of Object.entries(DICTS[l] ?? {})) {
    const names = [...k.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (!names.length || !/[A-Za-z]{2}/.test(k.replace(/\{\w+\}/g, ''))) continue;
    const re = new RegExp('^' + k.split(/\{\w+\}/).map((p) => p.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('(.+?)') + '$');
    list.push({ re, names, out });
  }
  return (PATTERNS[l] = list);
}
function lookup(src: string): string | undefined {
  const d = DICTS[lang];
  if (!d || !src) return undefined;
  if (d[src]) return d[src];
  for (const p of patterns(lang)) {
    const m = p.re.exec(src);
    if (m) return p.out.replace(/\{(\w+)\}/g, (x, k) => { const i = p.names.indexOf(k); return i >= 0 ? t(m[i + 1]) : x; });
  }
  return undefined;
}

export function t(src: string, vars?: Record<string, string | number>): string {
  let s = (lang !== 'en' && lookup(src)) || src;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

// ---- static page text ---------------------------------------------------------------------------------------
const statics: { node: Text; src: string; lead: string; trail: string }[] = [];
const attrs: { el: Element; name: string; src: string }[] = [];
const htmls: { el: Element; src: string }[] = [];
/** remember every text node and translatable attribute in the page as it was written (English), then translate */
export function translateStatic(root: HTMLElement = document.body) {
  // elements marked data-i18n are translated whole, markup included, so a sentence with <b> in it stays one string
  for (const el of root.querySelectorAll('[data-i18n]')) htmls.push({ el, src: el.innerHTML.trim().replace(/\s+/g, ' ') });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style, [data-no-i18n], [data-i18n]') || !/[A-Za-z]/.test(n.nodeValue ?? '') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    const v = n.nodeValue ?? '';
    const src = v.trim().replace(/\s+/g, ' ');
    statics.push({ node: n, src, lead: v.match(/^\s*/)![0], trail: v.match(/\s*$/)![0] });
  }
  for (const el of root.querySelectorAll('[title], [alt], [placeholder], [aria-label]'))
    for (const name of ['title', 'alt', 'placeholder', 'aria-label']) { const v = el.getAttribute(name); if (v && /[A-Za-z]/.test(v)) attrs.push({ el, name, src: v }); }
  document.documentElement.lang = lang;
  applyStatic();
}
function applyStatic() {
  for (const s of statics) if (s.node.isConnected) s.node.nodeValue = s.lead + t(s.src) + s.trail;
  for (const a of attrs) if (a.el.isConnected) a.el.setAttribute(a.name, t(a.src));
  for (const h of htmls) if (h.el.isConnected) h.el.innerHTML = t(h.src);
}
