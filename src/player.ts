import { t } from './i18n';
import * as THREE from 'three';
import type { Game } from './game';
import type { Input } from './input';
import { makeGunship } from './models';
import { ALT, CARRIER_POS, DECK_Y, heightAt, wrapCoord, wrapDelta, wrapDist, wrapAngleTo, ISLANDS } from './world';
import { clamp, lerp, rand, turnToward, wrapAngle, angleTo, dist } from './util';

export type PlayerState = 'flying' | 'landing' | 'landed' | 'crashing' | 'dead' | 'auto';

/** landing pad position; follows the moving carrier */
export const padPos = () => new THREE.Vector2(CARRIER_POS.x, wrapCoord(CARRIER_POS.z - 20));

/** somewhere the gunship can land: the carrier's deck (rearm and repair) or the Palm Cay forward pad (rearm only) */
export interface Pad { x: number; z: number; y: number; heading: number; carrier: boolean }
const cay = ISLANDS.find((i) => i.name === 'Palm Cay')!;
export const FORWARD_PAD = { x: cay.x + 6, z: cay.z - 4, get y() { return Math.max(heightAt(this.x, this.z), 0.5) + 0.6; } };
export function carrierPad(): Pad { const p = padPos(); return { x: p.x, z: p.y, y: DECK_Y, heading: Math.PI, carrier: true }; }
export function forwardPad(): Pad { return { x: FORWARD_PAD.x, z: FORWARD_PAD.z, y: FORWARD_PAD.y, heading: 0, carrier: false }; }

export class Player {
  obj: THREE.Group;
  x = CARRIER_POS.x; z = CARRIER_POS.z - 20; vx = 0; vz = 0;
  heading = Math.PI;
  alt = DECK_Y + 3;
  hp = 100; maxHp = 100;
  bombs = 9; maxBombs = 9;
  flares = 4; maxFlares = 4; flareCd = 0;
  /** turbo: seconds of boost left, and cooldown until it can fire again */
  turboT = 0; turboCd = 0; readonly TURBO_DUR = 2.5; readonly TURBO_CD = 9;
  state: PlayerState = 'landed';
  gunCd = 0; bombCd = 0; side = 1;
  invuln = 0;
  roll = 0; pitch = 0;
  crashT = 0;
  /** travel direction while going down: the pilot can still nudge it, the airframe itself spins */
  crashDir = 0; crashSpeed = 0;
  rearmT = 0;
  autoTarget: THREE.Vector2 | null = null;
  /** the pad being landed on or sat on */
  pad: Pad = carrierPad();
  /** rescued civilians aboard */
  passengers = 0;
  readonly cabin = 8;
  /** hovering low over a rescue site: the autopilot drops towards the ground */
  hoverLow = 0;
  light: THREE.SpotLight;
  lowHpWarnT = 0;
  constructor(private g: Game) {
    this.obj = makeGunship();
    this.obj.scale.setScalar(1.25);
    this.obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    this.light = new THREE.SpotLight(0xfff2d0, 0, 260, 0.38, 0.5, 1.2);
    this.light.position.set(0, -1, 5);
    this.light.target.position.set(0, -30, 55);
    this.light.layers.enable(1);
    this.obj.add(this.light, this.light.target);
    g.scene.add(this.obj);
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get targetable() { return (this.state === 'flying' || this.state === 'auto') && this.invuln <= 0 && this.g.state === 'playing'; }
  get onDeck() { return this.g.carrier.alive && Math.abs(wrapDelta(CARRIER_POS.x, this.x)) < 28 && Math.abs(wrapDelta(CARRIER_POS.z, this.z)) < 98; }
  get onForwardPad() { return wrapDist(this.x, this.z, FORWARD_PAD.x, FORWARD_PAD.z) < 26; }
  /** the pad under the gunship, if any */
  padHere(): Pad | null { return this.onDeck ? carrierPad() : this.onForwardPad ? forwardPad() : null; }
  /** where to respawn and where cinematics fly home to */
  basePad(): Pad { return this.g.carrier.alive ? carrierPad() : forwardPad(); }
  /** keep a moving pad's position current */
  private livePad(): Pad { return this.pad.carrier ? carrierPad() : forwardPad(); }

  /** height of the carrier's island superstructure (and its mast) at a world point; 0 elsewhere */
  carrierObstacle(x: number, z: number) {
    if (!this.g.carrier.alive) return 0;
    // carrier faces PI, so its local frame is the world frame mirrored
    const lx = -wrapDelta(CARRIER_POS.x, x), lz = -wrapDelta(CARRIER_POS.z, z);
    if (lx < 17 || lx > 33 || lz < -40 || lz > 0) return 0;
    if (lx > 19 && lx < 31 && lz > -30 && lz < -18) return 46; // mast and radar
    return 33;
  }
  /** highest ground under and just ahead of the gunship */
  terrainClearance() {
    let h = Math.max(heightAt(this.x, this.z), this.carrierObstacle(this.x, this.z));
    const look = [0.25, 0.5, 0.8];
    const at = (x: number, z: number) => Math.max(heightAt(x, z), this.carrierObstacle(x, z));
    for (const t of look) h = Math.max(h, at(wrapCoord(this.x + this.vx * t), wrapCoord(this.z + this.vz * t)));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; h = Math.max(h, at(wrapCoord(this.x + Math.sin(a) * 9), wrapCoord(this.z + Math.cos(a) * 9))); }
    return h;
  }

  startTurbo() {
    this.turboT = this.TURBO_DUR;
    this.turboCd = this.TURBO_DUR + this.TURBO_CD; // counts down through the boost and the recharge
    this.g.audio.turbo();
    this.g.rumble(0.4, 260);
    this.g.shake(0.25);
  }
  /** 0..1, 1 = ready */
  get turboCharge() { return this.turboT > 0 ? 0 : 1 - this.turboCd / this.TURBO_CD; }

  respawn() {
    const pad = this.basePad();
    this.pad = pad;
    this.x = pad.x; this.z = pad.z; this.vx = this.vz = 0;
    this.heading = pad.heading;
    this.alt = pad.y + 3;
    this.passengers = 0; this.hoverLow = 0;
    this.hp = this.maxHp;
    this.bombs = this.maxBombs;
    this.flares = this.maxFlares;
    this.turboT = 0; this.turboCd = 0;
    this.state = 'landed';
    this.invuln = 2;
    this.obj.visible = true;
    this.obj.rotation.set(0, this.heading, 0);
  }

  update(dt: number, inp: Input | null) {
    const g = this.g;
    const ud = this.obj.userData;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hoverLow = Math.max(0, this.hoverLow - dt * 0.8);
    // rotor animation always
    const rotorSpeed = this.state === 'dead' ? 0 : this.state === 'landed' && g.state !== 'playing' ? 14 : 30;
    ud.rotor.rotation.y += dt * rotorSpeed;
    ud.tail.rotation.x += dt * rotorSpeed * 1.5;

    if (this.state === 'crashing') { this.updateCrash(dt, inp); return; }
    if (this.state === 'dead') return;

    let thrust = 0, turn = 0, wantFire = false, wantBomb = false, wantFlare = false;
    if (inp && this.state !== 'auto') {
      wantFire = inp.fire; wantBomb = inp.bomb; wantFlare = inp.flare;
      if (inp.turbo && this.state === 'flying' && g.state === 'playing') {
        if (this.turboCd <= 0) this.startTurbo(); else g.hud.flashTurbo();
      }
      const classic = g.settings.controls === 'classic' && !inp.stickMode;
      if (classic) {
        thrust = clamp(inp.thrust, -1, 1); turn = clamp(inp.turn, -1, 1);
        this.heading += turn * 2.7 * dt;
        const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
        const acc = thrust > 0 ? 120 : 90;
        this.vx += fx * thrust * acc * dt; this.vz += fz * thrust * acc * dt;
      } else {
        // direct / dual-stick: left stick moves, right stick (when held) sets facing
        const [mx, mz] = g.screenToWorld(clamp(inp.moveX, -1, 1), clamp(inp.moveZ, -1, 1));
        const m = Math.hypot(mx, mz);
        const aim = inp.aim;
        const before = this.heading;
        if (aim) {
          const [ax, az] = g.screenToWorld(aim[0], aim[1]);
          this.heading = turnToward(this.heading, Math.atan2(ax, az), dt * 7);
        } else if (m > 0.1) this.heading = turnToward(this.heading, Math.atan2(mx, mz), dt * 4.5);
        // dt can be 0 on a repeated frame timestamp: 0/0 would poison roll with NaN and hide the gunship for good
        turn = dt > 0 ? clamp(wrapAngle(this.heading - before) / (dt * 4.5), -1, 1) : 0;
        if (m > 0.1) {
          this.vx += (mx / m) * Math.min(1, m) * 120 * dt;
          this.vz += (mz / m) * Math.min(1, m) * 120 * dt;
          thrust = Math.min(1, m);
        }
      }
    } else if (this.state === 'auto' && this.autoTarget) {
      const t = this.autoTarget;
      const d = wrapDist(this.x, this.z, t.x, t.y);
      const target = wrapAngleTo(this.x, this.z, t.x, t.y);
      this.heading = turnToward(this.heading, d < 8 ? Math.PI : target, dt * 1.8);
      const want = clamp(d * 0.6, 0, 60);
      const fx = Math.sin(target), fz = Math.cos(target);
      this.vx = lerp(this.vx, fx * want, dt * 1.5); this.vz = lerp(this.vz, fz * want, dt * 1.5);
      thrust = want / 60;
      if (d < 4 && this.speed < 12) { this.pad = this.basePad(); this.state = 'landing'; }
    }

    // turbo: strong push along the direction of travel (or the nose when hovering), higher speed cap
    this.turboCd = Math.max(0, this.turboCd - dt);
    if (this.turboT > 0) {
      this.turboT -= dt;
      const sp0 = this.speed;
      const dx = sp0 > 20 ? this.vx / sp0 : Math.sin(this.heading), dz = sp0 > 20 ? this.vz / sp0 : Math.cos(this.heading);
      this.vx += dx * 260 * dt; this.vz += dz * 260 * dt;
      if (Math.random() < dt * 50) {
        const bx = this.x - Math.sin(this.heading) * 8, bz = this.z - Math.cos(this.heading) * 8;
        g.particles.trail(bx, this.alt, bz, 0xffd9a0, 2.2);
        g.particles.flash(bx, this.alt, bz, 2.5, 0xffb060);
      }
    }
    if (this.state !== 'flying') this.turboT = Math.min(this.turboT, 0);

    // drag + speed cap
    const drag = this.state === 'landed' ? 6 : this.turboT > 0 ? 0.4 : 1.15;
    this.vx *= Math.max(0, 1 - drag * dt); this.vz *= Math.max(0, 1 - drag * dt);
    const sp = this.speed, max = this.turboT > 0 ? 200 : 110;
    // after a boost, bleed the extra speed off smoothly instead of snapping to the cap
    if (sp > max) { const f = this.turboT > 0 ? max / sp : Math.max(max / sp, 1 - dt * 2.2); this.vx *= f; this.vz *= f; }

    // ride along with the moving carrier while on (or settling onto) the deck
    if ((this.state === 'landed' || this.state === 'landing') && this.pad.carrier) {
      const nz = wrapCoord(this.z + g.carrier.dz);
      if (Math.abs(nz - (this.z + g.carrier.dz)) > 1) g.onPlayerWrap(0, nz - (this.z + g.carrier.dz));
      this.z = nz;
    }
    if (this.state === 'landed') {
      this.vx = this.vz = 0;
      if (inp && g.state === 'playing' && (Math.abs(thrust) > 0.2 || ((g.settings.controls === 'direct' || inp.stickMode) && Math.hypot(inp.moveX, inp.moveZ) > 0.2))) {
        this.state = 'flying';
        g.audio.whoosh(0.6);
      }
      // rearm & repair
      if (g.state === 'playing') {
        this.rearmT -= dt;
        if (this.rearmT <= 0 && (this.bombs < this.maxBombs || (this.hp < this.maxHp && this.pad.carrier) || this.flares < this.maxFlares)) {
          this.rearmT = 0.22;
          if (this.flares < this.maxFlares) this.flares++;
          if (this.bombs < this.maxBombs) { this.bombs++; g.audio.rearm(); }
          if (this.pad.carrier) this.hp = Math.min(this.maxHp, this.hp + 6);
          if (this.bombs === this.maxBombs && this.flares === this.maxFlares && !this.pad.carrier && this.hp < this.maxHp) g.comms.say('control', 'Bombs loaded at the forward pad. No repair crew there, so watch your hull.', 0, 'rearmed', 20);
          if (this.bombs === this.maxBombs && this.hp >= this.maxHp) g.comms.say('control', ['Kestrel, you are rearmed and refuelled. Good hunting.', 'Ordnance loaded. You are clear to lift.', 'Deck crew reports all green, Kestrel.'], 0, 'rearmed', 20);
        }
      }
    } else {
      this.x += this.vx * dt; this.z += this.vz * dt;
      const wx = wrapCoord(this.x), wz = wrapCoord(this.z);
      if (wx !== this.x || wz !== this.z) {
        g.onPlayerWrap(wx - this.x, wz - this.z);
        this.x = wx; this.z = wz;
      }
    }

    // landing on the carrier or the forward pad
    if (this.state === 'flying' && this.speed < 18 && Math.abs(thrust) < 0.1 && g.state === 'playing') {
      const here = this.padHere();
      if (here) { this.pad = here; this.state = 'landing'; }
    }
    if (this.state === 'landing') {
      if (!(this.pad.carrier ? this.onDeck : this.onForwardPad)) this.state = 'flying';
      // glide onto the marked pad (on the carrier: the deck centreline, facing the bow), then settle
      const pad = this.livePad();
      const dx = wrapDelta(this.x, pad.x), dz = wrapDelta(this.z, pad.z), d = Math.hypot(dx, dz);
      const k = Math.min(1, dt * 4), want = Math.min(55, d * 2.6);
      this.vx = lerp(this.vx, d > 0.01 ? (dx / d) * want : 0, k);
      this.vz = lerp(this.vz, d > 0.01 ? (dz / d) * want : 0, k);
      if (pad.carrier) this.heading = turnToward(this.heading, Math.PI, dt * 2.2);
      if (d < 3) { this.x += dx * Math.min(1, dt * 6); this.z += dz * Math.min(1, dt * 6); }
      // hold height until over the pad so the rotor never cuts through deck gear
      const over = clamp(1 - (d - 4) / 20, 0, 1);
      this.alt = Math.max(pad.y + 3, this.alt - dt * 18 * over);
      // never sink into the island tower while gliding past it
      const ob = Math.max(this.carrierObstacle(this.x, this.z), this.carrierObstacle(this.x + this.vx * 0.5, this.z + this.vz * 0.5));
      if (ob > 0) this.alt = Math.max(this.alt, lerp(this.alt, ob + 12, Math.min(1, dt * 6)));
      if (inp && Math.abs(thrust) > 0.2) this.state = 'flying';
      if (this.alt <= pad.y + 3.01) {
        this.state = 'landed';
        this.x = pad.x; this.z = pad.z; this.vx = this.vz = 0;
        if (g.state === 'playing') {
          g.comms.ticker(pad.carrier ? t('Kestrel on deck — rearming') : t('Kestrel down at the Palm Cay forward pad — rearming, no repairs'), 'good');
          if (this.bombs < this.maxBombs) g.comms.say('control', ['Welcome back, Kestrel. Rearming now.', 'Good to see you, Kestrel. Deck crew is loading bombs.'], 0, 'land', 30);
        }
        g.onLanded();
      }
    } else if (this.state === 'flying' || this.state === 'auto') {
      // terrain following: climb over peaks automatically (the player never manages height)
      const clear = this.terrainClearance() + 14;
      const want = this.hoverLow > 0 ? lerp(Math.max(ALT, clear), Math.max(heightAt(this.x, this.z), 0) + 9, this.hoverLow) : Math.max(ALT, clear);
      this.alt = lerp(this.alt, want, dt * (want > this.alt ? 5 : 1.6));
    }

    // weapons
    this.gunCd -= dt; this.bombCd -= dt; this.flareCd -= dt;
    const canShoot = this.state === 'flying' && g.state === 'playing';
    if (canShoot && wantFire && this.gunCd <= 0) {
      this.gunCd = 0.085;
      this.side = -this.side;
      const a = this.heading + rand(-0.03, 0.03);
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const ox = Math.cos(this.heading) * this.side * 4.3, oz = -Math.sin(this.heading) * this.side * 4.3;
      const sx = this.x + ox + fx * 3, sz = this.z + oz + fz * 3;
      g.fire({ kind: 'bullet', team: 'player', x: sx, y: this.alt - 1, z: sz, vx: Math.sin(a) * 340 + this.vx * 0.5, vz: Math.cos(a) * 340 + this.vz * 0.5, life: 0.72, dmg: 3, y0: this.alt - 1, y1: 8, dur: 0.72 });
      g.particles.flash(sx + fx * 2, this.alt - 1, sz + fz * 2, 1.6);
      g.audio.gun(0.6);
      g.stats.shots++;
    }
    if (canShoot && wantBomb) {
      if (this.bombs > 0 && this.bombCd <= 0) {
        this.bombCd = 0.3;
        this.bombs--;
        g.fire({ kind: 'bomb', team: 'player', x: this.x, y: this.alt - 3, z: this.z, vx: this.vx * 0.7, vy: -2, vz: this.vz * 0.7, life: 4, dmg: 34, y0: 0, y1: 0, dur: 0 });
        g.audio.bombDrop();
        g.stats.bombs++;
        if (this.bombs === 0) g.comms.say('pilot', ['Winchester on bombs. Heading home.', "Out of bombs. Heading back to the Meridian."], 0, 'nobombs', 30);
      } else if (this.bombs === 0) g.hud.flashBombs();
    }

    if (canShoot && wantFlare) {
      if (this.flares > 0 && this.flareCd <= 0) {
        this.flareCd = 1;
        this.flares--;
        const fooled = g.dropFlares(this.x, this.z, this.vx, this.vz, this.heading);
        if (fooled > 0) g.comms.say('pilot', ['Flares, flares!', "Popping flares!"], 0, 'flare', 8);
        if (this.flares === 0) g.comms.say('pilot', "That's the last of my flares.", 0, 'noflare', 40);
      } else if (this.flares === 0) g.hud.flashFlares();
    }

    // visual attitude
    const fwdSpeed = this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
    const sideSpeed = this.vx * Math.cos(this.heading) - this.vz * Math.sin(this.heading);
    this.pitch = lerp(this.pitch, clamp(fwdSpeed / 96, -0.5, 1) * 0.28 + thrust * 0.06, dt * 4);
    this.roll = lerp(this.roll, clamp(-turn * 0.35 + sideSpeed / 200, -0.5, 0.5), dt * 4);
    const bob = this.state === 'landed' ? 0 : Math.sin(g.time * 2.2) * 0.5;
    this.obj.position.set(this.x, this.alt + bob, this.z);
    this.obj.rotation.set(0, this.heading, 0);
    if (!Number.isFinite(this.pitch)) this.pitch = 0;
    if (!Number.isFinite(this.roll)) this.roll = 0;
    ud.body.rotation.set(this.pitch, 0, this.roll);
    this.obj.visible = this.invuln <= 0 || Math.floor(this.invuln * 10) % 2 === 0;

    // downwash on water
    const ground = heightAt(this.x, this.z);
    if (this.state !== 'landed' && Math.random() < dt * 12) {
      if (ground < 0 && !this.onDeck && !this.onForwardPad) g.particles.wake(this.x + rand(-10, 10), this.z + rand(-10, 10), 2.4);
    }
    // damage smoke
    if (this.hp < 45 && Math.random() < dt * (12 - this.hp / 5)) g.particles.smokePuff(this.x, this.alt + 2, this.z, 1.6, 0.9, 3, 1.5);
    if (this.hp < 30 && this.state === 'flying') {
      this.lowHpWarnT -= dt;
      if (this.lowHpWarnT <= 0) { this.lowHpWarnT = 1.2; g.audio.warn(); }
    }
    // searchlight at night
    this.light.intensity = g.env.night * 900;
  }

  damage(amount: number) {
    if (!this.targetable || this.g.cheats.god) return;
    this.hp -= amount * this.g.diff.enemyDmg;
    this.g.audio.hitPlayer();
    this.g.hud.hurt();
    this.g.musicHeat = 6;
    this.g.shake(0.4);
    this.g.rumble(0.35 + amount / 40, 120);
    this.g.particles.sparks(this.x, this.alt, this.z, 4);
    if (this.hp < 35) this.g.comms.say('pilot', ["I'm hit bad. Gotta get back to the boat!", "Taking heavy fire!", "Hull's breached. Losing hydraulics!"], 1, 'lowhp', 20);
    if (this.hp <= 0) this.crash();
  }

  crash() {
    this.hp = 0;
    this.g.rumble(1, 450);
    this.state = 'crashing';
    this.crashT = 0;
    // keep the momentum: the pilot gets a few seconds of sluggish steering to pick where the wreck comes down
    this.crashDir = this.speed > 5 ? Math.atan2(this.vx, this.vz) : this.heading;
    this.crashSpeed = clamp(this.speed, 30, 75);
    this.g.comms.say('pilot', ["Mayday, mayday! Kestrel's going down!", "I'm going down. Mayday!"], 2);
    this.g.particles.explosion(this.x, this.alt, this.z, 0.8);
    this.g.audio.explosion(1, 1);
  }

  /** limited control while going down: turn slowly, ease the speed up or down a little; no guns, no bombs */
  private crashSteer(dt: number, inp: Input | null) {
    if (!inp || this.g.state !== 'playing') return;
    const g = this.g, rate = 1.3; // rad/s, about half of normal
    const classic = g.settings.controls === 'classic' && !inp.stickMode;
    let push = 0;
    if (classic) {
      this.crashDir += clamp(inp.turn, -1, 1) * rate * dt;
      push = clamp(inp.thrust, -1, 1);
    } else {
      const [mx, mz] = g.screenToWorld(clamp(inp.moveX, -1, 1), clamp(inp.moveZ, -1, 1));
      const m = Math.hypot(mx, mz);
      if (m > 0.15) {
        const want = Math.atan2(mx, mz);
        this.crashDir = turnToward(this.crashDir, want, rate * dt);
        // stick along the travel direction speeds up, against it slows down
        push = Math.cos(wrapAngle(want - this.crashDir)) * Math.min(1, m);
      }
    }
    this.crashSpeed = clamp(this.crashSpeed + push * 22 * dt, 22, 80);
  }

  private updateCrash(dt: number, inp: Input | null) {
    const g = this.g;
    this.crashT += dt;
    this.crashSteer(dt, inp);
    // wobble: the damaged airframe fights the pilot
    this.crashDir += Math.sin(this.crashT * 5.3) * 0.35 * dt;
    // about 3 s from cruise height to the sea
    this.alt -= dt * (4 + this.crashT * 3.6);
    this.vx = Math.sin(this.crashDir) * this.crashSpeed; this.vz = Math.cos(this.crashDir) * this.crashSpeed;
    this.x += this.vx * dt; this.z += this.vz * dt;
    const wx = wrapCoord(this.x), wz = wrapCoord(this.z);
    if (wx !== this.x || wz !== this.z) { g.onPlayerWrap(wx - this.x, wz - this.z); this.x = wx; this.z = wz; }
    // the airframe spins slowly (lost tail rotor) while the wreck travels where the pilot points it
    this.heading += dt * (2.2 + this.crashT * 0.8);
    this.obj.position.set(this.x, this.alt, this.z);
    this.obj.rotation.set(0, this.heading, 0);
    this.obj.userData.body.rotation.z = Math.sin(this.crashT * 3) * 0.35;
    this.obj.userData.body.rotation.x = Math.min(0.5, this.crashT * 0.18);
    if (Math.random() < dt * 40) g.particles.smokePuff(this.x, this.alt, this.z, 2, 0.95, 2, 2);
    if (Math.random() < dt * 30) g.particles.fire(this.x, this.alt, this.z, 1.5);
    const ground = Math.max(0, heightAt(this.x, this.z));
    // ship decks stop the fall too, so a wreck can be put onto a gunboat or the Leviathan
    const deck = this.alt < 12 && g.entities.some((e) => e.alive && e.ship && e.team === 'enemy' && e.hitTest(this.x, this.z, 2));
    if (this.alt <= ground + 1 || deck) {
      this.state = 'dead';
      this.obj.visible = false;
      this.obj.userData.body.rotation.set(0, 0, 0);
      const y = deck ? this.alt : ground + 1;
      this.g.particles.explosion(this.x, y, this.z, 1.6, ground <= 0 && !deck);
      this.g.audio.explosion(1.6, 1);
      this.g.shake(1);
      g.crashImpact(this.x, y, this.z);
      this.g.onPlayerDied();
    }
  }
}
