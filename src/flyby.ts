// Title-screen flyby: a gunship flies a loop through the nearby islands while the camera cuts between
// a handful of shots (chase, a fixed camera it roars past, a tracking side shot, a high crane shot).
import * as THREE from 'three';
import { makeGunship } from './models';
import { heightAt } from './world';
import { clamp, lerp, wrapAngle } from './util';

// hand-placed loop: over Palm Cay, along Ashgrove's coast, across the carrier lane, past Kiln Isle and Moth Rock,
// round the edge of Magnate's Anvil and back
const ROUTE: [number, number][] = [
  [-520, 350], [-780, 760], [-420, 1180], [150, 1150], [820, 980], [980, 560],
  [620, 130], [180, -160], [-380, -330], [-700, -60],
];
const SPEED = 72;
const SHOT_LEN = 7.5;
const UP = new THREE.Vector3(0, 1, 0);

type Shot = 'chase' | 'flypast' | 'side' | 'crane';
const SHOTS: Shot[] = ['chase', 'flypast', 'side', 'crane'];

export class MenuFlyby {
  obj: THREE.Group;
  private curve: THREE.CatmullRomCurve3;
  private len: number;
  private s = 0;           // distance along the loop
  private y = 40;
  private heading = 0;
  private bank = 0;
  private shotT = 0;
  private shotI = 0;
  private fixed = new THREE.Vector3();
  private sideSign = 1;

  constructor(scene: THREE.Scene) {
    this.obj = makeGunship();
    this.obj.visible = false;
    scene.add(this.obj);
    this.curve = new THREE.CatmullRomCurve3(ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
    this.len = this.curve.getLength();
    this.startShot();
  }

  hide() { this.obj.visible = false; }

  private at(s: number) {
    const u = (((s / this.len) % 1) + 1) % 1;
    return this.curve.getPointAt(u);
  }
  /** cruise height: skims the sea, climbs over island terrain */
  private cruise() {
    let h = 0;
    for (const d of [0, 25, 50]) {
      const p = this.at(this.s + d);
      h = Math.max(h, heightAt(p.x, p.z));
    }
    return Math.max(28, h + 24);
  }

  private startShot() {
    const shot = SHOTS[this.shotI % SHOTS.length];
    this.sideSign = Math.random() < 0.5 ? -1 : 1;
    if (shot === 'flypast') {
      // a camera placed beside the route, about four seconds ahead, low to the water
      const ahead = this.at(this.s + SPEED * 3.8), next = this.at(this.s + SPEED * 3.8 + 10);
      const dx = next.x - ahead.x, dz = next.z - ahead.z, n = Math.hypot(dx, dz) || 1;
      const side = 55 * this.sideSign;
      const cx = ahead.x - (dz / n) * side, cz = ahead.z + (dx / n) * side;
      this.fixed.set(cx, Math.max(10, heightAt(cx, cz) + 10), cz);
    }
  }

  update(dt: number, clock: number, camPos: THREE.Vector3, camTarget: THREE.Vector3) {
    this.obj.visible = true;
    dt = Math.min(dt, 0.1);
    this.s += SPEED * dt;
    const p = this.at(this.s), q = this.at(this.s + 8);
    const want = Math.atan2(q.x - p.x, q.z - p.z);
    const turn = wrapAngle(want - this.heading);
    this.heading = dt > 0 ? this.heading + turn * Math.min(1, dt * 6) : want;
    this.bank = lerp(this.bank, clamp(-turn * 6, -0.55, 0.55), Math.min(1, dt * 3));
    this.y = lerp(this.y, this.cruise() + Math.sin(clock * 0.7) * 2, Math.min(1, dt * 1.5));
    const o = this.obj;
    o.position.set(p.x, this.y, p.z);
    o.rotation.set(0, 0, 0);
    o.rotateY(this.heading);
    o.rotateX(0.12);           // nose down in forward flight
    o.rotateZ(this.bank);
    const ud = o.userData;
    if (ud.rotor) ud.rotor.rotation.y += dt * 30;
    if (ud.tail) ud.tail.rotation.x += dt * 45;

    // camera
    this.shotT += dt;
    if (this.shotT > SHOT_LEN) { this.shotT = 0; this.shotI++; this.startShot(); }
    const shot = SHOTS[this.shotI % SHOTS.length], k = this.shotT / SHOT_LEN;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = fz, rz = -fx; // to the gunship's right
    const heli = o.position;
    if (shot === 'chase') {
      // low behind, drifting from one side to the other
      const side = lerp(-18, 18, k) * this.sideSign;
      camPos.set(heli.x - fx * 46 + rx * side, heli.y + 9, heli.z - fz * 46 + rz * side);
      camTarget.set(heli.x + fx * 30, heli.y + 2, heli.z + fz * 30);
    } else if (shot === 'flypast') {
      camPos.copy(this.fixed);
      camTarget.copy(heli);
    } else if (shot === 'side') {
      // keeps pace beside it, slowly swinging round towards the nose
      const a = lerp(-0.35, 0.55, k) * this.sideSign;
      const sx = rx * this.sideSign, sz = rz * this.sideSign;
      const ox = sx * Math.cos(a) + fx * Math.sin(a), oz = sz * Math.cos(a) + fz * Math.sin(a);
      camPos.set(heli.x + ox * 62, heli.y + 5, heli.z + oz * 62);
      camTarget.set(heli.x + fx * 6, heli.y, heli.z + fz * 6);
    } else {
      // high crane shot that sinks towards it
      const h = lerp(150, 70, k);
      camPos.set(heli.x - fx * 90 + rx * 40 * this.sideSign, heli.y + h, heli.z - fz * 90 + rz * 40 * this.sideSign);
      camTarget.set(heli.x + fx * 50, heli.y - 10, heli.z + fz * 50);
    }
    // never below the waves or inside a hill
    camPos.y = Math.max(camPos.y, heightAt(camPos.x, camPos.z) + 6, 4);
    // the title panel sits on the left: aim left of the action so the gunship lands in the right third
    const dir = new THREE.Vector3().subVectors(camTarget, camPos);
    const right = new THREE.Vector3().crossVectors(dir, UP).normalize();
    const d = camPos.distanceTo(heli);
    this.frameShift = innerWidth > innerHeight ? 0.4 : 0;
    camTarget.addScaledVector(right, -d * this.frameShift);
  }
  /** fraction of the distance to shift the aim; 0 on narrow portrait screens where the menu fills the width */
  frameShift = 0.4;
}
