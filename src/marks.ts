// Upgraded-unit looks. A Mk II or Mk III vehicle must be easy to tell apart from a Mk I at a glance, in
// both model sets (classic low-poly and the Ludo models), so the upgrade changes the whole unit rather than
// adding a marker over it:
//   - livery: every visible material is repainted (Mk II desert sand, Mk III dark crimson with a glow)
//   - size: Mk II is 12% larger, Mk III 25% larger
//   - a rank badge floating just above the unit on screen (two gold chevrons for Mk II, three red for Mk III)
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

/** rank badge texture: `count` stacked chevrons pointing up, with a dark outline so they read on any ground */
const badgeTex = new Map<number, THREE.CanvasTexture>();
function badge(m: number, look: Look) {
  let t = badgeTex.get(m);
  if (t) return t;
  const W = 128, H = 128, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const n = look.count, step = 30, y0 = H / 2 - ((n - 1) * step) / 2 - 14;
  c.lineJoin = 'miter'; c.lineCap = 'butt';
  for (const [col, wdt] of [[hex(look.edge), 26], [hex(look.chevron), 15]] as const) {
    c.strokeStyle = col; c.lineWidth = wdt;
    for (let i = 0; i < n; i++) {
      const y = y0 + i * step;
      c.beginPath(); c.moveTo(18, y + 30); c.lineTo(W / 2, y); c.lineTo(W - 18, y + 30); c.stroke();
    }
  }
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  badgeTex.set(m, t);
  return t;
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

  // rank badge: chevrons floating just above the unit on screen, always facing the camera and never hidden
  // by the unit, trees or hills. Re-placed every frame along the camera's screen-up direction.
  const deco = new THREE.Group();
  deco.name = 'mark';
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const top = box.max.y + 0.12;
  const span = Math.max(size.x, size.z);
  const bs = THREE.MathUtils.clamp(span * 0.7, 5.5, 10); // world size of the badge
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: badge(m, look), depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }));
  sprite.name = 'mark-badge';
  sprite.renderOrder = 1000;
  sprite.layers.set(1); // drawn in game.ts's water pass (layer 1), after the water, so the sea never tints it
  sprite.frustumCulled = false;
  const anchor = new THREE.Vector3(c.x, c.y, c.z), up = new THREE.Vector3(), upL = new THREE.Vector3(), wp = new THREE.Vector3(), ws = new THREE.Vector3(), wq = new THREE.Quaternion();
  sprite.onBeforeRender = (_r, _s, cam) => {
    // world position: from the unit's centre, up the screen past the unit's edge in that direction, plus half the badge
    obj.getWorldScale(ws);
    obj.getWorldQuaternion(wq);
    wp.copy(anchor).applyMatrix4(obj.matrixWorld);
    up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    upL.copy(up).applyQuaternion(wq.invert());
    const reach = Math.abs(upL.x) * size.x / 2 + Math.abs(upL.y) * size.y / 2 + Math.abs(upL.z) * size.z / 2;
    wp.addScaledVector(up, (reach + bs * 0.5 + 0.8) * ws.x);
    sprite.position.copy(obj.worldToLocal(wp));
    sprite.scale.setScalar(bs);
    sprite.updateMatrixWorld();
  };
  deco.add(sprite);

  if (m >= 3) {
    // warning lights on the front corners, and a slow red pulse through the paint
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, depthWrite: false });
    const lampGeo = new THREE.SphereGeometry(Math.max(0.45, Math.min(size.x, size.z) * 0.05), 8, 6);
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
