// Hostage rescue side quest: the Combine holds civilians in fenced compounds on a few neutral islands,
// watched by guard towers. Knock the towers out, hover low over the yard to take people aboard,
// then land on the Meridian (or the Palm Cay forward pad) to bring them home. Bombing a compound
// kills everyone inside; losing the gunship loses everyone aboard.
import { t } from './i18n';
import * as THREE from 'three';
import type { Game } from './game';
import * as M from './models';
import { Entity, Gunner } from './entities';
import { ISLANDS, Island, heightAt, findLandSpot, addFootprint } from './world';
import { rand, dist, angleTo } from './util';

const PICKUP_R = 24;

export class GuardTower extends Gunner {
  constructor(g: Game, x: number, z: number) {
    super(g);
    this.kind = 'tower'; this.label = 'Guard tower';
    this.obj = M.makeGuardTower();
    this.turret = this.obj.userData.turret;
    this.muzzleY = 12;
    this.hp = this.maxHp = 14;
    this.radius = 6; this.score = 200;
    this.range = 210; this.rate = 2.1;
    this.place(x, z);
  }
  update(dt: number) {
    if (!this.canSee()) return;
    this.aimTurret(dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      this.cd = this.rate * rand(0.8, 1.2) / this.g.sim.alertMul();
      this.g.aimShot(this, this.y + this.muzzleY, 'flak', 170, 3);
    }
  }
}

export class Compound extends Entity {
  hostages: number;
  total: number;
  guards: GuardTower[] = [];
  people: THREE.Object3D[] = [];
  boardT = 0;
  freedSaid = false;
  constructor(g: Game, public island: Island, x: number, z: number) {
    super(g);
    this.kind = 'compound'; this.label = `${island.name} compound`;
    this.team = 'friend';          // never a target for guns; bombs are handled in Game.explode
    this.radius = 16;
    this.obj = M.makeCompound();
    this.place(x, z);
    this.total = this.hostages = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < this.hostages; i++) {
      const p = M.makePerson(undefined, 'hostage');
      p.position.set(rand(-9, 9), 0, rand(-9, 9));
      p.userData = { phase: rand(0, 6), tx: p.position.x, tz: p.position.z, cheer: Math.random() < 0.4 };
      this.obj.add(p);
      this.people.push(p);
    }
    for (const [ox, oz] of [[-20, -20], [20, 20]]) {
      const t = new GuardTower(g, x + ox, z + oz);
      this.guards.push(t);
      g.add(t);
    }
  }
  get guarded() { return this.guards.some((t) => t.alive); }
  update(dt: number) {
    const g = this.g, p = g.player;
    const free = !this.guarded;
    // the people: shuffle about while guarded, wave when the towers fall
    for (const m of this.people) {
      const u = m.userData;
      u.phase += dt * (free ? 8 : 1.5);
      m.position.y = free ? Math.abs(Math.sin(u.phase)) * 1.4 : 0;
      if (free) m.rotation.y = angleTo(this.x + m.position.x, this.z + m.position.z, p.x, p.z);
      M.posePerson(m, free ? (u.cheer ? 'cheer' : 'wave') : 'handsup', u.phase);
    }
    if (this.hostages <= 0 || g.state !== 'playing') return;
    if (free && !this.freedSaid) {
      this.freedSaid = true;
      g.comms.ticker(t('{island} guards down: civilians waiting for pickup', { island: this.island.name }), 'good');
      g.comms.say('pilot', "Guards are down. Dropping in low for the civilians.", 0, 'freed', 15);
    }
    const near = dist(p.x, p.z, this.x, this.z) < PICKUP_R && p.state === 'flying' && p.speed < 24;
    if (!free || !near) { this.boardT = 0; return; }
    if (p.passengers >= p.cabin) {
      g.comms.say('pilot', "Cabin's full. Taking this load back first.", 0, 'full', 20);
      return;
    }
    p.hoverLow = Math.min(1, p.hoverLow + dt * 1.6);
    if (p.hoverLow < 0.85) return;
    this.boardT += dt;
    if (this.boardT > 0.55) {
      this.boardT = 0;
      this.hostages--; p.passengers++;
      const m = this.people.pop();
      if (m) { m.removeFromParent(); g.particles.sparks(this.x, this.y + 3, this.z, 3); }
      g.audio.rearm();
      if (this.hostages === 0 || p.passengers >= p.cabin) {
        g.comms.ticker(t(p.passengers > 1 ? '{n} civilians aboard Kestrel' : '{n} civilian aboard Kestrel', { n: p.passengers }), 'good');
        g.comms.say('pilot', ['Civilians aboard. Heading home.', "Got 'em! Bringing 'em home, Meridian."], 1, 'aboard', 10);
      }
    }
  }
  /** a bomb landed in the yard */
  bombed() {
    if (this.hostages <= 0) return;
    const g = this.g, n = this.hostages;
    this.hostages = 0;
    for (const m of this.people) m.removeFromParent();
    this.people = [];
    g.rescue.lost += n;
    g.addScore(-150 * n, this.x, this.y + 12, this.z, 'CIVILIANS');
    g.stats.civilians += n;
    g.comms.ticker(t('Explosion at the {island} compound: {n} civilians killed', { island: this.island.name, n }), 'alert');
    g.comms.say('control', 'You hit the compound! There were civilians in there, Kestrel!', 2);
  }
}

/** places compounds each mission and settles rescues */
export class Rescue {
  compounds: Compound[] = [];
  rescued = 0;
  lost = 0;
  briefed = false;
  constructor(private g: Game) {}
  get total() { return this.compounds.reduce((a, c) => a + c.total, 0); }
  get waiting() { return this.compounds.reduce((a, c) => a + c.hostages, 0); }

  /** one fixed yard per neutral island, chosen once (before trees grow) so nothing overlaps them */
  static sites(isFactoryIsland: (i: Island) => boolean) {
    const out: { island: Island; spot: THREE.Vector2 }[] = [];
    for (const isl of ISLANDS) {
      if (isFactoryIsland(isl) || isl.factoryOp || isl.shipyard || isl.airfield || isl.radar || isl.name === 'Palm Cay') continue;
      const c = isl as Island & { _yard?: THREE.Vector2 | null };
      if (c._yard === undefined) {
        c._yard = findLandSpot(isl.x, isl.z, 0, isl.r * 0.45, 1.5, 22, 120, 30) ?? null;
        if (c._yard) addFootprint(c._yard.x, c._yard.y, 30);
      }
      if (c._yard) out.push({ island: isl, spot: c._yard });
    }
    return out;
  }

  setup() {
    const g = this.g;
    this.compounds = []; this.rescued = 0; this.lost = 0; this.briefed = false;
    const sites = Rescue.sites((i) => !!i.factory).sort(() => Math.random() - 0.5).slice(0, 3);
    for (const s of sites) {
      const c = new Compound(g, s.island, s.spot.x, s.spot.y);
      this.compounds.push(c);
      g.add(c);
    }
  }

  update() {
    const g = this.g;
    if (!this.briefed && g.state === 'playing' && g.time > 28 && this.compounds.length) {
      this.briefed = true;
      g.comms.ticker(t('INTEL: Combine holding civilians at {n} island compounds', { n: this.compounds.length }), 'alert');
      g.comms.say('control', 'Kestrel, the Combine is holding civilians in island compounds. Knock out the guard towers, hover low over the yard, and bring them home.', 1);
    }
  }

  /** landed on a pad: everyone aboard is safe */
  delivered() {
    const g = this.g, p = g.player, n = p.passengers;
    if (n <= 0) return;
    p.passengers = 0;
    this.rescued += n;
    g.addScore(300 * n, p.x, p.alt + 10, p.z, 'RESCUE');
    g.comms.ticker(t(n > 1 ? '{n} civilians rescued: {saved} of {total} safe' : '{n} civilian rescued: {saved} of {total} safe', { n, saved: this.rescued, total: this.total }), 'good');
    g.comms.say('control', ['Civilians are safe with us. Outstanding work, Kestrel.', 'Medics have them. Well done, Kestrel.'], 1, 'rescued', 5);
    if (this.rescued >= this.total && this.total > 0) g.ach.unlock('safe_passage');
  }

  /** gunship lost with people aboard */
  lostAboard() {
    const g = this.g, p = g.player, n = p.passengers;
    if (n <= 0) return;
    p.passengers = 0;
    this.lost += n;
    g.comms.ticker(t(n > 1 ? '{n} rescued civilians lost with the gunship' : '{n} rescued civilian lost with the gunship', { n }), 'alert');
    g.comms.say('control', 'We lost the civilians with the gunship. Terrible news.', 1);
  }
}
