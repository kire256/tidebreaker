// Debug panel (opened from the pause menu): test toggles and shortcuts.
// Using any of them marks the mission as "debug", which switches off achievements and the best score for it.
import type { Game } from './game';
import { Jet, Factory } from './entities';
import { Compound } from './rescue';
import { FORWARD_PAD } from './player';
import { wrapDist } from './world';
import { license } from './license';

export interface Cheats { god: boolean; ammo: boolean; freeze: boolean }

type Item = { label: string; toggle?: keyof Cheats; run?: () => string | void; resume?: boolean; free?: boolean };

export class DebugPanel {
  el: HTMLElement;
  status: HTMLElement;
  constructor(private g: Game, private onBack: () => void) {
    this.el = document.getElementById('debug')!;
    this.status = this.el.querySelector('#debug-status')!;
    const groups: [string, Item[]][] = [
      ['Gunship', [
        { label: 'Invulnerable', toggle: 'god' },
        { label: 'Infinite bombs and flares', toggle: 'ammo' },
        { label: 'Refill hull, bombs and flares', run: () => { const p = g.player; p.hp = p.maxHp; p.bombs = p.maxBombs; p.flares = p.maxFlares; p.turboCd = 0; return 'Refilled'; } },
        { label: 'Extra gunship', run: () => { g.lives++; return `Gunships: ${g.lives}`; } },
      ]],
      ['Foundries', [
        { label: 'Destroy nearest foundry', run: () => {
          const f = this.nearest(this.foundries());
          if (!f) return 'No foundries left';
          if (this.foundries().length === 1) return 'Last foundry: use "Destroy all (win)"';
          f.damage(1e6, 'bomb', true); return `Destroyed ${f.island.name}`;
        } },
        { label: 'Destroy all but one', run: () => { const fs = this.foundries(); fs.slice(1).forEach((f) => f.damage(1e6, 'bomb', true)); return fs.length > 1 ? `${fs[0].island.name} is the last one` : 'Only one left'; } },
        { label: 'Destroy all (win)', resume: true, run: () => { this.foundries().forEach((f) => f.damage(1e6, 'bomb', true)); } },
        { label: 'Expand all to level 4', run: () => { for (const f of this.foundries()) while (f.level < 4) g.sim.levelUp(f); return 'Foundries at level 4'; } },
        { label: 'Upgrade vehicles to Mk III', run: () => { for (const f of this.foundries()) { f.research = Math.max(f.research, 260); if (f.mark < 3) g.sim.markUp(f, 3); } return 'Mk III everywhere'; } },
      ]],
      ['Leviathan', [
        { label: 'Finish building it now', run: () => { if (!g.sim.building) return 'Already at sea'; g.sim.progress = 100; g.sim.launch(); return 'Leviathan launched'; } },
        { label: 'Sink the Leviathan', run: () => { const b = g.sim.battleship; if (!b || !b.alive) return 'No Leviathan at sea'; b.damage(1e7, 'bomb', true); return 'Leviathan sunk'; } },
      ]],
      ['Enemies', [
        { label: 'Pause enemy buildup', toggle: 'freeze' },
        { label: 'Launch a jet', run: () => {
          const h = g.hangar; if (!h || !h.alive) return 'Hangar is destroyed';
          g.add(new Jet(g, h.door.x, h.door.y, Math.PI / 2, h.makeLaunch(16, 128, 170))); return 'Jet taxiing out';
        } },
        { label: 'Launch bombers', run: () => { if (!g.carrier.alive) return 'Bombers only fly while the Meridian is afloat'; g.sim.bomberT = 0; g.sim.bomberWarned = true; return 'Bombers on the way'; } },
        { label: 'Destroy all aircraft', run: () => { let n = 0; for (const e of g.entities) if (e.alive && e.team === 'enemy' && e.air) { e.damage(1e6, 'blast', false); n++; } return `${n} shot down`; } },
      ]],
      ['Carrier and side quest', [
        { label: 'Sink the Meridian', run: () => { if (!g.carrier.alive) return 'Already sunk'; g.carrier.damage(1e7, 'blast', false); return 'Meridian sunk'; } },
        { label: 'Knock out all guard towers', run: () => { for (const c of g.rescue.compounds) for (const t of c.guards) if (t.alive) t.damage(1e6, 'bomb', true); return 'Compounds unguarded'; } },
      ]],
      ['Weather', [
        { label: 'Start a storm', run: () => { const w = g.weather; w.raining = true; w.target = 1; w.timer = 120; w.onChange?.(true, true); return 'Storm rolling in'; } },
        { label: 'Clear skies', run: () => { const w = g.weather; w.raining = false; w.target = 0; w.timer = 200; w.onChange?.(false, false); return 'Clearing'; } },
      ]],
      ['Full version (Android purchase)', [
        { label: 'Cycle: auto / free / full', free: true, run: () => { const order = ['auto', 'free', 'full'] as const; const m = order[(order.indexOf(license.debug) + 1) % 3]; license.setDebug(m); return `Full version: ${m === 'auto' ? 'auto (real purchase state)' : m === 'free' ? 'forced FREE (preview the locks)' : 'forced FULL'}`; } },
      ]],
      ['Teleport', [
        { label: 'Forward pad', run: () => this.tp(FORWARD_PAD.x + 30, FORWARD_PAD.z) },
        { label: 'Nearest foundry', run: () => { const f = this.nearest(this.foundries()); return f ? this.tp(f.x + 90, f.z + 90) : 'No foundries left'; } },
        { label: 'Nearest compound', run: () => { const c = this.nearest(g.rescue.compounds.filter((c: Compound) => c.hostages > 0)); return c ? this.tp(c.x + 70, c.z + 70) : 'No compounds left'; } },
        { label: 'Leviathan or drydock', run: () => { const b = g.sim.battleship?.alive ? g.sim.battleship : g.shipyard; return this.tp(b.x + 120, b.z + 120); } },
        { label: 'Gullrest airbase', run: () => g.hangar ? this.tp(g.hangar.x + 100, g.hangar.z + 60) : 'No airbase' },
      ]],
    ];
    const body = this.el.querySelector('#debug-body')!;
    body.innerHTML = '';
    for (const [title, items] of groups) {
      const sec = document.createElement('div'); sec.className = 'dbg-group';
      sec.innerHTML = `<h3>${title}</h3>`;
      const row = document.createElement('div'); row.className = 'dbg-row';
      for (const it of items) {
        const b = document.createElement('button');
        b.className = 'ghost dbg-btn' + (it.toggle ? ' dbg-toggle' : '');
        b.textContent = it.label;
        if (it.toggle) b.dataset.toggle = it.toggle;
        b.addEventListener('click', () => this.use(it, b));
        row.appendChild(b);
      }
      sec.appendChild(row); body.appendChild(sec);
    }
    this.el.querySelector('#btn-debug-back')!.addEventListener('click', () => this.close());
  }
  private foundries(): Factory[] { return this.g.factories.filter((f) => f.alive); }
  private nearest<T extends { x: number; z: number }>(list: T[]): T | null {
    const p = this.g.player;
    let best: T | null = null, bd = Infinity;
    for (const e of list) { const d = wrapDist(p.x, p.z, e.x, e.z); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  private tp(x: number, z: number) {
    const g = this.g, p = g.player;
    if (p.state === 'dead' || p.state === 'crashing') return 'Wait for the next gunship';
    const dx = x - p.x, dz = z - p.z;
    p.state = 'flying'; p.x = x; p.z = z; p.vx = p.vz = 0; p.passengers = p.passengers; // keep passengers aboard
    g.camTarget.x += dx; g.camTarget.z += dz; g.camPos.x += dx; g.camPos.z += dz;
    return 'Teleported';
  }
  private use(it: Item, b: HTMLButtonElement) {
    const g = this.g;
    if (g.state !== 'paused') return;
    if (!it.free) g.markDebug();
    let msg: string | void = '';
    if (it.toggle) {
      g.cheats[it.toggle] = !g.cheats[it.toggle];
      msg = `${it.label}: ${g.cheats[it.toggle] ? 'ON' : 'OFF'}`;
    } else if (it.resume) {
      this.close(); g.togglePause();
      it.run?.();
      return;
    } else msg = it.run?.();
    this.sync();
    this.status.textContent = msg || 'Done';
  }
  sync() {
    this.el.querySelectorAll<HTMLButtonElement>('.dbg-toggle').forEach((b) => b.classList.toggle('on', !!this.g.cheats[b.dataset.toggle as keyof Cheats]));
  }
  open() {
    document.getElementById('pause')!.classList.remove('show');
    this.status.textContent = this.g.debugUsed ? 'Debug tools used: achievements and best score are off for this mission.' : 'Using any option turns off achievements and the best score for this mission.';
    this.sync();
    this.el.classList.add('show');
  }
  close() {
    this.el.classList.remove('show');
    if (this.g.state === 'paused') document.getElementById('pause')!.classList.add('show');
    this.onBack();
  }
}
