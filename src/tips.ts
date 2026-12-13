// Just-in-time tutorial: small hint cards that appear once each, the first time they become useful.
// They never pause the game, use the buttons of the device being played with, and can be turned off in Options.
import type { Game } from './game';
import type { Entity } from './entities';
import { store } from './util';
import { wrapDist } from './world';

type Device = 'kb' | 'pad' | 'touch';
type Btn = 'fly' | 'fire' | 'bomb' | 'flare' | 'turbo' | 'zoom';

const BTN: Record<Device, Record<Btn, string>> = {
  kb: { fly: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', fire: '<kbd>Space</kbd>', bomb: '<kbd>B</kbd>', flare: '<kbd>F</kbd>', turbo: '<kbd>E</kbd>', zoom: '<kbd>C</kbd>' },
  pad: { fly: '<kbd>L</kbd> stick', fire: '<kbd class="a">A</kbd> or <kbd>RT</kbd>', bomb: '<kbd class="b">B</kbd>', flare: '<kbd>LB</kbd>', turbo: '<kbd class="x">X</kbd>', zoom: '<kbd class="y">Y</kbd>' },
  touch: { fly: 'the left half', fire: 'the right half', bomb: '<kbd>BOMB</kbd>', flare: '<kbd>FLARE</kbd>', turbo: '<kbd>TURBO</kbd>', zoom: '' },
};

interface Tip { id: string; when: (g: Game) => boolean; text: (g: Game, d: Device) => string }

const near = (g: Game, kinds: string[], r: number, extra: (e: Entity) => boolean = () => true) =>
  g.entities.some((e) => e.alive && kinds.includes(e.kind) && extra(e) && wrapDist(e.x, e.z, g.player.x, g.player.z) < r);

const TIPS: Tip[] = [
  { id: 'fly', when: (g) => g.tips.airborne > 3,
    text: (_, d) => d === 'touch' ? 'Drag on the left half of the screen to fly. Drag on the right half to aim; the gun fires on its own.'
      : `Fly with ${BTN[d].fly}. Fire with ${BTN[d].fire}.` },
  { id: 'missile', when: (g) => g.projs.some((q) => q.kind === 'missile' && !q.dead && wrapDist(q.x, q.z, g.player.x, g.player.z) < 320),
    text: (_, d) => `Missile inbound! Drop flares with ${BTN[d].flare}, or shoot it down.` },
  { id: 'foundry', when: (g) => near(g, ['factory'], 420),
    text: (_, d) => `That's a foundry, your main target. Bullets won't hurt it: fly over it and drop bombs with ${BTN[d].bomb}. The ring ahead of you shows where they'll land.` },
  { id: 'nobombs', when: (g) => g.player.bombs === 0,
    text: (g) => g.carrier.alive ? 'Out of bombs. Follow the arrow to the Meridian, stop over the deck and let go of the controls to land. You rearm and repair there.'
      : 'Out of bombs. Follow the arrow to the Palm Cay pad, stop over it and let go of the controls to land and rearm.' },
  { id: 'lowhp', when: (g) => g.carrier.alive && g.player.hp < 40,
    text: () => 'Hull badly damaged. Land on the Meridian to repair before you go back in.' },
  { id: 'hostage', when: (g) => near(g, ['compound'], 360, (e) => (e as unknown as { hostages: number }).hostages > 0),
    text: () => 'Civilians are held in this compound. Destroy its guard towers, then hover low over it to pick them up.' },
  { id: 'passengers', when: (g) => g.player.passengers > 0,
    text: () => 'Civilians aboard. Land on the Meridian or a helipad to drop them off safely.' },
  { id: 'airbase', when: (g) => near(g, ['runway', 'hangar'], 420),
    text: (_, d) => `Gullrest airbase launches the enemy jets and bombers. Bomb the runway with ${BTN[d].bomb} to ground them for a while.` },
  { id: 'leviathan', when: (g) => g.sim.progress >= 20,
    text: () => 'The red ring on the minimap is the Leviathan being built. Every foundry speeds it up. Bombing the drydock sets it back.' },
  { id: 'battleship', when: (g) => near(g, ['battleship'], 99999),
    text: () => 'The Leviathan has sailed and is hunting the Meridian. Bullets barely scratch it, so hit it with bombs.' },
  { id: 'turbo', when: (g) => g.tips.airborne > 50,
    text: (_, d) => `Need to get somewhere fast? ${BTN[d].turbo} gives a turbo burst. It recharges after a few seconds.` },
  { id: 'zoom', when: (g) => g.tips.airborne > 90 && !(g.input.touchActive && !g.input.usingPad),
    text: (_, d) => `Press ${BTN[d].zoom} to switch the camera between near, normal and far.` },
];

const KEY = 'tidebreaker.tipsSeen';
const SHOW = 8, GAP = 5;

export class Tips {
  airborne = 0;
  private seen = new Set<string>(JSON.parse(store.get(KEY, '[]') || '[]') as string[]);
  private el = document.getElementById('tip')!;
  private showT = 0;
  private gapT = 2;
  private checkT = 0;
  constructor(private g: Game) {}

  reset() { this.seen.clear(); store.set(KEY, '[]'); }
  /** called at mission start */
  restart() { this.airborne = 0; this.hide(); this.gapT = 2; }

  private device(): Device { const i = this.g.input; return i.usingPad ? 'pad' : i.touchActive ? 'touch' : 'kb'; }
  private hide() { this.showT = 0; this.el.classList.remove('show'); }

  update(dt: number) {
    const g = this.g;
    const active = g.state === 'playing' && !document.body.classList.contains('cinematic');
    if (!active || !g.settings.tips) { if (this.showT > 0) this.hide(); return; }
    if (g.player.state === 'flying') this.airborne += dt;
    if (this.showT > 0) { this.showT -= dt; if (this.showT <= 0) this.hide(); return; }
    if ((this.gapT -= dt) > 0 || (this.checkT -= dt) > 0) return;
    this.checkT = 0.4;
    if (g.player.state !== 'flying' || document.getElementById('bigmsg')?.classList.contains('show')) return;
    const tip = TIPS.find((t) => !this.seen.has(t.id) && t.when(g));
    if (!tip) return;
    this.seen.add(tip.id); store.set(KEY, JSON.stringify([...this.seen]));
    this.el.innerHTML = `<b>TIP</b><span>${tip.text(g, this.device())}</span>`;
    this.el.classList.add('show');
    this.showT = SHOW; this.gapT = GAP;
  }
}
