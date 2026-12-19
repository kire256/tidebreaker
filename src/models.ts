import * as THREE from 'three';
import { skin, ludoActive } from './ludo-models';
import { makeFigure, type Role } from './people';
export { posePerson } from './people';

// Procedural low-poly models. Everything here is original geometry built from primitives.

const matCache = new Map<string, THREE.Material>();
export function mat(color: number, opts: { emissive?: number; flat?: boolean; basic?: boolean; transparent?: number } = {}) {
  const key = `${color}|${opts.emissive ?? ''}|${opts.basic ?? ''}|${opts.transparent ?? ''}`;
  let m = matCache.get(key);
  if (!m) {
    if (opts.basic) m = new THREE.MeshBasicMaterial({ color, transparent: opts.transparent !== undefined, opacity: opts.transparent ?? 1, depthWrite: opts.transparent === undefined });
    else m = new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: opts.emissive ?? 0, transparent: opts.transparent !== undefined, opacity: opts.transparent ?? 1 });
    matCache.set(key, m);
  }
  return m;
}

/** emissive "window" material that glows at night; intensity is driven globally */
export const nightGlow = new THREE.MeshLambertMaterial({ color: 0x332a1a, emissive: 0xffb54a, emissiveIntensity: 0.1 });
export const lampGlow = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });
export function setNightLevel(n: number) {
  nightGlow.emissiveIntensity = 0.1 + n * 1.4;
  lampGlow.color.setRGB(0.4 + n * 0.6, 0.35 + n * 0.53, 0.25 + n * 0.38);
}

function box(w: number, h: number, d: number, color: number | THREE.Material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'number' ? mat(color) : color);
  m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = shadow;
  return m;
}
function cyl(rt: number, rb: number, h: number, color: number | THREE.Material, seg = 8, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === 'number' ? mat(color) : color);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cone(r: number, h: number, color: number, seg = 6, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// Palette
const P = {
  friendHull: 0x5d6b78, friendDeck: 0x3a3f45, friendAccent: 0xe8eef2, stripe: 0xf2c230,
  heliBody: 0x4f6d5a, heliAccent: 0xf08a24, glass: 0x9fd8ff,
  enemyDark: 0x2c2a2e, enemyMid: 0x4a4448, ember: 0xd2452b, rust: 0x8a4a2a, concrete: 0x9a958c,
};

// ---------------------------------------------------------------------------

export function makeGunship() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(box(4.6, 3.6, 8, P.heliBody, 0, 0, 0.5));
  const nose = box(3.8, 2.6, 3, mat(P.glass, { emissive: 0x113344 }), 0, 0.3, 5.6);
  body.add(nose);
  body.add(box(5, 0.5, 7, P.heliAccent, 0, -1.6, 0.5));
  body.add(box(1.4, 1.4, 9, P.heliBody, 0, 0.6, -7.5));
  body.add(box(0.4, 3.4, 2, P.heliAccent, 0, 2, -11.6));
  body.add(box(4.6, 0.3, 1.5, P.heliBody, 0, 0.8, -11)); // stabiliser
  // stub wings with pods
  body.add(box(9, 0.4, 1.6, P.heliBody, 0, -0.4, 0.6));
  body.add(cyl(0.6, 0.6, 3, 0x333333, 6, -4.3, -0.9, 1).rotateX(Math.PI / 2));
  body.add(cyl(0.6, 0.6, 3, 0x333333, 6, 4.3, -0.9, 1).rotateX(Math.PI / 2));
  // skids
  body.add(box(0.3, 0.3, 8, 0x222222, -2.2, -2.6, 0.5));
  body.add(box(0.3, 0.3, 8, 0x222222, 2.2, -2.6, 0.5));
  body.add(box(0.3, 1.2, 0.3, 0x222222, -2.2, -2.1, 2.5));
  body.add(box(0.3, 1.2, 0.3, 0x222222, 2.2, -2.1, 2.5));
  body.add(box(0.3, 1.2, 0.3, 0x222222, -2.2, -2.1, -1.5));
  body.add(box(0.3, 1.2, 0.3, 0x222222, 2.2, -2.1, -1.5));
  body.add(cyl(0.4, 0.4, 1, 0x222222, 6, 0, 2.2, 0.5));
  const rotor = new THREE.Group();
  rotor.position.set(0, 2.8, 0.5);
  const bladeMat = mat(0x1a1a1a);
  rotor.add(box(22, 0.15, 1, bladeMat, 0, 0, 0, false));
  rotor.add(box(1, 0.15, 22, bladeMat, 0, 0, 0, false));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(11, 20), mat(0x222222, { basic: true, transparent: 0.12 }));
  disc.rotation.x = -Math.PI / 2;
  rotor.add(disc);
  body.add(rotor);
  const tail = new THREE.Group();
  tail.position.set(0.5, 2.2, -11.8);
  tail.add(box(0.1, 4, 0.5, bladeMat, 0, 0, 0, false));
  body.add(tail);
  // nav lights
  const red = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 4), mat(0xff3030, { basic: true }));
  red.position.set(-4.5, -0.4, 0.6);
  const green = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 4), mat(0x30ff60, { basic: true }));
  green.position.set(4.5, -0.4, 0.6);
  body.add(red, green);
  g.userData = { body, rotor, tail };
  return skin(g, 'gunship', { keep: [rotor], parent: body });
}

export function makeCarrier() {
  const g = new THREE.Group();
  // hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-22, -100); hullShape.lineTo(22, -100); hullShape.lineTo(26, 60); hullShape.lineTo(0, 110); hullShape.lineTo(-26, 60); hullShape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 14, bevelEnabled: false });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 12, 0);
  const hull = new THREE.Mesh(hullGeo, mat(P.friendHull));
  hull.castShadow = true; hull.receiveShadow = true;
  g.add(hull);
  // deck slab
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-30, -105); deckShape.lineTo(30, -105); deckShape.lineTo(34, 70); deckShape.lineTo(8, 112); deckShape.lineTo(-30, 80); deckShape.closePath();
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, { depth: 1.2, bevelEnabled: false });
  deckGeo.rotateX(Math.PI / 2);
  deckGeo.translate(0, 12.6, 0);
  const deck = new THREE.Mesh(deckGeo, mat(P.friendDeck));
  deck.receiveShadow = true;
  g.add(deck);
  // deck markings
  for (let z = -90; z < 100; z += 18) g.add(box(1.2, 0.1, 9, mat(P.friendAccent), 0, 12.7, z, false));
  const pad = new THREE.Mesh(new THREE.RingGeometry(11, 12.5, 24), mat(P.stripe, { basic: true }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(0, 12.75, 20);
  g.add(pad);
  const hMark = new THREE.Group();
  hMark.add(box(1.6, 0.1, 9, mat(P.stripe), -3, 0, 0, false), box(1.6, 0.1, 9, mat(P.stripe), 3, 0, 0, false), box(6, 0.1, 1.6, mat(P.stripe), 0, 0, 0, false));
  hMark.position.set(0, 12.75, 20);
  g.add(hMark);
  // island superstructure
  g.add(box(10, 14, 34, P.friendHull, 25, 19.5, -20));
  g.add(box(8, 6, 18, P.friendHull, 25, 29, -22));
  g.add(box(9, 2, 14, nightGlow, 25, 26, -22, false));
  g.add(cyl(0.6, 0.6, 14, 0x333333, 6, 25, 38, -24));
  const radar = new THREE.Group();
  radar.position.set(25, 44, -24);
  radar.add(box(9, 2.5, 0.6, 0x9aa5ae));
  g.add(radar);
  // parked jets (silhouettes)
  for (let i = 0; i < 3; i++) {
    const jet = makeFriendlyJet();
    jet.position.set(-18, 13, -70 + i * 16);
    jet.rotation.y = Math.PI / 2.4;
    jet.scale.setScalar(0.8);
    g.add(jet);
  }
  // CIWS mounts
  const ciws: THREE.Object3D[] = [];
  for (const [x, z] of [[-26, -90], [26, 60], [-26, 60]]) {
    const t = new THREE.Group();
    t.position.set(x, 13, z);
    t.add(cyl(1.6, 2, 3, 0xd8dde0, 8, 0, 1.5, 0));
    t.add(box(0.5, 0.5, 4, 0x333333, 0, 2.2, 2));
    g.add(t);
    ciws.push(t);
  }
  // lights along deck edge
  for (let z = -100; z < 90; z += 20) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.5, 5, 3), lampGlow);
    l.position.set(-29, 13, z); g.add(l);
    const l2 = l.clone(); l2.position.x = 29; g.add(l2);
  }
  g.userData = { radar, ciws };
  return skin(g, 'carrier');
}

export function makeFriendlyJet() {
  const g = new THREE.Group();
  g.add(box(2, 2, 12, 0x8f9ba5, 0, 0, 0));
  const wing = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 3), new THREE.Vector3(-7, 0, -3), new THREE.Vector3(7, 0, -3),
  ]), mat(0x8f9ba5));
  (wing.material as THREE.Material).side = THREE.DoubleSide;
  g.add(wing);
  g.add(box(0.3, 3, 2.5, 0x8f9ba5, 0, 1.5, -4.5));
  return skin(g, 'friendlyjet');
}

export function makeFactory(level: number) {
  const g = new THREE.Group();
  g.add(box(36, 12, 26, P.enemyMid, 0, 4, 0));
  // saw-tooth roof
  for (let i = 0; i < 4; i++) {
    const r = box(36, 3, 6.5, P.enemyDark, 0, 11, -9.75 + i * 6.5);
    r.rotation.x = -0.35;
    g.add(r);
  }
  g.add(box(30, 2.2, 0.4, nightGlow, 0, 6, 13.1, false));
  g.add(box(30, 2.2, 0.4, nightGlow, 0, 6, -13.1, false));
  g.add(box(6, 7, 0.5, P.rust, 8, 3, 13.2, false)); // door
  const stacks: THREE.Vector3[] = [];
  const addStack = (x: number, z: number, h: number) => {
    g.add(cyl(1.8, 2.4, h, P.concrete, 8, x, h / 2 - 2, z));
    g.add(cyl(1.9, 1.9, 1.2, P.ember, 8, x, h - 4, z));
    stacks.push(new THREE.Vector3(x, h - 2, z));
  };
  addStack(-12, -8, 26);
  if (level >= 2) { addStack(-6, -8, 30); g.add(box(14, 8, 14, P.rust, 26, 2, 4)); g.add(box(10, 1.5, 0.3, nightGlow, 26, 3, 11.2, false)); }
  if (level >= 3) {
    g.add(cyl(7, 7, 12, P.concrete, 10, -26, 4, -6));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(P.enemyDark));
    dome.position.set(-26, 10, -6); g.add(dome);
    addStack(0, -8, 34);
  }
  if (level >= 4) {
    g.add(box(24, 16, 12, P.enemyDark, 4, 6, -22));
    g.add(box(20, 2, 0.3, nightGlow, 4, 9, -15.9, false));
    addStack(12, -8, 40);
  }
  // banner pole with Combine flag
  const pole = cyl(0.3, 0.3, 18, 0x333333, 5, 16, 9, 12);
  g.add(pole);
  const flag = box(0.2, 4, 7, P.ember, 16, 16, 15.5, false);
  g.add(flag);
  g.userData = { stacks, flag };
  return skin(g, 'foundry');
}

/** Palm Cay forward pad: a landing disc with an H, edge lights, fuel drums, an ammo tent and a windsock */
export function makeHelipad() {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(15, 16, 1.2, 24), mat(0x3d4044));
  disc.position.y = 0; disc.receiveShadow = true; g.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(12.5, 13.5, 32).rotateX(-Math.PI / 2), mat(0xf1c40f));
  ring.position.y = 0.62; g.add(ring);
  g.add(box(1.4, 0.1, 9, 0xeeeeee, -3, 0.62, 0, false), box(1.4, 0.1, 9, 0xeeeeee, 3, 0.62, 0, false), box(6, 0.1, 1.4, 0xeeeeee, 0, 0.62, 0, false));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), mat(0x7cff9a, { emissive: 0x2aff60 }));
    l.position.set(Math.cos(a) * 15.5, 0.9, Math.sin(a) * 15.5); g.add(l);
  }
  for (let i = 0; i < 5; i++) g.add(cyl(1.1, 1.1, 2.6, i % 2 ? 0x2e6b3a : 0x8a2d22, 8, 20 + (i % 3) * 2.4, 1.3, -6 + Math.floor(i / 3) * 2.6));
  const tent = new THREE.Mesh(new THREE.ConeGeometry(5, 5, 4), mat(0x6b7a4a));
  tent.position.set(-20, 2.5, 6); tent.rotation.y = Math.PI / 4; g.add(tent);
  g.add(box(0.4, 9, 0.4, 0x999999, -18, 4.5, -12));
  const sock = new THREE.Mesh(new THREE.ConeGeometry(1, 4, 8), mat(0xff7a1a));
  sock.rotation.z = Math.PI / 2; sock.position.set(-16, 8.6, -12); g.add(sock);
  return g;
}

/** hostage compound: a fenced yard with a hut and a gate (local origin at the yard centre) */
export function makeCompound() {
  const g = new THREE.Group();
  g.add(box(26, 0.3, 26, 0x6b5b45, 0, 0.15, 0));
  for (let i = -12; i <= 12; i += 3) {
    for (const [x, z] of [[i, -13], [i, 13], [-13, i], [13, i]]) if (!(z === 13 && Math.abs(x) < 4)) g.add(box(0.5, 3.2, 0.5, 0x5a5550, x, 1.6, z));
  }
  for (const [w, d, x, z] of [[26, 0.15, 0, -13], [26, 0.15, 0, 13], [0.15, 26, -13, 0], [0.15, 26, 13, 0]]) {
    g.add(box(w, 0.15, d, 0x8a8580, x, 2.9, z, false)); g.add(box(w, 0.15, d, 0x8a8580, x, 1.6, z, false));
  }
  g.add(box(9, 4.5, 6, 0x7a6a55, -6, 2.25, -7));
  const roof = box(10, 0.6, 7, 0x4a3a2a, -6, 4.8, -7); roof.rotation.z = 0.08; g.add(roof);
  g.add(box(2, 3, 0.2, 0x3a2a1a, -6, 1.5, -3.9, false));
  return g;
}

/** compound guard tower: four legs, a platform and a swivelling gun */
export function makeGuardTower() {
  const g = new THREE.Group();
  for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) g.add(box(0.5, 10, 0.5, 0x4a4036, x, 5, z));
  g.add(box(5.6, 0.6, 5.6, 0x5a4a3a, 0, 10, 0));
  g.add(box(5.6, 1.4, 0.3, 0x5a4a3a, 0, 11, 2.7), box(5.6, 1.4, 0.3, 0x5a4a3a, 0, 11, -2.7));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.2, 4), mat(0x3a3028));
  roof.position.y = 14.6; roof.rotation.y = Math.PI / 4; g.add(roof);
  const turret = new THREE.Group(); turret.position.y = 11.6;
  turret.add(box(1.2, 1, 1.6, 0x2a2a2a, 0, 0, 0), box(0.35, 0.35, 3.4, 0x1a1a1a, 0, 0.1, 2));
  g.add(turret);
  g.userData.turret = turret;
  return skin(g, 'guardtower', { keep: [turret] });
}

export function makeCrater() {
  const g = new THREE.Group();
  const r = 4.5 + Math.random() * 2;
  const pit = new THREE.Mesh(new THREE.CircleGeometry(r, 10).rotateX(-Math.PI / 2), mat(0x171513));
  g.add(pit);
  const rim = new THREE.Mesh(new THREE.RingGeometry(r, r + 2.2, 10).rotateX(-Math.PI / 2), mat(0x4a4038));
  rim.position.y = 0.05; g.add(rim);
  for (let i = 0; i < 4; i++) { const b = box(1 + Math.random() * 1.5, 0.6, 1 + Math.random() * 1.5, 0x55504a, (Math.random() - 0.5) * r * 2.4, 0.3, (Math.random() - 0.5) * r * 2.4); b.rotation.y = Math.random() * 3; g.add(b); }
  return g;
}

export function makeRuin() {
  const g = new THREE.Group();
  g.add(box(34, 3, 24, 0x2a2624, 0, 0, 0));
  for (let i = 0; i < 9; i++) {
    const b = box(4 + Math.random() * 8, 2 + Math.random() * 7, 4 + Math.random() * 8, Math.random() < 0.5 ? 0x3a3330 : 0x1f1c1b, (Math.random() - 0.5) * 30, 2, (Math.random() - 0.5) * 22);
    b.rotation.set(Math.random() * 0.6, Math.random() * 3, Math.random() * 0.6);
    g.add(b);
  }
  const stack = cyl(1.8, 2.4, 10, 0x3a3634, 8, -12, 3, -8);
  stack.rotation.z = 0.5;
  g.add(stack);
  return g;
}

export function makeAAGun() {
  const g = new THREE.Group();
  g.add(cyl(4.5, 5.5, 2.5, P.concrete, 8, 0, 0.5, 0));
  const turret = new THREE.Group();
  turret.position.y = 2.5;
  turret.add(cyl(2.6, 3, 2.5, P.enemyMid, 8, 0, 1, 0));
  const barrels = new THREE.Group();
  barrels.position.y = 2;
  barrels.rotation.x = -0.6;
  barrels.add(box(0.5, 0.5, 6, P.enemyDark, -0.8, 0, 3), box(0.5, 0.5, 6, P.enemyDark, 0.8, 0, 3));
  turret.add(barrels);
  g.add(turret);
  g.userData = { turret };
  return skin(g, 'aagun', { parent: turret });
}

export function makeSAM() {
  const g = new THREE.Group();
  g.add(box(9, 2, 9, P.concrete, 0, 0.5, 0));
  const turret = new THREE.Group();
  turret.position.y = 2;
  turret.add(box(3, 2, 3, P.enemyMid, 0, 0.5, 0));
  const rack = new THREE.Group();
  rack.position.y = 2;
  rack.rotation.x = -0.7;
  for (const x of [-1.6, 1.6]) {
    rack.add(cyl(0.5, 0.5, 7, 0xd8d0c0, 6, x, 0, 1.5).rotateX(Math.PI / 2));
    rack.add(cone(0.5, 1.2, P.ember, 6, x, 0, 5.6).rotateX(Math.PI / 2));
  }
  turret.add(rack);
  g.add(turret);
  g.userData = { turret };
  return skin(g, 'sam', { parent: turret });
}

export function makeTank() {
  const g = new THREE.Group();
  g.add(box(6, 2.2, 9, P.enemyMid, 0, 1.2, 0));
  g.add(box(6.6, 1.4, 9.4, 0x222222, 0, 0.6, 0));
  const turret = new THREE.Group();
  turret.position.y = 2.6;
  turret.add(box(4, 1.8, 4.2, P.enemyDark, 0, 0.5, -0.5));
  turret.add(box(0.6, 0.6, 6, P.enemyDark, 0, 0.7, 3.5));
  turret.add(box(1.2, 0.3, 1.2, P.ember, 0, 1.5, -1));
  g.add(turret);
  g.userData = { turret };
  return skin(g, 'tank');
}

export function makeTruck(color = 0x8a6a3a) {
  const g = new THREE.Group();
  g.add(box(3, 2.4, 3, 0x37474f, 0, 1.4, 3));
  g.add(box(3.2, 3, 6, color, 0, 1.8, -1.5));
  g.add(box(3.4, 0.8, 9.5, 0x222222, 0, 0.4, 0.5));
  const l = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.2), lampGlow);
  l.position.set(0, 1.2, 4.6); g.add(l);
  return skin(g, 'truck');
}

export function makePatrolBoat() {
  const g = new THREE.Group();
  const hull = box(6, 3, 18, P.enemyMid, 0, 0.5, 0);
  g.add(hull);
  g.add(cone(3, 6, P.enemyMid, 4, 0, 0.5, 11.5).rotateX(Math.PI / 2).rotateY(Math.PI / 4));
  g.add(box(4, 3, 5, P.enemyDark, 0, 3.5, -2));
  g.add(box(3.6, 0.8, 0.3, nightGlow, 0, 4, 0.55, false));
  const turret = new THREE.Group();
  turret.position.set(0, 2.5, 5);
  turret.add(cyl(1.2, 1.4, 1.2, P.enemyDark, 8));
  turret.add(box(0.4, 0.4, 3.5, 0x111111, 0, 0.3, 1.8));
  g.add(turret);
  g.add(box(6.2, 0.5, 2, P.ember, 0, 1.8, -7));
  g.userData = { turret };
  return skin(g, 'gunboat');
}

export function makeFreighter() {
  const g = new THREE.Group();
  g.add(box(11, 5, 46, 0x5a3b2e, 0, 0, 0));
  g.add(cone(5.5, 10, 0x5a3b2e, 4, 0, 0, 27.5).rotateX(Math.PI / 2).rotateY(Math.PI / 4));
  g.add(box(11.2, 1, 46.2, 0x222222, 0, -1.6, 0));
  const cols = [0xc0392b, 0x2e86c1, 0xd4ac0d, 0x239b56, 0x8e44ad, 0xca6f1e];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++)
    if (Math.random() < 0.85) g.add(box(4.6, 3, 6.4, cols[(i * 3 + j * 5) % cols.length], j ? 2.4 : -2.4, 4, 13 - i * 5.5));
  g.add(box(10, 7, 6, 0xdcd6c8, 0, 6, -18));
  g.add(box(9.6, 1, 0.3, nightGlow, 0, 8, -14.9, false));
  g.add(cyl(1.2, 1.4, 5, P.ember, 8, 0, 11, -20));
  return skin(g, 'freighter');
}

export function makeFishingBoat() {
  const g = new THREE.Group();
  const c = [0xe8e2d0, 0x2e86c1, 0xd35400, 0x27ae60][Math.floor(Math.random() * 4)];
  g.add(box(4, 2, 11, c, 0, 0.5, 0));
  g.add(box(3, 2.4, 3, 0xf4f1e8, 0, 2.6, -1.5));
  g.add(cyl(0.2, 0.2, 9, 0x5a4630, 5, 0, 5, 2.5));
  g.add(box(0.1, 0.1, 6, 0x333333, 0, 8, 0).rotateX(0.5));
  return skin(g, 'fishingboat');
}

export function makeJet() {
  const g = new THREE.Group();
  g.add(box(2.2, 2, 13, P.enemyDark, 0, 0, 0));
  g.add(cone(1.2, 4, P.enemyDark, 6, 0, 0, 8.3).rotateX(Math.PI / 2));
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 4, -8, 0, -4, 8, 0, -4, 0, 0, 4, 8, 0, -4, -8, 0, -4]), 3));
  wingGeo.computeVertexNormals();
  const wing = new THREE.Mesh(wingGeo, mat(P.enemyMid));
  wing.castShadow = true;
  g.add(wing);
  g.add(box(0.3, 3.5, 3, P.ember, 0, 1.8, -5));
  g.add(box(1.4, 0.8, 2.5, mat(0xffaa55, { emissive: 0xff6622 }), 0, 0.8, 3));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4, 6), mat(0xff8833, { basic: true }));
  flame.rotation.x = -Math.PI / 2; flame.position.z = -8.4;
  g.add(flame);
  return skin(g, 'jet');
}

export function makeBomber() {
  const g = new THREE.Group();
  g.add(box(4, 4, 26, P.enemyMid, 0, 0, 0));
  g.add(cone(2.4, 6, P.enemyMid, 6, 0, 0, 16).rotateX(Math.PI / 2));
  g.add(box(40, 0.8, 6, P.enemyDark, 0, 0.4, 1));
  for (const x of [-14, -7, 7, 14]) g.add(cyl(1.1, 1.1, 5, 0x222222, 6, x, -0.6, 2.5).rotateX(Math.PI / 2));
  g.add(box(14, 0.6, 3.5, P.enemyDark, 0, 1, -11.5));
  g.add(box(0.5, 5, 4, P.ember, 0, 3, -11.5));
  g.add(box(2.6, 1, 3, mat(0xffaa55, { emissive: 0xff6622 }), 0, 2, 10));
  return skin(g, 'bomber');
}

/** battleship model, `built` 0..1 shows partial construction */
export function makeBattleship(built = 1) {
  const g = new THREE.Group();
  const parts: THREE.Object3D[] = [];
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-16, -80); hullShape.lineTo(16, -80); hullShape.lineTo(18, 40); hullShape.lineTo(0, 90); hullShape.lineTo(-18, 40); hullShape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 10, bevelEnabled: false });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 7, 0);
  const hull = new THREE.Mesh(hullGeo, mat(0x3b3537));
  hull.castShadow = true; hull.receiveShadow = true;
  parts.push(hull);
  parts.push(box(30, 1, 150, 0x5a5052, 0, 7.5, 0));
  parts.push(box(32, 1.2, 120, P.ember, 0, 1, -10)); // waterline stripe
  const turrets: THREE.Object3D[] = [];
  const mkTurret = (z: number, flip: boolean) => {
    const t = new THREE.Group();
    t.position.set(0, 8, z);
    t.add(box(12, 5, 12, 0x2b2729, 0, 2.5, 0));
    for (const x of [-2.6, 0, 2.6]) t.add(box(1, 1, 16, 0x1d1b1c, x, 3.4, 10));
    if (flip) t.rotation.y = Math.PI;
    turrets.push(t);
    return t;
  };
  parts.push(mkTurret(55, false));
  parts.push(mkTurret(38, false));
  parts.push(box(20, 12, 30, 0x4a4244, 0, 14, 0));
  parts.push(box(14, 10, 14, 0x4a4244, 0, 25, -4));
  parts.push(box(14.2, 1.5, 0.3, nightGlow, 0, 27, 3.2, false));
  parts.push(cyl(0.6, 0.6, 22, 0x222222, 6, 0, 36, -4));
  parts.push(cyl(3.5, 4, 16, 0x2b2729, 8, 0, 22, -24));
  parts.push(cyl(3.6, 3.6, 2, P.ember, 8, 0, 29, -24));
  parts.push(mkTurret(-48, true));
  const aa: THREE.Object3D[] = [];
  for (const [x, z] of [[-12, 20], [12, 20], [-12, -36], [12, -36]]) {
    const a = makeAAGun(); a.scale.setScalar(0.8); a.position.set(x, 8, z); parts.push(a); aa.push(a);
  }
  // reveal parts according to construction progress (bow->stern ordering by index)
  const n = Math.max(1, Math.ceil(built * parts.length));
  parts.forEach((p, i) => { p.visible = i < n; g.add(p); });
  g.userData = { turrets, aa, parts, stackPos: new THREE.Vector3(0, 30, -24) };
  skin(g, 'leviathan');
  if (g.userData.ludo) clipToBuilt(g.userData.ludo, built);
  return g;
}

/** the Ludo Leviathan is revealed keel-up while it's being built (a clipping plane that rides with the ship) */
function clipToBuilt(model: THREE.Object3D, built: number) {
  const plane = new THREE.Plane();
  const up = new THREE.Vector3(), pt = new THREE.Vector3();
  model.userData.built = built;
  const box = new THREE.Box3().setFromObject(model);
  const y0 = box.min.y, h = box.max.y - box.min.y;
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const clone = (x: THREE.Material) => { const c = x.clone(); c.clippingPlanes = [plane]; return c; };
    m.material = Array.isArray(m.material) ? m.material.map(clone) : clone(m.material);
    m.onBeforeRender = () => {
      const b = model.userData.built as number;
      if (b >= 1) { plane.set(up.set(0, 1, 0), 1e9); return; }
      // model-space cut height -> world plane facing down (keep what is below it)
      const p = model.parent!;
      up.set(0, 1, 0).transformDirection(p.matrixWorld).negate();
      pt.set(0, y0 + (0.15 + 0.85 * b) * h, 0).applyMatrix4(p.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(up, pt);
    };
  });
}

export function setBattleshipBuilt(g: THREE.Group, built: number) {
  if (g.userData.ludo) g.userData.ludo.userData.built = built;
  const parts: THREE.Object3D[] = g.userData.parts;
  const n = Math.floor(built * parts.length);
  parts.forEach((p, i) => (p.visible = i < Math.max(1, n)));
}

export function makeShipyard() {
  const g = new THREE.Group();
  // two piers (the upgraded set swaps them for a concrete graving dock)
  const dock = new THREE.Group();
  dock.add(box(8, 10, 200, P.concrete, -30, 0, 0));
  dock.add(box(8, 10, 200, P.concrete, 30, 0, 0));
  g.add(dock);
  skin(dock, 'drydock');
  const gantries: THREE.Object3D[] = [];
  for (const z of [-60, 0, 60]) {
    const gan = new THREE.Group();
    gan.position.z = z;
    gan.add(box(2, 40, 2, 0xd4a017, -30, 24, 0), box(2, 40, 2, 0xd4a017, 30, 24, 0), box(64, 3, 3, 0xd4a017, 0, 44, 0));
    const hook = box(4, 2, 4, 0x333333, 0, 38, 0);
    gan.add(hook);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(1, 6, 4), lampGlow);
    lamp.position.set(0, 42, 0);
    gan.add(lamp);
    gan.userData.hook = hook;
    g.add(gan);
    skin(gan, 'gantry', { keep: [hook] });
    gantries.push(gan);
  }
  g.userData = { gantries };
  return g;
}

export function makeHangar() {
  const g = new THREE.Group();
  const half = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 40, 12, 1, false, 0, Math.PI), mat(0x6a6460));
  half.rotation.set(0, 0, Math.PI / 2);
  half.castShadow = true;
  g.add(half);
  g.add(box(0.5, 13, 24, P.enemyDark, 20, 5, 0));
  g.add(box(0.4, 2, 18, nightGlow, 20.3, 10, 0, false));
  g.add(box(3, 18, 3, P.ember, 16, 9, 18));
  return skin(g, 'hangar');
}

export function makeRunway(len = 260) {
  const g = new THREE.Group();
  g.add(box(26, 1, len, 0x3b3b3e, 0, 0, 0));
  for (let z = -len / 2 + 10; z < len / 2; z += 22) g.add(box(1.2, 0.2, 10, 0xeeeeee, 0, 0.6, z, false));
  for (let z = -len / 2; z <= len / 2; z += 20) {
    for (const x of [-13.5, 13.5]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), lampGlow);
      l.position.set(x, 0.8, z); g.add(l);
    }
  }
  return g;
}

export function makeRadar() {
  const g = new THREE.Group();
  g.add(box(10, 6, 10, P.concrete, 0, 2, 0));
  g.add(cyl(1, 1.4, 14, 0x555555, 6, 0, 12, 0));
  const dish = new THREE.Group();
  dish.position.y = 19;
  const d = new THREE.Mesh(new THREE.SphereGeometry(7, 10, 6, 0, Math.PI * 2, 0, Math.PI / 3), mat(0xe0e0e0));
  (d.material as THREE.Material).side = THREE.DoubleSide;
  d.rotation.x = -Math.PI / 2.4;
  dish.add(d);
  dish.add(box(0.4, 0.4, 6, 0x333333, 0, 0, 3));
  g.add(dish);
  const blink = new THREE.Mesh(new THREE.SphereGeometry(0.8, 6, 4), mat(0xff2020, { basic: true }));
  blink.position.y = 26;
  g.add(blink);
  g.userData = { dish, blink };
  return skin(g, 'radar');
}

export function makeHouse() {
  const g = new THREE.Group();
  const wallCols = [0xf2e6d0, 0xe8c9a0, 0xd9e4e8, 0xf4d6c6, 0xfaf4e4];
  const roofCols = [0xb5483a, 0x3f6e8c, 0x8a5a3a, 0x5d7a4a];
  const w = 7 + Math.random() * 4, d = 7 + Math.random() * 3, h = 5 + Math.random() * 2;
  g.add(box(w, h, d, wallCols[Math.floor(Math.random() * wallCols.length)], 0, h / 2 - 1, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 4, 4), mat(roofCols[Math.floor(Math.random() * roofCols.length)]));
  roof.rotation.y = Math.PI / 4; roof.position.y = h + 1; roof.castShadow = true;
  g.add(roof);
  g.add(box(1.6, 1.6, 0.2, nightGlow, w * 0.2, h * 0.55, d / 2 + 0.05, false));
  return skin(g, 'house');
}

/** a small rubber duck (an easter egg that rides on the gunship's nose once found) */
export function makeDuck() {
  const g = new THREE.Group();
  const yellow = mat(0xffd21a), orange = mat(0xff8a1a), black = mat(0x111111, { basic: true });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), yellow); body.scale.set(1, 0.75, 1.3); body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8), yellow); head.position.set(0, 0.95, 0.75); head.castShadow = true;
  const beak = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), orange); beak.scale.set(1.3, 0.5, 1.4); beak.position.set(0, 0.85, 1.35);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.7, 6), yellow); tail.position.set(0, 0.35, -1.2); tail.rotation.x = -0.9;
  const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 5, 4), black); e1.position.set(0.3, 1.1, 1.18);
  const e2 = e1.clone(); e2.position.x = -0.3;
  g.add(body, head, beak, tail, e1, e2);
  return g;
}

/** a lonely sea stack */
export function makeSeaStack() {
  const g = new THREE.Group();
  const rock = mat(0x6f6a62);
  const a = new THREE.Mesh(new THREE.DodecahedronGeometry(7, 0), rock); a.scale.set(1, 0.9, 0.85); a.position.y = 1.5; a.castShadow = a.receiveShadow = true;
  const b = new THREE.Mesh(new THREE.DodecahedronGeometry(4, 0), rock); b.position.set(5, 0.5, -3); b.castShadow = true;
  const guano = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 0), mat(0xe8e4da)); guano.scale.set(1, 0.35, 1); guano.position.set(-0.5, 7.2, 0.3);
  g.add(a, b, guano);
  return g;
}

/** a Combine prefab hut with a vending-machine glow (the break room easter egg) */
export function makeBreakRoom() {
  const g = new THREE.Group();
  g.add(box(9, 4.5, 6, 0x6a6e72, 0, 1.25, 0));
  g.add(box(9.4, 0.5, 6.4, 0x3a3e42, 0, 3.75, 0));
  g.add(box(9.05, 0.6, 6.05, 0xd9541e, 0, 2.6, 0, false));
  g.add(box(1.6, 2.6, 0.2, 0x2a2d30, -2.5, 0.8, 3.05, false));
  g.add(box(1.4, 1.2, 0.2, nightGlow, 2, 1.6, 3.05, false));
  g.add(box(0.5, 1.6, 0.5, 0x8a8f94, 4, 4.8, -2));
  return g;
}

export function makePalm() {
  const g = new THREE.Group();
  const trunk = new THREE.Group();
  const h = 9 + Math.random() * 5;
  for (let i = 0; i < 4; i++) {
    const s = cyl(0.55 - i * 0.06, 0.65 - i * 0.06, h / 4, 0x8a6a45, 5, i * 0.35, h / 8 + (i * h) / 4, 0);
    trunk.add(s);
  }
  const crown = new THREE.Group();
  crown.position.set(1.4, h, 0);
  for (let i = 0; i < 6; i++) {
    const leaf = box(1.6, 0.2, 7, 0x3f8f3a, 0, 0, 3.2, true);
    const holder = new THREE.Group();
    holder.rotation.y = (i / 6) * Math.PI * 2;
    leaf.rotation.x = 0.45;
    holder.add(leaf);
    crown.add(holder);
  }
  trunk.add(crown);
  g.add(trunk);
  g.userData = { sway: trunk, phase: Math.random() * 10 };
  return skin(g, 'palm', { parent: trunk });
}

export function makePine() {
  const g = new THREE.Group();
  const s = 0.8 + Math.random() * 0.6;
  g.add(cyl(0.6, 0.8, 4, 0x6b4a2e, 5, 0, 2, 0));
  g.add(cone(4.5, 8, 0x2f6e3a, 6, 0, 7, 0));
  g.add(cone(3.4, 6, 0x3a7d45, 6, 0, 10.5, 0));
  g.scale.setScalar(s);
  return skin(g, 'pine');
}

export function makeLighthouse() {
  const g = new THREE.Group();
  g.add(cyl(3, 4.5, 26, 0xf2f2f2, 10, 0, 13, 0));
  g.add(cyl(3.1, 3.6, 4, 0xc0392b, 10, 0, 10, 0));
  g.add(cyl(3.1, 3.3, 4, 0xc0392b, 10, 0, 20, 0));
  g.add(cyl(2.4, 2.4, 3, lampGlow, 8, 0, 27.5, 0));
  g.add(cone(3.2, 3, 0x222222, 8, 0, 30.5, 0));
  const beam = new THREE.Mesh(new THREE.ConeGeometry(14, 120, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  beam.geometry.translate(0, -60, 0);
  beam.rotation.z = Math.PI / 2 - 0.08;
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 27.5;
  beamPivot.add(beam);
  g.add(beamPivot);
  g.userData = { beamPivot, beam };
  return skin(g, 'lighthouse', { keep: [beamPivot] });
}

export function makeCrane() {
  const g = new THREE.Group();
  g.add(box(6, 4, 6, P.concrete, 0, 1, 0));
  g.add(box(1.6, 22, 1.6, 0xd4a017, 0, 13, 0));
  const arm = new THREE.Group();
  arm.position.y = 24;
  arm.add(box(1.4, 1.4, 30, 0xd4a017, 0, 0, 9));
  arm.add(box(3, 3, 5, 0x555555, 0, 0, -6));
  arm.add(box(0.2, 10, 0.2, 0x222222, 0, -5, 20));
  arm.add(box(3, 2, 3, 0x2e86c1, 0, -10.5, 20));
  g.add(arm);
  g.userData = { arm };
  skin(g, 'crane');
  const model = g.userData.ludo as THREE.Object3D | undefined;
  if (model) {
    // the whole crane slews on its turntable: centre the model's turntable on the tower axis and hang it off the arm
    const piv = (model.userData.fit?.pivot ?? [0, 0]) as number[];
    const sz = model.userData.size as THREE.Vector3;
    model.position.x = -piv[0] * sz.x * model.scale.x;
    model.position.z = -piv[1] * sz.z * model.scale.z;
    g.updateMatrixWorld(true);
    arm.attach(model);
  }
  g.userData.arm = arm;
  return g;
}

/** a person; the upgraded model set gets a jointed, dressed figure (see people.ts) */
export function makePerson(color?: number, role: Role = 'villager') {
  if (ludoActive()) return makeFigure(role, color);
  const g = new THREE.Group();
  const c = color ?? [0xd35400, 0x2e86c1, 0xf1c40f, 0xecf0f1, 0x27ae60, 0xc0392b][Math.floor(Math.random() * 6)];
  g.add(box(1, 1.8, 0.8, c, 0, 1.6, 0, false));
  g.add(box(0.7, 0.7, 0.7, 0xe0b890, 0, 2.9, 0, false));
  g.add(box(0.9, 1.2, 0.7, 0x34495e, 0, 0.6, 0, false));
  return g;
}

export function makeBird() {
  const g = new THREE.Group();
  const wingL = box(3, 0.1, 1, 0xf5f5f5, -1.5, 0, 0, false);
  const wingR = box(3, 0.1, 1, 0xf5f5f5, 1.5, 0, 0, false);
  const pl = new THREE.Group(); pl.add(wingL);
  const pr = new THREE.Group(); pr.add(wingR);
  g.add(pl, pr, box(0.6, 0.5, 1.6, 0xfafafa, 0, 0, 0, false));
  g.userData = { pl, pr, phase: Math.random() * 10 };
  return g;
}

export function makeDock(len = 40) {
  const g = new THREE.Group();
  g.add(box(8, 2, len, 0x7a5c3e, 0, 0, len / 2));
  for (let z = 4; z < len; z += 8) {
    g.add(cyl(0.6, 0.6, 10, 0x4a3a2a, 5, -4, -3, z));
    g.add(cyl(0.6, 0.6, 10, 0x4a3a2a, 5, 4, -3, z));
  }
  return skin(g, 'pier');
}

export function makeFlagship() {
  // the Combine's escape yacht for the ending scene
  const g = new THREE.Group();
  g.add(box(8, 4, 30, 0xf0f0f0, 0, 0, 0));
  g.add(box(6, 4, 12, P.enemyDark, 0, 4, -2));
  g.add(box(8.2, 1, 30.2, P.ember, 0, -1, 0));
  return g;
}
