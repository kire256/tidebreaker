// The bay economy: foundries produce goods, convoys trade them between islands and to the drydock,
// deliveries upgrade foundries and finance new defenses; the drydock assembles the dreadnought.
import { t, getLang } from './i18n';
import * as THREE from 'three';
import type { Game } from './game';
import { Factory, Freighter, AAGun, SAMSite, Tank, PatrolBoat, Jet, Bomber, Battleship, Entity, applyMark } from './entities';
import { findLandSpot, addFootprint } from './world';
import { pick, rand, clamp } from './util';

export class BaySim {
  progress = 0;          // dreadnought construction 0..100
  building = true;
  battleship: Battleship | null = null;
  battleshipsBuilt = 0;
  alert = 0;             // rises with player aggression
  freighterT = 8;
  buildT = 3;
  jetT = 70;
  queue: { t: number; run: () => void }[] = [];
  bomberT: number;
  bomberWarned = false;
  bombersActive = false;
  milestones = new Set<number>();
  constructor(private g: Game) {
    this.bomberT = g.diff.bomberStart;
  }
  get factories() { return this.g.factories; }
  aliveFactories() { return this.factories.filter((f) => f.alive); }
  alertMul() { return (1 + this.alert * 0.06) * (this.g.radar?.alive ? 1.25 : 1) * this.g.diff.fireRate; }

  update(dt: number) {
    const g = this.g, d = g.diff;
    const alive = this.aliveFactories();
    this.alert = Math.max(0, this.alert - dt * 0.02);
    // production
    for (const f of alive) {
      f.stock += dt * (0.55 + f.level * 0.25) * d.prod;
      f.upgrade += dt * 0.12 * d.prod;
      // surplus stock is invested in expansion
      if (f.stock > 70) { const inv = dt * 1.2; f.stock -= inv; f.upgrade += inv; }
      if (f.upgrade >= 55 * f.level && f.level < 4) this.levelUp(f);
      // vehicle research: standing foundries field better kit over time
      f.research += dt * (0.5 + f.level * 0.25) * d.prod;
      const mk = f.research >= 260 ? 3 : f.research >= 110 ? 2 : 1;
      if (mk > f.mark) this.markUp(f, mk);
    }
    // drydock
    if (this.building) {
      const before = this.progress;
      this.progress += dt * alive.length * 0.0125 * d.prod * (d.levRate ?? 1) * (1 + this.battleshipsBuilt * 0.25);
      this.checkMilestones(before);
      g.shipyard.setProgress(this.progress / 100);
      if (this.progress >= 100) this.launch();
    }
    // convoys
    this.freighterT -= dt;
    if (this.freighterT <= 0) {
      this.freighterT = rand(9, 15) / d.prod;
      const src = alive.filter((f) => f.stock >= 30);
      if (src.length) {
        const from = pick(src);
        let to: Factory | 'shipyard';
        const others = alive.filter((f) => f !== from);
        if (this.building && (Math.random() < 0.55 || !others.length)) to = 'shipyard';
        else if (others.length) to = others.sort((a, b) => a.level - b.level)[Math.random() < 0.6 ? 0 : Math.floor(Math.random() * others.length)];
        else to = 'shipyard';
        from.stock -= 30;
        const fr = new Freighter(g, from, to, 30);
        g.add(fr);
        if (Math.random() < 0.5) g.comms.ticker(to === 'shipyard' ? t('Convoy departs {from} bound for the Anvil drydock', { from: from.island.name }) : t('Convoy departs {from} bound for {to}', { from: from.island.name, to: to.island.name }), 'enemy');
      }
    }
    // spend stock on defenses
    this.buildT -= dt;
    if (this.buildT <= 0) {
      this.buildT = 3.5 / d.prod;
      for (const f of alive) this.tryBuild(f);
    }
    // air power: aircraft taxi out of the Gullrest hangar and take off; a dead hangar or a
    // cratered runway grounds them (the timers wait), and both get repaired over time
    if (g.hangar && g.state === 'playing') {
      const h = g.hangar;
      if (h.alive) this.jetT -= dt * (1 + this.alert * 0.08) * (g.radar?.alive ? 1.3 : 1);
      const jets = g.entities.filter((e) => e.kind === 'jet' && e.alive).length;
      const maxJets = clamp(1 + Math.floor(g.time / 150) + (this.alert > 6 ? 1 : 0), 1, d.maxJets);
      if (this.jetT <= 0 && jets < maxJets && g.player.targetable && g.canLaunch) {
        this.jetT = rand(22, 38);
        const jet = new Jet(g, h.door.x, h.door.y, Math.PI / 2, h.makeLaunch(16, 128, 170));
        applyMark(jet, this.topMark);
        g.add(jet);
        g.comms.ticker(t('Interceptor taxiing out at Gullrest'), 'alert');
      }
      if (h.alive) this.bomberT -= dt;
      if (!this.bomberWarned && this.bomberT < 25 && g.carrier.alive) {
        this.bomberWarned = true;
        g.comms.ticker(t('INTERCEPT: Combine bomber wing fuelling at Gullrest'), 'alert');
        g.comms.say('control', 'Kestrel, we intercepted chatter. Heavy bombers are fuelling at Gullrest. They will be coming for us.', 2);
      }
      if (this.bomberT <= 0 && g.canLaunch && g.carrier.alive) {
        this.bomberT = rand(65, 90) / d.prod;
        this.bomberWarned = this.bomberT > 25 ? false : true;
        const n = clamp(1 + Math.floor((g.time - d.bomberStart) / 200), 1, 3);
        for (let i = 0; i < n; i++) this.queue.push({ t: i * 8, run: () => g.add(new Bomber(g, h.door.x, h.door.y, (i - (n - 1) / 2) * 30, h.makeLaunch(11, 52, 150))) });
        g.comms.ticker(t(n > 1 ? '{n} bombers taking off for the Meridian!' : '{n} bomber taking off for the Meridian!', { n }), 'alert');
        g.comms.say('control', n > 1 ? 'Bomber formation inbound on the Meridian! Intercept, Kestrel!' : 'Bomber inbound on the Meridian! Take it down!', 2);
        g.audio.warn();
      }
      // later aircraft of a formation roll out one after another
      for (const q of this.queue) q.t -= dt;
      while (this.queue.length && this.queue[0].t <= 0 && h.alive) this.queue.shift()!.run();
    }
  }

  levelUp(f: Factory) {
    f.upgrade = 0;
    f.setLevel(f.level + 1);
    this.g.comms.ticker(t('{island} foundry expands to grade {n}', { island: f.island.name, n: f.level }), 'enemy');
    if (f.level === 3) this.g.comms.say('control', `Kestrel, the ${f.island.name} foundry has expanded. Expect missile sites there now.`, 1, 'lvl', 20);
  }

  /** best mark any standing foundry fields (aircraft from Gullrest use it) */
  get topMark() { return Math.max(1, ...this.aliveFactories().map((f) => f.mark)); }
  private marksAnnounced = new Set<number>();
  markUp(f: Factory, mk: number) {
    const g = this.g;
    f.mark = mk;
    for (const e of f.defenses) if (e.alive) applyMark(e, mk);
    g.comms.ticker(t('{island} foundry now fields Mk {mk} vehicles', { island: f.island.name, mk: mk === 2 ? 'II' : 'III' }), 'enemy');
    if (!this.marksAnnounced.has(mk)) {
      this.marksAnnounced.add(mk);
      if (mk === 2) g.comms.say('control', 'Heads up, Kestrel. Their foundries are turning out upgraded vehicles. Mark two armour is tougher and hits harder.', 1);
      else g.comms.say('control', 'Mark three units sighted, Kestrel. The longer those foundries stand, the nastier their kit gets.', 1);
    }
  }

  tryBuild(f: Factory, preferSam = false) {
    const g = this.g;
    f.defenses = f.defenses.filter((e) => e.alive);
    const cap = 2 + f.level * 2;
    if (f.defenses.length >= cap || f.stock < 18) return;
    f.stock -= 18;
    const counts = { aa: 0, tank: 0, boat: 0, sam: 0 } as Record<string, number>;
    for (const d of f.defenses) counts[d.kind] = (counts[d.kind] ?? 0) + 1;
    let e: Entity | null = null;
    const r = Math.random();
    if (f.level >= 3 && counts.sam < f.level - 2 && (preferSam || r < 0.4)) {
      const s = findLandSpot(f.x, f.z, 50, 130, 1.8, 20, 40, 10); if (s) { addFootprint(s.x, s.y, 8, { dynamic: true }); e = new SAMSite(g, s.x, s.y, f); }
    } else if (counts.boat < Math.ceil(f.level / 2) && r < 0.55) {
      e = new PatrolBoat(g, f.island, f);
    } else if (counts.tank < f.level && r < 0.75) {
      e = new Tank(g, f.x, f.z, f);
    } else {
      const s = findLandSpot(f.x, f.z, 35, 140, 1.8, 20, 40, 7); if (s) { addFootprint(s.x, s.y, 5, { dynamic: true }); e = new AAGun(g, s.x, s.y, f); }
    }
    if (!e) return;
    applyMark(e, f.mark);
    f.defenses.push(e);
    g.add(e);
    g.particles.sparks(e.x, e.y + 3, e.z, 8);
    if (Math.random() < 0.35) g.comms.ticker(t('New {unit} deployed on {island}', { unit: getLang() === 'en' ? e.label.toLowerCase() : t(e.label), island: f.island.name }), 'enemy');
  }

  delivered(fr: Freighter) {
    const g = this.g;
    if (fr.to === 'shipyard') {
      if (this.building) {
        const before = this.progress;
        this.progress += fr.cargo * 0.11 * g.diff.prod;
        this.checkMilestones(before);
        g.comms.ticker(t('Steel delivered to the Anvil drydock — Leviathan {n}%', { n: Math.floor(this.progress) }), 'enemy');
      }
    } else if (fr.to.alive) {
      fr.to.stock += fr.cargo;
      fr.to.upgrade += fr.cargo;
      if (fr.to.upgrade >= 55 * fr.to.level && fr.to.level < 4) this.levelUp(fr.to);
    }
  }

  checkMilestones(before: number) {
    for (const m of [25, 50, 75, 90]) {
      if (before < m && this.progress >= m && !this.milestones.has(m + this.battleshipsBuilt * 1000)) {
        this.milestones.add(m + this.battleshipsBuilt * 1000);
        this.g.comms.ticker(t('INTEL: Leviathan hull {n}% complete at the Anvil drydock', { n: m }), 'alert');
        if (m >= 50) this.g.comms.say('control', m === 90 ? 'Kestrel, the Leviathan is nearly finished. Bombing the drydock will set them back.' : `Intel says the Leviathan is ${m} percent complete.`, 1);
        if (m === 50) this.g.comms.say('enemy', 'Citizens of the Reach. The Leviathan rises. Your liberators will sink beneath it.', 1);
      }
    }
  }

  sabotage() {
    if (!this.building) return;
    this.progress = Math.max(0, this.progress - 4.5);
    this.g.shipyard.setProgress(this.progress / 100);
    this.g.comms.ticker(t('Drydock hit! Leviathan construction set back to {n}%', { n: Math.floor(this.progress) }), 'good');
    this.g.addScore(150, this.g.shipyard.x, 20, this.g.shipyard.z, 'SABOTAGE');
  }

  launch() {
    const g = this.g;
    this.building = false;
    this.progress = 100;
    this.battleshipsBuilt++;
    const sy = g.shipyard;
    this.battleship = new Battleship(g, sy.x, sy.z, this.battleshipsBuilt);
    g.add(this.battleship);
    sy.setProgress(0);
    g.comms.ticker(t('{ship} HAS LAUNCHED — dreadnought under way toward the Meridian', { ship: t(this.battleship.label).toUpperCase() }), 'alert');
    g.comms.say('enemy', 'The Leviathan sails. Meridian, you have one hour to strike your colours.', 2);
    g.comms.say('control', 'Kestrel, the Leviathan is under way and heading for us! Sink it before it reaches gun range!', 2);
    g.hud.bigMessage(t('{ship} LAUNCHED', { ship: t(this.battleship.label).toUpperCase() }), 'alert');
    g.audio.alarm();
  }

  battleshipSunk() {
    this.battleship = null;
    this.building = this.aliveFactories().length > 0;
    this.progress = 0;
  }

  onPlayerKill(e: Entity) {
    this.alert = Math.min(12, this.alert + (e.structure ? 2 : 0.5));
  }
}

export interface Difficulty {
  name: string;
  prod: number;
  enemyDmg: number;
  carrierDmg: number;
  fireRate: number;
  bomberStart: number;
  bossHp: number;
  maxJets: number;
  lives: number;
  ciws: number;
  /** Leviathan construction speed multiplier (operations normalise it for their foundry count) */
  levRate?: number;
}

export const DIFFICULTIES: Record<string, Difficulty> = {
  recruit: { name: 'Recruit', prod: 0.75, enemyDmg: 0.6, carrierDmg: 0.6, fireRate: 0.75, bomberStart: 420, bossHp: 0.8, maxJets: 2, lives: 4, ciws: 1.4 },
  veteran: { name: 'Veteran', prod: 1, enemyDmg: 1, carrierDmg: 1, fireRate: 1, bomberStart: 300, bossHp: 1, maxJets: 3, lives: 3, ciws: 1 },
  ace: { name: 'Ace', prod: 1.3, enemyDmg: 1.35, carrierDmg: 1.3, fireRate: 1.25, bomberStart: 220, bossHp: 1.3, maxJets: 5, lives: 3, ciws: 0.8 },
};

export const tmpV = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Operations: the campaign, then harder post-game operations unlocked one by one.

export interface Operation {
  id: number;
  name: string;
  tagline: string;
  foundries: number;
  prod: number;       // enemy production multiplier
  startLevels: number[]; // starting grade for foundries, in island order (missing = 1)
  bossHp: number;
  extraJets: number;
  bomberEarly: number; // multiplier on when bombers start (lower = sooner)
  lev: number;         // Leviathan build-speed multiplier (before normalising for foundry count)
}

export const OPERATIONS: Operation[] = [
  { id: 1, name: 'Cinder Reach', tagline: 'The original raid. Six foundries, one dreadnought.', foundries: 6, prod: 1, startLevels: [], bossHp: 1, extraJets: 0, bomberEarly: 1, lev: 1 },
  { id: 2, name: 'Ember Tide', tagline: 'The Combine rebuilt and dug in. Eight foundries, half of them already expanded.', foundries: 8, prod: 1.2, startLevels: [2, 1, 2, 2, 1, 2, 1, 1], bossHp: 1.2, extraJets: 1, bomberEarly: 0.8, lev: 1.15 },
  { id: 3, name: 'Iron Crown', tagline: 'Their last stand. Ten fortified foundries, missile sites from the start, and a heavier Leviathan.', foundries: 10, prod: 1.4, startLevels: [3, 2, 2, 3, 2, 2, 2, 2, 2, 2], bossHp: 1.4, extraJets: 2, bomberEarly: 0.65, lev: 1.3 },
];

/** difficulty x operation, so every operation can be played on every difficulty */
export function combine(d: Difficulty, op: Operation): Difficulty {
  return {
    ...d,
    prod: d.prod * op.prod,
    bossHp: d.bossHp * op.bossHp,
    maxJets: d.maxJets + op.extraJets,
    bomberStart: d.bomberStart * op.bomberEarly,
    levRate: op.lev * (6 / op.foundries),
  };
}
