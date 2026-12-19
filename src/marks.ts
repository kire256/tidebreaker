// Upgraded-unit looks. A Mk II or Mk III vehicle must be easy to tell apart from a Mk I at a glance, in
// both model sets (classic low-poly and the Ludo models), so the upgrade changes the whole unit rather than
// adding a marker over it:
//   - livery: every visible material is repainted (Mk II desert sand, Mk III dark crimson with a glow)
//   - size: Mk II is 12% larger, Mk III 25% larger
//   - rank chevrons painted on the roof, pointing at the nose (two gold for Mk II, three red for Mk III)
//   - Mk III only: pulsing red warning lights and a slow red pulse through the paint
// Works on whatever meshes are visible, so it never needs per-model tuning.
import * as THREE from 'three';

const HIDDEN_LAYER = 31; // ludo-models.ts moves the replaced classic meshes here

interface Look { tint: [number, number, number]; emissive: number; scale: number; chevron: number; edge: number; count: number }
const LOOKS: Record<number, Look> = {
  2: { tint: [1.7, 1.3, 0.45], emissive: 0x140c00, scale: 1.12, chevron: 0xffc21a, edge: 0x2a1a00, count: 2 },
  3: { tint: [0.75, 0.16, 0.13], emissive: 0x0c0000, scale: 1.25, chevron: 0xff3a24, edge: 0x1a0000, count: 3 },
};

type Lit = THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;
const chevronGeo = new Map<string, THREE.ShapeGeometry>();
/** a flat V pointing +z, 1 unit wide, in the x/z plane */
function chevron(w: number, thick: number) {
  const key = w.toFixed(2) + '|' + thick.toFixed(2);
  let g = chevronGeo.get(key);
  if (!g) {
    const h = w * 0.45, s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(0, h); s.lineTo(w / 2, 0);
    s.lineTo(w / 2, -thick); s.lineTo(0, h - thick * 1.35); s.lineTo(-w / 2, -thick); s.closePath();
    g = new THREE.ShapeGeometry(s);
    g.rotateX(-Math.PI / 2); // lie flat facing up...
    g.rotateY(Math.PI); // ...with the point towards the nose (+z)
    chevronGeo.set(key, g);
  }
  return g;
}
const basicCache = new Map<number, THREE.MeshBasicMaterial>();
function basic(c: number) {
  let m = basicCache.get(c);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); basicCache.set(c, m); }
  return m;
}

const visible = (o: THREE.Object3D) => (o.layers.mask & (1 << HIDDEN_LAYER)) === 0 && o.layers.mask !== 0;
const isLit = (m: THREE.Material): m is Lit => (m as Lit).emissive !== undefined;

/** repaint and dress `obj` for mark `m` (1 strips it back to stock) */
export function dressMark(obj: THREE.Object3D, m: number) {
  const ud = obj.userData;
  // undo a previous mark: original materials, scale, decorations
  const orig: Map<THREE.Mesh, THREE.Material | THREE.Material[]> | undefined = ud.markOrig;
  if (orig) for (const [mesh, mat] of orig) mesh.material = mat;
  for (const mt of (ud.markPainted ?? []) as Lit[]) mt.dispose();
  ud.markOrig = ud.markPainted = undefined;
  obj.getObjectByName('mark')?.removeFromParent();
  const oldScale: number = ud.markScale ?? 1;
  const base: number = (ud.baseScale ?? obj.scale.x) / oldScale;
  const look = LOOKS[m];
  const newScale = look?.scale ?? 1;
  obj.scale.setScalar(base * newScale);
  ud.baseScale = base * newScale; // game.ts hit-flash pulses around this
  ud.markScale = newScale;
  if (!look) return;

  // livery: clone each visible lit material once per unit and tint it
  const keep = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const clones = new Map<THREE.Material, Lit>();
  const painted: Lit[] = [];
  const tint = new THREE.Color().setRGB(...look.tint); // linear, may exceed 1 to brighten dark textures
  const box = new THREE.Box3(), tmp = new THREE.Box3();
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !visible(mesh)) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    tmp.copy(mesh.geometry.boundingBox!).applyMatrix4(rel.multiplyMatrices(inv, mesh.matrixWorld));
    box.union(tmp);
    const paint = (mt: THREE.Material) => {
      if (!isLit(mt)) return mt; // glowing lamps stay as they are
      let c = clones.get(mt);
      if (!c) {
        c = mt.clone() as Lit;
        c.color.multiply(tint);
        c.emissive.setHex(look.emissive);
        clones.set(mt, c); painted.push(c);
      }
      return c;
    };
    keep.set(mesh, mesh.material);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(paint) : paint(mesh.material);
  });
  ud.markOrig = keep;
  ud.markPainted = painted;
  if (box.isEmpty()) return;

  // rank chevrons on the roof, in the unit's own (unscaled) space
  const deco = new THREE.Group();
  deco.name = 'mark';
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const w = Math.min(size.x, size.z) * 0.55, thick = w * 0.16, gap = thick * 1.25;
  const top = box.max.y + 0.12;
  const zc = c.z - ((look.count - 1) * (thick + gap)) / 2;
  for (let i = 0; i < look.count; i++) {
    const z = zc + i * (thick + gap);
    const edge = new THREE.Mesh(chevron(w + thick * 0.7, thick * 1.7), basic(look.edge));
    edge.position.set(c.x, top, z - thick * 0.35);
    const fill = new THREE.Mesh(chevron(w, thick), basic(look.chevron));
    fill.position.set(c.x, top + 0.05, z);
    edge.renderOrder = 1; fill.renderOrder = 2;
    deco.add(edge, fill);
  }

  if (m >= 3) {
    // warning lights on the front corners, and a slow red pulse through the paint
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, depthWrite: false });
    const lampGeo = new THREE.SphereGeometry(Math.max(0.45, w * 0.09), 8, 6);
    const lamps: THREE.Mesh[] = [];
    for (const sx of [-1, 1]) {
      const l = new THREE.Mesh(lampGeo, lampMat);
      l.position.set(c.x + sx * size.x * 0.38, top + 0.2, c.z + size.z * 0.36);
      lamps.push(l); deco.add(l);
    }
    const emis = new THREE.Color(look.emissive), hot = new THREE.Color(0x300400);
    lamps[0].onBeforeRender = () => {
      const t = performance.now() / 1000;
      const blink = Math.sin(t * 7) > 0 ? 1 : 0.25;
      lampMat.opacity = blink;
      for (const l of lamps) l.scale.setScalar(0.8 + blink * 0.5);
      const p = 0.5 + 0.5 * Math.sin(t * 2.4);
      for (const mt of painted) mt.emissive.copy(emis).lerp(hot, p);
    };
  }
  obj.add(deco);
}
