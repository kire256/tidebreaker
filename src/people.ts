// Detailed people for the upgraded model set: jointed figures (hips, shoulders, head) dressed by role,
// with simple walk, run, wave and cheer poses. Classic mode keeps the three-box figures in models.ts.
// Geometry and materials are shared between all figures, so a hundred people cost very little.
import * as THREE from 'three';
import { mat } from './models';

export type Role = 'deck' | 'hostage' | 'villager' | 'worker' | 'sailor';
export type Pose = 'idle' | 'walk' | 'run' | 'wave' | 'cheer' | 'handsup' | 'signal';

interface Rig { body: THREE.Group; head: THREE.Group; armL: THREE.Group; armR: THREE.Group; legL: THREE.Group; legR: THREE.Group }
const rigs = new WeakMap<THREE.Object3D, Rig>();

const geoCache = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}
const boxG = (w: number, h: number, d: number) => geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
function part(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(g, mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent?.add(m);
  return m;
}
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a21, 0xffdbac];
const HAIR = [0x1b1b1b, 0x3b2314, 0x6a4e23, 0xb08d57, 0x8a8a8a];
/** flight-deck jersey colours: yellow directors, blue handlers, red ordnance, green catapult, white safety, purple fuel, brown plane captains */
export const DECK_COLORS = [0xf1c40f, 0x2e86c1, 0xc0392b, 0x27ae60, 0xecf0f1, 0x8e44ad, 0x8b5a2b];
const SHIRTS = [0xe74c3c, 0x3498db, 0xf39c12, 0x1abc9c, 0xecf0f1, 0x9b59b6, 0xe67e22, 0x16a085, 0xd35400];
const DULL = [0x7f8c8d, 0x95a5a6, 0x6d6158, 0x8e7b62, 0x5d6d7e, 0xa38f7a];
const PANTS = [0x34495e, 0x2c3e50, 0x5d4037, 0x7f6a4f, 0x2f3b44];

/** build a jointed figure about 3.3 units tall, feet at y=0, facing +z */
export function makeFigure(role: Role, color?: number): THREE.Group {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const skin = pick(SKIN), hair = pick(HAIR);
  let shirt: number, pants: number, shoes = 0x2b2b2b;
  switch (role) {
    case 'deck': shirt = color ?? pick(DECK_COLORS); pants = 0x7d7a5c; shoes = 0x3a2a1a; break;
    case 'worker': shirt = 0x5f6a6a; pants = 0x4a5050; shoes = 0x3a2a1a; break;
    case 'sailor': shirt = 0x1f3a5f; pants = 0x1f3a5f; break;
    case 'hostage': shirt = color ?? pick(DULL); pants = pick(PANTS); break;
    default: shirt = color ?? pick(SHIRTS); pants = pick(PANTS); shoes = pick([0x2b2b2b, 0x6b4a2b, 0xc8a165]);
  }

  // legs: pivot at the hip, so rotation.x swings them
  const legs: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.24, 1.3, 0);
    part(boxG(0.36, 1.12, 0.4), pants, 0, -0.56, 0, leg);
    part(boxG(0.38, 0.2, 0.6), shoes, 0, -1.2, 0.08, leg);
    body.add(leg); legs.push(leg);
  }
  part(boxG(0.88, 0.34, 0.5), pants, 0, 1.36, 0, body);
  // torso, slightly wider at the shoulders
  const torso = part(geo('torso', () => new THREE.CylinderGeometry(0.56, 0.46, 1.08, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.62)), shirt, 0, 2.0, 0, body);
  torso.castShadow = true;

  // role gear on the torso
  if (role === 'deck' || role === 'worker') {
    // float coat / hi-vis vest with reflective bands
    const vest = role === 'deck' ? shirt : 0xff7f11;
    part(geo('vest', () => new THREE.CylinderGeometry(0.59, 0.5, 0.8, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.66)), vest, 0, 1.95, 0, body);
    part(boxG(1.08, 0.1, 0.72), 0xdfe6e9, 0, 2.15, 0, body);
    part(boxG(1.0, 0.1, 0.68), 0xdfe6e9, 0, 1.8, 0, body);
  } else if (role === 'sailor') {
    // orange life vest over navy dungarees
    part(geo('lifevest', () => new THREE.CylinderGeometry(0.62, 0.55, 0.85, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.72)), 0xff6b1a, 0, 2.05, 0, body);
    part(boxG(0.5, 0.06, 0.06), 0xecf0f1, 0, 2.15, 0.4, body);
  } else if (role === 'villager' && Math.random() < 0.35) {
    // wrap skirt / sarong over the upper legs
    part(geo('skirt', () => new THREE.CylinderGeometry(0.48, 0.62, 0.8, 6, 1)), pick(SHIRTS), 0, 1.0, 0, body);
  }

  // arms: pivot at the shoulder; x swings forward/back, z lifts sideways
  const arms: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.68, 2.44, 0);
    const sleeve = role === 'deck' || role === 'worker' || role === 'sailor' || Math.random() < 0.5;
    part(boxG(0.26, 0.5, 0.3), shirt, 0, -0.22, 0, arm);
    part(boxG(0.24, 0.5, 0.28), sleeve ? shirt : skin, 0, -0.68, 0, arm);
    part(boxG(0.24, 0.24, 0.26), role === 'deck' ? 0xf5f5f5 : skin, 0, -1.05, 0, arm); // deck crew wear white gloves
    body.add(arm); arms.push(arm);
  }

  // head
  const head = new THREE.Group();
  head.position.set(0, 2.6, 0);
  part(boxG(0.22, 0.16, 0.22), skin, 0, 0.04, 0, head);
  part(geo('head', () => new THREE.SphereGeometry(0.34, 8, 6).scale(0.92, 1.05, 1)), skin, 0, 0.42, 0, head);
  part(boxG(0.18, 0.06, 0.03), 0x222222, 0, 0.48, 0.31, head); // eyes / brow line, gives the face a front
  switch (role) {
    case 'deck': {
      // cranial helmet with goggles and ear defenders
      part(geo('cranial', () => new THREE.SphereGeometry(0.37, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), shirt, 0, 0.5, -0.02, head);
      part(boxG(0.5, 0.13, 0.08), 0x1c2833, 0, 0.6, 0.3, head);
      for (const sx of [-1, 1]) part(boxG(0.1, 0.22, 0.2), 0x2b2b2b, sx * 0.34, 0.42, 0, head);
      break;
    }
    case 'worker': {
      const hat = pick([0xf1c40f, 0xff7f11, 0xecf0f1]);
      part(geo('hardhat', () => new THREE.SphereGeometry(0.38, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), hat, 0, 0.56, 0, head);
      part(geo('brim', () => new THREE.CylinderGeometry(0.46, 0.46, 0.05, 10)), hat, 0, 0.58, 0.04, head);
      break;
    }
    case 'sailor': {
      part(geo('dixie', () => new THREE.CylinderGeometry(0.3, 0.33, 0.2, 10)), 0xf5f5f5, 0, 0.78, 0, head);
      part(geo('dixieRim', () => new THREE.CylinderGeometry(0.4, 0.4, 0.08, 10)), 0xf5f5f5, 0, 0.7, 0, head);
      break;
    }
    case 'villager': {
      if (Math.random() < 0.45) {
        // brimmed sun hat
        part(geo('sunCrown', () => new THREE.CylinderGeometry(0.3, 0.36, 0.3, 10)), 0xd9b86c, 0, 0.8, 0, head);
        part(geo('sunBrim', () => new THREE.CylinderGeometry(0.62, 0.62, 0.05, 12)), 0xd9b86c, 0, 0.66, 0, head);
        part(geo('sunBand', () => new THREE.CylinderGeometry(0.37, 0.37, 0.09, 10)), 0x8e5a2b, 0, 0.72, 0, head);
      } else part(geo('hair', () => new THREE.SphereGeometry(0.36, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), hair, 0, 0.48, -0.03, head);
      break;
    }
    case 'hostage': {
      part(geo('hair', () => new THREE.SphereGeometry(0.36, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), hair, 0, 0.48, -0.03, head);
      break;
    }
  }
  body.add(head);
  rigs.set(root, { body, head, armL: arms[0], armR: arms[1], legL: legs[0], legR: legs[1] });
  return root;
}

/** pose a figure; phase is a running clock (seconds times speed). Does nothing for classic figures. */
export function posePerson(obj: THREE.Object3D, pose: Pose, phase: number) {
  const r = rigs.get(obj);
  if (!r) return;
  const s = Math.sin(phase);
  let lean = 0, armLx = 0, armRx = 0, armLz = -0.08, armRz = 0.08, legL = 0, legR = 0, nod = 0;
  switch (pose) {
    case 'idle':
      armLx = Math.sin(phase * 0.3) * 0.06; armRx = -armLx; nod = Math.sin(phase * 0.2) * 0.08;
      break;
    case 'walk':
      legL = s * 0.55; legR = -s * 0.55; armLx = -s * 0.45; armRx = s * 0.45;
      break;
    case 'run':
      lean = 0.3; legL = s * 0.95; legR = -s * 0.95; armLx = -s * 0.9 - 0.3; armRx = s * 0.9 - 0.3;
      break;
    case 'wave':
      armLx = 0.05; armRz = 2.55 + s * 0.45; nod = -0.12;
      break;
    case 'cheer':
      armLz = -2.7 - s * 0.25; armRz = 2.7 + s * 0.25; nod = -0.25;
      break;
    case 'handsup':
      // hands behind the head, head bowed
      armLz = 2.4; armRz = -2.4; armLx = -0.55; armRx = -0.55; nod = 0.35;
      break;
    case 'signal': {
      // flight-deck director: arms out, sweeping in turn
      armLz = -1.45 - Math.sin(phase * 0.8) * 0.35; armRz = 1.45 + Math.sin(phase * 0.8 + 1.4) * 0.35;
      armLx = -0.2; armRx = -0.2;
      break;
    }
  }
  r.body.rotation.x = lean;
  r.armL.rotation.set(armLx, 0, armLz);
  r.armR.rotation.set(armRx, 0, armRz);
  r.legL.rotation.x = legL; r.legR.rotation.x = legR;
  r.head.rotation.x = nod;
}
