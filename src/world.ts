import * as THREE from 'three';
import { clamp, lerp, smoothstep, fbm, vnoise } from './util';

export interface Peak { x: number; z: number; r: number; h: number }
export interface Island {
  name: string;
  x: number; z: number; r: number;
  plateau: number; seed: number;
  peaks: Peak[];
  factory?: boolean;
  /** foundry here only in this operation and later */
  factoryOp?: number;
  village?: boolean;
  airfield?: boolean;
  radar?: boolean;
  lighthouse?: boolean;
  shipyard?: boolean;
  port?: THREE.Vector2;
}

export const WORLD_HALF = 2700;
export const PLAY_HALF = WORLD_HALF;
/** the map is a torus: flying off one edge brings you out on the opposite edge */
export const WRAP = WORLD_HALF * 2;
export function wrapCoord(v: number) { return ((((v + WORLD_HALF) % WRAP) + WRAP) % WRAP) - WORLD_HALF; }
/** shortest signed delta from a to b across the wrapped map */
export function wrapDelta(a: number, b: number) { let d = b - a; if (d > WORLD_HALF) d -= WRAP; else if (d < -WORLD_HALF) d += WRAP; return d; }
export function wrapAngleTo(fx: number, fz: number, tx: number, tz: number) { return Math.atan2(wrapDelta(fx, tx), wrapDelta(fz, tz)); }
export function wrapDist(ax: number, az: number, bx: number, bz: number) { return Math.hypot(wrapDelta(ax, bx), wrapDelta(az, bz)); }
export const ALT = 30;            // fixed flight altitude of the gunship
/** the carrier steams north up a clear lane at x = LANE_X; this vector is updated live */
export const LANE_X = 0;
export const CARRIER_START_Z = 2100;
export const CARRIER_SPEED = 7;
export const CARRIER_POS = new THREE.Vector3(LANE_X, 0, CARRIER_START_Z);
export const DECK_Y = 12;

// Original map: the "Cinder Reach" archipelago, split by a deep north-south channel (the carrier lane).
export const ISLANDS: Island[] = [
  { name: 'Ashgrove', x: -1100, z: 1000, r: 270, plateau: 7, seed: 1.3, peaks: [{ x: -1210, z: 920, r: 115, h: 26 }], factory: true, village: true },
  { name: 'Kiln Isle', x: 1050, z: 800, r: 240, plateau: 6, seed: 2.7, peaks: [{ x: 1130, z: 740, r: 100, h: 32 }], factory: true },
  { name: 'Saltmarrow', x: -1700, z: -250, r: 310, plateau: 8, seed: 4.1, peaks: [{ x: -1810, z: -350, r: 135, h: 34 }], factory: true, village: true },
  { name: "Magnate's Anvil", x: -820, z: -700, r: 380, plateau: 9, seed: 0.6, peaks: [{ x: -960, z: -860, r: 170, h: 58 }, { x: -700, z: -830, r: 110, h: 36 }], factory: true, shipyard: true },
  { name: 'Gullrest', x: 1500, z: -500, r: 280, plateau: 6, seed: 3.3, peaks: [{ x: 1630, z: -610, r: 80, h: 18 }], factory: true, airfield: true },
  { name: 'Cobalt Key', x: -900, z: -1750, r: 250, plateau: 7, seed: 5.2, peaks: [{ x: -980, z: -1830, r: 100, h: 28 }], factory: true },
  { name: 'Tern Rock', x: 1100, z: -1700, r: 200, plateau: 6, seed: 6.6, peaks: [{ x: 1150, z: -1770, r: 80, h: 26 }], village: true, radar: true, lighthouse: true },
  { name: 'Palm Cay', x: -520, z: 350, r: 80, plateau: 3, seed: 7.1, peaks: [] },
  { name: 'Little Moss', x: 560, z: 1650, r: 75, plateau: 3, seed: 8.4, peaks: [] },
  { name: 'Weir Holm', x: -2050, z: 1100, r: 105, plateau: 4, seed: 9.9, peaks: [{ x: -2050, z: 1120, r: 50, h: 12 }], village: true, factoryOp: 2 },
  { name: 'Brightwater', x: 2050, z: 450, r: 125, plateau: 4, seed: 10.7, peaks: [], village: true, lighthouse: true, factoryOp: 2 },
  { name: 'Skerry', x: 2000, z: -1850, r: 80, plateau: 3, seed: 11.2, peaks: [] },
  { name: 'Heron Bank', x: -2050, z: -1450, r: 95, plateau: 4, seed: 12.5, peaks: [] },
  { name: 'Lowtide', x: 560, z: -2150, r: 120, plateau: 4, seed: 13.8, peaks: [], village: true, factoryOp: 3 },
  { name: 'Saltspit', x: -560, z: 2150, r: 95, plateau: 4, seed: 14.2, peaks: [], village: true, lighthouse: true },
  { name: 'Gannet Isle', x: 1850, z: 1950, r: 115, plateau: 4, seed: 15.6, peaks: [{ x: 1880, z: 1980, r: 50, h: 14 }], village: true, factoryOp: 3 },
  { name: 'Driftwood', x: -1850, z: 2000, r: 100, plateau: 3, seed: 16.9, peaks: [] },
  { name: 'Elder Isle', x: 2200, z: -1000, r: 100, plateau: 4, seed: 17.3, peaks: [] },
  { name: 'Moth Rock', x: 600, z: 100, r: 70, plateau: 3, seed: 18.8, peaks: [] },
];

function islandHeight(isl: Island, x: number, z: number): number {
  const dx = x - isl.x, dz = z - isl.z;
  const d0 = Math.hypot(dx, dz);
  if (d0 > isl.r * 1.45) return -16;
  const a = Math.atan2(dz, dx);
  const rr = isl.r * (1 + 0.12 * Math.sin(3 * a + isl.seed) + 0.07 * Math.sin(5 * a + isl.seed * 2.3) + 0.04 * Math.sin(11 * a + isl.seed * 0.7));
  const d = d0 / rr;
  const t = clamp((1 - d) / 0.32, 0, 1);
  const s = t * t * (3 - 2 * t);
  let h = lerp(-16, isl.plateau, s) + fbm(x * 0.013 + isl.seed, z * 0.013) * 3.5 * s;
  for (const p of isl.peaks) {
    const pd = Math.hypot(x - p.x, z - p.z) / p.r;
    if (pd < 1) h += p.h * smoothstep(1, 0, pd) * s * (0.85 + 0.15 * vnoise(x * 0.05, z * 0.05));
  }
  return h;
}

export function heightAt(x: number, z: number): number {
  let h = -16;
  for (const isl of ISLANDS) {
    const ih = islandHeight(isl, x, z);
    if (ih > h) h = ih;
  }
  return h;
}

export function islandAt(x: number, z: number): Island | null {
  for (const isl of ISLANDS) if (Math.hypot(x - isl.x, z - isl.z) < isl.r * 1.3 && heightAt(x, z) > 0) return isl;
  return null;
}

/** find a dry, reasonably flat spot near (x,z) */
// ---------------------------------------------------------------------------
// Structure footprints: buildings register a circle (or a capsule for the runway) so that
// randomly placed structures never overlap. `dynamic` ones (defences) are cleared per mission.
interface Footprint { x: number; z: number; r: number; bx?: number; bz?: number; dynamic?: boolean }
const FOOTPRINTS: Footprint[] = [];
export function addFootprint(x: number, z: number, r: number, opts: { bx?: number; bz?: number; dynamic?: boolean } = {}) {
  FOOTPRINTS.push({ x, z, r, ...opts });
}
export function clearDynamicFootprints() {
  for (let i = FOOTPRINTS.length - 1; i >= 0; i--) if (FOOTPRINTS[i].dynamic) FOOTPRINTS.splice(i, 1);
}
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}
export function footprintFree(x: number, z: number, r: number) {
  for (const f of FOOTPRINTS) {
    const d = f.bx === undefined ? Math.hypot(x - f.x, z - f.z) : segDist(x, z, f.x, f.z, f.bx, f.bz!);
    if (d < f.r + r) return false;
  }
  return true;
}
export function allFootprints() { return FOOTPRINTS; }

/** a random flat land spot; with `clear` > 0 it also keeps that radius free of registered structures */
export function findLandSpot(cx: number, cz: number, rMin: number, rMax: number, minH = 1.8, maxH = 20, tries = 40, clear = 0): THREE.Vector2 | null {
  for (let i = 0; i < tries; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = lerp(rMin, rMax, Math.random());
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < minH || h > maxH) continue;
    if (clear > 0 && !footprintFree(x, z, clear)) continue;
    const slope = Math.abs(heightAt(x + 6, z) - h) + Math.abs(heightAt(x, z + 6) - h);
    if (slope > 4) continue;
    return new THREE.Vector2(x, z);
  }
  return null;
}

/** march from island centre toward a direction until deep water */
export function coastPoint(isl: Island, dirX: number, dirZ: number, depth = -7, extra = 24): THREE.Vector2 {
  const l = Math.hypot(dirX, dirZ) || 1;
  dirX /= l; dirZ /= l;
  let r = 0;
  while (r < isl.r * 2 && heightAt(isl.x + dirX * r, isl.z + dirZ * r) > depth) r += 4;
  r += extra;
  return new THREE.Vector2(isl.x + dirX * r, isl.z + dirZ * r);
}

// ---------------------------------------------------------------------------
// Terrain + water meshes

export function buildTerrain(): THREE.Mesh {
  const size = WORLD_HALF * 2, seg = 380;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const sandWet = new THREE.Color(0xa89870), sand = new THREE.Color(0xe6d49b), grass1 = new THREE.Color(0x67a84c),
    grass2 = new THREE.Color(0x4d8a3b), scrub = new THREE.Color(0x7a8a45), rock = new THREE.Color(0x8b8576), peak = new THREE.Color(0xc9c4b6),
    deep = new THREE.Color(0x3a6a7a);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const n = vnoise(x * 0.04, z * 0.04);
    if (h < -9) c.copy(deep);
    else if (h < 0.2) c.copy(deep).lerp(sandWet, smoothstep(-9, 0.2, h));
    else if (h < 2.2) c.copy(sand);
    else if (h < 14) c.copy(grass1).lerp(grass2, n * 0.5 + 0.5);
    else if (h < 28) c.copy(scrub).lerp(rock, smoothstep(14, 28, h));
    else c.copy(rock).lerp(peak, smoothstep(34, 55, h));
    c.offsetHSL(0, 0, n * 0.03);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export class Water {
  mesh: THREE.Mesh;
  uniforms = {
    uTime: { value: 0 },
    uRain: { value: 0 },
    uSky: { value: new THREE.Color(0x9fd0ee) },
    uDepth: { value: null as THREE.DataTexture | null },
  };
  constructor(segments = 240) {
    const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, segments, segments);
    geo.rotateX(-Math.PI / 2);
    this.uniforms.uDepth.value = Water.bakeDepth(384);
    const mat = new THREE.MeshPhongMaterial({ color: 0xffffff, transparent: true, shininess: 140, specular: 0xbfdcef });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      // Every wave number is a whole multiple of K = 2*PI/5400 (with integer direction vectors) so the
      // surface tiles exactly across the wrapped map edges.
      const waves = /* glsl */ `
        uniform float uTime; uniform float uRain;
        varying vec3 vWPos; varying vec3 vWaveN;
        const float K = 0.00116355;
        // dir (integer), k multiple, amplitude, speed
        void wave(vec2 p, vec2 d, float n, float A, float w, inout float h, inout vec2 g) {
          float k = n * K; float ph = dot(p, d) * k + uTime * w;
          h += A * sin(ph); g += A * k * cos(ph) * d;
        }`;
      shader.vertexShader = waves + '\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec2 p = position.xz; float h = 0.0; vec2 g = vec2(0.0);
         float amp = 1.0 + uRain * 0.7;
         wave(p, vec2(1.0, 0.0), 18.0, 1.1 * amp, 1.3, h, g);
         wave(p, vec2(0.0, 1.0), 23.0, 0.9 * amp, 1.05, h, g);
         wave(p, vec2(1.0, 1.0), 39.0, 0.35 * amp, 2.1, h, g);
         wave(p, vec2(2.0, -1.0), 31.0, 0.45 * amp, 1.6, h, g);
         wave(p, vec2(-1.0, 3.0), 29.0, 0.25 * amp, 2.4, h, g);
         transformed.y += h;
         vWPos = vec3(p.x, h, p.y);
         vWaveN = normalize(vec3(-g.x, 1.0, -g.y));`,
      );
      shader.fragmentShader = /* glsl */ `
        uniform float uTime; uniform float uRain; uniform vec3 uSky; uniform sampler2D uDepth;
        varying vec3 vWPos; varying vec3 vWaveN;
        const float K = 0.00116355;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // smooth value noise on a 12.5-unit lattice that repeats every 432 cells (= the 5400 map)
        float vn(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          float a = hash(mod(i, 432.0)), b = hash(mod(i + vec2(1.0, 0.0), 432.0));
          float c = hash(mod(i + vec2(0.0, 1.0), 432.0)), d = hash(mod(i + vec2(1.0, 1.0), 432.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        // small ripples: gradient of a few short sine waves (tiling multiples again)
        vec2 ripples(vec2 p) {
          vec2 g = vec2(0.0);
          vec2 d0 = vec2(3.0, 1.0), d1 = vec2(-1.0, 2.0), d2 = vec2(2.0, -3.0), d3 = vec2(-3.0, -2.0);
          float t = uTime;
          float m = vn(p / 12.5) * 6.2831;
          g += d0 * cos(dot(p, d0) * K * 110.0 + t * 2.3 + m) * 0.022;
          g += d1 * cos(dot(p, d1) * K * 170.0 + t * 2.9 - m) * 0.018;
          g += d2 * cos(dot(p, d2) * K * 90.0 - t * 1.9 + m * 0.5) * 0.016;
          g += d3 * cos(dot(p, d3) * K * 140.0 + t * 3.4) * 0.012;
          return g * (0.6 + 0.8 * vn(p / 25.0 + 17.0)) * (1.0 + uRain * 1.4);
        }
        // expanding rings where raindrops land (6-unit cells divide the 5400 map evenly)
        vec2 rainRings(vec2 p) {
          vec2 cell = floor(p / 6.0), f = fract(p / 6.0) - 0.5;
          float r = hash(cell);
          vec2 off = vec2(hash(cell + 7.1), hash(cell + 3.3)) * 0.5 - 0.25;
          float ph = fract(uTime * (0.8 + r * 0.6) + r);
          vec2 v = (f - off) * 6.0; float d = length(v);
          float ring = sin((d - ph * 2.6) * 6.0) * smoothstep(0.9, 0.0, abs(d - ph * 2.6)) * (1.0 - ph);
          return d > 0.001 ? v / d * ring * 0.6 : vec2(0.0);
        }
      ` + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 duv = (vWPos.xz + ${WORLD_HALF.toFixed(1)}) / ${(WORLD_HALF * 2).toFixed(1)};
          float shallow = texture2D(uDepth, duv).r;
          vec3 deep = mix(vec3(0.035, 0.24, 0.40), vec3(0.10, 0.20, 0.26), uRain * 0.6);
          vec3 mid = vec3(0.07, 0.45, 0.62), shoal = vec3(0.22, 0.72, 0.70);
          vec3 wc = mix(deep, mid, smoothstep(0.0, 0.55, shallow));
          wc = mix(wc, shoal, smoothstep(0.55, 0.92, shallow));
          // surf: bands that roll toward the beach, broken up by noise
          float surfN = vn(vWPos.xz / 12.5 + 40.0) * 0.6;
          float band = sin(shallow * 34.0 - uTime * 2.2 + surfN * 6.0) * 0.5 + 0.5;
          float foam = smoothstep(0.80, 0.97, shallow) * smoothstep(0.55, 0.9, band);
          foam = max(foam, smoothstep(0.955, 1.0, shallow));
          // whitecaps on wave crests, more in a storm
          float capN = vn(vWPos.xz / 12.5 + vec2(uTime * 0.07, uTime * 0.04));
          foam = max(foam, smoothstep(0.74 - uRain * 0.08, 0.86, capN) * smoothstep(0.8, 2.2 + uRain, vWPos.y) * (0.12 + uRain * 0.55));
          diffuseColor.rgb = mix(wc, vec3(0.94, 0.97, 1.0), foam);
          diffuseColor.a = mix(0.93, 0.62, smoothstep(0.5, 0.97, shallow)) + foam * 0.3;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 rg = ripples(vWPos.xz) + rainRings(vWPos.xz) * uRain;
          vec3 wn = normalize(vWaveN + vec3(-rg.x, 0.0, -rg.y));
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`)
        .replace('#include <opaque_fragment>', `
          float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          outgoingLight = mix(outgoingLight, uSky * (0.85 + 0.15 * (1.0 - foam)), clamp(fres * 0.7 + 0.08, 0.0, 0.75) * (1.0 - foam));
          #include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
  }
  /** shoreline map: 0 = open sea, 1 = waterline. Lets the shader tint shallows and draw surf. */
  static bakeDepth(n: number) {
    const data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -WORLD_HALF + ((i + 0.5) / n) * WORLD_HALF * 2, z = -WORLD_HALF + ((j + 0.5) / n) * WORLD_HALF * 2;
      const h = heightAt(x, z);
      const s = clamp((h + 16) / 16, 0, 1);
      const k = (j * n + i) * 4;
      data[k] = Math.round(s * 255); data[k + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }
  update(t: number, rain = 0, sky?: THREE.Color) {
    this.uniforms.uTime.value = t;
    this.uniforms.uRain.value = rain;
    if (sky) this.uniforms.uSky.value.copy(sky);
  }
}

// ---------------------------------------------------------------------------
// Day / night

export class Environment {
  sun = new THREE.DirectionalLight(0xffffff, 2.2);
  hemi = new THREE.HemisphereLight(0xbfe3ff, 0x50603a, 1.1);
  time = 0.3; // 0 midnight, .25 dawn, .5 noon, .75 dusk
  dayLength = 600;
  night = 0;
  frozen = false;
  private fogColor = new THREE.Color();
  clearColor = new THREE.Color(0x9fd0ee);
  constructor(private scene: THREE.Scene) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = -420; s.right = 420; s.top = 420; s.bottom = -420; s.near = 10; s.far = 1600;
    this.sun.shadow.bias = -0.0008;
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0x9fd0ee, 700, 1900);
  }
  update(dt: number, focus: THREE.Vector3, rain = 0, flash = 0) {
    if (!this.frozen) this.time = (this.time + dt / this.dayLength) % 1;
    const ang = (this.time - 0.25) * Math.PI * 2; // 0 at dawn, PI/2 at noon
    const elev = Math.sin(ang) + 0.3; // biased so nights are shorter than days
    const day = smoothstep(-0.15, 0.25, elev);
    const golden = smoothstep(0.45, 0.05, Math.abs(elev)) * smoothstep(-0.2, 0.05, elev);
    this.night = 1 - day;
    const sunDir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.max(0.3, Math.abs(Math.sin(ang))), 0.45).normalize();
    this.sun.position.copy(focus).addScaledVector(sunDir, 700);
    this.sun.target.position.copy(focus);
    const sunCol = new THREE.Color(0xfff4e0).lerp(new THREE.Color(0xff9a4a), golden);
    const moonCol = new THREE.Color(0x8aa6ff);
    this.sun.color.copy(sunCol).lerp(moonCol, this.night);
    this.sun.intensity = lerp(0.55, 2.3, day);
    this.hemi.intensity = lerp(0.55, 1.15, day);
    this.hemi.color.set(0xbfe3ff).lerp(new THREE.Color(0x34406e), this.night);
    this.hemi.groundColor.set(0x50603a).lerp(new THREE.Color(0x1a1f30), this.night);
    this.fogColor.set(0x9fd0ee).lerp(new THREE.Color(0xf2a36b), golden * 0.7 * (1 - rain)).lerp(new THREE.Color(0x76848f), rain * 0.75).lerp(new THREE.Color(0x0d1430), this.night);
    // storm: dimmer sun, flatter light, closer fog; lightning lights everything up for a moment
    this.sun.intensity *= 1 - rain * 0.6;
    this.hemi.intensity *= 1 - rain * 0.2;
    this.hemi.intensity += flash * 2.2;
    this.fogColor.lerp(new THREE.Color(0xdde6ff), flash * 0.5);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = lerp(700, 420, rain); fog.far = lerp(1900, 1250, rain);
    fog.color.copy(this.fogColor);
    this.clearColor.copy(this.fogColor);
  }
}

// ---------------------------------------------------------------------------
// Ship navigation grid (A*) so convoys and the dreadnought sail around islands

const CELL = 30;
const GN = Math.ceil((WORLD_HALF * 2) / CELL);
let navWater: Uint8Array | null = null;

function buildNav() {
  navWater = new Uint8Array(GN * GN);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const x = -WORLD_HALF + (i + 0.5) * CELL, z = -WORLD_HALF + (j + 0.5) * CELL;
    let ok = heightAt(x, z) < -6;
    if (ok) for (const [ox, oz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) if (heightAt(x + ox, z + oz) > -4) { ok = false; break; }
    navWater[j * GN + i] = ok ? 1 : 0;
  }
}

function cellOf(x: number, z: number): [number, number] {
  return [clamp(Math.floor((x + WORLD_HALF) / CELL), 0, GN - 1), clamp(Math.floor((z + WORLD_HALF) / CELL), 0, GN - 1)];
}
function nearestWater(i: number, j: number): [number, number] {
  if (navWater![j * GN + i]) return [i, j];
  for (let r = 1; r < 20; r++)
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= GN || b >= GN) continue;
      if (navWater![b * GN + a]) return [a, b];
    }
  return [i, j];
}

export function seaClear(ax: number, az: number, bx: number, bz: number) {
  const l = Math.hypot(bx - ax, bz - az);
  const n = Math.ceil(l / 10);
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    if (heightAt(lerp(ax, bx, t), lerp(az, bz, t)) > -4.5) return false;
  }
  return true;
}

const pathCache = new Map<string, THREE.Vector2[]>();
export function findSeaPath(from: THREE.Vector2, to: THREE.Vector2): THREE.Vector2[] {
  if (!navWater) buildNav();
  const key = `${Math.round(from.x)},${Math.round(from.y)}>${Math.round(to.x)},${Math.round(to.y)}`;
  const cached = pathCache.get(key);
  if (cached) return cached.map((v) => v.clone());
  const [si, sj] = nearestWater(...cellOf(from.x, from.y));
  const [ti, tj] = nearestWater(...cellOf(to.x, to.y));
  const N = GN * GN;
  const g = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const start = sj * GN + si, goal = tj * GN + ti;
  g[start] = 0;
  // binary heap
  const heap: number[] = [start];
  const f = new Float32Array(N).fill(Infinity);
  const hfn = (idx: number) => Math.hypot((idx % GN) - ti, Math.floor(idx / GN) - tj);
  f[start] = hfn(start);
  const push = (n: number) => {
    heap.push(n);
    let k = heap.length - 1;
    while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = () => {
    const top = heap[0]; const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last; let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1; let m = k;
        if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
        if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
        if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const cur = pop();
    if (closed[cur]) continue;
    if (cur === goal) break;
    closed[cur] = 1;
    const ci = cur % GN, cj = Math.floor(cur / GN);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
      const n = nj * GN + ni;
      if (!navWater![n] || closed[n]) continue;
      const cost = g[cur] + (di && dj ? 1.414 : 1);
      if (cost < g[n]) { g[n] = cost; came[n] = cur; f[n] = cost + hfn(n); push(n); }
    }
  }
  const pts: THREE.Vector2[] = [];
  if (came[goal] === -1 && goal !== start) { pts.push(from.clone(), to.clone()); }
  else {
    let c = goal;
    const raw: THREE.Vector2[] = [];
    while (c !== -1) { raw.push(new THREE.Vector2(-WORLD_HALF + ((c % GN) + 0.5) * CELL, -WORLD_HALF + (Math.floor(c / GN) + 0.5) * CELL)); c = came[c]; }
    raw.reverse();
    raw[0] = from.clone(); raw[raw.length - 1] = to.clone();
    // string pulling
    let anchor = 0;
    pts.push(raw[0]);
    while (anchor < raw.length - 1) {
      let k = raw.length - 1;
      while (k > anchor + 1 && !seaClear(raw[anchor].x, raw[anchor].y, raw[k].x, raw[k].y)) k--;
      pts.push(raw[k]);
      anchor = k;
    }
  }
  pathCache.set(key, pts.map((v) => v.clone()));
  return pts;
}
