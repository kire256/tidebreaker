// Optional "Ludo" model set: textured 3D models generated with Ludo.ai that stand in for the
// procedural low-poly geometry in models.ts. The classic geometry is always built first; when the
// Ludo set is active, skin() hides the classic meshes (moves them to an unrendered layer) and puts the
// loaded model in the same spot, scaled to the classic footprint. Animated parts (rotors, radar dishes,
// lighthouse beams...) can be kept so gameplay code that moves them still works.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { store } from './util';
import FITS from './ludo/fits.json';

export type ModelSet = 'classic' | 'ludo';
// new key so everyone moves to the upgraded default once (the old key defaulted to classic)
const KEY = 'tidebreaker.modelSet';
const HIDDEN_LAYER = 31;

/** model set chosen in Options (upgraded by default when the build includes it) (or forced with ?models=ludo / ?models=classic) */
export function modelSet(): ModelSet {
  const q = new URLSearchParams(location.search).get('models');
  if (q === 'ludo' || q === 'classic') return q;
  return store.get(KEY, import.meta.env.VITE_TB_MODELS || 'ludo') === 'ludo' ? 'ludo' : 'classic';
}
export function setModelSet(s: ModelSet) { store.set(KEY, s); }
/** true when the build includes Ludo models at all */
export const ludoAvailable = Object.keys(import.meta.glob('./ludo/*.glb')).length > 0;

/** per-model fit tweaks: yaw turns the model so its nose points +z; fit picks how it's sized */
interface Cut { y: number; z?: number; r?: number }
interface Fit { cut?: Cut; rotor?: { y: number; z: number; r: number }; mirror?: boolean; deck?: number; deckY?: number; yaw?: number; fit?: 'long' | 'width' | 'height' | 'area'; scale?: number; dy?: number; dz?: number; pivot?: number[] }

const cache = new Map<string, THREE.Object3D>();
let active = false;
export const ludoActive = () => active;

function bytesOf(dataUrl: string): ArrayBuffer {
  // the artifact viewer's CSP blocks fetch() of data: URLs, so decode by hand
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** GLTFLoader turns embedded textures into blob: URLs and fetches them; decode straight from the bytes instead */
function noUrlTextures(parser: any) {
  if (typeof createImageBitmap === 'undefined') return { name: 'tb_no_url_textures' };
  parser.loadImageSource = function (sourceIndex: number) {
    if (this.sourceCache[sourceIndex] !== undefined) return this.sourceCache[sourceIndex].then((t: THREE.Texture) => t.clone());
    const def = this.json.images[sourceIndex];
    const p = this.getDependency('bufferView', def.bufferView).then(async (bv: ArrayBuffer) => {
      const bmp = await createImageBitmap(new Blob([bv], { type: def.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const tex = new THREE.Texture(bmp as any);
      tex.needsUpdate = true;
      tex.userData.mimeType = def.mimeType;
      return tex;
    });
    this.sourceCache[sourceIndex] = p;
    return p;
  };
  return { name: 'tb_no_url_textures' };
}

/** load every Ludo model (call before the world is built). Resolves false if none could load. */
export async function loadLudoModels(onProgress?: (done: number, total: number) => void): Promise<boolean> {
  const files = import.meta.glob('./ludo/*.glb', { query: '?inline', import: 'default' });
  const entries = Object.entries(files);
  const loader = new GLTFLoader();
  loader.register(noUrlTextures);
  let done = 0;
  await Promise.all(entries.map(async ([path, get]) => {
    const key = path.replace(/^.*\/(.*)\.glb$/, '$1');
    try {
      const url = (await get()) as string;
      const gltf = await loader.parseAsync(bytesOf(url), '');
      cache.set(key, normalize(gltf.scene, (FITS as Record<string, Fit>)[key] ?? {}));
    } catch (e) { console.warn('ludo model failed', key, e); }
    onProgress?.(++done, entries.length);
  }));
  active = cache.size > 0;
  return active;
}

/** centre the model on x/z, rest it on y=0, turn it nose-to-+z, and swap to cheap Lambert materials */
function normalize(scene: THREE.Object3D, fit: Fit) {
  const root = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(scene);
  inner.rotation.y = fit.yaw ?? 0;
  if (fit.mirror) inner.scale.x = -1;
  root.add(inner);
  const mats = new Map<THREE.Material, THREE.Material>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    const swap = (old: THREE.Material) => {
      let n = mats.get(old);
      if (!n) {
        const s = old as THREE.MeshStandardMaterial;
        if (s.map) s.map.colorSpace = THREE.SRGBColorSpace;
        n = new THREE.MeshLambertMaterial({ map: s.map ?? null, color: s.map ? 0xffffff : (s.color ?? new THREE.Color(0x888888)), normalMap: s.normalMap ?? null, side: s.side });
        mats.set(old, n);
      }
      return n;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
  root.updateMatrixWorld(true);
  if (fit.cut) cutAbove(root, fit.cut);
  const b = new THREE.Box3().setFromObject(root);
  const c = b.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -b.min.y, -c.z);
  root.updateMatrixWorld(true);
  root.userData.size = b.getSize(new THREE.Vector3());
  root.userData.fit = fit;
  return root;
}

/** drop triangles whose centre is above cut.y (fraction of height) and, if cut.r is set, within cut.r of the
 *  axis at (centre x, centre z + cut.z) -- e.g. a baked-in rotor that we replace with a spinning one */
function cutAbove(root: THREE.Object3D, cut: Cut) {
  const b = new THREE.Box3().setFromObject(root);
  const yCut = b.min.y + (b.max.y - b.min.y) * cut.y;
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2 + (cut.z ?? 0);
  const r2 = cut.r ? cut.r * cut.r : Infinity;
  const w = new THREE.Vector3();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index ? Array.from(geo.index.array) : [...Array(pos.count).keys()];
    const keep: number[] = [];
    for (let t = 0; t < idx.length; t += 3) {
      w.set(0, 0, 0);
      for (let k = 0; k < 3; k++) w.add(v.fromBufferAttribute(pos, idx[t + k]).applyMatrix4(m.matrixWorld));
      w.divideScalar(3);
      const inside = w.y > yCut && (w.x - cx) ** 2 + (w.z - cz) ** 2 < r2;
      if (!inside) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    geo.setIndex(keep);
  });
}

function isGlow(m: THREE.Mesh) {
  const mt = m.material as THREE.Material;
  return (mt as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
}

export interface SkinOpts {
  /** subtrees of the classic model to leave visible (animated parts) */
  keep?: (THREE.Object3D | undefined)[];
  /** keep the classic glowing lamps / nav lights (MeshBasicMaterial) visible. Default true. */
  keepGlow?: boolean;
  /** attach the model under this child (e.g. a turret) instead of the root */
  parent?: THREE.Object3D;
}

/** hide `g`'s classic meshes and put the Ludo model `key` in their place. No-op in classic mode. */
export function skin<T extends THREE.Object3D>(g: T, key: string, opts: SkinOpts = {}): T {
  if (!active) return g;
  const src = cache.get(key);
  if (!src) return g;
  const keep = new Set(opts.keep?.filter(Boolean) as THREE.Object3D[]);
  const keepGlow = opts.keepGlow ?? true;
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  const walk = (o: THREE.Object3D) => {
    if (keep.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(keepGlow && isGlow(m))) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      tmp.copy(m.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      box.union(tmp);
      m.layers.set(HIDDEN_LAYER);
    }
    for (const c of o.children) walk(c);
  };
  walk(g);
  if (box.isEmpty()) return g;
  const fit: Fit = src.userData.fit;
  const size: THREE.Vector3 = src.userData.size;
  const bs = box.getSize(new THREE.Vector3());
  let s: number;
  switch (fit.fit ?? 'long') {
    case 'width': s = bs.x / size.x; break;
    case 'height': s = bs.y / size.y; break;
    case 'area': s = Math.sqrt((bs.x * bs.z) / (size.x * size.z)); break;
    default: s = Math.max(bs.x, bs.z) / Math.max(size.x, size.z);
  }
  s *= fit.scale ?? 1;
  const model = src.clone(true);
  model.name = 'ludo:' + key;
  model.scale.setScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  // ships: put the measured deck height (model units above the keel) at the classic deck height
  const y = fit.deck !== undefined && fit.deckY !== undefined ? fit.deckY - fit.deck * s : box.min.y + (fit.dy ?? 0) * s;
  model.position.set(c.x, y, c.z + (fit.dz ?? 0) * bs.z);
  g.add(model);
  if (fit.rotor && g.userData.rotor) {
    // move our spinning rotor to where the model's (removed) rotor was, at the model's blade length
    const rotor = g.userData.rotor as THREE.Object3D;
    rotor.position.set(c.x, y + fit.rotor.y * size.y * s, c.z + fit.rotor.z * s);
    rotor.scale.setScalar((fit.rotor.r * s) / 11);
  }
  if (opts.parent) { g.updateMatrixWorld(true); opts.parent.attach(model); }
  g.userData.ludo = model;
  return g;
}

/** true if this mesh was hidden by skin() (static-mesh bakers should skip it) */
export function isSkinHidden(o: THREE.Object3D) { return !o.layers.isEnabled(0) && o.layers.isEnabled(HIDDEN_LAYER); }
