import * as THREE from 'three';

export type ProjKind = 'bullet' | 'bomb' | 'flak' | 'shell' | 'missile' | 'jetgun' | 'bshell' | 'abomb' | 'ciws' | 'flare';
export type Team = 'player' | 'enemy' | 'friend';

export interface Proj {
  kind: ProjKind;
  team: Team;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  dmg: number;
  // vertical interpolation for aimed shots (2.5D gameplay, 3D visuals)
  y0: number; y1: number; t: number; dur: number;
  // ballistic arc target (battleship shells)
  tx?: number; tz?: number; arc?: number;
  speed?: number;
  /** missile: flare it is chasing; lost = decoyed and no longer tracking the gunship */
  decoy?: Proj; lost?: boolean;
  dead?: boolean;
}

const VIS: Record<ProjKind, { geo: 'tracer' | 'ball' | 'bomb' | 'missile'; color: number; scale: [number, number, number] }> = {
  bullet: { geo: 'tracer', color: 0xfff2a0, scale: [0.5, 0.5, 5] },
  ciws: { geo: 'tracer', color: 0xa0e8ff, scale: [0.4, 0.4, 4] },
  jetgun: { geo: 'tracer', color: 0xff7050, scale: [0.5, 0.5, 5] },
  flak: { geo: 'ball', color: 0xffa040, scale: [1, 1, 1] },
  shell: { geo: 'ball', color: 0xff6a3a, scale: [0.9, 0.9, 0.9] },
  bshell: { geo: 'ball', color: 0xffd080, scale: [2, 2, 2] },
  bomb: { geo: 'bomb', color: 0x2a2a2a, scale: [1, 1, 1] },
  abomb: { geo: 'bomb', color: 0x4a1a10, scale: [1.3, 1.3, 1.3] },
  missile: { geo: 'missile', color: 0xeeeeee, scale: [1, 1, 1] },
  flare: { geo: 'ball', color: 0xfff0c0, scale: [1.6, 1.6, 1.6] },
};

export class ProjectileRenderer {
  meshes: Record<string, THREE.InstancedMesh> = {};
  private dummy = new THREE.Object3D();
  private col = new THREE.Color();
  constructor(scene: THREE.Scene) {
    const geos = {
      tracer: new THREE.BoxGeometry(1, 1, 1),
      ball: new THREE.IcosahedronGeometry(1, 0),
      bomb: new THREE.CapsuleGeometry(0.8, 2.2, 2, 6).rotateX(Math.PI / 2),
      missile: new THREE.CylinderGeometry(0.5, 0.5, 4, 6).rotateX(Math.PI / 2),
    };
    for (const k of Object.keys(geos) as (keyof typeof geos)[]) {
      const glow = k === 'tracer' || k === 'ball';
      const m = glow
        ? new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
        : new THREE.MeshLambertMaterial({ color: 0xffffff });
      const im = new THREE.InstancedMesh(geos[k], m, 600);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color());
      im.frustumCulled = false;
      im.count = 0;
      if (glow) im.layers.set(1);
      scene.add(im);
      this.meshes[k] = im;
    }
  }
  render(list: Proj[]) {
    const counts: Record<string, number> = { tracer: 0, ball: 0, bomb: 0, missile: 0 };
    for (const p of list) {
      const v = VIS[p.kind];
      const im = this.meshes[v.geo];
      const i = counts[v.geo]++;
      if (i >= 600) continue;
      this.dummy.position.set(p.x, p.y, p.z);
      const vy = p.kind === 'bomb' || p.kind === 'abomb' ? p.vy : 0;
      this.dummy.lookAt(p.x + p.vx, p.y + vy, p.z + p.vz);
      this.dummy.scale.set(...v.scale);
      this.dummy.updateMatrix();
      im.setMatrixAt(i, this.dummy.matrix);
      this.col.set(v.color);
      im.setColorAt(i, this.col);
    }
    for (const k in this.meshes) {
      const im = this.meshes[k];
      im.count = Math.min(600, counts[k]);
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
