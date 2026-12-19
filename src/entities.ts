import { t } from './i18n';
import * as THREE from 'three';
import type { Game } from './game';
import * as M from './models';
import { heightAt, findLandSpot, addFootprint, findSeaPath, CARRIER_POS, DECK_Y, Island, ALT, wrapAngleTo, wrapDist, wrapCoord, wrapDelta, LANE_X, CARRIER_START_Z, CARRIER_SPEED } from './world';
import { angleTo, clamp, dist, rand, turnToward, wrapAngle, lerp, pick } from './util';

export type Side = 'enemy' | 'friend' | 'civil';

export abstract class Entity {
  obj: THREE.Object3D = new THREE.Group();
  x = 0; z = 0; y = 0; heading = 0;
  hp = 10; maxHp = 10; radius = 8;
  alive = true; remove = false;
  team: Side = 'enemy';
  air = false; ship = false; structure = false; bombOnly = false;
  /** gun rounds pass over it (flat ground targets like the runway) */
  noBullets = false;
  score = 100;
  label = '';
  kind = '';
  hitFlash = 0;
  constructor(public g: Game) {}
  place(x: number, z: number, y?: number) {
    this.x = x; this.z = z;
    this.y = y ?? Math.max(0, heightAt(x, z));
    this.sync();
  }
  sync() {
    this.obj.position.set(this.x, this.y, this.z);
    this.obj.rotation.y = this.heading;
  }
  /** 2D hit test (gameplay is 2.5D: everything is resolved on the x/z plane) */
  hitTest(x: number, z: number, r: number) { return dist(x, z, this.x, this.z) < this.radius + r; }
  distTo(x: number, z: number) { return dist(x, z, this.x, this.z); }
  update(_dt: number) {}
  damage(amount: number, kind: 'bullet' | 'bomb' | 'blast', byPlayer = true) {
    if (!this.alive) return;
    if (this.bombOnly && kind === 'bullet') {
      this.g.particles.sparks(this.x + rand(-4, 4), this.y + 6, this.z + rand(-4, 4), 2);
      return;
    }
    this.hp -= amount;
    this.hitFlash = 0.1;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.onDestroyed(byPlayer);
      this.g.onDestroyed(this, byPlayer);
    } else this.onHit(kind);
  }
  onHit(_kind: string) {}
  onDestroyed(_byPlayer: boolean) {
    this.g.particles.explosion(this.x, this.y + 2, this.z, this.air ? 1 : 1.2, this.ship || this.y < 0.5);
    this.g.audio.explosion(1, this.g.vol(this.x, this.z));
    this.remove = true;
  }
  dispose() { this.obj.removeFromParent(); }
}

// ----------------------------------------------------------------------------
// Friendly carrier

// Ships give the Meridian a wide berth. The carrier is a long hull steaming north up its lane, so a ship whose course
// to its next waypoint would cut through it goes round the stern (or the bow, if that is much shorter) instead, and
// it is never allowed to overlap the hull, even when the carrier runs up behind a slow ship.
function segHitsBox(x0: number, z0: number, x1: number, z1: number, W: number, L: number) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dz = z1 - z0;
  for (const [p, d, lo, hi] of [[x0, dx, -W, W], [z0, dz, -L, L]]) {
    if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) return false; continue; }
    let a = (lo - p) / d, b = (hi - p) / d; if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return false;
  }
  return true;
}
function avoidCarrier(e: Entity, tx: number, tz: number, dt: number, halfLen: number): number {
  const direct = angleTo(e.x, e.z, tx, tz);
  const c = e.g.carrier;
  if (!c || !c.alive) return direct;
  const dx = wrapDelta(c.x, e.x), dz = wrapDelta(c.z, e.z);
  if (Math.abs(dx) > 600 || Math.abs(dz) > 700) return direct;
  const rx = tx - e.x + dx, rz = tz - e.z + dz;            // target relative to the carrier
  const side = dx === 0 ? 1 : Math.sign(dx);
  const W = 30 + 12, L = 105 + halfLen;                     // hull half-width / half-length plus the ship's own size
  // hard push-out: slide the whole ship sideways until its bow, middle and stern are all clear of the hull
  let push = 0;
  for (const t of [-halfLen, 0, halfLen]) {
    const px = dx + Math.sin(e.heading) * t, pz = dz + Math.cos(e.heading) * t;
    if (Math.abs(px) < 30 + 9 && Math.abs(pz) < 105 + 9) push = Math.max(push, 30 + 9 - side * px);
  }
  if (push > 0) e.x += side * Math.min(push, 60 * dt + 1);
  if (!segHitsBox(dx, dz, rx, rz, W + 15, L + 15)) return direct;
  // which end to go round: the stern (+z) unless the bow is much shorter (the carrier steams into the bow side)
  const cost = (ez: number) => Math.hypot(side * (W + 40) - dx, ez - dz) + Math.hypot(rx - side * (W + 40), rz - ez);
  const end = cost(-(L + 45)) + 150 < cost(L + 45) ? -(L + 45) : L + 45;
  const alongside = Math.abs(dz) < L + 30 || Math.sign(dz) !== Math.sign(end);
  const ax = alongside ? side * (W + 40) : (rx === 0 ? side : Math.sign(rx)) * (W + 40);
  return Math.atan2(ax - dx, end - dz);
}

export class Carrier extends Entity {
  crew: THREE.Object3D[] = [];
  ciwsCd = 0;
  sinkT = 0;
  dz = 0;
  constructor(g: Game) {
    super(g);
    this.team = 'friend';
    this.kind = 'carrier';
    this.label = 'CVS Meridian';
    this.obj = M.makeCarrier();
    this.heading = Math.PI;
    this.hp = this.maxHp = 100;
    this.radius = 30;
    this.structure = true;
    CARRIER_POS.set(LANE_X, 0, CARRIER_START_Z);
    this.place(CARRIER_POS.x, CARRIER_POS.z, 0);
    for (let i = 0; i < 10; i++) {
      const p = M.makePerson(i < 2 ? 0xf1c40f : pick([0x2e86c1, 0xc0392b, 0x27ae60, 0xecf0f1, 0x8e44ad, 0x8b5a2b]), 'deck');
      p.position.set(rand(-22, 18), 12.7, rand(-90, 90));
      p.userData = { tx: p.position.x, tz: p.position.z, wait: rand(0, 3), cheer: false, phase: rand(0, 6), director: i < 2 };
      this.obj.add(p);
      this.crew.push(p);
    }
  }
  /** carrier is long: test against its centre line */
  hitTest(x: number, z: number, r: number) {
    return Math.abs(wrapDelta(this.x, x)) < 30 + r && Math.abs(wrapDelta(this.z, z)) < 105 + r;
  }
  update(dt: number) {
    const ud = this.obj.userData;
    // steam north up the lane, wrapping around the map
    const st = this.g.state;
    const moving = this.alive && this.sinkT === 0 && (st === 'playing' || st === 'intro' || st === 'victory');
    this.dz = moving ? -CARRIER_SPEED * dt : 0;
    if (moving) {
      this.z = wrapCoord(this.z + this.dz);
      CARRIER_POS.set(this.x, 0, this.z);
      this.sync();
      if (Math.random() < dt * 10) this.g.particles.wake(this.x + (Math.random() - 0.5) * 50, this.z + 105, 4);
      if (Math.random() < dt * 6) this.g.particles.wake(this.x + (Math.random() - 0.5) * 20, this.z - 110, 3);
    }
    ud.radar.rotation.y += dt * 1.5;
    if (!this.alive && this.g.state === 'playing') {
      // going down: lists, burns and slips under, then the wreck is gone
      this.sinkT = Math.min(1.8, this.sinkT + dt * 0.08);
      if (this.sinkT < 1.6 && Math.random() < dt * 8) this.g.particles.fire(this.x + rand(-20, 20), 10 - this.sinkT * 5, this.z + rand(-80, 80), 3);
      if (Math.random() < dt * 4 * (1.8 - this.sinkT)) this.g.particles.smokePuff(this.x + rand(-20, 20), 12, this.z + rand(-80, 80), 6, 0.95, 10, 4);
      for (const c of this.crew) c.visible = false;
      if (this.sinkT >= 1.8) this.obj.visible = false;
    }
    // gentle bobbing
    this.obj.position.y = Math.sin(this.g.time * 0.6) * 0.4 - this.sinkT * 6;
    this.obj.rotation.z = Math.sin(this.g.time * 0.45) * 0.008 + this.sinkT * 0.12;
    // deck crew wander
    for (const p of this.crew) {
      const u = p.userData;
      if (u.cheer) {
        u.phase += dt * 9;
        p.position.y = 12.7 + Math.abs(Math.sin(u.phase)) * 2;
        p.rotation.y += dt * 2;
        M.posePerson(p, 'cheer', u.phase);
        continue;
      }
      u.wait -= dt;
      if (u.wait > 0) {
        // yellow-shirt directors wave the gunship in while they wait; the rest stand by
        u.phase += dt * 3;
        M.posePerson(p, p.userData.director ? 'signal' : 'idle', u.phase);
        continue;
      }
      const dx = u.tx - p.position.x, dz = u.tz - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 1) { u.tx = rand(-22, 18); u.tz = rand(-90, 90); u.wait = rand(1, 5); continue; }
      u.phase += dt * 9;
      M.posePerson(p, 'walk', u.phase);
      p.position.x += (dx / d) * 6 * dt; p.position.z += (dz / d) * 6 * dt;
      p.rotation.y = Math.atan2(dx, dz);
    }
    if (!this.alive) return;
    // damage effects
    if (this.hp < 70 && Math.random() < dt * 6) this.g.particles.smokePuff(this.x + rand(-15, 15), 14, this.z + rand(-60, 60), 4, 0.8, 10, 3);
    if (this.hp < 40 && Math.random() < dt * 14) this.g.particles.fire(this.x + rand(-15, 15), 14, this.z + rand(-60, 60), 2.5);
    // point defence against aircraft
    this.ciwsCd -= dt;
    if (this.ciwsCd <= 0) {
      let best: Entity | null = null, bd = 280;
      for (const e of this.g.entities) if (e.alive && e.air && e.team === 'enemy') {
        const d = wrapDist(e.x, e.z, this.x, this.z);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) {
        this.ciwsCd = 0.14;
        const mount = pick(this.obj.userData.ciws as THREE.Object3D[]);
        const wp = mount.getWorldPosition(new THREE.Vector3());
        const a = angleTo(wp.x, wp.z, best.x, best.z) + rand(-0.12, 0.12);
        mount.rotation.y = a - this.heading;
        this.g.fire({ kind: 'ciws', team: 'friend', x: wp.x, y: wp.y + 2, z: wp.z, vx: Math.sin(a) * 380, vz: Math.cos(a) * 380, life: 0.8, dmg: 0.9 * this.g.diff.ciws, y0: wp.y + 2, y1: best.y, dur: bd / 380 });
        if (Math.random() < 0.5) this.g.audio.gun(0.25 * this.g.vol(this.x, this.z));
      } else this.ciwsCd = 0.4;
    }
  }
  damage(amount: number, kind: 'bullet' | 'bomb' | 'blast', byPlayer = true) {
    if (byPlayer) return; // no friendly fire on the carrier
    super.damage(amount, kind, byPlayer);
    this.g.hud.flashCarrier();
  }
  onDestroyed() {
    for (let i = 0; i < 6; i++) setTimeout(() => this.g.particles.explosion(this.x + rand(-20, 20), 14, this.z + rand(-80, 80), 2.5, true), i * 300);
    this.g.audio.explosion(3, 1);
  }
}

// ----------------------------------------------------------------------------
// Factories ("foundries") – the victory targets and the heart of the bay economy

export class Factory extends Entity {
  level = 1;
  /** vehicle research: Mk II at 110, Mk III at 260 */
  research = 0;
  mark = 1;
  stock = 25;
  upgrade = 0;
  defenses: Entity[] = [];
  port: THREE.Vector2;
  dockLand: THREE.Vector2;
  model!: THREE.Group;
  smokeT = 0;
  ruinT = 0;
  constructor(g: Game, public island: Island) {
    super(g);
    this.kind = 'factory';
    this.label = `${island.name} Foundry`;
    this.structure = true;
    this.bombOnly = true;
    this.radius = 22;
    this.score = 2500;
    const cache = island as any;
    if (!cache._factorySpot) {
      cache._factorySpot = findLandSpot(island.x, island.z, 0, island.r * 0.35, 2, 24, 160, 34)
        ?? findLandSpot(island.x, island.z, 0, island.r * 0.6, 1.5, 26, 200, 30)
        ?? new THREE.Vector2(island.x, island.z);
      addFootprint(cache._factorySpot.x, cache._factorySpot.y, 34);
    }
    const spot: THREE.Vector2 = cache._factorySpot;
    this.place(spot.x, spot.y);
    this.y -= 1.5;
    this.heading = rand(0, Math.PI * 2);
    this.setLevel(1, true);
    this.port = island.port!;
    // land-side end of the dock (for trucks)
    const dx = this.port.x - island.x, dz = this.port.y - island.z, l = Math.hypot(dx, dz);
    let r = l;
    while (r > 0 && heightAt(island.x + (dx / l) * r, island.z + (dz / l) * r) < 2) r -= 4;
    this.dockLand = new THREE.Vector2(island.x + (dx / l) * r, island.z + (dz / l) * r);
  }
  setLevel(l: number, initial = false) {
    this.level = l;
    if (this.model) this.obj.remove(this.model);
    this.model = M.makeFactory(l);
    if (initial) { this.obj = new THREE.Group(); this.sync(); }
    this.obj.add(this.model);
    const newMax = 80 + l * 30;
    this.hp += newMax - this.maxHp;
    this.maxHp = newMax;
    if (!initial) {
      this.g.particles.sparks(this.x, this.y + 20, this.z, 20);
    }
  }
  update(dt: number) {
    this.smokeT -= dt;
    if (!this.alive) {
      this.ruinT += dt;
      if (this.smokeT <= 0) { this.smokeT = this.ruinT < 30 ? 0.15 : 0.6; this.g.particles.smokePuff(this.x + rand(-8, 8), this.y + 4, this.z + rand(-8, 8), 5, 0.9, 10, 4); }
      if (this.ruinT < 12 && Math.random() < dt * 10) this.g.particles.fire(this.x + rand(-12, 12), this.y + 2, this.z + rand(-10, 10), 3);
      return;
    }
    // stack smoke shows production
    if (this.smokeT <= 0) {
      this.smokeT = clamp(0.9 - this.stock / 80, 0.18, 0.9);
      const stacks: THREE.Vector3[] = this.model.userData.stacks;
      const s = pick(stacks);
      const wp = s.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading).add(this.obj.position);
      this.g.particles.smokePuff(wp.x, wp.y + 2, wp.z, 3, 0.55, 9, 4);
      if (this.g.env.night > 0.4 && Math.random() < 0.3) this.g.particles.fire(wp.x, wp.y + 1, wp.z, 1);
    }
    const frac = this.hp / this.maxHp;
    if (frac < 0.66 && Math.random() < dt * (1 - frac) * 12) this.g.particles.smokePuff(this.x + rand(-12, 12), this.y + 12, this.z + rand(-10, 10), 4, 0.95, 8, 3);
    if (frac < 0.4 && Math.random() < dt * 12) this.g.particles.fire(this.x + rand(-12, 12), this.y + 10, this.z + rand(-10, 10), 2.5);
    // slow repairs when stocked
    if (this.hp < this.maxHp && this.stock > 5) { this.hp = Math.min(this.maxHp, this.hp + dt * 0.8); this.stock -= dt * 0.3; }
    // flag waves
    this.model.userData.flag.rotation.y = Math.sin(this.g.time * 3 + this.x) * 0.25;
  }
  onHit() {
    this.g.particles.explosion(this.x + rand(-8, 8), this.y + 8, this.z + rand(-8, 8), 0.6);
  }
  onDestroyed() {
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        this.g.particles.explosion(this.x + rand(-16, 16), this.y + rand(4, 14), this.z + rand(-14, 14), 2.2);
        this.g.audio.explosion(2, this.g.vol(this.x, this.z));
        this.g.shake(1.2);
      }, i * 220);
    }
    this.obj.remove(this.model);
    const ruin = M.makeRuin();
    this.obj.add(ruin);
    // defenses lose their supply line; they stay but stop being rebuilt
  }
}

// ----------------------------------------------------------------------------
// Static & mobile defenses

// ----------------------------------------------------------------------------
// Vehicle marks: foundries left standing research better kit. Mk II and Mk III units are tougher,
// faster and hit harder, and carry a coloured stripe (yellow Mk II, red Mk III).

export const MARK = [
  { hp: 1, dmg: 1, rate: 1, speed: 1, range: 1, score: 1, name: '' },
  { hp: 1, dmg: 1, rate: 1, speed: 1, range: 1, score: 1, name: '' },
  { hp: 1.45, dmg: 1.3, rate: 0.85, speed: 1.15, range: 1.1, score: 1.3, name: ' Mk II' },
  { hp: 1.9, dmg: 1.6, rate: 0.7, speed: 1.3, range: 1.2, score: 1.6, name: ' Mk III' },
];
const MARK_COLOR = [0, 0, 0xf1c40f, 0xe03a2a];
/** raise an entity to a mark: scales stats from its Mk I values and adds the stripe */
export function applyMark(e: Entity & { mark?: number; base?: Record<string, number>; dmgMul?: number; speed?: number; range?: number; rate?: number }, m: number) {
  m = Math.max(1, Math.min(3, m));
  if ((e.mark ?? 1) >= m) return;
  const b = e.base ?? (e.base = { hp: e.maxHp, score: e.score, speed: e.speed ?? 0, range: e.range ?? 0, rate: e.rate ?? 0, label: 0 });
  if (!e.base.labelSet) { (e as any).baseLabel = e.label; e.base.labelSet = 1; }
  const k = MARK[m], frac = e.hp / e.maxHp;
  e.mark = m;
  e.maxHp = b.hp * k.hp; e.hp = e.maxHp * frac;
  e.score = Math.round(b.score * k.score);
  e.dmgMul = k.dmg;
  if (e.speed !== undefined) e.speed = b.speed * k.speed;
  if (e.range !== undefined) e.range = b.range * k.range;
  if (e.rate !== undefined) e.rate = b.rate * k.rate;
  e.label = (e as any).baseLabel + k.name;
  // stripe: a coloured band on the turret (or the hull)
  const host: THREE.Object3D = e.obj.userData.turret ?? e.obj;
  host.getObjectByName('mark')?.removeFromParent();
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(e.radius * 0.55, 0.5, e.radius * 0.55), M.mat(MARK_COLOR[m], { emissive: MARK_COLOR[m] }));
  stripe.name = 'mark';
  stripe.position.y = e.kind === 'jet' ? 1.6 : 3.4;
  host.add(stripe);
}

export abstract class Gunner extends Entity {
  mark = 1;
  dmgMul = 1;
  base?: Record<string, number>;
  cd = rand(1, 3);
  range = 230;
  rate = 1.8;
  turret!: THREE.Object3D;
  muzzleY = 4;
  owner: Factory | null = null;
  canSee() {
    const p = this.g.player;
    return p.targetable && this.distTo(p.x, p.z) < this.range;
  }
  aimTurret(dt: number) {
    const p = this.g.player;
    const a = angleTo(this.x, this.z, p.x, p.z) - this.heading;
    this.turret.rotation.y = turnToward(this.turret.rotation.y, a, dt * 3);
  }
}

export class AAGun extends Gunner {
  constructor(g: Game, x: number, z: number, owner: Factory | null) {
    super(g);
    this.kind = 'aa'; this.label = 'Flak battery';
    this.owner = owner;
    this.obj = M.makeAAGun();
    this.turret = this.obj.userData.turret;
    this.hp = this.maxHp = 22;
    this.radius = 7; this.score = 250;
    this.range = 240; this.rate = 1.7;
    this.place(x, z);
  }
  update(dt: number) {
    if (!this.canSee()) return;
    this.aimTurret(dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      this.cd = this.rate * rand(0.8, 1.2) / this.g.sim.alertMul();
      this.g.aimShot(this, this.y + this.muzzleY, 'flak', 170, 5);
      if (Math.random() < 0.6) setTimeout(() => this.alive && this.g.aimShot(this, this.y + this.muzzleY, 'flak', 170, 5), 160);
    }
  }
}

export class SAMSite extends Gunner {
  constructor(g: Game, x: number, z: number, owner: Factory | null) {
    super(g);
    this.kind = 'sam'; this.label = 'Missile site';
    this.owner = owner;
    this.obj = M.makeSAM();
    this.turret = this.obj.userData.turret;
    this.hp = this.maxHp = 30;
    this.radius = 8; this.score = 400;
    this.range = 340; this.rate = 7;
    this.place(x, z);
  }
  update(dt: number) {
    if (!this.canSee()) return;
    this.aimTurret(dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      this.cd = this.rate * rand(0.85, 1.2) / this.g.sim.alertMul();
      const a = this.turret.rotation.y + this.heading;
      this.g.fire({ kind: 'missile', team: 'enemy', x: this.x, y: this.y + 5, z: this.z, vx: Math.sin(a) * 60, vz: Math.cos(a) * 60, life: 5, dmg: 13 * this.dmgMul, y0: this.y + 5, y1: ALT, dur: 1.2, speed: 135 });
      this.g.audio.missile(this.g.vol(this.x, this.z));
      this.g.hud.missileWarning();
    }
  }
}

export class Tank extends Gunner {
  waypoints: THREE.Vector2[] = [];
  wi = 0;
  speed = rand(9, 14);
  constructor(g: Game, cx: number, cz: number, owner: Factory | null) {
    super(g);
    this.kind = 'tank'; this.label = 'Tank';
    this.owner = owner;
    this.obj = M.makeTank();
    this.turret = this.obj.userData.turret;
    this.hp = this.maxHp = 18;
    this.radius = 6; this.score = 300;
    this.range = 190; this.rate = 2.4;
    for (let i = 0; i < 6; i++) {
      const s = findLandSpot(cx, cz, 40, 120, 1.5, 22, 20);
      if (s) this.waypoints.push(s);
    }
    const s0 = this.waypoints[0] ?? new THREE.Vector2(cx + 40, cz);
    this.place(s0.x, s0.y);
  }
  update(dt: number) {
    const wp = this.waypoints[this.wi];
    if (wp) {
      const d = dist(this.x, this.z, wp.x, wp.y);
      if (d < 4) this.wi = (this.wi + 1) % this.waypoints.length;
      else {
        this.heading = turnToward(this.heading, angleTo(this.x, this.z, wp.x, wp.y), dt * 1.6);
        const nx = this.x + Math.sin(this.heading) * this.speed * dt, nz = this.z + Math.cos(this.heading) * this.speed * dt;
        if (heightAt(nx, nz) > 1) { this.x = nx; this.z = nz; }
        else this.wi = (this.wi + 1) % this.waypoints.length;
        this.y = heightAt(this.x, this.z);
        if (Math.random() < dt * 3) this.g.particles.smokePuff(this.x - Math.sin(this.heading) * 5, this.y + 1, this.z - Math.cos(this.heading) * 5, 1.2, 0.2, 2, 1);
      }
      this.sync();
    }
    if (!this.canSee()) return;
    this.aimTurret(dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      this.cd = this.rate * rand(0.8, 1.2) / this.g.sim.alertMul();
      this.g.aimShot(this, this.y + 4, 'shell', 150, 4);
    }
  }
}

function seaRing(cx: number, cz: number, r: number) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    for (let rr = r; rr < r * 1.8; rr += 15) {
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      if (heightAt(x, z) < -7) { pts.push(new THREE.Vector2(x, z)); break; }
    }
  }
  return pts;
}

export class PatrolBoat extends Gunner {
  ring: THREE.Vector2[];
  wi = 0;
  speed = 20;
  constructor(g: Game, island: Island, owner: Factory | null) {
    super(g);
    this.kind = 'boat'; this.label = 'Gunboat';
    this.owner = owner;
    this.ship = true;
    this.obj = M.makePatrolBoat();
    this.turret = this.obj.userData.turret;
    this.hp = this.maxHp = 24;
    this.radius = 9; this.score = 350;
    this.range = 220; this.rate = 2;
    this.ring = seaRing(island.x, island.z, island.r * 1.2);
    if (Math.random() < 0.5) this.ring.reverse();
    const s = this.ring[0] ?? new THREE.Vector2(island.x + island.r * 1.5, island.z);
    this.wi = 1 % Math.max(1, this.ring.length);
    this.place(s.x, s.y, 0);
  }
  update(dt: number) {
    const wp = this.ring[this.wi];
    if (wp) {
      if (dist(this.x, this.z, wp.x, wp.y) < 12) this.wi = (this.wi + 1) % this.ring.length;
      this.heading = turnToward(this.heading, avoidCarrier(this, wp.x, wp.y, dt, 10), dt * 1.2);
      this.x += Math.sin(this.heading) * this.speed * dt; this.z += Math.cos(this.heading) * this.speed * dt;
      if (Math.random() < dt * 10) this.g.particles.wake(this.x - Math.sin(this.heading) * 9, this.z - Math.cos(this.heading) * 9, 1.6);
    }
    this.y = Math.sin(this.g.time * 2 + this.x) * 0.5;
    this.sync();
    this.obj.rotation.z = Math.sin(this.g.time * 1.7 + this.z) * 0.05;
    if (!this.canSee()) return;
    this.aimTurret(dt);
    this.cd -= dt;
    if (this.cd <= 0) {
      this.cd = this.rate * rand(0.8, 1.2) / this.g.sim.alertMul();
      this.g.aimShot(this, 4, 'flak', 165, 4);
    }
  }
}

// ----------------------------------------------------------------------------
// Supply convoys

export class Freighter extends Entity {
  path: THREE.Vector2[];
  pi = 1;
  speed = 15;
  constructor(g: Game, public from: Factory, public to: Factory | 'shipyard', public cargo: number) {
    super(g);
    this.kind = 'freighter';
    this.label = 'Supply freighter';
    this.ship = true;
    this.obj = M.makeFreighter();
    this.hp = this.maxHp = 40;
    this.radius = 10; this.score = 600;
    const dest = to === 'shipyard' ? g.shipyard.berth : to.port;
    this.path = findSeaPath(from.port, dest);
    this.place(from.port.x, from.port.y, 0);
    const n = this.path[1] ?? dest;
    this.heading = angleTo(this.x, this.z, n.x, n.y);
  }
  hitTest(x: number, z: number, r: number) {
    // capsule along heading, half-length 22
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const dx = x - this.x, dz = z - this.z;
    const t = clamp(dx * fx + dz * fz, -22, 26);
    return dist(x, z, this.x + fx * t, this.z + fz * t) < 7 + r;
  }
  update(dt: number) {
    const wp = this.path[this.pi];
    if (!wp) { this.arrive(); return; }
    if (dist(this.x, this.z, wp.x, wp.y) < 14) { this.pi++; if (this.pi >= this.path.length) { this.arrive(); return; } }
    const t = this.path[this.pi];
    this.heading = turnToward(this.heading, avoidCarrier(this, t.x, t.y, dt, 26), dt * 0.9);
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    this.y = Math.sin(this.g.time * 1.3 + this.x * 0.1) * 0.4 - 0.5;
    this.sync();
    this.obj.rotation.z = Math.sin(this.g.time * 0.9 + this.z) * 0.03;
    if (Math.random() < dt * 8) this.g.particles.wake(this.x - Math.sin(this.heading) * 24, this.z - Math.cos(this.heading) * 24, 2.5);
    if (Math.random() < dt * 2) this.g.particles.smokePuff(this.x - Math.sin(this.heading) * 20, 14, this.z - Math.cos(this.heading) * 20, 1.8, 0.7, 5, 2.5);
  }
  arrive() {
    if (this.remove) return;
    this.remove = true;
    this.g.sim.delivered(this);
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    this.g.particles.explosion(this.x + Math.sin(this.heading) * 15, 3, this.z + Math.cos(this.heading) * 15, 1.4, true);
  }
}

// ----------------------------------------------------------------------------
// Aircraft

// ----------------------------------------------------------------------------
// Ground launch: aircraft roll out of the Gullrest hangar, taxi to the runway threshold,
// line up, accelerate down the strip and climb out. While on the ground they are ground
// targets (bombs and guns both hit them). A cratered runway holds them at the threshold.

type LaunchPhase = 'taxi' | 'lineup' | 'roll' | 'climb' | 'done';
export class GroundLaunch {
  phase: LaunchPhase = 'taxi';
  wp = 0;
  v = 0;
  constructor(public path: THREE.Vector2[], public runwayHeading: number, public groundY: number, public taxiSpeed: number, public topSpeed: number, public rollLen: number) {}
  get onGround() { return this.phase === 'taxi' || this.phase === 'lineup' || this.phase === 'roll'; }
  /** moves e; returns true while the launch is still in progress */
  step(e: Entity, dt: number, cruiseY: number, runwayOpen: boolean): boolean {
    const gy = Math.max(this.groundY, heightAt(e.x, e.z) + 0.3);
    if (this.phase === 'taxi') {
      const t = this.path[this.wp];
      const d = dist(e.x, e.z, t.x, t.y);
      const last = this.wp === this.path.length - 1;
      if (last && !runwayOpen && d < 30) { e.y = gy; e.sync(); return true; } // hold short of a cratered runway
      e.heading = turnToward(e.heading, angleTo(e.x, e.z, t.x, t.y), dt * 2.5);
      const sp = Math.min(this.taxiSpeed, d * 2 + 2);
      e.x += Math.sin(e.heading) * sp * dt; e.z += Math.cos(e.heading) * sp * dt;
      if (d < 3) { if (last) this.phase = 'lineup'; else this.wp++; }
      e.y = gy;
    } else if (this.phase === 'lineup') {
      e.heading = turnToward(e.heading, this.runwayHeading, dt * 1.4);
      e.y = gy;
      if (Math.abs(wrapAngle(e.heading - this.runwayHeading)) < 0.02 && runwayOpen) { e.heading = this.runwayHeading; this.phase = 'roll'; }
    } else if (this.phase === 'roll' || this.phase === 'climb') {
      const acc = this.topSpeed * this.topSpeed / (2 * this.rollLen);
      this.v = Math.min(this.topSpeed, this.v + acc * dt);
      e.x += Math.sin(e.heading) * this.v * dt; e.z += Math.cos(e.heading) * this.v * dt;
      if (this.phase === 'roll') { e.y = gy; if (this.v > this.topSpeed * 0.72) this.phase = 'climb'; }
      else { e.y = Math.min(cruiseY, e.y + dt * (6 + this.v * 0.12)); if (this.v >= this.topSpeed && e.y > gy + 12) this.phase = 'done'; }
      if (Math.random() < dt * 30) e.g.particles.trail(e.x - Math.sin(e.heading) * 9, e.y + 1, e.z - Math.cos(e.heading) * 9, 0xd8d8d8, 0.6 + this.v / this.topSpeed);
    }
    e.sync();
    return this.phase !== 'done';
  }
}

export class Jet extends Entity {
  speed = 128;
  mark = 1;
  dmgMul = 1;
  base?: Record<string, number>;
  cd = 2;
  burst = 0;
  lifeT = 0;
  bank = 0;
  home: THREE.Vector2;
  leaving = false;
  launch: GroundLaunch | null = null;
  constructor(g: Game, x: number, z: number, heading: number, launch: GroundLaunch | null = null) {
    super(g);
    this.kind = 'jet'; this.label = 'Interceptor';
    this.air = true;
    this.obj = M.makeJet();
    this.hp = this.maxHp = 12;
    this.radius = 8; this.score = 500;
    this.home = new THREE.Vector2(x, z);
    this.heading = heading;
    this.place(x, z, 8);
    if (launch) { this.launch = launch; this.air = false; this.place(x, z, launch.groundY); }
  }
  update(dt: number) {
    if (this.launch) {
      if (this.launch.step(this, dt, ALT + 4, this.g.runwayOpen)) { this.air = !this.launch.onGround; return; }
      this.launch = null; this.air = true;
      this.g.comms.say('control', ['Bandit airborne out of Gullrest, Kestrel.', 'Enemy fighter inbound. Watch your six.', 'Radar shows a fighter climbing out of Gullrest.'], 1, 'jet', 25);
    }
    this.lifeT += dt;
    const p = this.g.player;
    if (this.y < ALT + 4) this.y = Math.min(ALT + 4, this.y + dt * 16);
    let target = wrapAngleTo(this.x, this.z, p.x, p.z);
    const d = wrapDist(this.x, this.z, p.x, p.z);
    if (this.lifeT > 50 || !p.targetable || this.g.state !== 'playing') this.leaving = true;
    if (this.leaving) {
      target = wrapAngleTo(this.x, this.z, this.home.x, this.home.y);
      if (wrapDist(this.x, this.z, this.home.x, this.home.y) < 40) { this.remove = true; return; }
    }
    // keep away from the carrier's guns
    const dc = wrapDist(this.x, this.z, CARRIER_POS.x, CARRIER_POS.z);
    if (dc < 360 && this.g.carrier.alive) target = wrapAngleTo(CARRIER_POS.x, CARRIER_POS.z, this.x, this.z);
    const before = this.heading;
    if (d > 70 || this.leaving) this.heading = turnToward(this.heading, target, dt * 1.5);
    this.bank = lerp(this.bank, clamp(wrapAngle(this.heading - before) / dt * -0.5, -1, 1), dt * 4);
    this.x = wrapCoord(this.x + Math.sin(this.heading) * this.speed * dt);
    this.z = wrapCoord(this.z + Math.cos(this.heading) * this.speed * dt);
    this.sync();
    this.obj.rotation.z = this.bank;
    if (Math.random() < dt * 20) this.g.particles.trail(this.x - Math.sin(this.heading) * 9, this.y, this.z - Math.cos(this.heading) * 9, 0xbbbbbb, 0.8);
    if (this.leaving) return;
    this.cd -= dt;
    const off = Math.abs(wrapAngle(wrapAngleTo(this.x, this.z, p.x, p.z) - this.heading));
    if (this.cd <= 0 && off < 0.3 && d < 280) { this.burst = 4; this.cd = 2.5 / this.g.sim.alertMul(); }
    if (this.burst > 0 && Math.random() < dt * 12) {
      this.burst--;
      const a = this.heading + rand(-0.05, 0.05);
      this.g.fire({ kind: 'jetgun', team: 'enemy', x: this.x, y: this.y, z: this.z, vx: Math.sin(a) * 330 + Math.sin(this.heading) * this.speed, vz: Math.cos(a) * 330 + Math.cos(this.heading) * this.speed, life: 0.9, dmg: 2.5 * this.dmgMul, y0: this.y, y1: ALT, dur: 0.3 });
      this.g.audio.enemyShot(this.g.vol(this.x, this.z) * 0.8);
    }
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    // falling wreck
    const g = this.g, x = this.x, z = this.z, h = this.heading;
    for (let i = 1; i < 6; i++) setTimeout(() => g.particles.smokePuff(x + Math.sin(h) * i * 12, ALT - i * 5, z + Math.cos(h) * i * 12, 3, 0.9, 2, 2), i * 90);
    setTimeout(() => { const y = heightAt(x + Math.sin(h) * 70, z + Math.cos(h) * 70); g.particles.explosion(x + Math.sin(h) * 70, Math.max(0, y), z + Math.cos(h) * 70, 0.9, y < 0); }, 650);
  }
}

export class Bomber extends Entity {
  speed = 52;
  phase: 'inbound' | 'bombing' | 'outbound' = 'inbound';
  drops = 0;
  dropCd = 0;
  home: THREE.Vector2;
  launch: GroundLaunch | null = null;
  constructor(g: Game, x: number, z: number, public offset: number, launch: GroundLaunch | null = null) {
    super(g);
    this.kind = 'bomber'; this.label = 'Heavy bomber';
    this.air = true;
    this.obj = M.makeBomber();
    this.hp = this.maxHp = 34;
    this.radius = 16; this.score = 1200;
    this.home = new THREE.Vector2(x, z);
    this.place(x, z, 8);
    this.heading = wrapAngleTo(x, z, CARRIER_POS.x + offset, CARRIER_POS.z);
    if (launch) { this.launch = launch; this.air = false; this.heading = 0; this.place(x, z, launch.groundY); }
  }
  update(dt: number) {
    if (this.launch) {
      if (this.launch.step(this, dt, 52, this.g.runwayOpen)) { this.air = !this.launch.onGround; return; }
      this.launch = null; this.air = true;
    }
    if (this.y < 52) this.y = Math.min(52, this.y + dt * 12);
    if (!this.g.carrier.alive) this.phase = 'outbound';
    const cx = CARRIER_POS.x + this.offset, cz = CARRIER_POS.z;
    if (this.phase === 'inbound') {
      this.heading = turnToward(this.heading, wrapAngleTo(this.x, this.z, cx, cz), dt * 0.4);
      if (wrapDist(this.x, this.z, cx, cz) < 110) { this.phase = 'bombing'; this.drops = 5; }
    } else if (this.phase === 'bombing') {
      this.dropCd -= dt;
      if (this.dropCd <= 0 && this.drops > 0) {
        this.dropCd = 0.45; this.drops--;
        this.g.fire({ kind: 'abomb', team: 'enemy', x: this.x, y: this.y - 3, z: this.z, vx: Math.sin(this.heading) * this.speed * 0.8, vy: 0, vz: Math.cos(this.heading) * this.speed * 0.8, life: 6, dmg: 2.6 * this.g.diff.carrierDmg, y0: 0, y1: 0, dur: 0 });
        this.g.audio.bombDrop();
      }
      if (this.drops <= 0) this.phase = 'outbound';
    } else {
      this.heading = turnToward(this.heading, wrapAngleTo(this.x, this.z, this.home.x, this.home.y), dt * 0.35);
      if (wrapDist(this.x, this.z, this.home.x, this.home.y) < 60) this.remove = true;
    }
    this.x = wrapCoord(this.x + Math.sin(this.heading) * this.speed * dt);
    this.z = wrapCoord(this.z + Math.cos(this.heading) * this.speed * dt);
    this.sync();
    if (this.hp < this.maxHp * 0.5 && Math.random() < dt * 10) this.g.particles.smokePuff(this.x, this.y, this.z, 2.5, 0.9, 1, 2);
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    const g = this.g, x = this.x, z = this.z, h = this.heading;
    setTimeout(() => { const tx = x + Math.sin(h) * 60, tz = z + Math.cos(h) * 60; const y = heightAt(tx, tz); g.particles.explosion(tx, Math.max(0, y), tz, 1.6, y < 0); g.audio.explosion(1.5, g.vol(tx, tz)); }, 900);
  }
}

// ----------------------------------------------------------------------------
// The dreadnought

export class Battleship extends Entity {
  path: THREE.Vector2[];
  pi = 1;
  speed = 9;
  aaCd: number[] = [0, 0.4, 0.8, 1.2];
  mainCd = 4;
  sinking = 0;
  stationed = false;
  constructor(g: Game, x: number, z: number, public num: number) {
    super(g);
    this.kind = 'battleship';
    this.label = num > 1 ? `Leviathan ${['', '', 'II', 'III', 'IV', 'V'][num] ?? num}` : 'Leviathan';
    this.ship = true;
    this.obj = M.makeBattleship(1);
    this.hp = this.maxHp = 520 * g.diff.bossHp * (1 + (num - 1) * 0.25);
    this.radius = 20; this.score = 10000;
    this.place(x, z, 0);
    this.heading = 0;
    // first sail out to the carrier lane, then hunt the carrier along it
    const laneEntry = new THREE.Vector2(LANE_X + 140, z + 380);
    this.path = findSeaPath(new THREE.Vector2(x, z + 100), laneEntry);
    this.path.unshift(new THREE.Vector2(x, z));
  }
  hitTest(x: number, z: number, r: number) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const dx = x - this.x, dz = z - this.z;
    const t = clamp(dx * fx + dz * fz, -75, 85);
    return dist(x, z, this.x + fx * t, this.z + fz * t) < 15 + r;
  }
  update(dt: number) {
    if (!this.alive) {
      this.sinking += dt;
      this.obj.position.y = -this.sinking * 3;
      this.obj.rotation.z = this.sinking * 0.05;
      this.obj.rotation.x = -this.sinking * 0.03;
      if (Math.random() < dt * 20) this.g.particles.fire(this.x + rand(-15, 15), Math.max(1, 12 - this.sinking * 3), this.z + rand(-60, 60), 3);
      if (Math.random() < dt * 8) this.g.particles.smokePuff(this.x + rand(-15, 15), 10, this.z + rand(-60, 60), 6, 0.95, 10, 4);
      if (this.sinking > 9) this.remove = true;
      return;
    }
    const wp = this.path[this.pi];
    let speed = this.speed;
    let desired = this.heading;
    if (wp) {
      if (dist(this.x, this.z, wp.x, wp.y) < 25) this.pi++;
      desired = angleTo(this.x, this.z, wp.x, wp.y);
    } else {
      // chase: take station beside the carrier, then pace it north
      const cx = CARRIER_POS.x + 130, cz = CARRIER_POS.z;
      const d = wrapDist(this.x, this.z, cx, cz);
      desired = wrapAngleTo(this.x, this.z, cx, cz);
      speed = 12;
      if (d < 360) {
        desired = Math.PI; speed = CARRIER_SPEED;
        if (!this.stationed) { this.stationed = true; this.g.comms.say('control', 'The Leviathan is in gun range! We are taking fire, Kestrel!', 2); }
      }
      // keep to deep water
      const ax = this.x + Math.sin(this.heading) * 110, az = this.z + Math.cos(this.heading) * 110;
      if (heightAt(ax, az) > -6) desired = Math.atan2(LANE_X + 130 - this.x, Math.cos(this.heading) >= 0 ? 60 : -60);
    }
    this.heading = turnToward(this.heading, desired, dt * 0.15);
    this.x = wrapCoord(this.x + Math.sin(this.heading) * speed * dt);
    this.z = wrapCoord(this.z + Math.cos(this.heading) * speed * dt);
    if (Math.random() < dt * 12) this.g.particles.wake(this.x - Math.sin(this.heading) * 70 + rand(-10, 10), this.z - Math.cos(this.heading) * 70, 4);
    if (Math.random() < dt * 8) this.g.particles.wake(this.x + Math.sin(this.heading) * 88, this.z + Math.cos(this.heading) * 88, 3);
    this.y = Math.sin(this.g.time * 0.5) * 0.4;
    this.sync();
    if (Math.random() < dt * 4) {
      const sp = (this.obj.userData.stackPos as THREE.Vector3).clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading).add(this.obj.position);
      this.g.particles.smokePuff(sp.x, sp.y, sp.z, 4, 0.8, 10, 4);
    }
    const frac = this.hp / this.maxHp;
    if (frac < 0.6 && Math.random() < dt * 10) this.g.particles.fire(this.x + rand(-10, 10), 12, this.z + rand(-50, 50), 2.5);
    // AA mounts
    const p = this.g.player;
    const aa: THREE.Object3D[] = this.obj.userData.aa;
    aa.forEach((m, i) => {
      this.aaCd[i] -= dt;
      const wp2 = m.getWorldPosition(new THREE.Vector3());
      if (p.targetable && dist(wp2.x, wp2.z, p.x, p.z) < 250) {
        m.userData.turret.rotation.y = angleTo(wp2.x, wp2.z, p.x, p.z) - this.heading;
        if (this.aaCd[i] <= 0) {
          this.aaCd[i] = rand(1.3, 2.2) / this.g.sim.alertMul();
          this.g.aimShot({ x: wp2.x, z: wp2.z } as Entity, wp2.y + 3, 'flak', 175, 5);
        }
      }
    });
    // main guns vs carrier
    const dc = wrapDist(this.x, this.z, CARRIER_POS.x, CARRIER_POS.z);
    const turrets: THREE.Object3D[] = this.obj.userData.turrets;
    const ta = wrapAngleTo(this.x, this.z, CARRIER_POS.x, CARRIER_POS.z) - this.heading;
    for (const t of turrets) t.rotation.y = turnToward(t.rotation.y, dc < 700 ? ta : (t.position.z < 0 ? Math.PI : 0), dt * 0.4);
    if (dc < 560 && this.g.carrier.alive) {
      this.mainCd -= dt;
      if (this.mainCd <= 0) {
        this.mainCd = rand(3.2, 4.5);
        const t = pick(turrets);
        const wp3 = t.getWorldPosition(new THREE.Vector3());
        let tx = wp3.x + wrapDelta(wp3.x, CARRIER_POS.x) + rand(-25, 25), tz = wp3.z + wrapDelta(wp3.z, CARRIER_POS.z) + rand(-110, 110);
        tz -= CARRIER_SPEED * (dist(wp3.x, wp3.z, tx, tz) / 160);
        const flight = dist(wp3.x, wp3.z, tx, tz) / 160;
        this.g.fire({ kind: 'bshell', team: 'enemy', x: wp3.x, y: wp3.y + 4, z: wp3.z, vx: (tx - wp3.x) / flight, vz: (tz - wp3.z) / flight, life: flight, dmg: 4.2 * this.g.diff.carrierDmg, y0: wp3.y + 4, y1: 14, dur: flight, tx, tz, arc: 90 });
        this.g.particles.flash(wp3.x + Math.sin(this.heading + t.rotation.y) * 18, wp3.y + 4, wp3.z + Math.cos(this.heading + t.rotation.y) * 18, 9);
        this.g.particles.smokePuff(wp3.x, wp3.y + 4, wp3.z, 6, 0.5, 4, 2);
        this.g.audio.explosion(0.7, this.g.vol(this.x, this.z) * 0.9);
        this.g.shake(0.3);
      }
    }
  }
  damage(amount: number, kind: 'bullet' | 'bomb' | 'blast', byPlayer = true) {
    super.damage(kind === 'bullet' ? amount * 0.12 : amount, kind, byPlayer);
  }
  onHit(kind: string) {
    if (kind !== 'bullet') this.g.particles.explosion(this.x + rand(-10, 10), 10, this.z + rand(-40, 40), 0.7);
    else this.g.particles.sparks(this.x + rand(-8, 8), 10, this.z + rand(-30, 30), 2);
  }
  onDestroyed() {
    for (let i = 0; i < 10; i++) setTimeout(() => {
      this.g.particles.explosion(this.x + rand(-15, 15), 12, this.z + rand(-70, 70), 2.8, true);
      this.g.audio.explosion(2.5, this.g.vol(this.x, this.z));
      this.g.shake(1.5);
    }, i * 260);
  }
}

// ----------------------------------------------------------------------------
// Shipyard, airfield, radar

export class Shipyard extends Entity {
  berth: THREE.Vector2;
  hull: THREE.Group;
  constructor(g: Game, cx: number, cz: number) {
    super(g);
    this.kind = 'shipyard'; this.label = 'Leviathan Drydock';
    this.structure = true; this.bombOnly = true;
    this.hp = this.maxHp = 1e9;
    this.radius = 30; this.score = 0;
    this.obj = M.makeShipyard();
    this.place(cx, cz, 0);
    this.berth = new THREE.Vector2(cx, cz + 120);
    this.hull = M.makeBattleship(0);
    this.hull.position.set(0, -2, 0);
    this.obj.add(this.hull);
  }
  hitTest(x: number, z: number, r: number) { return Math.abs(x - this.x) < 34 + r && Math.abs(z - this.z) < 100 + r; }
  setProgress(p: number) {
    M.setBattleshipBuilt(this.hull, p);
    this.hull.position.y = -2;
  }
  update(dt: number) {
    const gans: THREE.Object3D[] = this.obj.userData.gantries;
    gans.forEach((gn, i) => {
      gn.userData.hook.position.y = 30 + Math.sin(this.g.time * 0.6 + i * 2) * 8;
      gn.userData.hook.position.x = Math.sin(this.g.time * 0.25 + i) * 22;
    });
    if (this.g.sim.building && Math.random() < dt * 3) this.g.particles.sparks(this.x + rand(-14, 14), rand(8, 20), this.z + rand(-70, 70), 3);
  }
  damage(amount: number, kind: 'bullet' | 'bomb' | 'blast') {
    if (kind === 'bullet') { this.g.particles.sparks(this.x + rand(-10, 10), 10, this.z + rand(-40, 40), 2); return; }
    if (kind === 'bomb') { this.g.sim.sabotage(); this.g.ach.unlock('setback'); }
  }
}

export function makeAirstrip(island: Island) {
  const rw = M.makeRunway(260);
  const ry = Math.max(heightAt(island.x + 30, island.z), 3);
  rw.position.set(island.x + 30, ry, island.z - 10);
  rw.rotation.y = 0.15;
  return rw;
}

export class Hangar extends Entity {
  runwayStart: THREE.Vector2;
  runwayHeading: number;
  /** door -> apron -> runway threshold */
  taxiPath: THREE.Vector2[];
  groundY: number;
  repairT = 0;
  repairAnnounced = false;
  constructor(g: Game, island: Island) {
    super(g);
    this.kind = 'hangar'; this.label = 'Gullrest Airbase';
    this.structure = true; this.bombOnly = true;
    this.hp = this.maxHp = 140;
    this.radius = 20; this.score = 3000;
    this.obj = M.makeHangar();
    this.place(island.x - 40, island.z + 60);
    this.y -= 1;
    this.heading = 0;
    this.sync();
    this.runwayHeading = Math.PI + 0.15;
    this.runwayStart = new THREE.Vector2(island.x + 30 + Math.sin(0.15) * 120, island.z - 10 + Math.cos(0.15) * 120);
    const t = taxiRoute(island);
    this.taxiPath = t.path; this.groundY = t.y;
  }
  onHit() { this.g.particles.explosion(this.x + rand(-10, 10), this.y + 8, this.z + rand(-10, 10), 0.7); }
  makeLaunch(taxiSpeed: number, topSpeed: number, rollLen: number) {
    return new GroundLaunch(this.taxiPath.slice(1).map((p) => p.clone()), this.runwayHeading, this.groundY, taxiSpeed, topSpeed, rollLen);
  }
  get door() { return this.taxiPath[0]; }
  update(dt: number) {
    if (this.alive) return;
    if (Math.random() < dt * 5 * Math.min(1, this.repairT / 30)) this.g.particles.smokePuff(this.x + rand(-10, 10), this.y + 4, this.z + rand(-10, 10), 5, 0.9, 9, 4);
    if (this.g.state !== 'playing') return;
    this.repairT -= dt;
    if (!this.repairAnnounced && this.repairT < 45) {
      this.repairAnnounced = true;
      this.g.comms.ticker(t('Combine engineers rebuilding Gullrest airbase'), 'alert');
    }
    if (this.repairT <= 0) {
      this.alive = true; this.hp = this.maxHp; this.remove = false;
      this.obj.clear();
      this.obj.add(M.makeHangar());
      this.g.comms.ticker(t('Gullrest airbase back in operation'), 'alert');
      this.g.comms.say('control', 'Heads up, Kestrel. Gullrest airbase is operational again. Expect fighters.', 1);
    }
  }
  onDestroyed() {
    this.repairT = 150 / this.g.diff.prod;
    this.repairAnnounced = false;
    for (let i = 0; i < 4; i++) setTimeout(() => this.g.particles.explosion(this.x + rand(-14, 14), this.y + 6, this.z + rand(-14, 14), 2), i * 200);
    this.g.audio.explosion(2, this.g.vol(this.x, this.z));
    this.obj.clear();
    this.obj.add(M.makeRuin());
  }
}

/** taxi route from the hangar door to the runway threshold, and the strip's surface height */
export function taxiRoute(island: Island) {
  const y = Math.max(heightAt(island.x + 30, island.z), 3) + 0.5;
  const door = new THREE.Vector2(island.x - 40 + 22, island.z + 60);
  const apron = new THREE.Vector2(island.x - 4, island.z + 60);
  const threshold = new THREE.Vector2(island.x + 30 + Math.sin(0.15) * 118, island.z - 10 + Math.cos(0.15) * 118);
  return { path: [door, apron, threshold], y };
}

/** The Gullrest strip: bombs crater it, which grounds new launches until crews fill the holes. */
export class Runway extends Entity {
  ux = Math.sin(0.15); uz = Math.cos(0.15);
  craters = new THREE.Group();
  quietT = 0;     // time since the last hit: light damage is patched after a while
  repairT = 0;    // after it is closed
  constructor(g: Game, island: Island) {
    super(g);
    this.kind = 'runway'; this.label = 'Gullrest runway';
    this.structure = true; this.bombOnly = true; this.noBullets = true;
    this.hp = this.maxHp = 60;
    this.radius = 13; this.score = 600;
    this.obj = new THREE.Group();
    this.obj.add(this.craters);
    this.place(island.x + 30, island.z - 10, Math.max(heightAt(island.x + 30, island.z), 3) + 0.55);
  }
  /** distance from the centre line segment */
  private off(x: number, z: number) {
    const dx = x - this.x, dz = z - this.z;
    const t = clamp(dx * this.ux + dz * this.uz, -130, 130);
    return dist(dx, dz, this.ux * t, this.uz * t);
  }
  hitTest(x: number, z: number, r: number) { return this.off(x, z) < this.radius + r; }
  distTo(x: number, z: number) { return this.off(x, z); }
  private crater(x: number, z: number) {
    if (this.off(x, z) > this.radius + 2) return;
    const c = M.makeCrater();
    c.position.set(x - this.x, 0.12 + this.craters.children.length * 0.01, z - this.z);
    c.rotation.y = rand(0, 6);
    this.craters.add(c);
  }
  damage(amount: number, kind: 'bullet' | 'bomb' | 'blast', byPlayer = true) {
    if (kind === 'bomb' && this.g.lastBlast) this.crater(this.g.lastBlast.x, this.g.lastBlast.y);
    this.quietT = 0;
    super.damage(amount, kind, byPlayer);
  }
  update(dt: number) {
    if (this.g.state !== 'playing') return;
    if (this.alive) {
      // light damage gets patched if nobody bombs it for a while
      this.quietT += dt;
      if (this.hp < this.maxHp && this.quietT > 40) this.mend();
      return;
    }
    if (Math.random() < dt * 3 && this.craters.children.length) {
      const c = pick(this.craters.children);
      this.g.particles.smokePuff(this.x + c.position.x, this.y + 1, this.z + c.position.z, 3, 0.9, 5, 2);
    }
    this.repairT -= dt;
    if (this.repairT <= 0) {
      this.mend();
      this.alive = true; this.remove = false;
      this.g.comms.ticker(t('Gullrest runway repaired: launches resume'), 'alert');
      this.g.comms.say('control', 'Gullrest runway is back in service. Expect fighters again.', 1);
    }
  }
  private mend() { this.hp = this.maxHp; this.craters.clear(); }
  onDestroyed() {
    this.repairT = 50 / this.g.diff.prod;
    this.g.audio.explosion(1.4, this.g.vol(this.x, this.z));
  }
}

export class RadarStation extends Entity {
  constructor(g: Game, island: Island) {
    super(g);
    this.kind = 'radar'; this.label = 'Tern Rock Radar';
    this.structure = true;
    this.hp = this.maxHp = 45;
    this.radius = 10; this.score = 1500;
    this.obj = M.makeRadar();
    const cache = island as any;
    if (!cache._radarSpot) {
      cache._radarSpot = findLandSpot(island.x, island.z, 0, island.r * 0.4, 3, 30, 80, 14) ?? new THREE.Vector2(island.x, island.z);
      addFootprint(cache._radarSpot.x, cache._radarSpot.y, 14);
    }
    const s: THREE.Vector2 = cache._radarSpot;
    this.place(s.x, s.y);
  }
  update(dt: number) {
    if (!this.alive) { if (Math.random() < dt * 3) this.g.particles.smokePuff(this.x, this.y + 3, this.z, 4, 0.9, 8, 3); return; }
    this.obj.userData.dish.rotation.y += dt * 1.2;
    this.obj.userData.blink.visible = Math.sin(this.g.time * 5) > 0;
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    this.remove = false;
    this.obj.userData.dish.visible = false;
    this.obj.userData.blink.visible = false;
  }
}

// ----------------------------------------------------------------------------
// Civilians & ambient traffic

export class House extends Entity {
  constructor(g: Game, x: number, z: number) {
    super(g);
    this.team = 'civil';
    this.kind = 'house'; this.label = 'Village house';
    this.structure = true;
    this.hp = this.maxHp = 16;
    this.radius = 6; this.score = -300;
    this.obj = M.makeHouse();
    this.heading = rand(0, Math.PI * 2);
    this.place(x, z);
    this.y -= 0.5;
    this.sync();
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    this.remove = false;
    this.obj.clear();
    const r = M.makeRuin(); r.scale.setScalar(0.25); this.obj.add(r);
  }
}

/** Easter egg: a Combine prefab break room on Kiln Isle. Bombing it costs them their only coffee machine. */
export class BreakRoom extends Entity {
  constructor(g: Game, x: number, z: number) {
    super(g);
    this.kind = 'breakroom'; this.label = 'Prefab hut';
    this.structure = true;
    this.hp = this.maxHp = 10;
    this.radius = 7; this.score = 150;
    this.obj = M.makeBreakRoom();
    this.heading = rand(0, Math.PI * 2);
    this.place(x, z);
    this.y -= 0.5;
    this.sync();
  }
  onDestroyed(byPlayer: boolean) {
    super.onDestroyed(byPlayer);
    this.remove = false;
    this.obj.clear();
    const r = M.makeRuin(); r.scale.setScalar(0.22); this.obj.add(r);
    this.g.particles.explosion(this.x, this.y + 2, this.z, 0.8);
    if (byPlayer) setTimeout(() => this.g.comms.say('enemy', 'Who bombed the break room? That was the only coffee machine on the island!', 1), 1400);
  }
}

export class FishingBoat extends Entity {
  ax: number; az: number; ang = rand(0, Math.PI * 2); r = rand(30, 70); speedA = rand(0.05, 0.12);
  flee = 0;
  follow = false;
  constructor(g: Game, x: number, z: number) {
    super(g);
    this.team = 'civil';
    this.kind = 'fishing'; this.label = 'Fishing boat';
    this.ship = true;
    this.hp = this.maxHp = 10;
    this.radius = 6; this.score = -300;
    this.obj = M.makeFishingBoat();
    this.ax = x; this.az = z;
    this.place(x, z, 0);
  }
  update(dt: number) {
    if (this.follow) { this.ax = CARRIER_POS.x; this.az = CARRIER_POS.z; }
    this.ang += this.speedA * dt * (this.flee > 0 ? 3 : 1);
    if (this.flee > 0) this.flee -= dt;
    const nx = this.ax + Math.cos(this.ang) * this.r, nz = this.az + Math.sin(this.ang) * this.r;
    if (heightAt(nx, nz) < -4) {
      this.heading = angleTo(this.x, this.z, nx, nz);
      this.x = nx; this.z = nz;
    } else this.speedA = -this.speedA;
    this.y = Math.sin(this.g.time * 1.8 + this.ax) * 0.6;
    this.sync();
    this.obj.rotation.z = Math.sin(this.g.time * 1.4 + this.az) * 0.1;
    if (Math.random() < dt * 3) this.g.particles.wake(this.x, this.z, 1);
  }
}

export class Truck extends Entity {
  a: THREE.Vector2; b: THREE.Vector2; toB = true; speed = rand(14, 20); wait = rand(0, 4);
  constructor(g: Game, a: THREE.Vector2, b: THREE.Vector2) {
    super(g);
    this.kind = 'truck'; this.label = 'Supply truck';
    this.hp = this.maxHp = 6;
    this.radius = 5; this.score = 100;
    this.obj = M.makeTruck(pick([0x8a6a3a, 0x6a2a20, 0x4a4a4a]));
    this.a = a; this.b = b;
    this.place(a.x, a.y);
  }
  update(dt: number) {
    if (this.wait > 0) { this.wait -= dt; return; }
    const t = this.toB ? this.b : this.a;
    const d = dist(this.x, this.z, t.x, t.y);
    if (d < 4) { this.toB = !this.toB; this.wait = rand(2, 5); return; }
    this.heading = turnToward(this.heading, angleTo(this.x, this.z, t.x, t.y), dt * 3);
    this.x += Math.sin(this.heading) * this.speed * dt;
    this.z += Math.cos(this.heading) * this.speed * dt;
    this.y = Math.max(0.5, heightAt(this.x, this.z));
    this.sync();
  }
}
