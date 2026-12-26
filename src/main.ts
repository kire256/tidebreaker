import { Game } from './game';
import { DebugPanel } from './debug';
import { setupDisplay, desktop } from './display';
import { setupCyclers, refreshCyclers, cycleSelect } from './cycler';
import { license } from './license';
import { openExternal, BOOK_URL } from './links';
import { store } from './util';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { ACHIEVEMENTS } from './achievements';
import { initials, scoresTable, topScore } from './scores';
import { OPERATIONS } from './sim';
import { t, translateStatic, setLang, getLangSetting, onLangChange, available, LANGUAGES } from './i18n';
import { playVyvyxIntro } from './vyvyx/vyvyx-intro.js';
import { modelSet, setModelSet, ludoAvailable, loadLudoModels, type ModelSet } from './ludo-models';

translateStatic();
// optional Ludo model set must be decoded before the world is built
if (ludoAvailable && modelSet() === 'ludo') await loadLudoModels();
const game = new Game(document.getElementById('app')!);
(window as any).game = game;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const menu = $('menu');

function syncMenu() {
  ($('opt-ctrl') as HTMLSelectElement).value = game.settings.controls;
  ($('opt-music') as HTMLInputElement).value = String(game.settings.music);
  ($('opt-voicevol') as HTMLInputElement).value = String(game.settings.voice);
  ($('opt-sfx') as HTMLInputElement).value = String(game.settings.sfx);
  ($('opt-shake') as HTMLInputElement).checked = game.settings.shake;
  ($('opt-vibe') as HTMLInputElement).checked = game.settings.vibration;
  ($('opt-padguide') as HTMLInputElement).checked = game.settings.padGuide;
  ($('opt-tips') as HTMLInputElement).checked = game.settings.tips;
  ($('opt-quality') as HTMLSelectElement).value = game.settings.quality;
  ($('opt-soundtrack') as HTMLSelectElement).value = game.settings.soundtrack;
  ($('opt-models') as HTMLSelectElement).value = modelSet();
  for (const k of ['music', 'voicevol', 'sfx']) $(`val-${k}`).textContent = `${Math.round(Number(($(`opt-${k}`) as HTMLInputElement).value) * 100)}%`;
  renderOps();
  renderDiff();
  $('btn-ach').textContent = `${t('ACHIEVEMENTS')} ${game.ach.unlockedCount}/${ACHIEVEMENTS.length}`;
  const top = topScore();
  $('best').textContent = top ? t('High score: {name} {score}', { name: top.name, score: top.score.toLocaleString() }) : '';
  refreshCyclers();
}
// difficulty: segmented buttons on the operation screen
const DIFF_TAGS: Record<string, string> = {
  recruit: 'Four gunships, gentler enemy fire and slower production.',
  veteran: 'Three gunships. The intended challenge.',
  ace: 'Three gunships, sharper enemy fire, more fighters and faster production.',
};
const diffBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#diff-seg button'));
function renderDiff() {
  if (!license.diffAllowed(game.settings.difficulty)) game.settings.difficulty = 'veteran';
  for (const b of diffBtns) {
    const locked = !license.diffAllowed(b.dataset.diff!);
    b.classList.toggle('sel', b.dataset.diff === game.settings.difficulty);
    b.classList.toggle('locked', locked);
    b.innerHTML = t(b.dataset.diff!.toUpperCase()) + (locked ? `<small>${t(license.demo ? 'FULL GAME' : 'FULL VERSION')}</small>` : '');
  }
  $('diff-tag').textContent = t(DIFF_TAGS[game.settings.difficulty] ?? '');
}
for (const b of diffBtns) b.addEventListener('click', () => {
  if (!license.diffAllowed(b.dataset.diff!)) { $('full-msg').textContent = license.demo ? t('Ace difficulty is in the full game on {store}.', { store: license.storeName }) : t('Ace difficulty is part of the full version.'); return; }
  game.settings.difficulty = b.dataset.diff!; game.saveSettings(); renderDiff();
});

// title screen -> submenus
const playEl = $('play'), howtoEl = $('howto');
function go(from: HTMLElement, to: HTMLElement) { syncMenu(); from.classList.remove('show'); to.classList.add('show'); nav.reset(); }
// ---- menu music: start at once where the browser allows it, otherwise on the first tap, click or key ----
const soundHint = document.createElement('div');
soundHint.id = 'sound-hint';
soundHint.textContent = t('Tap or press any key for sound');
onLangChange(() => { soundHint.textContent = t('Tap or press any key for sound'); });
document.body.appendChild(soundHint);
function startMenuMusic() {
  game.audio.init(); game.audio.ctx?.resume(); game.audio.setMusicVol(game.settings.music);
  if (game.state === 'menu') game.audio.music?.play('menu');
  syncSoundHint();
}
function syncSoundHint() {
  const running = game.audio.ctx?.state === 'running';
  soundHint.classList.toggle('show', !running && game.state === 'menu');
  if (running) for (const ev of UNLOCK_EVENTS) window.removeEventListener(ev, startMenuMusic, true);
}
const UNLOCK_EVENTS = ['pointerdown', 'keydown', 'touchend', 'mousedown'];
function startMenuAudio() {
  for (const ev of UNLOCK_EVENTS) window.addEventListener(ev, startMenuMusic, true);
  startMenuMusic();
  game.audio.ctx?.addEventListener('statechange', syncSoundHint);
  setTimeout(syncSoundHint, 600);
}
// ---- Vyvyx studio intro (about 3 s, any input skips), then the title screen and its music ----
if (new URLSearchParams(location.search).has('nointro')) { document.getElementById('vyvyx-cover')?.remove(); startMenuAudio(); }
else {
  game.audio.init();
  playVyvyxIntro({ audioContext: game.audio.ctx ?? null, volume: 0.6 * game.settings.sfx, audio: game.settings.sfx > 0, cover: 'vyvyx-cover' })
    .then(startMenuAudio);
}

$('btn-play').addEventListener('click', () => {
  startMenuMusic();
  go(menu, playEl);
});
$('btn-play-back').addEventListener('click', () => go(playEl, menu));
$('btn-howto').addEventListener('click', () => go(menu, howtoEl));
$('btn-howto-back').addEventListener('click', () => go(howtoEl, menu));

const opBtns = OPERATIONS.map((op) => {
  const b = document.createElement('button');
  b.addEventListener('click', () => {
    if (!license.opAllowed(op.id)) { $('full-msg').textContent = license.demo ? t('This operation is in the full game on {store}.', { store: license.storeName }) : t('This operation is part of the full version.'); return; }
    if (!game.opUnlocked(op.id)) { $('op-tag').textContent = t('Win Operation {op} to unlock.', { op: t(OPERATIONS[op.id - 2].name) }); return; }
    game.settings.op = op.id; game.saveSettings(); renderOps();
  });
  $('ops').appendChild(b);
  return b;
});
function renderOps() {
  const won = game.opsWon;
  if (!game.opPlayable(game.settings.op)) game.settings.op = 1;
  OPERATIONS.forEach((op, i) => {
    const paid = !license.opAllowed(op.id), locked = paid || !game.opUnlocked(op.id), b = opBtns[i];
    b.className = 'op' + (op.id === game.settings.op ? ' sel' : '') + (locked ? ' locked' : '') + (op.id <= won ? ' won' : '');
    b.innerHTML = `<small>${t('OPERATION {n}', { n: op.id })}</small><b>${t(op.name).toUpperCase()}</b><small>${paid ? t(license.demo ? 'FULL GAME' : 'FULL VERSION') : locked ? t('LOCKED') : t('{n} foundries', { n: op.foundries })}</small>`;
  });
  $('op-tag').textContent = t(OPERATIONS[game.settings.op - 1].tagline);
  $('full-box').style.display = license.full ? 'none' : '';
  $('btn-buy-full').textContent = license.demo ? t('GET THE FULL GAME ON {store}', { store: license.storeName.toUpperCase() }) : `${t('UNLOCK FULL VERSION')}${license.price ? ` · ${license.price}` : ''}`;
  $('btn-restore').style.display = license.demo ? 'none' : '';
  $('full-text').innerHTML = license.demo ? t('This is the free demo. Ember Tide, Iron Crown, future operations and Ace difficulty are in the <b>full game</b> on {store}.', { store: license.storeName }) : t('Ember Tide, Iron Crown, future operations and Ace difficulty are in the <b>full version</b>. One-time purchase, no ads.');
  renderDiff();
  $('btn-restore-opt').style.display = $('access-row').style.display = license.store ? '' : 'none';
}
const fullMsg = (m: string) => { if (m) $('full-msg').textContent = m; };
$('btn-buy-full').addEventListener('click', async () => { $('full-msg').textContent = ''; fullMsg(t(await license.buy())); renderOps(); });
$('btn-restore').addEventListener('click', async () => { fullMsg(t(await license.restore())); renderOps(); });
$('btn-restore-opt').addEventListener('click', async (e) => { const b = e.target as HTMLButtonElement, prev = b.textContent; b.textContent = t(await license.restore()).toUpperCase(); setTimeout(() => { b.textContent = prev; }, 3500); renderOps(); });
// access code for store reviewers (Android app only)
const accessIn = $<HTMLInputElement>('opt-access');
async function enterAccess() {
  if (!accessIn.value.trim()) return;
  const ok = await license.enterCode(accessIn.value).catch(() => false);
  $('access-msg').textContent = ok ? t('Code accepted. The full game is unlocked.') : t('That code is not valid.');
  if (ok) { accessIn.value = ''; accessIn.blur(); }
}
$('btn-access').addEventListener('click', enterAccess);
accessIn.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') enterAccess();
  if (e.key !== 'Escape') e.stopPropagation(); // typing must not reach the game's own keys
});
license.onChange = () => renderOps();
license.init();
syncMenu();

$('opt-ctrl').addEventListener('change', (e) => { game.settings.controls = (e.target as HTMLSelectElement).value as any; game.saveSettings(); });
const onSlider = (id: string, key: 'music' | 'voice' | 'sfx', preview?: () => void) => {
  let lastPreview = 0;
  $(id).addEventListener('input', (e) => {
    game.settings[key] = Number((e.target as HTMLInputElement).value);
    game.settings.voices = true;
    game.audio.init(); game.audio.ctx?.resume();
    game.applyAudioSettings(); game.saveSettings(); syncMenu();
    const now = performance.now();
    if (preview && now - lastPreview > 350) { lastPreview = now; preview(); }
  });
};
onSlider('opt-music', 'music');
onSlider('opt-voicevol', 'voice', () => { if (game.settings.voice > 0.001) game.comms.say('control', 'Kestrel, Meridian Control. You are cleared for launch. Six foundries, one dreadnought. Make them count.', 3, 'preview', 4); });
onSlider('opt-sfx', 'sfx', () => game.audio.gun(1));
$('opt-tips').addEventListener('change', (e) => { game.settings.tips = (e.target as HTMLInputElement).checked; game.saveSettings(); });
$('btn-reset-tips').addEventListener('click', () => { game.tips.reset(); const b = $('btn-reset-tips'); b.textContent = t('TIPS RESET'); setTimeout(() => { b.textContent = t('SHOW TIPS AGAIN'); }, 1500); });
$('opt-padguide').addEventListener('change', (e) => { game.settings.padGuide = (e.target as HTMLInputElement).checked; game.saveSettings(); });
$('opt-vibe').addEventListener('change', (e) => { game.settings.vibration = (e.target as HTMLInputElement).checked; game.saveSettings(); game.rumble(0.6, 120); });
$('opt-soundtrack').addEventListener('change', (e) => { game.settings.soundtrack = (e.target as HTMLSelectElement).value as any; game.applyAudioSettings(); game.saveSettings(); });
if (!ludoAvailable) $('opt-models').closest('label')!.remove();
$('opt-models')?.addEventListener('change', (e) => {
  // swapping model sets rebuilds the world, so reload (dropping any ?models= override)
  setModelSet((e.target as HTMLSelectElement).value as ModelSet);
  const u = new URL(location.href);
  if (u.searchParams.has('models')) { u.searchParams.delete('models'); location.replace(u.toString()); }
  else location.reload();
});
$('opt-quality').addEventListener('change', (e) => { game.settings.quality = (e.target as HTMLSelectElement).value as any; if (game.settings.quality === 'auto') game.qualityLevel = 2; game.applyQuality(); game.saveSettings(); });
$('opt-shake').addEventListener('change', (e) => { game.settings.shake = (e.target as HTMLInputElement).checked; game.saveSettings(); });

// options overlay, opened from the main menu or the pause menu
const options = $('options');
let optionsFrom: HTMLElement | null = null;
function openOptions(from: HTMLElement) { optionsFrom = from; syncMenu(); from.classList.remove('show'); options.classList.add('show'); nav.reset(); }
function closeOptions() { if (game.state === 'paused') game.audio.ctx?.suspend(); options.classList.remove('show'); optionsFrom?.classList.add('show'); optionsFrom = null; nav.reset(); }
$('btn-options').addEventListener('click', () => openOptions(menu));

// achievements list
const achEl = $('achievements');
function renderAchievements() {
  const a = game.ach, n = a.unlockedCount, total = ACHIEVEMENTS.length;
  $('ach-count').textContent = `${n} / ${total}`;
  ($('ach-fill') as HTMLElement).style.width = `${(n / total) * 100}%`;
  // unlocked first (newest first), then locked in list order
  const list = [...ACHIEVEMENTS].sort((x, y) => (a.data.unlocked[y.id] ?? 0) - (a.data.unlocked[x.id] ?? 0));
  $('ach-list').innerHTML = list.map((d) => {
    const when = a.data.unlocked[d.id];
    return `<div class="ach ${when ? 'on' : ''}"><div class="ach-ico">${d.icon}</div><div><div class="ach-name">${t(d.name)}</div><div class="ach-desc">${t(d.desc)}</div>${when ? `<div class="ach-date">${t('Unlocked {date}', { date: new Date(when).toLocaleDateString() })}</div>` : ''}</div></div>`;
  }).join('');
}
function openAch() { renderAchievements(); menu.classList.remove('show'); achEl.classList.add('show'); $('ach-list').scrollTop = 0; nav.reset(); }
function closeAch() { achEl.classList.remove('show'); syncMenu(); menu.classList.add('show'); nav.reset(); }
$('btn-ach').addEventListener('click', openAch);
// high scores
const scoresEl = $('scores');
function openScores() { $('scores-list').innerHTML = scoresTable(); menu.classList.remove('show'); scoresEl.classList.add('show'); nav.reset(); }
function closeScores() { scoresEl.classList.remove('show'); syncMenu(); menu.classList.add('show'); nav.reset(); }
$('btn-scores').addEventListener('click', openScores);
$('btn-scores-back').addEventListener('click', closeScores);
// initials entry takes the keyboard while it is open
window.addEventListener('keydown', (e) => { initials.key(e); }, true);
game.onScoreSaved = () => nav.reset();
$('btn-ach-back').addEventListener('click', closeAch);
$('btn-pause-options').addEventListener('click', () => openOptions($('pause')));
// language: Auto (system) plus every language that has a table
const langSel = $('opt-lang') as HTMLSelectElement;
function fillLangs() {
  langSel.innerHTML = '';
  for (const [code, name] of [['auto', t('Auto (system language)')], ...available().map((l) => [l, LANGUAGES[l]])]) langSel.add(new Option(name, code));
  langSel.value = getLangSetting();
}
fillLangs();
langSel.addEventListener('change', () => setLang(langSel.value));
onLangChange(() => { fillLangs(); syncMenu(); if (achEl.classList.contains('show')) renderAchievements(); if (scoresEl.classList.contains('show')) $('scores-list').innerHTML = scoresTable(); });
setupDisplay(game);
setupCyclers();
// delegated, because translated blocks re-create their links
document.addEventListener('click', (e) => { if ((e.target as Element).closest?.('.book-link')) { e.preventDefault(); openExternal(BOOK_URL); } });
// Steam build: mirror achievements earned before (or offline) to Steam
if (desktop?.edition?.steam) for (const id of Object.keys(game.ach.data.unlocked)) desktop.unlockAchievement?.(id);
// the Debug panel can unlock the full game, so only test builds have it
const debugPanel = __TEST_BUILD__ ? new DebugPanel(game, () => nav.reset()) : null;
if (debugPanel) $('btn-pause-debug').addEventListener('click', () => { debugPanel.open(); nav.reset(); });
else $('btn-pause-debug').remove();
$('btn-options-back').addEventListener('click', closeOptions);

$('btn-start').addEventListener('click', () => {
  menu.classList.remove('show');
  playEl.classList.remove('show');
  game.buildMission();
  game.startIntro();
});
$('btn-resume').addEventListener('click', () => { if (game.state === 'paused') game.togglePause(); });
$('btn-quit').addEventListener('click', () => game.backToMenu());
$('btn-again').addEventListener('click', () => game.backToMenu());
game.onMenu = () => { syncMenu(); menu.classList.add('show'); };

// warm up speech voices list
if ('speechSynthesis' in window) speechSynthesis.getVoices();

// ---- gamepad (and arrow key) navigation for every overlay menu ----------------
// Up/down moves the highlight, left/right nudges sliders and dropdowns, A activates, B goes back.
const nav = (() => {
  let idx = 0, cur: HTMLElement | null = null, prev: Record<number, boolean> = {}, repeatT = 0, lastDir = '';
  const overlays = ['scores', 'achievements', 'options', 'debug', 'pause', 'debrief', 'play', 'howto', 'menu'];
  const visible = () => overlays.map((id) => $(id)).find((el) => el.classList.contains('show')) ?? null;
  const items = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('button, input, select'))
    .filter((el) => el.offsetParent !== null && getComputedStyle(el.closest('label') ?? el).display !== 'none');
  const focus = (list: HTMLElement[]) => {
    clear(); // the highlight can sit on a control's label, so clear every highlighted element
    (document.activeElement as HTMLElement | null)?.blur?.(); // and drop any mouse/keyboard focus ring so only one item looks selected
    idx = (idx + list.length) % list.length;
    cur = list[idx];
    const target = cur.closest('label') as HTMLElement ?? cur;
    target.classList.add('gp-focus');
    (target as any).scrollIntoView?.({ block: 'nearest' });
  };
  const clear = () => { document.querySelectorAll('.gp-focus').forEach((e) => e.classList.remove('gp-focus')); };
  function act(dir: string, root: HTMLElement) {
    const list = items(root);
    if (!list.length) return;
    const el = list[Math.min(idx, list.length - 1)];
    if (root.id === 'achievements' && (dir === 'up' || dir === 'down')) { $('ach-list').scrollBy({ top: dir === 'up' ? -90 : 90 }); return; }
    if (dir === 'up') { idx--; focus(list); }
    else if (dir === 'down') { idx++; focus(list); }
    else if (dir === 'left' || dir === 'right') {
      const s = dir === 'left' ? -1 : 1;
      if (el.classList.contains('cycler')) { const sel = el.previousElementSibling; if (sel instanceof HTMLSelectElement) cycleSelect(sel, s); }
      else if (el instanceof HTMLInputElement && el.type === 'range') { el.value = String(Math.min(1, Math.max(0, Number(el.value) + s * 0.05))); el.dispatchEvent(new Event('input')); }
      else if (el instanceof HTMLSelectElement) { el.selectedIndex = (el.selectedIndex + s + el.options.length) % el.options.length; el.dispatchEvent(new Event('change')); }
      else if (el.tagName === 'BUTTON') { idx += s; focus(list); }
    } else if (dir === 'a') {
      if (el instanceof HTMLInputElement && el.type === 'checkbox') { el.checked = !el.checked; el.dispatchEvent(new Event('change')); }
      else if (el instanceof HTMLInputElement && el.type === 'text') el.focus();
      else if (el instanceof HTMLButtonElement) el.click();
    } else if (dir === 'b') {
      if (root.id === 'options') closeOptions();
      else if (root.id === 'debug') debugPanel?.close();
      else if (root.id === 'achievements') closeAch();
      else if (root.id === 'scores') closeScores();
      else if (root.id === 'play') go(playEl, menu);
      else if (root.id === 'howto') go(howtoEl, menu);
      else if (root.id === 'pause' && game.state === 'paused') game.togglePause();
    }
  }
  function poll(dt: number) {
    const root = visible();
    if (!root) { if (cur) { clear(); cur = null; } return; }
    let pads: (Gamepad | null)[] = [];
    try { pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; } catch { /* blocked */ }
    const p = pads.find((x) => x);
    const keys = game.input;
    // edge-triggered buttons
    const edge = (b: number) => { const now = !!p?.buttons[b]?.pressed; const was = prev[b]; prev[b] = now; return now && !was; };
    const a = edge(0), b = edge(1), start = edge(9);
    if (a || b || start) startMenuMusic();
    // held directions repeat
    const ax = p ? (p.axes[0] ?? 0) : 0, ay = p ? (p.axes[1] ?? 0) : 0;
    let dir = '';
    if (p?.buttons[12]?.pressed || ay < -0.6) dir = 'up';
    else if (p?.buttons[13]?.pressed || ay > 0.6) dir = 'down';
    else if (p?.buttons[14]?.pressed || ax < -0.6) dir = 'left';
    else if (p?.buttons[15]?.pressed || ax > 0.6) dir = 'right';
    if (keys.hit('ArrowUp')) dir = 'up', repeatT = 0, lastDir = '';
    if (keys.hit('ArrowDown')) dir = 'down', repeatT = 0, lastDir = '';
    // arcade initials entry on the debrief: the stick / d-pad picks letters, A or Start saves
    if (root.id === 'debrief' && initials.active) {
      clear();
      if (dir) {
        repeatT -= dt;
        if (dir !== lastDir || repeatT <= 0) {
          if (dir === 'up') initials.step(1); else if (dir === 'down') initials.step(-1); else initials.move(dir === 'left' ? -1 : 1);
          repeatT = dir === lastDir ? 0.12 : 0.35; lastDir = dir;
        }
      } else { lastDir = ''; repeatT = 0; }
      if (a || start) initials.confirm();
      return;
    }
    const usingPad = !!p && (a || b || start || dir !== '');
    if ((usingPad || dir) && !cur) { idx = root.id === 'options' ? 0 : Math.max(0, items(root).findIndex((e) => root.id === 'menu' ? e.id === 'btn-play' : root.id === 'play' ? e.id === 'btn-start' : e.tagName === 'BUTTON')); focus(items(root)); lastDir = dir; repeatT = 0.35; if (a) act('a', root); else if (b) act('b', root); else if (start && root.id === 'menu') $('btn-play').click(); else if (start && root.id === 'play') $('btn-start').click(); return; }
    if (dir) {
      repeatT -= dt;
      if (dir !== lastDir || repeatT <= 0) { act(dir, root); repeatT = dir === lastDir ? 0.12 : 0.35; lastDir = dir; }
    } else { lastDir = ''; repeatT = 0; }
    if (a && cur) act('a', root);
    if (b || ((root.id === 'options' || root.id === 'debug' || root.id === 'achievements' || root.id === 'scores' || root.id === 'play' || root.id === 'howto') && keys.hit('Escape'))) act('b', root);
    if (root.id === 'options' || root.id === 'debug') keys.pressed.delete('Escape'); // don't also unpause the game this frame
    // Start launches from the main menu and leaves the debrief (in game it is the pause key)
    if (start && root.id === 'menu') $('btn-play').click();
    else if (start && root.id === 'play') $('btn-start').click();
    else if (start && root.id === 'debrief') game.backToMenu();
  }
  return { poll, reset: () => { clear(); cur = null; idx = 0; } };
})();

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    nav.poll(dt);
    game.update(dt);
  } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- Android app shell (Capacitor): hardware back button and app lifecycle -------
if (Capacitor.isNativePlatform()) {
  App.addListener('backButton', () => {
    if (options.classList.contains('show')) closeOptions();
    else if (achEl.classList.contains('show')) closeAch();
    else if (scoresEl.classList.contains('show')) closeScores();
    else if (playEl.classList.contains('show')) go(playEl, menu);
    else if (howtoEl.classList.contains('show')) go(howtoEl, menu);
    else if (game.state === 'playing') game.togglePause();
    else if (game.state === 'paused') game.togglePause();
    else if (game.state === 'intro') game.startPlaying();
    else if (document.getElementById('debrief')!.classList.contains('show')) game.backToMenu();
    else if (menu.classList.contains('show')) App.minimizeApp();
  });
  App.addListener('pause', () => { if (game.state === 'playing') game.togglePause(); });
}
