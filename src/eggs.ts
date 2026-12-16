// Two small, undocumented easter eggs.
//  Rubber duck: a lonely sea stack in the north-west of the Reach has a rubber duck on it. Hover low over the rock
//  and it hops aboard, riding on the gunship's nose for the rest of the mission.
//  The Combine break room on Kiln Isle lives in entities.ts (BreakRoom).
import * as THREE from 'three';
import type { Game } from './game';
import { makeDuck, makeSeaStack } from './models';
import { t } from './i18n';
import { heightAt, ISLANDS, addFootprint, findLandSpot } from './world';
import { BreakRoom } from './entities';
import { dist } from './util';

const ROCK_SPOTS: [number, number][] = [[-1380, 1660], [-1450, 1560], [-1300, 1750], [-2300, 650]];

export class Eggs {
  private rock: THREE.Object3D | null = null;
  private duck: THREE.Group | null = null;
  private pos = new THREE.Vector2();
  private found = false;
  private hoverT = 0;
  constructor(private g: Game) {}

  /** called while building each mission */
  build() {
    const g = this.g;
    if (!this.rock) {
      const spot = ROCK_SPOTS.find(([x, z]) => [0, 1, 2, 3, 4, 5, 6, 7].every((i) => heightAt(x + Math.cos(i) * 40, z + Math.sin(i) * 40) < -3)) ?? ROCK_SPOTS[0];
      this.pos.set(spot[0], spot[1]);
      this.rock = makeSeaStack();
      this.rock.position.set(this.pos.x, -1, this.pos.y);
      this.rock.rotation.y = 0.7;
      g.scene.add(this.rock);
    }
    this.found = false; this.hoverT = 0;
    this.duck?.removeFromParent();
    this.duck = makeDuck();
    this.duck.position.set(-0.5, 8.6, 0.3);
    this.duck.rotation.y = 2.2;
    this.rock.add(this.duck);
    // the break room sits on Kiln Isle, away from the foundry
    const kiln = ISLANDS.find((i) => i.name === 'Kiln Isle');
    if (kiln) {
      const c = kiln as unknown as { _breakRoom?: THREE.Vector2 | null };
      if (c._breakRoom === undefined) {
        c._breakRoom = findLandSpot(kiln.x, kiln.z, kiln.r * 0.25, kiln.r * 0.7, 1.8, 14, 200, 12);
        if (c._breakRoom) addFootprint(c._breakRoom.x, c._breakRoom.y, 12);
      }
      if (c._breakRoom) g.add(new BreakRoom(g, c._breakRoom.x, c._breakRoom.y));
    }
  }

  update(dt: number) {
    const g = this.g, p = g.player;
    if (!this.duck) return;
    if (!this.found) {
      this.duck.position.y = 8.6 + Math.abs(Math.sin(g.time * 2)) * 0.15;
      const near = g.state === 'playing' && p.state === 'flying' && p.speed < 24 && dist(p.x, p.z, this.pos.x, this.pos.y) < 22;
      if (!near) { this.hoverT = 0; return; }
      p.hoverLow = Math.min(1, p.hoverLow + dt * 1.6);
      if (p.hoverLow < 0.85) return;
      this.hoverT += dt;
      if (this.hoverT < 0.8) return;
      this.found = true;
      this.duck.removeFromParent();
      const body = (p.obj.userData as { body: THREE.Object3D }).body;
      this.duck.position.set(0, 2.15, 6.0);
      this.duck.rotation.set(0, 0, 0);
      this.duck.scale.setScalar(1.15);
      body.add(this.duck);
      g.audio.squeak?.();
      g.hud.float(p.x, p.alt + 6, p.z, t('QUACK'), 'good');
      return;
    }
    // ride along with a little wobble
    this.duck.rotation.z = Math.sin(g.time * 3) * 0.12;
  }
}
