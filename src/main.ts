import { Game } from './game';
import { store } from './util';

const game = new Game(document.getElementById('app')!);
(window as any).game = game;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const menu = $('menu');

function syncMenu() {
  ($('opt-diff') as HTMLSelectElement).value = game.settings.difficulty;
  ($('opt-ctrl') as HTMLSelectElement).value = game.settings.controls;
  ($('opt-voice') as HTMLInputElement).checked = game.settings.voices;
  ($('opt-music') as HTMLInputElement).value = String(game.settings.music);
  const best = Number(store.get('tidebreaker.best', '0') || 0);
  $('best').textContent = best ? `Best score: ${best.toLocaleString()}` : '';
}
syncMenu();

$('opt-diff').addEventListener('change', (e) => { game.settings.difficulty = (e.target as HTMLSelectElement).value; game.saveSettings(); });
$('opt-ctrl').addEventListener('change', (e) => { game.settings.controls = (e.target as HTMLSelectElement).value as any; game.saveSettings(); });
$('opt-voice').addEventListener('change', (e) => { game.settings.voices = (e.target as HTMLInputElement).checked; game.comms.voices = game.settings.voices; game.saveSettings(); });
$('opt-music').addEventListener('input', (e) => { game.settings.music = Number((e.target as HTMLInputElement).value); game.audio.setMusicVol(game.settings.music); game.saveSettings(); });

$('btn-start').addEventListener('click', () => {
  menu.classList.remove('show');
  game.buildMission();
  game.startIntro();
});
$('btn-resume').addEventListener('click', () => game.togglePause());
$('btn-quit').addEventListener('click', () => game.backToMenu());
$('btn-again').addEventListener('click', () => game.backToMenu());
game.onMenu = () => { syncMenu(); menu.classList.add('show'); };

// warm up speech voices list
if ('speechSynthesis' in window) speechSynthesis.getVoices();

// gamepad: A or Start launches from the menu and restarts from the debrief
setInterval(() => {
  const inp = game.input;
  if (menu.classList.contains('show') && inp.gamepadActive) {
    let pads: (Gamepad | null)[] = [];
    try { pads = Array.from(navigator.getGamepads()); } catch { /* blocked */ }
    const p = pads.find((x) => x);
    if (p && (p.buttons[0]?.pressed || p.buttons[9]?.pressed)) $('btn-start').click();
  }
}, 120);

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    if (document.getElementById('debrief')!.classList.contains('show') && game.input.hit('GamepadA', 'GamepadStart')) game.backToMenu();
    else if (game.state === 'paused' && game.input.hit('GamepadA')) game.togglePause();
    game.update(dt);
  } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
