// Island life: trees, villagers, birds, cranes, lighthouses, docks and harbour traffic.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from './game';
import * as M from './models';
import type { Role } from './people';
import { isSkinHidden } from './ludo-models';
import { ISLANDS, heightAt, findLandSpot, Island, addFootprint, footprintFree } from './world';
import { rand, dist, angleTo, turnToward, pick } from './util';

/** merge all meshes of a group into one mesh per material (cheap static scenery) */
export function bakeStatic(root: THREE.Object3D): THREE.Group {
  root.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || isSkinHidden(m)) return;
    const geo = m.geometry.clone();
    // quantized (Ludo) models store int16 positions/normals; widen to float before baking world positions in
    for (const k of Object.keys(geo.attributes)) {
      const a = geo.getAttribute(k) as THREE.BufferAttribute;
      if (a.array instanceof Float32Array && !a.normalized) continue;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
      geo.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
    }
    geo.applyMatrix4(m.matrixWorld);
    const g2 = geo.index ? geo.toNonIndexed() : geo;
    const mat = m.material as THREE.Material;
    const keepUv = !!(mat as THREE.MeshLambertMaterial).map;
    for (const k of Object.keys(g2.attributes)) if (k !== 'position' && k !== 'normal' && !(keepUv && k === 'uv')) g2.deleteAttribute(k);
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g2);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of byMat) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

interface Walker { obj: THREE.Object3D; hx: number; hz: number; tx: number; tz: number; wait: number; flee: number; speed: number }
interface Flock { birds: THREE.Object3D[]; cx: number; cz: number; r: number; ang: number; speed: number; alt: number; scatter: number }

export class Ambient {
  walkers: Walker[] = [];
  flocks: Flock[] = [];
  cranes: THREE.Object3D[] = [];
  lighthouses: THREE.Object3D[] = [];
  palms: THREE.Object3D[] = [];
  constructor(private g: Game) {
    const statics = new THREE.Group();
    for (const isl of ISLANDS) {
      // vegetation
      const n = Math.floor(isl.r * 0.35);
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0, isl.r * 1.05);
        const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
        const h = heightAt(x, z);
        if (h < 1.2) continue;
        if (this.nearStructures(x, z) || !footprintFree(x, z, 5)) continue;
        let t: THREE.Object3D;
        if (h < 5) t = M.makePalm();
        else if (h < 30) t = Math.random() < 0.6 ? M.makePine() : M.makePalm();
        else continue;
        t.position.set(x, h - 0.3, z);
        t.rotation.y = rand(0, 6);
        statics.add(t);
      }
      // rocks on peaks
      for (const p of isl.peaks) for (let i = 0; i < 4; i++) {
        const x = p.x + rand(-p.r, p.r) * 0.5, z = p.z + rand(-p.r, p.r) * 0.5;
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(3, 7), 0), M.mat(0x77716a));
        rock.position.set(x, heightAt(x, z), z);
        rock.rotation.set(rand(0, 3), rand(0, 3), 0);
        statics.add(rock);
      }
    }
    g.scene.add(bakeStatic(statics));
  }

  nearStructures(x: number, z: number) {
    for (const e of this.g.entities) if (e.structure && dist(x, z, e.x, e.z) < e.radius + 12) return true;
    return false;
  }

  /** called after structures exist: villages people, harbour cranes, lighthouses, birds */
  populate() {
    const g = this.g;
    for (const isl of ISLANDS) {
      if (isl.port) {
        // dock + crane at each port
        const dock = M.makeDock(50);
        const dx = isl.x - isl.port.x, dz = isl.z - isl.port.y;
        dock.rotation.y = Math.atan2(dx, dz);
        dock.position.set(isl.port.x + Math.sin(dock.rotation.y) * 6, 1.5, isl.port.y + Math.cos(dock.rotation.y) * 6);
        g.scene.add(dock);
        const cs = findLandSpot(isl.port.x + dx * 0.15, isl.port.y + dz * 0.15, 0, 50, 1, 10, 40, 6);
        if (cs) {
          addFootprint(cs.x, cs.y, 5);
          const c = M.makeCrane();
          c.position.set(cs.x, heightAt(cs.x, cs.y), cs.y);
          c.userData.speed = rand(0.15, 0.35) * (Math.random() < 0.5 ? 1 : -1);
          g.scene.add(c);
          this.cranes.push(c);
        }
      }
      if (isl.lighthouse) {
        // lighthouse on the outer coast
        let best: THREE.Vector2 | null = null;
        for (let i = 0; i < 30 && !best; i++) {
          const a = rand(0, Math.PI * 2);
          for (let r = isl.r * 1.2; r > 0; r -= 6) {
            const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
            if (heightAt(x, z) > 2.5) { best = new THREE.Vector2(x, z); break; }
          }
        }
        if (best) {
          const lh = M.makeLighthouse();
          lh.position.set(best.x, heightAt(best.x, best.y) - 0.5, best.y);
          g.scene.add(lh);
          this.lighthouses.push(lh);
        }
      }
      // birds
      const flock: Flock = { birds: [], cx: isl.x, cz: isl.z, r: isl.r * rand(0.6, 1.2), ang: rand(0, 6), speed: rand(0.08, 0.16) * (Math.random() < 0.5 ? 1 : -1), alt: rand(42, 60), scatter: 0 };
      const nb = Math.floor(rand(4, 9));
      for (let i = 0; i < nb; i++) {
        const b = M.makeBird();
        b.userData.off = new THREE.Vector3(rand(-14, 14), rand(-4, 4), rand(-14, 14));
        g.scene.add(b);
        flock.birds.push(b);
      }
      this.flocks.push(flock);
    }
    // villagers near houses, workers near foundries
    const houses = g.entities.filter((e) => e.kind === 'house');
    for (const h of houses) {
      if (Math.random() < 0.55) this.addWalker(h.x, h.z, undefined, 'villager');
    }
    for (const f of g.factories) for (let i = 0; i < 4; i++) this.addWalker(f.x, f.z, pick([0xd35400, 0xf39c12]), 'worker');
  }

  addWalker(x: number, z: number, color?: number, role: Role = 'villager') {
    const p = M.makePerson(color, role);
    const s = findLandSpot(x, z, 10, 40, 1, 30, 10);
    if (!s) return;
    p.position.set(s.x, heightAt(s.x, s.y), s.y);
    this.g.scene.add(p);
    this.walkers.push({ obj: p, hx: x, hz: z, tx: s.x, tz: s.y, wait: rand(0, 4), flee: 0, speed: rand(3, 5) });
  }

  /** villagers run from explosions, birds scatter */
  scare(x: number, z: number, r = 90) {
    for (const w of this.walkers) if (dist(x, z, w.obj.position.x, w.obj.position.z) < r) {
      w.flee = 4;
      const a = angleTo(x, z, w.obj.position.x, w.obj.position.z);
      w.tx = w.obj.position.x + Math.sin(a) * 40; w.tz = w.obj.position.z + Math.cos(a) * 40;
    }
    for (const f of this.flocks) if (dist(x, z, f.cx, f.cz) < f.r + r) f.scatter = 3;
  }

  update(dt: number) {
    const g = this.g, t = g.time, night = g.env.night;
    for (const w of this.walkers) {
      const o = w.obj;
      if (w.wait > 0 && w.flee <= 0) { w.wait -= dt; M.posePerson(o, 'idle', t + w.speed * 7); continue; }
      w.flee = Math.max(0, w.flee - dt);
      const dx = w.tx - o.position.x, dz = w.tz - o.position.z, d = Math.hypot(dx, dz);
      if (d < 1.5) {
        const s = findLandSpot(w.hx, w.hz, 5, 45, 1, 30, 4);
        if (s) { w.tx = s.x; w.tz = s.y; }
        w.wait = rand(1, 6);
        continue;
      }
      const sp = w.speed * (w.flee > 0 ? 2.8 : 1);
      const nx = o.position.x + (dx / d) * sp * dt, nz = o.position.z + (dz / d) * sp * dt;
      const h = heightAt(nx, nz);
      if (h < 0.8) { w.tx = w.hx; w.tz = w.hz; continue; }
      o.position.set(nx, h + Math.abs(Math.sin(t * 10 * (w.flee > 0 ? 2 : 1) + nx)) * 0.4, nz);
      o.rotation.y = Math.atan2(dx, dz);
      M.posePerson(o, w.flee > 0 ? 'run' : 'walk', t * (w.flee > 0 ? 14 : w.speed * 2.2) + w.hx);
    }
    for (const f of this.flocks) {
      f.ang += f.speed * dt * (f.scatter > 0 ? 3 : 1);
      f.scatter = Math.max(0, f.scatter - dt);
      const cx = f.cx + Math.cos(f.ang) * f.r, cz = f.cz + Math.sin(f.ang) * f.r;
      const heading = f.ang + (f.speed > 0 ? Math.PI : 0);
      for (const b of f.birds) {
        const off = b.userData.off as THREE.Vector3;
        const spread = 1 + f.scatter * 1.5;
        b.position.set(cx + off.x * spread, f.alt + off.y + Math.sin(t + off.x) * 2 + f.scatter * 6, cz + off.z * spread);
        b.rotation.y = -heading;
        const flap = Math.sin(t * (f.scatter > 0 ? 22 : 9) + b.userData.phase) * 0.6;
        b.userData.pl.rotation.z = flap; b.userData.pr.rotation.z = -flap;
      }
    }
    for (const c of this.cranes) c.userData.arm.rotation.y = Math.sin(t * c.userData.speed) * 2.2;
    for (const lh of this.lighthouses) {
      lh.userData.beamPivot.rotation.y = t * 0.8;
      (lh.userData.beam.material as THREE.MeshBasicMaterial).opacity = night * 0.22;
    }
  }
}

export function villageSites(isl: Island, count: number): THREE.Vector2[] {
  const center = findLandSpot(isl.x, isl.z, isl.r * 0.3, isl.r * 0.7, 1.8, 12, 60, 20) ?? findLandSpot(isl.x, isl.z, 0, isl.r * 0.8, 1.6, 14, 60, 8) ?? new THREE.Vector2(isl.x, isl.z);
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < count * 4 && out.length < count; i++) {
    const s = findLandSpot(center.x, center.y, 0, 55, 1.6, 16, 6, 8);
    if (s && out.every((o) => o.distanceTo(s) > 14)) { out.push(s); addFootprint(s.x, s.y, 6); }
  }
  return out;
}

export { turnToward };
