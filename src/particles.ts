import * as THREE from 'three';
import { rand } from './util';
import { ludoActive } from './ludo-models';

interface P {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  s0: number; s1: number;
  c0: THREE.Color; c1: THREE.Color;
  grav: number; drag: number;
  rot: number;
}

class Pool {
  mesh: THREE.InstancedMesh;
  ps: P[] = [];
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  private alpha?: THREE.InstancedBufferAttribute;
  private qz = new THREE.Quaternion();
  private zAxis = new THREE.Vector3(0, 0, 1);
  /** camera orientation for camera-facing soft sprites (Ludo look); null = classic 3D chunks */
  billboard: THREE.Quaternion | null = null;
  constructor(scene: THREE.Scene, private max: number, material: THREE.Material, geo: THREE.BufferGeometry, soft = false) {
    if (soft) {
      // per-particle opacity so soft sprites fade in and out instead of popping
      this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(max).fill(1), 1);
      this.alpha.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aAlpha', this.alpha);
      material.onBeforeCompile = (sh) => {
        sh.vertexShader = 'attribute float aAlpha;\nvarying float vAlpha;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
        sh.fragmentShader = 'varying float vAlpha;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a *= vAlpha;\n#include <dithering_fragment>');
      };
    }
    this.mesh = new THREE.InstancedMesh(geo, material, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    // translucent effects draw in the late (water) pass so the sea doesn't tint them
    if ((material as THREE.Material).transparent) this.mesh.layers.set(1);
    scene.add(this.mesh);
  }
  add(p: P) {
    if (this.ps.length >= this.max) this.ps.shift();
    this.ps.push(p);
  }
  update(dt: number) {
    const ps = this.ps;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy -= p.grav * dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vy *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.grav > 0 && p.y < 0) { p.y = 0; p.vy = 0; p.life = Math.min(p.life, 0.2); }
      ps[w++] = p;
    }
    ps.length = w;
    for (let i = 0; i < w; i++) {
      const p = ps[i];
      const t = 1 - p.life / p.max;
      const s = p.s0 + (p.s1 - p.s0) * t;
      this.dummy.position.set(p.x, p.y, p.z);
      if (this.billboard) this.dummy.quaternion.copy(this.billboard).multiply(this.qz.setFromAxisAngle(this.zAxis, p.rot + t * 0.6));
      else this.dummy.rotation.set(p.rot, p.rot * 1.3, 0);
      if (this.alpha) this.alpha.setX(i, Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.45));
      this.dummy.scale.setScalar(Math.max(0.001, s));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.col.copy(p.c0).lerp(p.c1, t);
      this.mesh.setColorAt(i, this.col);
    }
    this.mesh.count = w;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    if (this.alpha) this.alpha.needsUpdate = true;
  }
  clear() { this.ps.length = 0; this.mesh.count = 0; }
}

const C = (h: number) => new THREE.Color(h);

export class Particles {
  glow: Pool;
  smoke: Pool;
  debris: Pool;
  /** soft camera-facing sprites (used with the Ludo models) instead of faceted chunks */
  readonly soft = ludoActive();
  constructor(scene: THREE.Scene) {
    if (this.soft) {
      const quad = () => new THREE.PlaneGeometry(2.4, 2.4);
      this.glow = new Pool(scene, 1400, new THREE.MeshBasicMaterial({ map: softTex('glow'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), quad(), true);
      this.smoke = new Pool(scene, 1800, new THREE.MeshLambertMaterial({ map: softTex('smoke'), transparent: true, depthWrite: false }), quad(), true);
      this.debris = new Pool(scene, 500, new THREE.MeshLambertMaterial({ color: 0xffffff }), new THREE.TetrahedronGeometry(0.8, 0));
      return;
    }
    const ico = new THREE.IcosahedronGeometry(1, 0);
    this.glow = new Pool(scene, 1400, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), ico);
    this.smoke = new Pool(scene, 1800, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.85, depthWrite: false }), ico);
    this.debris = new Pool(scene, 500, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), new THREE.BoxGeometry(1, 1, 1));
  }
  /** soft sprites face this camera */
  setCamera(cam: THREE.Camera) { if (this.soft) this.glow.billboard = this.smoke.billboard = cam.quaternion; }
  update(dt: number) { this.glow.update(dt); this.smoke.update(dt); this.debris.update(dt); }
  clear() { this.glow.clear(); this.smoke.clear(); this.debris.clear(); }

  private p(o: Partial<P> & { x: number; y: number; z: number }): P {
    const p = { vx: 0, vy: 0, vz: 0, life: 1, max: 1, s0: 1, s1: 1, c0: C(0xffffff), c1: C(0xffffff), grav: 0, drag: 0, rot: rand(0, 6), ...o } as P;
    p.max = p.life;
    return p;
  }

  explosion(x: number, y: number, z: number, scale = 1, water = false) {
    const n = Math.floor(14 * scale + 6);
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(8, 40) * scale;
      this.glow.add(this.p({ x, y: y + rand(0, 3), z, vx: Math.cos(a) * sp, vy: rand(5, 30) * scale, vz: Math.sin(a) * sp, life: rand(0.35, 0.8), s0: rand(3, 6) * scale, s1: 0.2, c0: C(0xffe08a), c1: C(0xff3a10), drag: 3 }));
    }
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(3, 16) * scale;
      this.smoke.add(this.p({ x: x + rand(-3, 3), y: y + rand(0, 4), z: z + rand(-3, 3), vx: Math.cos(a) * sp, vy: rand(6, 20) * scale, vz: Math.sin(a) * sp, life: rand(1.2, 2.6) * Math.sqrt(scale), s0: rand(2, 4) * scale, s1: rand(6, 11) * scale, c0: C(0x3a3330), c1: C(0x9a948e), drag: 1.5 }));
    }
    for (let i = 0; i < n / 2; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(10, 45) * scale;
      this.debris.add(this.p({ x, y: y + 2, z, vx: Math.cos(a) * sp, vy: rand(20, 55) * scale, vz: Math.sin(a) * sp, life: rand(0.8, 1.6), s0: rand(0.4, 1.2) * scale, s1: 0.3, c0: C(0x2a2522), c1: C(0x1a1a1a), grav: 70 }));
    }
    if (water) this.splash(x, z, scale * 1.4);
  }

  flash(x: number, y: number, z: number, size = 4, color = 0xfff0b0) {
    this.glow.add(this.p({ x, y, z, life: 0.08, s0: size, s1: size * 0.5, c0: C(color), c1: C(color) }));
  }

  splash(x: number, z: number, scale = 1) {
    const n = Math.floor(10 * scale + 4);
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 12) * scale;
      this.smoke.add(this.p({ x, y: 1, z, vx: Math.cos(a) * sp, vy: rand(20, 45) * scale, vz: Math.sin(a) * sp, life: rand(0.6, 1.2), s0: rand(1.2, 2.5) * scale, s1: 0.4, c0: C(0xffffff), c1: C(0xbfe8ff), grav: 60 }));
    }
  }

  /** a bomb hitting open water: a tall white column, a low ring of spray and drifting mist (no fire) */
  waterBlast(x: number, z: number, scale = 1) {
    for (let i = 0; i < 26 * scale; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1, 7) * scale;
      this.smoke.add(this.p({ x: x + rand(-2, 2), y: 1, z: z + rand(-2, 2), vx: Math.cos(a) * sp, vy: rand(40, 75) * scale, vz: Math.sin(a) * sp, life: rand(1, 1.6), s0: rand(2, 3.5) * scale, s1: rand(0.6, 1.2) * scale, c0: C(0xffffff), c1: C(0xd8f0ff), grav: 55 }));
    }
    for (let i = 0; i < 22 * scale; i++) {
      const a = (i / (22 * scale)) * Math.PI * 2 + rand(-0.1, 0.1), sp = rand(22, 36) * scale;
      this.smoke.add(this.p({ x, y: 1, z, vx: Math.cos(a) * sp, vy: rand(8, 18) * scale, vz: Math.sin(a) * sp, life: rand(0.7, 1.1), s0: rand(1.5, 2.5) * scale, s1: 0.5, c0: C(0xffffff), c1: C(0xbfe8ff), grav: 50, drag: 1.2 }));
    }
    for (let i = 0; i < 8 * scale; i++) {
      this.smoke.add(this.p({ x: x + rand(-6, 6), y: rand(2, 10), z: z + rand(-6, 6), vx: rand(-3, 3), vy: rand(1, 4), vz: rand(-3, 3), life: rand(1.6, 2.6), s0: rand(4, 6) * scale, s1: rand(9, 13) * scale, c0: C(0xeef8ff), c1: C(0xa8cfe0), drag: 0.8 }));
    }
  }

  smokePuff(x: number, y: number, z: number, size = 3, dark = 0.5, rise = 8, life = 3) {
    const c = new THREE.Color().setScalar(0.15 + (1 - dark) * 0.7);
    this.smoke.add(this.p({ x: x + rand(-1, 1), y, z: z + rand(-1, 1), vx: rand(-2, 2) + 4, vy: rise * rand(0.7, 1.3), vz: rand(-2, 2) - 2, life: life * rand(0.8, 1.2), s0: size * 0.6, s1: size * 2.2, c0: c, c1: c.clone().offsetHSL(0, 0, 0.25), drag: 0.3 }));
  }

  fire(x: number, y: number, z: number, size = 2) {
    this.glow.add(this.p({ x: x + rand(-size, size), y, z: z + rand(-size, size), vy: rand(6, 14), life: rand(0.3, 0.7), s0: size * rand(0.8, 1.4), s1: 0.2, c0: C(0xffc04a), c1: C(0xd02a08), drag: 0.5 }));
  }

  sparks(x: number, y: number, z: number, n = 5) {
    for (let i = 0; i < n; i++)
      this.glow.add(this.p({ x, y, z, vx: rand(-30, 30), vy: rand(5, 30), vz: rand(-30, 30), life: rand(0.15, 0.35), s0: 0.8, s1: 0.1, c0: C(0xfff4c0), c1: C(0xff8a20), grav: 50 }));
  }

  wake(x: number, z: number, size = 2) {
    this.smoke.add(this.p({ x: x + rand(-1, 1), y: 0.6, z: z + rand(-1, 1), life: 1.4, s0: size * 0.6, s1: size * 1.3, c0: C(0xf4fbff), c1: C(0x5fa8c8), rot: 0 }));
  }

  trail(x: number, y: number, z: number, color = 0xdddddd, size = 1.2) {
    this.smoke.add(this.p({ x, y, z, life: 0.7, s0: size, s1: size * 2, c0: C(color), c1: C(0x888888) }));
  }

  firework(x: number, y: number, z: number) {
    const cols = [0xff4040, 0x40ff80, 0x4080ff, 0xffe040, 0xff40ff, 0x40ffff, 0xffffff];
    const c0 = C(cols[Math.floor(Math.random() * cols.length)]);
    const c1 = C(cols[Math.floor(Math.random() * cols.length)]);
    for (let i = 0; i < 60; i++) {
      const u = rand(-1, 1), a = rand(0, Math.PI * 2), r = Math.sqrt(1 - u * u), sp = rand(30, 40);
      this.glow.add(this.p({ x, y, z, vx: Math.cos(a) * r * sp, vy: u * sp, vz: Math.sin(a) * r * sp, life: rand(1.2, 1.8), s0: 1.6, s1: 0.3, c0, c1, grav: 12, drag: 1.2 }));
    }
  }
}

/** canvas-drawn sprite textures: a soft glow, and a billowy smoke puff */
function softTex(kind: 'glow' | 'smoke') {
  const n = 128, cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const x = cv.getContext('2d')!;
  const blob = (cx: number, cy: number, r: number, a: number) => {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.45})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, n, n);
  };
  if (kind === 'glow') blob(n / 2, n / 2, n / 2, 1);
  else {
    blob(n / 2, n / 2, n * 0.42, 0.75);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5, d = n * (0.12 + Math.random() * 0.12);
      blob(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, n * (0.16 + Math.random() * 0.1), 0.5);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
