import { t, getLang } from './i18n';
import * as THREE from 'three';
import { MenuFlyby } from './flyby';
import type { Cheats } from './debug';
import { desktop, type HudWidth } from './display';
import { license } from './license';
import { maybeAskForReview } from './review';
import { Rescue, Compound } from './rescue';
import { Audio, distVol } from './audio';
import { Comms } from './comms';
import { HUD } from './hud';
import { Tips } from './tips';
import { Eggs } from './eggs';
import { placeFor, addScore, scoresTable, initials } from './scores';
import { Input } from './input';
import { Particles } from './particles';
import { Proj, ProjectileRenderer } from './projectiles';
import { Weather } from './weather';
import { Achievements } from './achievements';
import { Player, forwardPad, FORWARD_PAD } from './player';
import { Ambient, villageSites } from './ambient';
import { BaySim, DIFFICULTIES, Difficulty, OPERATIONS, Operation, combine } from './sim';
import {
  Entity, Gunner, Carrier, Factory, Shipyard, Hangar, Runway, taxiRoute, RadarStation, House, FishingBoat, Truck, Battleship, makeAirstrip,
} from './entities';
import { setNightLevel, makeFishingBoat, makeHelipad, makePerson, posePerson, mat } from './models';
import {
  ISLANDS, buildTerrain, addFootprint, clearDynamicFootprints, Water, Environment, heightAt, coastPoint, CARRIER_POS, ALT, findLandSpot, Island, wrapAngleTo, wrapCoord, wrapDist, WORLD_HALF, WRAP,
} from './world';
import { angleTo, clamp, dist, lerp, rand, pick, fmtTime, store } from './util';

export type GameState = 'menu' | 'intro' | 'playing' | 'paused' | 'victory' | 'defeat';

export interface Settings {
  controls: 'classic' | 'direct';
  voices: boolean;
  music: number;
  sfx: number;
  voice: number;
  shake: boolean;
  vibration: boolean;
  quality: 'auto' | 'high' | 'low';
  difficulty: string;
  camera: 'tactical' | 'chase';
  /** camera zoom level index into ZOOMS (near, normal, far) */
  zoomLevel: number;
  op: number;
  hudWidth: HudWidth;
  padGuide: boolean;
  tips: boolean;
  /** which soundtrack plays: the recorded Mozart AI one or the original synth one */
  soundtrack: 'mozart' | 'synth';
}

/** camera zoom levels cycled with C / Y */
export const ZOOMS = [{ name: 'NEAR', z: 0.72 }, { name: 'NORMAL', z: 1 }, { name: 'FAR', z: 1.38 }];

const FLAVOR = [
  'Saltmarrow fish market reports a fine catch of silver bream',
  'Weather: light trade winds, seas moderate, visibility good',
  'Brightwater lighthouse keeper marks thirty years of service',
  'Combine radio claims "record steel output" at Magnate\'s Anvil',
  'Meridian galley announces fish pie for supper. Again.',
  'Lowtide villagers report Combine trucks requisitioning fuel',
  'Weir Holm ferry suspended until further notice',
  'Tide tables: high water at Gullrest within the hour',
  'Reach Radio plays requests for the crew of the Meridian',
  'Seabird colony on Skerry undisturbed by the fighting, say naturalists',
  'Combine Magnate Orsolya Vex has not been seen in public for six weeks',
  'Heron Bank fishermen hide their boats in the mangroves',
];

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  env: Environment;
  water: Water;
  weather: Weather;
  ach = new Achievements();
  particles: Particles;
  projRenderer: ProjectileRenderer;
  audio = new Audio();
  /** seconds left of forced heavy-combat music after the player takes a hit */
  musicHeat = 0;
  comms: Comms;
  input = new Input();
  hud: HUD;
  tips!: Tips;
  eggs = new Eggs(this);
  ambient!: Ambient;
  sim!: BaySim;
  player!: Player;
  carrier!: Carrier;
  shipyard!: Shipyard;
  hangar: Hangar | null = null;
  runway: Runway | null = null;
  carrierSunk = false;
  /** called once initials are saved to the high-score table */
  onScoreSaved: (() => void) | null = null;
  /** debug panel toggles; debugUsed switches off achievements and the best score for the mission */
  cheats: Cheats = { god: false, ammo: false, freeze: false };
  debugUsed = false;
  markDebug() {
    if (this.debugUsed) return;
    this.debugUsed = true; this.ach.blocked = true;
    this.comms.ticker(t('DEBUG TOOLS ON: achievements and best score are off for this mission'), 'alert');
  }
  /** carrier-lost victory set dressing on Palm Cay (survivors, lifeboats, bonfires) */
  vigil: { group: THREE.Group; fires: THREE.Vector3[]; crew: THREE.Object3D[] } | null = null;
  rescue = new Rescue(this);
  flyby!: MenuFlyby;
  /** where the latest bomb went off (runway craters) */
  lastBlast: THREE.Vector2 | null = null;
  /** aircraft can take off from Gullrest: hangar standing and runway not cratered shut */
  get canLaunch() { return !!this.hangar?.alive && this.runwayOpen; }
  /** where the gunship goes home to: the carrier's pad, or the forward pad once the carrier is gone */
  homePad() { const p = this.player.basePad(); return new THREE.Vector2(p.x, p.z); }
  get runwayOpen() { return !this.runway || this.runway.alive; }
  radar: RadarStation | null = null;
  factories: Factory[] = [];
  entities: Entity[] = [];
  projs: Proj[] = [];
  state: GameState = 'menu';
  prevState: GameState = 'menu';
  time = 0;          // mission time
  clock = 0;         // real time
  timeScale = 1;
  score = 0;
  lives = 3;
  bonusAt = [25000, 60000, 100000];
  diff: Difficulty = DIFFICULTIES.veteran;
  op: Operation = OPERATIONS[0];
  settings: Settings;
  stats = this.freshStats();
  camTarget = new THREE.Vector3(0, 0, CARRIER_POS.z);
  camPos = new THREE.Vector3(0, 300, CARRIER_POS.z + 200);
  zoom = 1;
  /** zoom the camera eases toward (C / Y cycles the levels, the mouse wheel fine-tunes) */
  zoomTarget = 1;
  mobile = false;
  /** 2 = full, 1 = reduced resolution and shadow detail, 0 = no shadows (auto mode steps down when frames drop) */
  qualityLevel = 2;
  private perfT = 0; private perfFrames = 0; private perfTime = 0;
  private bombRing!: THREE.Mesh;
  private lastBuzz = 0;
  shakeAmt = 0;
  cine: { t: number; phase: number; kind: string; landedAt: number; fw: number; flotilla: FishingBoat[] } | null = null;
  respawnT = -1;
  onDebrief: (() => void) | null = null;
  onMenu: (() => void) | null = null;
  private staticBuilt = false;

  constructor(container: HTMLElement) {
    this.settings = Object.assign({ controls: 'classic', voices: true, music: 0.55, sfx: 0.8, voice: 1, shake: true, vibration: true, quality: 'auto', difficulty: 'veteran', camera: 'tactical', op: 1, hudWidth: '21:9', padGuide: true, tips: true, zoomLevel: 1, soundtrack: 'mozart' }, JSON.parse(store.get('tidebreaker.settings', '{}') || '{}'));
    this.settings.camera = 'tactical';
    this.audio.recorded = this.settings.soundtrack !== 'synth';
    this.settings.zoomLevel = clamp(Math.round(this.settings.zoomLevel ?? 1), 0, ZOOMS.length - 1);
    this.zoom = this.zoomTarget = ZOOMS[this.settings.zoomLevel].z;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const mobile = window.matchMedia?.('(pointer: coarse)').matches;
    this.mobile = !!mobile;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.25 : 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.localClippingEnabled = true; // Ludo Leviathan build-up
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 2, 5000);
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
    window.addEventListener('wheel', (e) => { this.zoomTarget = clamp(this.zoomTarget + Math.sign(e.deltaY) * 0.08, 0.6, 1.6); }, { passive: true });

    this.env = new Environment(this.scene);
    if (mobile) this.env.sun.shadow.mapSize.set(1024, 1024);
    this.input.onGamepadChange = (on) => { if (this.state === 'playing') this.comms.ticker(on ? t('Gamepad connected: left stick flies, right stick aims') : t('Gamepad disconnected'), 'info'); };
    this.scene.add(buildTerrain());
    this.water = new Water(mobile ? 160 : 240);
    this.weather = new Weather(this.scene, mobile ? 1200 : 2600);
    this.weather.onChange = (on, heavy) => {
      if (this.state !== 'playing') return;
      if (on) { this.comms.ticker(heavy ? t('Storm warning — heavy squall over the Reach') : t('Rain moving in over the bay'), 'alert'); this.comms.say('control', heavy ? 'Kestrel, a storm is rolling over the Reach. Their gunners will have a hard time seeing you.' : 'Kestrel, a squall is moving in. Visibility is dropping.', 0, 'wx', 60); }
      else { this.comms.ticker(t('Skies clearing over the Reach'), 'info'); }
    };
    this.weather.onThunder = (delay, power) => { this.audio.thunder(delay, power); this.rumble(0.25 * power, 220); };
    this.applyQuality();
    this.ach.onUnlock = (a) => { this.hud.achievement(a); this.audio.achievement(); this.rumble(0.3, 160); desktop?.unlockAchievement?.(a.id); };
    // bomb aim marker: where a bomb dropped right now would land
    const ringGeo = new THREE.RingGeometry(5.5, 7.5, 28).rotateX(-Math.PI / 2);
    this.bombRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.55, depthWrite: false }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(1.4, 12).rotateX(-Math.PI / 2), this.bombRing.material);
    this.bombRing.add(dot);
    this.bombRing.layers.set(1); dot.layers.set(1);
    this.bombRing.visible = false;
    this.scene.add(this.bombRing);
    this.flyby = new MenuFlyby(this.scene);
    // pause when the app goes to the background (phone call, home button, tab switch)
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.togglePause(); });
    this.water.mesh.layers.set(1);
    this.env.sun.layers.enable(1);
    this.env.hemi.layers.enable(1);
    this.scene.add(this.water.mesh);
    this.particles = new Particles(this.scene);
    this.particles.setCamera(this.camera);
    this.projRenderer = new ProjectileRenderer(this.scene);
    this.comms = new Comms(this.audio);
    this.comms.voices = this.settings.voices;
    this.applyAudioSettings();
    this.hud = new HUD(this);
    this.tips = new Tips(this);
    this.buildMission();
  }

  applyQuality() {
    const q = this.settings.quality;
    if (q === 'high') this.qualityLevel = 2;
    else if (q === 'low') this.qualityLevel = 0;
    const lvl = this.qualityLevel, dpr = window.devicePixelRatio;
    this.renderer.setPixelRatio(Math.min(dpr, lvl === 2 ? (this.mobile ? 1.25 : 1.5) : lvl === 1 ? 1 : 0.85));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    const sun = this.env.sun;
    sun.castShadow = lvl > 0;
    const ms = lvl === 2 && !this.mobile ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); (sun.shadow as any).map = null; }
  }
  /** auto quality: if the game runs below ~42 fps for a few seconds, drop one level (never climbs back, to avoid flicker) */
  private watchPerf(rawDt: number) {
    if (this.settings.quality !== 'auto' || this.state !== 'playing' || this.qualityLevel === 0) return;
    this.perfFrames++; this.perfTime += rawDt; this.perfT += rawDt;
    if (this.perfT < 4) return;
    const fps = this.perfFrames / this.perfTime;
    this.perfT = this.perfFrames = this.perfTime = 0;
    if (fps < 42) { this.qualityLevel--; this.applyQuality(); }
  }
  /** controller rumble and phone vibration */
  rumble(strength: number, ms: number) {
    if (!this.settings.vibration || strength <= 0.02) return;
    const pad = (() => { try { return Array.from(navigator.getGamepads?.() ?? []).find((p) => p); } catch { return null; } })();
    const act = (pad as any)?.vibrationActuator;
    if (act?.playEffect && this.input.gamepadActive) {
      act.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.7) }).catch(() => {});
    } else if (this.input.touchActive && navigator.vibrate) {
      const now = performance.now();
      if (now - this.lastBuzz > 90) { this.lastBuzz = now; navigator.vibrate(Math.round(Math.min(ms, 30 + strength * 90))); }
    }
  }
  private updateBombRing() {
    const p = this.player, ring = this.bombRing;
    const crashing = this.state === 'playing' && p.state === 'crashing';
    const show = (this.state === 'playing' && p.state === 'flying' && p.bombs > 0) || crashing;
    ring.visible = show;
    if (!show) return;
    if (crashing) {
      // going down: mark where the wreck will hit at its current heading and speed
      let lx = p.x, lz = p.z, alt = p.alt, ct = p.crashT, gy = Math.max(0, heightAt(lx, lz));
      for (let i = 0; i < 60 && alt > gy + 1; i++) {
        const st = 0.05; alt -= st * (4 + ct * 3.6); ct += st;
        lx = wrapCoord(lx + p.vx * st); lz = wrapCoord(lz + p.vz * st); gy = Math.max(0, heightAt(lx, lz));
      }
      ring.position.set(lx, gy < 0.5 ? 4 : gy + 1.2, lz);
      const hit = this.entities.some((e) => e.alive && e.team === 'enemy' && !e.air && e.hitTest(lx, lz, 10));
      const m = ring.material as THREE.MeshBasicMaterial;
      m.color.set(hit ? 0xff3030 : 0xff7a30);
      m.opacity = 0.6 + Math.sin(this.clock * 18) * 0.25;
      ring.scale.setScalar(1.8 + Math.sin(this.clock * 18) * 0.1);
      return;
    }
    // bomb: starts at alt-3 with vy -2, gravity 70, keeps 70% of the gunship's ground speed
    let gy = Math.max(0, heightAt(p.x, p.z)), lx = p.x, lz = p.z;
    for (let i = 0; i < 2; i++) {
      const h = p.alt - 3 - gy;
      const t = (-2 + Math.sqrt(4 + 4 * 35 * Math.max(0, h))) / 70;
      lx = wrapCoord(p.x + p.vx * 0.7 * t); lz = wrapCoord(p.z + p.vz * 0.7 * t);
      gy = Math.max(0, heightAt(lx, lz));
    }
    ring.position.set(lx, gy < 0.5 ? 4 : gy + 1.2, lz);
    const onTarget = this.entities.some((e) => e.alive && e.team === 'enemy' && !e.air && (e.structure || e.ship || e.bombOnly) && e.hitTest(lx, lz, 4));
    const m = ring.material as THREE.MeshBasicMaterial;
    m.color.set(onTarget ? 0xff3030 : 0xffb040);
    m.opacity = onTarget ? 0.75 + Math.sin(this.clock * 14) * 0.2 : 0.4;
    ring.scale.setScalar(onTarget ? 1.15 + Math.sin(this.clock * 14) * 0.08 : 1);
  }
  applyAudioSettings() {
    const s = this.settings;
    this.audio.musicVol = s.music; this.audio.setMusicVol(s.music);
    this.audio.setSfxVol(s.sfx); this.audio.setVoiceVol(s.voice);
    this.audio.recorded = s.soundtrack !== 'synth'; this.audio.music?.setRecorded(this.audio.recorded);
    this.comms.voices = s.voices && s.voice > 0.001;
  }
  saveSettings() { store.set('tidebreaker.settings', JSON.stringify(this.settings)); }
  freshStats() { return { shots: 0, bombs: 0, factories: 0, convoys: 0, aircraft: 0, ground: 0, battleships: 0, civilians: 0, deaths: 0, sabotage: 0, missiles: 0, flares: 0, sailed: 0 }; }

  // ---------------------------------------------------------------------------
  // World setup

  private buildStatic() {
    // ports
    for (const isl of ISLANDS) if (isl.factory || isl.factoryOp) {
      let dx = 0 - isl.x, dz = 350 - isl.z;
      if (isl.shipyard) { dx = 1; dz = 0.25; }
      isl.port = coastPoint(isl, dx, dz, -8, 26);
    }
    const gull = ISLANDS.find((i) => i.airfield)!;
    this.scene.add(makeAirstrip(gull));
    // taxiway from the hangar door to the runway threshold
    const tr = taxiRoute(gull);
    for (let i = 0; i < tr.path.length - 1; i++) {
      const a = tr.path[i], b = tr.path[i + 1], len = a.distanceTo(b);
      const tw = new THREE.Mesh(new THREE.BoxGeometry(12, 1, len + 12), new THREE.MeshStandardMaterial({ color: 0x45454a, roughness: 0.95 }));
      tw.position.set((a.x + b.x) / 2, tr.y - 0.55, (a.y + b.y) / 2);
      tw.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
      tw.receiveShadow = true;
      this.scene.add(tw);
      addFootprint(a.x, a.y, 9, { bx: b.x, bz: b.y });
    }
    // keep random placements off the runway and the hangar (runway: 260 long, centred at +30,-10, turned 0.15 rad)
    const rx = gull.x + 30, rz = gull.z - 10, ux = Math.sin(0.15) * 130, uz = Math.cos(0.15) * 130;
    addFootprint(rx - ux, rz - uz, 20, { bx: rx + ux, bz: rz + uz });
    addFootprint(gull.x - 40, gull.z + 60, 26);
    // Palm Cay forward pad: rearm only, the fallback base if the Meridian is lost
    const fp = makeHelipad();
    fp.position.set(FORWARD_PAD.x, FORWARD_PAD.y - 0.6, FORWARD_PAD.z);
    this.scene.add(fp);
    addFootprint(FORWARD_PAD.x, FORWARD_PAD.z, 30);
    // docks
    for (const isl of ISLANDS) if (isl.port) addFootprint(isl.port.x, isl.port.y, 14);
  }

  buildMission() {
    this.tips?.restart();
    // clear previous
    for (const e of this.entities) e.dispose();
    this.entities = [];
    this.factories = [];
    this.projs = [];
    this.particles.clear();
    if (this.player) this.player.obj.removeFromParent();
    if (!this.staticBuilt) this.buildStatic();
    clearDynamicFootprints();

    this.op = this.opPlayable(this.settings.op) ? OPERATIONS[this.settings.op - 1] : OPERATIONS[0];
    const dk = license.diffAllowed(this.settings.difficulty) ? this.settings.difficulty : 'veteran';
    this.diff = combine(DIFFICULTIES[dk] ?? DIFFICULTIES.veteran, this.op);
    this.carrierSunk = false;
    this.debugUsed = this.cheats.god || this.cheats.ammo || this.cheats.freeze; this.ach.blocked = this.debugUsed;
    if (this.vigil) { this.vigil.group.removeFromParent(); this.vigil = null; }
    this.carrier = new Carrier(this);
    this.add(this.carrier);
    this.rescue.setup();
    for (const isl of ISLANDS) {
      if (this.isFactory(isl)) {
        const f = new Factory(this, isl);
        const lvl = this.op.startLevels[this.factories.length] ?? 1;
        if (lvl > 1) f.setLevel(lvl);
        this.factories.push(f); this.add(f);
      }
      if (isl.shipyard) {
        const c = coastPoint(isl, 0, 1, -9, 0);
        this.shipyard = new Shipyard(this, c.x, c.y + 92);
        this.add(this.shipyard);
      }
      if (isl.airfield) { this.hangar = new Hangar(this, isl); this.add(this.hangar); this.runway = new Runway(this, isl); this.add(this.runway); }
      if (isl.radar) { this.radar = new RadarStation(this, isl); this.add(this.radar); }
      if (isl.village) {
        const cache = isl as any;
        cache._village ??= villageSites(isl, Math.floor(isl.r / 22));
        for (const s of cache._village as THREE.Vector2[]) this.add(new House(this, s.x, s.y));
        for (let i = 0; i < 2; i++) {
          const a = rand(0, Math.PI * 2);
          const c = coastPoint(isl, Math.cos(a), Math.sin(a), -8, 60);
          this.add(new FishingBoat(this, c.x, c.y));
        }
      }
    }
    this.eggs.build();
    for (const f of this.factories) {
      const n = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) this.add(new Truck(this, new THREE.Vector2(f.x + rand(-20, 20), f.z + rand(-20, 20)), f.dockLand.clone()));
    }
    this.sim = new BaySim(this);
    // seed some starting defenses
    // expanded foundries (later operations) start with more, and grade 3 ones with a missile site
    for (const f of this.factories) for (let i = 0; i < 1 + f.level; i++) { f.stock += 18; this.sim.tryBuild(f, i === 0); }
    this.player = new Player(this);
    this.player.respawn();
    this.player.invuln = 0;
    if (!this.staticBuilt) {
      this.ambient = new Ambient(this);
      this.ambient.populate();
      this.staticBuilt = true;
    }
    this.time = 0;
    this.score = 0;
    this.lives = this.diff.lives;
    this.stats = this.freshStats();
    this.bonusAt = [25000, 60000, 100000];
    this.cine = null;
    this.timeScale = 1;
    this.respawnT = -1;
    this.env.time = 0.36;
    this.env.frozen = false;
    const pad = this.player.basePad();
    this.camTarget.set(pad.x, 0, pad.z);
    this.camPos.set(pad.x, 215, pad.z + 140);
  }

  add(e: Entity) { this.entities.push(e); this.scene.add(e.obj); }

  isFactory(isl: { factory?: boolean; factoryOp?: number }) { return !!isl.factory || (isl.factoryOp !== undefined && this.op.id >= isl.factoryOp); }
  /** highest operation won so far (0 = none) */
  get opsWon() { return Number(store.get('tidebreaker.opsWon', '0')) || 0; }
  opUnlocked(id: number) { return id >= 1 && id <= OPERATIONS.length && (license.access || id <= this.opsWon + 1); }
  /** unlocked by progress, and included in this copy of the game (Android free version: operation 1 only) */
  opPlayable(id: number) { return this.opUnlocked(id) && license.opAllowed(id); }

  // ---------------------------------------------------------------------------
  // Projectiles & combat

  fire(o: Partial<Proj> & { kind: Proj['kind']; team: Proj['team']; x: number; y: number; z: number; vx: number; vz: number }) {
    const p: Proj = { vy: 0, life: 1, dmg: 1, y0: o.y, y1: o.y, t: 0, dur: 1, ...o } as Proj;
    this.projs.push(p);
    return p;
  }

  aimShot(from: { x: number; z: number }, y: number, kind: Proj['kind'], speed: number, dmg: number) {
    const p = this.player;
    const d = dist(from.x, from.z, p.x, p.z);
    const tt = d / speed;
    const lead = (this.radar?.alive ? 0.85 : 0.55) * rand(0.7, 1.15);
    const spread = (this.radar?.alive ? 6 : 12) + this.weather.spreadBonus;
    const tx = p.x + p.vx * tt * lead + rand(-spread, spread), tz = p.z + p.vz * tt * lead + rand(-spread, spread);
    const a = angleTo(from.x, from.z, tx, tz);
    this.fire({ kind, team: 'enemy', x: from.x, y, z: from.z, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, life: Math.min(2.4, tt * 1.25 + 0.25), dmg: dmg * ((from as { dmgMul?: number }).dmgMul ?? 1), y0: y, y1: ALT, dur: Math.max(0.2, tt) });
    if (Math.random() < 0.5) this.audio.enemyShot(this.vol(from.x, from.z) * 0.7);
  }

  explode(x: number, y: number, z: number, radius: number, dmg: number, byPlayer: boolean) {
    const ground = heightAt(x, z);
    const wet = ground < 0 && !this.entities.some((e) => e.alive && (e.ship || e.kind === 'shipyard') && e.hitTest(x, z, 0));
    if (wet) {
      // open water: a splash and a muffled thump instead of a fireball; nearby boats still take the blast below
      this.particles.waterBlast(x, z, 1.1);
      this.audio.splash(this.vol(x, z) * 2.5);
      this.audio.explosion(0.5, this.vol(x, z) * 0.45);
      this.rumble(0.3 * this.vol(x, z), 100);
      this.shake(0.25);
    } else {
      this.particles.explosion(x, Math.max(y, 0.5), z, 1.1);
      this.audio.explosion(1.1, this.vol(x, z));
      this.rumble(0.5 * this.vol(x, z), 140);
      this.shake(0.5);
    }
    this.ambient.scare(x, z, 80);
    this.lastBlast = new THREE.Vector2(x, z);
    for (const e of this.entities) {
      if (e.kind === 'compound') { if (byPlayer && e.hitTest(x, z, radius * 0.5)) (e as Compound).bombed(); continue; }
      if (!e.alive || e.air || e.team === 'friend') continue;
      if (e.hitTest(x, z, radius * 0.5)) e.damage(dmg, 'bomb', byPlayer);
      else if (e.hitTest(x, z, radius)) e.damage(dmg * 0.45, 'blast', byPlayer);
    }
  }

  /** the wrecked gunship hits the ground: a heavy blast that hurts whatever the pilot steered it into */
  crashImpact(x: number, y: number, z: number) {
    if (this.state !== 'playing') return;
    const r = 30, near = this.entities.filter((e) => e.alive && !e.air && e.team === 'enemy' && e.hitTest(x, z, r));
    for (const e of this.entities) {
      if (e.kind === 'compound' || !e.alive || e.air || e.team === 'friend') continue;
      if (e.hitTest(x, z, r * 0.5)) e.damage(90, 'bomb', true);
      else if (e.hitTest(x, z, r)) e.damage(40, 'blast', true);
    }
    this.ambient.scare(x, z, 90);
    this.lastBlast = new THREE.Vector2(x, z);
    const killed = near.filter((e) => !e.alive).length;
    if (killed > 0) this.comms.ticker(t('Kestrel went down fighting — {n} targets destroyed in the crash', { n: killed }), 'good');
    else if (near.length > 0) this.comms.ticker(t('Kestrel went down fighting — the wreck hit enemy targets'), 'good');
  }

  /** pop a flare salvo behind the gunship; most missiles in range break lock and chase a flare */
  dropFlares(x: number, z: number, vx: number, vz: number, heading: number) {
    const flares: Proj[] = [];
    for (let i = 0; i < 6; i++) {
      const a = heading + Math.PI + (i - 2.5) * 0.45 + rand(-0.1, 0.1), sp = rand(35, 60);
      flares.push(this.fire({ kind: 'flare', team: 'player', x, y: ALT - 2, z, vx: vx * 0.4 + Math.sin(a) * sp, vy: rand(4, 12), vz: vz * 0.4 + Math.cos(a) * sp, life: rand(2.6, 3.4), dmg: 0 }));
    }
    let fooled = 0;
    for (const m of this.projs) {
      if (m.kind !== 'missile' || m.dead || m.lost || m.decoy) continue;
      if (wrapDist(m.x, m.z, x, z) > 520 || Math.random() > 0.9) continue;
      m.decoy = flares[Math.floor(Math.random() * flares.length)];
      fooled++;
    }
    this.particles.flash(x, ALT, z, 10, 0xffe0a0);
    this.audio.flare(0.8);
    this.stats.flares++;
    return fooled;
  }

  private updateProjectiles(dt: number) {
    const pl = this.player;
    for (const p of this.projs) {
      if (p.dead) continue;
      p.life -= dt; p.t += dt;
      switch (p.kind) {
        case 'bomb':
        case 'abomb': {
          p.vy -= 70 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          if (p.kind === 'bomb') {
            const ground = Math.max(0, heightAt(p.x, p.z));
            const deck = p.y < 10 && this.entities.some((e) => e.alive && e.ship && e.hitTest(p.x, p.z, 1));
            if (p.y <= ground + 0.5 || deck) { p.dead = true; this.explode(p.x, p.y, p.z, 24, p.dmg, true); }
          } else {
            if (p.y <= 13.5 && this.carrier.hitTest(p.x, p.z, 0)) {
              p.dead = true;
              this.carrier.damage(p.dmg, 'blast', false);
              this.particles.explosion(p.x, 13, p.z, 1.3);
              this.audio.explosion(1.2, this.vol(p.x, p.z));
            } else if (p.y <= 0) { p.dead = true; this.particles.splash(p.x, p.z, 1.3); this.audio.splash(this.vol(p.x, p.z)); }
          }
          break;
        }
        case 'missile': {
          const sp = Math.hypot(p.vx, p.vz);
          let h = Math.atan2(p.vx, p.vz);
          if (p.decoy && p.decoy.dead) { p.decoy = undefined; p.lost = true; }
          const tgt = p.decoy ?? (pl.targetable && !p.lost ? pl : null);
          if (tgt === pl) p.y1 = pl.alt;
          if (tgt) {
            const want = wrapAngleTo(p.x, p.z, tgt.x, tgt.z);
            let d = want - h; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
            h += clamp(d, -1.7 * dt, 1.7 * dt);
          }
          const ns = Math.min(p.speed ?? 135, sp + 120 * dt);
          p.vx = Math.sin(h) * ns; p.vz = Math.cos(h) * ns;
          p.x = wrapCoord(p.x + p.vx * dt); p.z = wrapCoord(p.z + p.vz * dt);
          p.y = lerp(p.y0, p.y1, clamp(p.t / p.dur, 0, 1));
          if (Math.random() < dt * 40) this.particles.trail(p.x, p.y, p.z, 0xe0e0e0, 1.4);
          if (p.decoy && wrapDist(p.x, p.z, p.decoy.x, p.decoy.z) < 7) { p.dead = true; this.ach.unlock('smoke_mirrors'); this.particles.explosion(p.x, p.y, p.z, 0.5); this.audio.explosion(0.5, this.vol(p.x, p.z)); }
          else if (!p.lost && pl.targetable && dist(p.x, p.z, pl.x, pl.z) < 6) { p.dead = true; pl.damage(p.dmg); this.particles.explosion(p.x, p.y, p.z, 0.6); }
          else if (p.life <= 0) { p.dead = true; this.particles.explosion(p.x, p.y, p.z, 0.4); }
          break;
        }
        case 'flare': {
          const k = 1 - dt * 1.6;
          p.vx *= k; p.vz *= k; p.vy -= 9 * dt;
          p.x = wrapCoord(p.x + p.vx * dt); p.y += p.vy * dt; p.z = wrapCoord(p.z + p.vz * dt);
          if (Math.random() < dt * 30) this.particles.trail(p.x, p.y, p.z, 0xfff4e0, 1.1);
          if (Math.random() < dt * 20) this.particles.flash(p.x, p.y, p.z, 3.5, 0xffd890);
          break;
        }
        case 'bshell': {
          p.x += p.vx * dt; p.z += p.vz * dt;
          const s = clamp(p.t / p.dur, 0, 1);
          p.y = lerp(p.y0, p.y1, s) + (p.arc ?? 0) * 4 * s * (1 - s);
          if (p.life <= 0) {
            p.dead = true;
            if (this.carrier.hitTest(p.tx!, p.tz!, 0)) {
              this.carrier.damage(p.dmg, 'blast', false);
              this.particles.explosion(p.tx!, 14, p.tz!, 1.8);
              this.audio.explosion(1.6, this.vol(p.tx!, p.tz!));
              this.shake(0.4);
            } else { this.particles.splash(p.tx!, p.tz!, 2.2); this.audio.splash(this.vol(p.tx!, p.tz!)); }
          }
          break;
        }
        default: {
          p.x += p.vx * dt; p.z += p.vz * dt;
          p.y = lerp(p.y0, p.y1, clamp(p.t / p.dur, 0, 1));
          if (p.team === 'player') {
            for (const m of this.projs) {
              if (m.kind !== 'missile' || m.dead || wrapDist(p.x, p.z, m.x, m.z) > 5) continue;
              p.dead = m.dead = true;
              this.particles.explosion(m.x, m.y, m.z, 0.5);
              this.audio.explosion(0.5, this.vol(m.x, m.z));
              this.addScore(25, m.x, m.y + 6, m.z, 'MISSILE');
              this.stats.missiles++;
              this.ach.unlock('bullet_beats_rocket');
              break;
            }
            if (p.dead) break;
            for (const e of this.entities) {
              if (!e.alive || e.team === 'friend' || e.noBullets) continue;
              if (e.hitTest(p.x, p.z, 1.5)) {
                p.dead = true;
                e.damage(p.dmg, 'bullet', true);
                if (!e.bombOnly) this.particles.sparks(p.x, e.air ? e.y : Math.max(e.y + 3, p.y), p.z, 3);
                break;
              }
            }
            if (!p.dead && p.y < heightAt(p.x, p.z) + 1) {
              p.dead = true;
              this.particles.smokePuff(p.x, p.y, p.z, 1.2, 0.2, 3, 0.6);
            }
            if (!p.dead && p.life <= 0 && heightAt(p.x, p.z) < 0 && Math.random() < 0.3) this.particles.wake(p.x, p.z, 1.2);
          } else if (p.team === 'friend') {
            for (const e of this.entities) {
              if (!e.alive || !e.air || e.team !== 'enemy') continue;
              if (e.hitTest(p.x, p.z, 2)) { p.dead = true; e.damage(p.dmg, 'bullet', false); this.particles.sparks(p.x, e.y, p.z, 2); break; }
            }
          } else {
            if (pl.targetable && p.t > 0.08 && dist(p.x, p.z, pl.x, pl.z) < 6.5) {
              p.dead = true;
              pl.damage(p.dmg);
            } else if (p.life <= 0 && p.kind === 'flak') {
              this.particles.smokePuff(p.x, p.y, p.z, 2.5, 0.85, 0, 1.2);
              this.particles.flash(p.x, p.y, p.z, 3, 0xffa040);
              this.audio.flak(this.vol(p.x, p.z) * 0.5);
            }
          }
        }
      }
      if (p.life <= 0) p.dead = true;
    }
    this.projs = this.projs.filter((p) => !p.dead);
  }

  // ---------------------------------------------------------------------------
  // Events

  addScore(n: number, x: number, y: number, z: number, label?: string) {
    this.score = Math.max(0, this.score + n);
    if (this.score >= 30000 && this.state === 'playing') this.ach.unlock('high_roller');
    this.hud.float(x, y, z, `${label ? t(label) + ' ' : ''}${n > 0 ? '+' : ''}${n}`, n < 0 ? 'bad' : '');
    if (this.bonusAt.length && this.score >= this.bonusAt[0]) {
      this.bonusAt.shift();
      this.lives++;
      this.hud.bigMessage(t('BONUS GUNSHIP'), 'good', 2.5);
      this.audio.pickup();
      this.comms.say('control', 'Kestrel, a replacement airframe just arrived on deck. You have another life.', 1);
    }
  }

  onDestroyed(e: Entity, byPlayer: boolean) {
    if (this.state !== 'playing') return;
    if (byPlayer && e.score) this.addScore(e.score, e.x, e.y + 12, e.z);
    if (byPlayer && e.team === 'enemy') this.ach.unlock('first_strike');
    if (byPlayer) this.sim.onPlayerKill(e);
    if (e.air) { this.ambient.scare(e.x, e.z, 40); }
    switch (e.kind) {
      case 'factory': {
        this.stats.factories++;
        this.rumble(0.9, 400);
        this.ach.unlock('furnace_out');
        if (this.stats.factories >= 3) this.ach.unlock('half_way');
        if (this.weather.rain > 0.3) this.ach.unlock('storm_rider');
        if (this.env.night > 0.6) this.ach.unlock('night_owl');
        const left = this.factories.filter((f) => f.alive).length;
        this.comms.ticker(t('{island} FOUNDRY DESTROYED — {n} remaining', { island: (e as Factory).island.name.toUpperCase(), n: left }), 'good');
        this.hud.bigMessage(t('{island} FOUNDRY DESTROYED', { island: (e as Factory).island.name.toUpperCase() }), 'good');
        this.ambient.scare(e.x, e.z, 200);
        if (left === 0) { this.startVictory(); return; }
        this.comms.say('pilot', ["Foundry's down!", "Direct hit. That foundry's burning!", 'Target destroyed. Scratch one foundry.'], 1);
        if (left === 1) this.comms.say('control', 'Outstanding, Kestrel. One foundry left. Finish it.', 1);
        else if (this.op.id === 1) this.comms.say('control', `Confirmed kill on ${(e as Factory).island.name}. ${left} foundries remain.`, 1);
        else this.comms.say('control', `Confirmed kill. ${left} foundries remain.`, 1);
        if (left === 3) this.comms.say('enemy', 'Attention Meridian. Every foundry you burn will be rebuilt twice over.', 1);
        break;
      }
      case 'freighter':
        this.stats.convoys++;
        if (byPlayer && this.stats.convoys >= 5) this.ach.unlock('convoy_hunter');
        this.comms.ticker((e as any).to === 'shipyard' ? t('Combine freighter sunk — drydock deliveries delayed') : t('Combine freighter sunk'), 'good');
        this.comms.say('pilot', ["Freighter's going down.", 'Convoy ship sunk.', "That cargo's feeding the fishes now."], 0, 'convoy', 15);
        break;
      case 'jet':
      case 'bomber':
        if (byPlayer) {
          this.stats.aircraft++;
          this.ach.count('aircraft', 1, 25, 'sky_sweeper');
          if (e.kind === 'bomber') this.ach.unlock('bomber_bane');
        }
        this.comms.ticker(byPlayer ? t('{unit} shot down', { unit: t(e.label) }) : t('{unit} shot down by Meridian point defense', { unit: t(e.label) }), 'good');
        if (byPlayer) this.comms.say('pilot', e.kind === 'bomber' ? ['Bomber down!', 'Splash one heavy!'] : ['Splash one bandit!', 'Fighter down!', 'Got him!'], 0, 'air', 10);
        break;
      case 'battleship':
        this.stats.battleships++;
        this.ach.unlock('leviathan_down');
        this.sim.battleshipSunk();
        this.hud.bigMessage(t('{ship} SUNK', { ship: t(e.label).toUpperCase() }), 'good', 4);
        this.comms.ticker(t('{ship} SUNK — the dreadnought is going down', { ship: t(e.label).toUpperCase() }), 'good');
        this.comms.say('control', 'The Leviathan is going down! Magnificent work, Kestrel!', 2);
        this.comms.say('enemy', 'This changes nothing. The drydock is already laying a new keel.', 1);
        break;
      case 'hangar':
        this.ach.unlock('grounded');
        this.comms.ticker(t('GULLREST AIRBASE DESTROYED — Combine air power grounded'), 'good');
        this.hud.bigMessage(t('AIRBASE DESTROYED'), 'good');
        this.comms.say('control', 'Gullrest airbase is out of action. That grounds their fighters and bombers until they rebuild it. Nice flying.', 1);
        break;
      case 'runway':
        this.hud.bigMessage(t('RUNWAY CRATERED'), 'good', 3);
        this.comms.ticker(t('GULLREST RUNWAY CRATERED: no launches until it is repaired'), 'good');
        this.comms.say('control', 'Runway is cratered! Nothing takes off from Gullrest until they fill those holes.', 1);
        break;
      case 'radar':
        this.ach.unlock('lights_out');
        this.comms.ticker(t('Tern Rock radar destroyed — Combine gunners are flying blind'), 'good');
        this.comms.say('control', 'Radar is down. Their gunners will be a lot less accurate now.', 1);
        break;
      case 'house':
      case 'fishing':
        if (byPlayer) {
          this.stats.civilians++;
          this.comms.ticker(e.kind === 'house' ? t('Civilian home hit on the Reach — the islanders are watching') : t('Civilian fishing boat hit on the Reach — the islanders are watching'), 'alert');
          this.comms.say('control', ['Kestrel, check your fire! Those are civilians!', 'Watch your aim, that was a civilian target.'], 1, 'civ', 15);
        }
        break;
      case 'carrier':
        this.carrierLost();
        break;
      default:
        if (byPlayer && !e.air && e.team === 'enemy') { this.stats.ground++; this.ach.count('ground', 1, 500, 'demolition'); }
    }
  }

  /** player crossed a map edge: move the camera with them so the jump is seamless */
  onPlayerWrap(dx: number, dz: number) {
    this.camTarget.x += dx; this.camTarget.z += dz;
    this.camPos.x += dx; this.camPos.z += dz;
    // player bullets in flight follow along
    for (const p of this.projs) if (p.team === 'player') { p.x += dx; p.z += dz; }
  }

  onLanded() {
    if (this.state === 'playing') this.rescue.delivered();
    if (this.state === 'playing' && this.player.hp < this.player.maxHp * 0.15) this.ach.unlock('close_call');
    if (this.state === 'victory' && this.cine && this.cine.landedAt < 0) this.cine.landedAt = this.cine.t;
  }

  onPlayerDied() {
    if (this.state !== 'playing') return;
    this.rescue.lostAboard();
    this.lives--;
    this.stats.deaths++;
    if (this.lives <= 0) { this.startDefeat('lives'); return; }
    this.respawnT = 3.2;
    this.comms.ticker(this.lives > 1 ? t('Kestrel down — {n} gunships remaining', { n: this.lives }) : t('Kestrel down — {n} gunship remaining', { n: this.lives }), 'alert');
  }

  /** screen-relative stick vector (x right, y down) to a world x/z direction for the current camera */
  screenToWorld(sx: number, sy: number): [number, number] {
    let fx = this.camTarget.x - this.camPos.x, fz = this.camTarget.z - this.camPos.z;
    const l = Math.hypot(fx, fz);
    if (l < 1e-3) { fx = 0; fz = -1; } else { fx /= l; fz /= l; }
    // screen right = (-fz, fx), screen down = -forward
    return [-fz * sx - fx * sy, fx * sx - fz * sy];
  }

  vol(x: number, z: number) { return distVol(dist(this.camTarget.x, this.camTarget.z, x, z), 1000); }
  shake(n: number) { if (!this.settings.shake) return; this.shakeAmt = Math.min(2.5, this.shakeAmt + n); }

  // ---------------------------------------------------------------------------
  // Flow

  startIntro() {
    this.audio.init();
    this.audio.setMusicVol(this.settings.music);
    this.state = 'intro';
    this.cine = { t: 0, phase: -1, kind: 'intro', landedAt: -1, fw: 0, flotilla: [] };
    this.audio.music?.play('menu');
    this.hud.show(false);
    document.body.classList.add('cinematic', 'intro');
    this.env.time = 0.3;
  }

  startPlaying() {
    this.comms.stopAll();
    this.state = 'playing';
    this.cine = null;
    document.body.classList.remove('cinematic', 'intro');
    this.hud.show(true);
    this.audio.startRotor();
    this.audio.music?.play('game');
    this.player.respawn();
    this.comms.ticker(t('Operation Tidebreaker is under way'), 'good');
    if (this.op.id === 1) this.comms.say('control', 'Kestrel, Meridian Control. You are cleared for launch. Six foundries, one dreadnought. Make them count.', 1);
    else if (this.op.id === 2) this.comms.say('control', 'Kestrel, Meridian Control. Operation Ember Tide is go. Eight foundries this time, and they are ready for you.', 1);
    else this.comms.say('control', 'Kestrel, Meridian Control. Operation Iron Crown is go. Ten foundries, all fortified. This is the big one.', 1);
    this.comms.say('pilot', 'Copy, Meridian. Kestrel lifting.', 1);
    this.hud.bigMessage(t('DESTROY THE {n} FOUNDRIES', { n: getLang() === 'en' ? (['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'][this.factories.length] ?? this.factories.length) : this.factories.length }), 'info', 4);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused';
      document.getElementById('pause')!.classList.add('show');
      this.audio.setRotor(0, 0);
      if (this.comms.speechOk) speechSynthesis.pause();
      this.audio.ctx?.suspend();
    } else if (this.state === 'paused') {
      this.state = 'playing';
      document.getElementById('pause')!.classList.remove('show');
      if (this.comms.speechOk) speechSynthesis.resume();
      this.audio.ctx?.resume();
    }
  }

  startVictory() {
    const a = this.ach, s = this.stats, d = license.diffAllowed(this.settings.difficulty) ? this.settings.difficulty : 'veteran';
    if (this.op.id === 1) a.unlock('tidebreaker');
    if (this.op.id === 2) a.unlock('ember_tide');
    if (this.op.id === 3) a.unlock('iron_crown');
    const newlyUnlocked = this.op.id > this.opsWon && this.op.id < OPERATIONS.length;
    if (this.op.id > this.opsWon) store.set('tidebreaker.opsWon', String(this.op.id));
    if (newlyUnlocked) this.comms.ticker(license.opAllowed(this.op.id + 1) ? t('NEW OPERATION UNLOCKED: {op}', { op: t(OPERATIONS[this.op.id].name).toUpperCase() }) : t('NEXT UP: {op}, in the full version', { op: t(OPERATIONS[this.op.id].name).toUpperCase() }), 'good');
    if (d === 'veteran' || d === 'ace') a.unlock('veteran_win');
    if (d === 'ace') a.unlock('ace_win');
    if (s.deaths === 0) a.unlock('not_a_scratch');
    if (s.civilians === 0) a.unlock('clean_hands');
    if (this.time < 20 * 60) a.unlock('blitz');
    if (!s.sailed && !this.sim.battleship) a.unlock('stillborn');
    if (this.carrierSunk) a.unlock('against_the_tide');
    this.state = 'victory';
    this.cine = { t: 0, phase: 0, kind: 'victory', landedAt: -1, fw: 0, flotilla: [] };
    this.timeScale = 0.3;
    this.comms.stopAll();
    this.hud.bigMessage(t('ALL FOUNDRIES DESTROYED'), 'good', 5);
    this.comms.ticker(t('THE CINDER COMBINE HAS COLLAPSED — the Reach is free'), 'good');
    this.audio.explosion(3, 1);
    this.shake(2);
  }

  /** the Meridian is sunk: the fight goes on from the Palm Cay forward pad (rearm only, no repairs) */
  carrierLost() {
    this.carrierSunk = true;
    this.hud.bigMessage(t('MERIDIAN LOST'), 'alert', 4);
    this.comms.ticker(t('CVS MERIDIAN SUNK: Kestrel diverts to the Palm Cay forward pad'), 'alert');
    this.comms.say('control', 'Meridian is going down! Abandon ship! Kestrel, divert to the forward pad on Palm Cay. You can rearm there, but there is no repair crew.', 2);
    this.comms.say('enemy', 'Your carrier is at the bottom of the bay. Land and surrender, pilot.', 1);
    this.audio.alarm();
    const p = this.player;
    if (p.state === 'landed' || p.state === 'landing') { p.state = 'flying'; p.invuln = Math.max(p.invuln, 2); }
  }

  startDefeat(reason: 'carrier' | 'lives') {
    if (this.state === 'defeat') return;
    this.state = 'defeat';
    this.cine = { t: 0, phase: 0, kind: reason, landedAt: -1, fw: 0, flotilla: [] };
    this.comms.stopAll();
    this.audio.setRotor(0, 0);
    this.audio.music?.play('defeat');
    document.body.classList.add('cinematic');
    if (reason === 'carrier') {
      this.hud.bigMessage(t('THE MERIDIAN IS LOST'), 'alert', 6);
      this.comms.say('control', 'All hands, abandon ship. Abandon ship.', 2);
      this.comms.say('enemy', 'The Reach belongs to the Combine. It always will.', 1);
    } else {
      this.hud.bigMessage(t('NO GUNSHIPS REMAIN'), 'alert', 6);
      this.comms.say('control', 'Kestrel is down. We have no more aircraft. Meridian is withdrawing.', 2);
      this.comms.say('enemy', 'Run home, Meridian. The Leviathan will find you anyway.', 1);
    }
  }

  rank(victory: boolean) {
    const s = this.score + (victory ? 20000 : 0) - this.stats.civilians * 2000;
    if (!victory) return s > 15000 ? 'Lieutenant (Mission Failed)' : 'Ensign (Mission Failed)';
    if (s > 70000 && this.stats.civilians === 0) return 'Wing Commander — Hero of the Reach';
    if (s > 50000) return 'Commander';
    if (s > 35000) return 'Lieutenant Commander';
    return 'Lieutenant';
  }

  /** the final score for the high-score table: combat points plus mission bonuses, times the difficulty */
  finalScore(victory: boolean) {
    const parts: [string, number][] = [['Combat', this.score]];
    if (victory) {
      parts.push(['Victory', 20000]);
      parts.push(['Speed bonus', Math.max(0, Math.round(1500 - this.time)) * 10]);
      parts.push(['Gunships left', Math.max(0, this.lives) * 3000]);
      parts.push(['Meridian hull', this.carrier.alive ? Math.round(Math.max(0, this.carrier.hp)) * 100 : 0]);
    }
    if (this.stats.civilians) parts.push(['Civilian targets', -this.stats.civilians * 2000]);
    const sub = parts.reduce((a, [, v]) => a + v, 0);
    const mult = this.diff.name === 'Recruit' ? 0.75 : this.diff.name === 'Ace' ? 1.5 : 1;
    return { parts, mult, total: Math.max(0, Math.round(sub * mult)) };
  }

  debrief(victory: boolean) {
    const el = document.getElementById('debrief')!;
    const fs = this.finalScore(victory);
    const place = this.debugUsed ? -1 : placeFor(fs.total);
    const best = Number(store.get('tidebreaker.best', '0') || 0);
    const isBest = fs.total > best && !this.debugUsed;
    if (isBest) store.set('tidebreaker.best', String(fs.total));
    const s = this.stats;
    const row = (k: string, v: string | number) => `<tr><td>${t(k)}</td><td>${v}</td></tr>`;
    el.querySelector('.db-title')!.textContent = t(victory ? 'OPERATION TIDEBREAKER — VICTORY' : 'OPERATION TIDEBREAKER — FAILED');
    el.querySelector('.db-sub')!.textContent = t(victory
      ? (this.carrierSunk
        ? 'The foundries are silent and the Reach is free, but the Meridian did not come home. Tonight her crew watches the fireworks from the beach at Palm Cay, and the islanders keep the fires burning for her.'
        : 'The foundries are silent. Fishing boats are back on the water, and for the first time in two years the Reach sleeps without the glow of the furnaces.')
      : this.cine?.kind === 'carrier' ? 'The Meridian slipped beneath the waves. The Combine\'s grip on the Reach tightens.' : 'Without a gunship, the Meridian had no choice but to withdraw. The Reach waits for another chance.');
    el.querySelector('.db-stats')!.innerHTML = `      <div class="db-breakdown">${fs.parts.map(([k, v]) => `<span>${t(k)} <b>${v < 0 ? '−' : '+'}${Math.abs(v).toLocaleString()}</b></span>`).join('')}${fs.mult !== 1 ? `<span>${t(this.diff.name)} <b>×${fs.mult}</b></span>` : ''}</div>
      <div class="db-score">${t('SCORE')} ${fs.total.toLocaleString()} ${isBest ? `<span class="best">${t('NEW BEST')}</span>` : `<span class="prev">${t('best {n}', { n: best.toLocaleString() })}</span>`}</div>
      <div class="db-rank">${t('RANK: {rank}', { rank: t(this.rank(victory)) })}</div>
      <div class="db-hs"></div>
      <table>
      ${row('Mission time', fmtTime(this.time))}
      ${row('Operation', t(this.op.name))}
      ${row('Difficulty', t(this.diff.name))}
      ${row('Foundries destroyed', `${s.factories} / ${this.factories.length}`)}
      ${row('Dreadnoughts sunk', s.battleships)}
      ${row('Convoy ships sunk', s.convoys)}
      ${row('Aircraft downed', s.aircraft)}
      ${row('Ground & naval units destroyed', s.ground)}
      ${row('Bombs dropped', s.bombs)}
      ${row('Missiles shot down', s.missiles)}
      ${row('Gunships lost', s.deaths)}
      ${row('Civilian targets hit', s.civilians)}
      ${row('Civilians rescued', `${this.rescue.rescued} / ${this.rescue.total}`)}
      ${row('Meridian hull', this.carrier.alive ? `${Math.max(0, Math.round(this.carrier.hp))}%` : t('Sunk'))}
      ${this.debugUsed ? row('Debug tools', t('Used (no achievements or best score)')) : ''}
      </table>`;
    const hs = el.querySelector<HTMLElement>('.db-hs')!;
    const again = document.getElementById('btn-again')!;
    if (place >= 0) {
      again.style.display = 'none';
      initials.open(hs, place, (name) => {
        const at = addScore({ name, score: fs.total, op: this.op.name, diff: this.diff.name, victory, date: Date.now() });
        hs.innerHTML = `<div class="hs-head">${t('HIGH SCORES')}</div>${scoresTable(at)}`;
        again.style.display = '';
        this.onScoreSaved?.();
      });
      requestAnimationFrame(() => hs.scrollIntoView({ block: 'center' }));
    } else again.style.display = '';
    el.classList.add('show');
    el.classList.toggle('victory', victory);
    if (victory && !this.debugUsed) maybeAskForReview();
    this.hud.show(false);
    this.onDebrief?.();
  }

  backToMenu() {
    document.getElementById('debrief')!.classList.remove('show');
    document.getElementById('pause')!.classList.remove('show');
    document.body.classList.remove('cinematic');
    this.comms.stopAll();
    this.comms.clearTicker();
    this.audio.ctx?.resume();
    this.audio.setRotor(0, 0);
    this.state = 'menu';
    this.buildMission();
    this.hud.show(false);
    this.audio.music?.play('menu');
    this.onMenu?.();
  }

  // ---------------------------------------------------------------------------
  // Main loop

  update(rawDt: number) {
    const inp = this.input;
    inp.pollGamepad();
    inp.tick(rawDt);
    document.body.classList.toggle('playing', this.state === 'playing');
    this.clock += rawDt;
    if (inp.hit('KeyM')) this.audio.setMuted(!this.audio.muted);
    if ((inp.hit('KeyP', 'Escape')) && (this.state === 'playing' || this.state === 'paused') && !document.getElementById('options')?.classList.contains('show') && !document.getElementById('debug')?.classList.contains('show')) this.togglePause();
    if (inp.hit('KeyC') && this.state === 'playing') {
      this.settings.zoomLevel = (this.settings.zoomLevel + 1) % ZOOMS.length;
      this.zoomTarget = ZOOMS[this.settings.zoomLevel].z; this.saveSettings();
      this.hud.zoomTag(ZOOMS[this.settings.zoomLevel].name);
    }
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-rawDt * 5));
    if (this.state === 'paused') { this.render(); inp.endFrame(); return; }

    const dt = rawDt * this.timeScale;
    if (this.state === 'playing' || this.state === 'victory' || this.state === 'defeat') this.time += this.state === 'playing' ? dt : 0;

    if (this.state === 'playing' && this.sim.battleship) this.stats.sailed = 1;
    this.weather.update(dt, this.clock, this.camTarget, this.env.night, this.state === 'playing');
    if ((this.state === 'menu' || this.state === 'intro' || this.state === 'victory') && this.weather.rain > 0) this.weather.clear();
    this.env.update(dt, this.camTarget, this.weather.rain, this.weather.flash);
    setNightLevel(this.env.night);
    this.audio.setRain(this.weather.rain);
    this.water.update(this.clock, this.weather.rain, this.env.clearColor);

    // entities
    const live = this.state !== 'menu';
    for (const e of this.entities) if (!e.remove) {
      if (!live && (e.kind === 'freighter' || e.air)) continue;
      e.update(dt);
      // hit feedback: a quick swell when something takes damage
      if (e.hitFlash > 0 || e.obj.userData.popped) {
        e.hitFlash = Math.max(0, e.hitFlash - dt);
        const base = e.obj.userData.baseScale ?? (e.obj.userData.baseScale = e.obj.scale.x);
        e.obj.scale.setScalar(base * (1 + e.hitFlash * (e.structure ? 0.35 : 0.9)));
        e.obj.userData.popped = e.hitFlash > 0;
      }
    }
    for (const e of this.entities) if (e.remove) e.dispose();
    this.entities = this.entities.filter((e) => !e.remove);

    if (this.state === 'playing') {
      if (!this.cheats.freeze) this.sim.update(dt);
      if (this.cheats.ammo) { const p = this.player; p.bombs = p.maxBombs; p.flares = p.maxFlares; }
      if (this.cheats.god) this.player.hp = this.player.maxHp;
      this.rescue.update();
      this.player.update(dt, inp);
      if (this.respawnT > 0) {
        this.respawnT -= dt;
        if (this.respawnT <= 0) {
          this.player.respawn();
          this.comms.say('control', ['Replacement gunship is on deck, Kestrel. Get back out there.', 'New bird is fuelled and ready. Try to bring this one back.'], 1);
        }
      }
      // music intensity
      const p = this.player;
      // threat: enemy units nearby, plus gun emplacements in range; taking hits keeps it hot for a few seconds
      let threat = 0;
      for (const e of this.entities) if (e.alive && e.team === 'enemy' && (!e.structure || e instanceof Gunner) && e.distTo(p.x, p.z) < 320) threat++;
      this.musicHeat = Math.max(0, this.musicHeat - dt);
      const intensity = this.sim.battleship?.alive ? 3 : threat > 3 || this.musicHeat > 0 ? 2 : threat > 0 ? 1 : 0;
      if (intensity === 3) this.audio.music?.play('alarm');
      else {
        this.audio.music?.play('game');
        // the synth soundtrack keeps its old floor of "contact" after the first 30 s; the recorded one drops back to calm
        if (this.audio.music) { this.audio.music.intensity = intensity; this.audio.music.cruise = this.time > 30; }
      }
      this.audio.setRotor(p.state === 'dead' ? 0 : p.state === 'landed' ? 0.5 : 1, p.speed / 96);
      if (this.env.night > 0.6 && !(this as any)._nightAnnounced) { (this as any)._nightAnnounced = true; this.comms.ticker(t('Nightfall over the Reach — searchlight engaged'), 'info'); }
      if (this.env.night < 0.3) (this as any)._nightAnnounced = false;
    } else if (this.state === 'victory' || this.state === 'defeat' || this.state === 'intro') {
      this.player.update(dt, null);
      this.updateCinematic(rawDt);
    } else {
      this.player.update(dt, null);
    }

    this.updateProjectiles(dt);
    this.updateBombRing();
    this.watchPerf(rawDt);
    this.projRenderer.render(this.projs);
    this.particles.update(dt);
    this.ambient.update(dt);
    this.audio.update(dt);
    this.comms.update(rawDt, () => this.idleLine());
    if (this.state !== 'menu' && this.state !== 'intro') { this.hud.update(rawDt); this.tips.update(rawDt); this.eggs.update(rawDt); }
    this.updateCamera(rawDt);
    this.render();
    inp.endFrame();
  }

  idleLine() {
    const r = Math.random();
    if (this.state !== 'playing') return pick(FLAVOR);
    if (r < 0.25) return `Foundries operational: ${this.factories.filter((f) => f.alive).length} of ${this.factories.length}`;
    if (r < 0.4 && this.sim.building) return `Drydock watch: Leviathan estimated ${Math.floor(this.sim.progress)}% complete`;
    if (r < 0.5) return `Convoys at sea: ${this.entities.filter((e) => e.kind === 'freighter').length}`;
    return pick(FLAVOR);
  }

  /**
   * The map is a torus. Near an edge the scene is drawn again with the camera shifted by one map
   * width, so the far side of the world shows up across the seam and crossing it is invisible.
   */
  private render() {
    const r = this.renderer, cam = this.camera, H = WORLD_HALF;
    // How far from an edge the far side of the world must be drawn too. The top-down camera sees far less than
    // the whole fog range, so most of the map needs one render pass instead of two to four.
    const portrait = cam.aspect < 1 ? 1.45 : 1;
    const R = (this.state === 'playing' || this.state === 'paused') ? 700 + 560 * this.zoom * portrait : 2100;
    r.autoClear = false;
    r.setClearColor(this.env.clearColor);
    r.clear();
    const t = this.camTarget;
    const sx = t.x > H - R ? 1 : t.x < -H + R ? -1 : 0;
    const sz = t.z > H - R ? 1 : t.z < -H + R ? -1 : 0;
    const offs: [number, number][] = [[0, 0]];
    if (sx) offs.push([sx, 0]);
    if (sz) offs.push([0, sz]);
    if (sx && sz) offs.push([sx, sz]);
    const camPos = cam.position.clone();
    const sun = this.env.sun, sunPos = sun.position.clone(), sunTgt = sun.target.position.clone();
    const place = (ox: number, oz: number) => {
      const dx = ox * WRAP, dz = oz * WRAP;
      // shifting the camera by -offset shows the world as if it were moved by +offset
      cam.position.set(camPos.x - dx, camPos.y, camPos.z - dz);
      cam.updateMatrixWorld();
      sun.position.set(sunPos.x - dx, sunPos.y, sunPos.z - dz);
      sun.target.position.set(sunTgt.x - dx, sunTgt.y, sunTgt.z - dz);
      sun.target.updateMatrixWorld();
    };
    // 1) everything except the water, for every image of the world (home image last so its shadow map stays)
    const order = offs.slice(1).concat([offs[0]]);
    r.shadowMap.autoUpdate = false;
    cam.layers.set(0);
    for (const [ox, oz] of order) { place(ox, oz); r.shadowMap.needsUpdate = true; r.render(this.scene, cam); }
    // 2) the translucent water last, so no image's water hides the sea floor of a neighbouring image
    cam.layers.set(1);
    for (const [ox, oz] of order) { place(ox, oz); r.render(this.scene, cam); }
    cam.layers.set(0);
    cam.position.copy(camPos); cam.updateMatrixWorld();
    sun.position.copy(sunPos); sun.target.position.copy(sunTgt); sun.target.updateMatrixWorld();
  }

  private updateCamera(dt: number) {
    const p = this.player;
    if (this.state !== 'menu') this.flyby.hide();
    if (this.state === 'menu') {
      this.flyby.update(dt, this.clock, this.camPos, this.camTarget);
    } else if (this.state === 'playing' || this.state === 'paused') {
      const lead = 0.55;
      const tx = p.x + p.vx * lead, tz = p.z + p.vz * lead;
      // rise with the gunship when it climbs over terrain so it stays centred
      const lift = p.state === 'flying' || p.state === 'auto' ? Math.max(0, p.alt - ALT) : 0;
      this.camTarget.lerp(new THREE.Vector3(tx, lift, tz), 1 - Math.exp(-dt * 4));
      const portrait = this.camera.aspect < 1 ? 1.45 : 1;
      const want = new THREE.Vector3(this.camTarget.x, 215 * this.zoom * portrait + this.camTarget.y, this.camTarget.z + 140 * this.zoom * portrait);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 6));
    }
    // cinematic modes set camPos/camTarget themselves
    this.camera.position.copy(this.camPos);
    if (this.shakeAmt > 0) {
      this.camera.position.x += rand(-1, 1) * this.shakeAmt * 3;
      this.camera.position.y += rand(-1, 1) * this.shakeAmt * 3;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 3);
    }
    this.camera.lookAt(this.camTarget);
  }

  // ---------------------------------------------------------------------------
  // Cinematics: intro briefing, victory sequence, defeat

  private updateCinematic(dt: number) {
    const c = this.cine!;
    c.t += dt;
    if (c.kind === 'intro') return this.introCine(dt);
    if (c.kind === 'victory') return this.victoryCine(dt);
    return this.defeatCine(dt);
  }

  private introShots = [
    { from: [-2000, 520, 1900], to: [-400, 320, 500], look: [-200, 0, -300], text: 'The Cinder Reach. Nineteen islands, one sheltered bay, and the furnaces of the Cinder Combine burning day and night.' },
    { from: [260, 140, 520], to: [140, 110, 300], look: [0, 10, 220], text: 'At the Anvil drydock, the Combine is assembling the Leviathan: a dreadnought built to break our blockade.' },
    { from: [500, 160, 700], to: [-500, 160, 700], look: [0, 0, 400], text: 'Six foundries feed it. Their convoys trade steel between the islands. Every ship you sink slows them down.' },
    { from: [220, 90, 1650], to: [120, 70, 1450], look: [0, 14, 1360], text: 'You fly the gunship Kestrel from the carrier Meridian. Destroy all six foundries, and keep the Meridian afloat. Good hunting.' },
  ];
  /** per-operation replacements for intro shots 2 and 3 */
  private introVariants: Record<number, string[]> = {
    2: [
      { text: 'The Combine has rebuilt. Eight foundries now, half of them already expanded, and convoys running day and night.' },
      { text: 'Operation Ember Tide. Destroy all eight foundries before the new Leviathan sails, and keep the Meridian afloat.' },
    ].map((v) => v.text),
    3: [
      { text: 'This is their last stand. Ten fortified foundries, with missile sites guarding them from the start.' },
      { text: 'Operation Iron Crown. Destroy all ten foundries and break the Combine for good. Good hunting, Kestrel.' },
    ].map((v) => v.text),
  };

  private introCine(_dt: number) {
    const c = this.cine!;
    const shotLen = 8.5;
    const idx = Math.floor(c.t / shotLen);
    if ((c.t > 0.5 && this.input.hit('Space', 'Enter', 'Escape', 'Tap', 'GamepadA', 'GamepadStart')) || idx >= this.introShots.length) { this.startPlaying(); return; }
    const shot = this.introShots[idx];
    if (idx !== c.phase) {
      c.phase = idx;
      this.comms.stopAll();
      const text = this.introVariants[this.op.id]?.[idx - 2] ?? shot.text;
      this.comms.say('narrator', text, 2);
      const sy = this.shipyard, f = this.factories[1], cz = CARRIER_POS.z, cx = CARRIER_POS.x;
      if (idx === 1) { shot.look = [sy.x, 10, sy.z]; shot.from = [sy.x + 260, 140, sy.z + 320]; shot.to = [sy.x + 140, 110, sy.z + 110]; }
      if (idx === 2) { shot.look = [f.x, 0, f.z]; shot.from = [f.x + 260, 170, f.z + 260]; shot.to = [f.x - 200, 150, f.z + 220]; }
      if (idx === 3) { shot.look = [cx, 14, cz - 70]; shot.from = [cx + 220, 90, cz + 250]; shot.to = [cx + 120, 70, cz + 40]; }
    }
    const s = (c.t - idx * shotLen) / shotLen;
    const e = s * s * (3 - 2 * s);
    this.camPos.set(lerp(shot.from[0], shot.to[0], e), lerp(shot.from[1], shot.to[1], e), lerp(shot.from[2], shot.to[2], e));
    this.camTarget.set(shot.look[0], shot.look[1], shot.look[2]);
  }

  private victoryCine(dt: number) {
    const c = this.cine!;
    const p = this.player;
    // phase 0: slow-motion finale on the last foundry
    if (c.phase === 0) {
      this.camTarget.lerp(new THREE.Vector3(p.x, 0, p.z), dt * 2);
      this.camPos.lerp(new THREE.Vector3(p.x + 120, 160, p.z + 150), dt * 1.2);
      if (c.t > 2.6) {
        c.phase = 1;
        this.timeScale = 1;
        this.audio.music?.play('victory');
        document.body.classList.add('cinematic');
        this.hud.show(false);
        if (this.carrierSunk) {
          this.comms.say('control', 'Kestrel, Control here, broadcasting from the lifeboats. Every foundry is confirmed destroyed. The Combine is broken.', 2);
          this.comms.say('pilot', "Copy that, Control. Kestrel's coming home to Palm Cay.", 1);
          this.buildVigil();
        } else {
          if (this.op.id === 1) this.comms.say('control', 'Kestrel, Meridian. All six foundries confirmed destroyed. The Combine is broken!', 2);
          else this.comms.say('control', 'Kestrel, Meridian. Every foundry confirmed destroyed. The Combine is finished for good!', 2);
          this.comms.say('pilot', "Copy that, Meridian. Kestrel's coming home.", 1);
        }
        this.env.frozen = true;
        p.autoTarget = this.homePad();
        if (p.state === 'dead' || p.state === 'crashing') { p.respawn(); c.landedAt = c.t; }
        else if (p.state === 'landed') c.landedAt = c.t;
        else p.state = 'auto';
        this.audio.startRotor();
      }
      return;
    }
    p.autoTarget = this.homePad();
    // dusk falls over the bay
    this.env.time = lerp(this.env.time, 0.8, 1 - Math.exp(-dt * 0.35));
    // phase 1: remaining Combine units surrender / scuttle one by one
    if (Math.random() < dt * 4) {
      const foes = this.entities.filter((e) => e.alive && e.team === 'enemy' && !e.air && e.kind !== 'shipyard' && e.kind !== 'factory');
      if (foes.length) {
        const e = pick(foes);
        e.damage(9999, 'blast', false);
      }
    }
    for (const e of this.entities) if (e.air && e.alive) (e as any).leaving = true;
    this.audio.setRotor(p.state === 'landed' ? 0.3 : 0.8, p.speed / 96);
    if (c.landedAt < 0) {
      // follow the gunship home with a sweeping camera
      const a = c.t * 0.15;
      this.camTarget.lerp(new THREE.Vector3(p.x, ALT, p.z), dt * 2);
      this.camPos.lerp(new THREE.Vector3(p.x + Math.sin(a) * 140, 70, p.z + Math.cos(a) * 140), dt * 1.5);
      if (c.t > 45) { p.respawn(); p.state = 'landed'; c.landedAt = c.t; }
      return;
    }
    const since = c.t - c.landedAt;
    const sunk = this.carrierSunk;
    const cx = sunk ? FORWARD_PAD.x : CARRIER_POS.x, cz = sunk ? FORWARD_PAD.z : CARRIER_POS.z;
    if (c.phase === 1) {
      c.phase = 2;
      if (sunk) {
        if (this.vigil) for (const cr of this.vigil.crew) cr.userData.cheer = true;
        this.comms.say('admiral', 'This is Admiral Halvorsen. The Meridian did not come home tonight, but she bought the Reach its freedom. Kestrel, every sailor who served aboard her is proud of you.', 2);
        this.comms.say('control', 'All Meridian crew accounted for on Palm Cay. Light the fires, people. We are going home.', 1);
        this.comms.ticker(t('Meridian survivors gather on the beach at Palm Cay'), 'good');
        this.comms.ticker(t('Bonfires lit along the shore in honour of the Meridian'), 'good');
        this.comms.ticker(t('Fishing fleet sails out to Palm Cay'), 'good');
      } else {
        for (const cr of this.carrier.crew) cr.userData.cheer = true;
        this.comms.say('admiral', 'This is Admiral Halvorsen. Kestrel, on behalf of every soul in the Reach: thank you. Fireworks are on the Meridian tonight.', 2);
        this.comms.ticker(t('Islanders light bonfires on every beach of the Reach'), 'good');
        this.comms.ticker(t('Fishing fleet sets out to greet the Meridian'), 'good');
      }
      // fishing flotilla sails out to the carrier (or circles Palm Cay)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const b = new FishingBoat(this, cx + Math.cos(a) * 160, cz + Math.sin(a) * 200);
        b.ax = cx; b.az = cz; b.r = sunk ? rand(140, 200) : rand(110, 170); b.ang = a; b.speedA = sunk ? 0.06 : 0.1; b.follow = !sunk;
        this.add(b);
      }
    }
    if (sunk && this.vigil) this.updateVigil(dt);
    // fireworks
    c.fw -= dt;
    if (c.fw <= 0 && since < 60) {
      c.fw = rand(0.35, 0.9);
      const x = cx + rand(-80, 80), z = cz + rand(-(sunk ? 80 : 140), sunk ? 80 : 140), y = rand(90, 150);
      this.particles.firework(x, y, z);
      this.audio.firework(0.8);
    }
    // orbiting camera around the carrier at dusk
    const a = since * 0.09 + 0.6;
    const r = 260 - Math.min(80, since * 4);
    const home = this.carrier.alive ? new THREE.Vector2(CARRIER_POS.x, CARRIER_POS.z) : this.homePad();
    this.camTarget.lerp(new THREE.Vector3(home.x, 40, home.y), dt * 1.2);
    this.camPos.lerp(new THREE.Vector3(home.x + Math.sin(a) * r, 60 + Math.sin(since * 0.2) * 20, home.y + Math.cos(a) * r), dt * 1.2);
    if (since > 16 && c.phase === 2) { c.phase = 3; this.debrief(true); }
  }

  /** survivors of the Meridian on the Palm Cay beach: lifeboats, crew and bonfires around the forward pad */
  private buildVigil() {
    if (this.vigil) this.vigil.group.removeFromParent();
    const group = new THREE.Group(), fires: THREE.Vector3[] = [], crew: THREE.Object3D[] = [];
    const cay = ISLANDS.find((i) => i.name === 'Palm Cay')!;
    const shore = (a: number) => { // walk out from the centre to the waterline
      let r = 10;
      while (r < cay.r * 1.6 && heightAt(cay.x + Math.cos(a) * r, cay.z + Math.sin(a) * r) > 0.4) r += 2;
      return r;
    };
    // three lifeboats pulled up on the sand, bows inland
    for (const a of [0.5, 1.0, 1.5]) {
      const r = shore(a) - 3, x = cay.x + Math.cos(a) * r, z = cay.z + Math.sin(a) * r;
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4, 1.8, 10), mat(0xff6a1a)); hull.position.y = 0.9; boat.add(hull);
      const cover = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 6), mat(0xf2f2f2)); cover.position.y = 2.2; boat.add(cover);
      boat.position.set(x, Math.max(heightAt(x, z), 0) + 0.2, z); boat.rotation.y = Math.PI / 2 - a; boat.rotation.z = 0.12;
      group.add(boat);
    }
    // bonfires along the beach
    for (let i = 0; i < 6; i++) {
      const a = 0.2 + i * 0.45, r = shore(a) - 9, x = cay.x + Math.cos(a) * r, z = cay.z + Math.sin(a) * r, y = Math.max(heightAt(x, z), 0);
      const logs = new THREE.Mesh(new THREE.ConeGeometry(2, 2.4, 6), mat(0x5a3a1e)); logs.position.set(x, y + 1.2, z); group.add(logs);
      const glow = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3, 6), mat(0xffa030, { emissive: 0xff7a10, basic: true })); glow.position.set(x, y + 2.6, z); group.add(glow);
      fires.push(new THREE.Vector3(x, y + 2.5, z));
    }
    // Meridian crew in navy and whites, gathered round the pad
    for (let i = 0; i < 22; i++) {
      const a = rand(-0.3, 2.2), r = rand(19, 34);
      const x = FORWARD_PAD.x + Math.cos(a) * r, z = FORWARD_PAD.z + Math.sin(a) * r;
      if (heightAt(x, z) < 0.3) continue;
      const m = makePerson(i % 3 ? 0x1f3a5f : 0xecf0f1, i % 3 ? 'sailor' : 'deck');
      const y = Math.max(heightAt(x, z), 0);
      m.position.set(x, y, z); m.scale.setScalar(1.4);
      m.userData = { y, phase: rand(0, 6), cheer: false };
      m.rotation.y = angleTo(x, z, FORWARD_PAD.x, FORWARD_PAD.z);
      group.add(m); crew.push(m);
    }
    this.scene.add(group);
    this.vigil = { group, fires, crew };
  }

  private updateVigil(dt: number) {
    const v = this.vigil!;
    for (const f of v.fires) {
      if (Math.random() < dt * 6) this.particles.fire(f.x + rand(-0.6, 0.6), f.y, f.z + rand(-0.6, 0.6), 1.6);
      if (Math.random() < dt * 1.5) this.particles.smokePuff(f.x, f.y + 3, f.z, 3, 0.6, 10, 4);
    }
    const p = this.player;
    for (const m of v.crew) {
      const u = m.userData;
      if (!u.cheer) { u.phase += dt; posePerson(m, 'idle', u.phase); continue; }
      u.phase += dt * 8;
      posePerson(m, 'cheer', u.phase);
      m.position.y = u.y + Math.abs(Math.sin(u.phase)) * 1.5;
      m.rotation.y = angleTo(m.position.x, m.position.z, p.x, p.z);
    }
  }

  private defeatCine(dt: number) {
    const c = this.cine!;
    if (c.kind === 'carrier') {
      this.carrier.sinkT = Math.min(1.6, this.carrier.sinkT + dt * 0.08);
      if (Math.random() < dt * 8) this.particles.fire(CARRIER_POS.x + rand(-20, 20), 10, CARRIER_POS.z + rand(-80, 80), 3);
      if (Math.random() < dt * 4) this.particles.smokePuff(CARRIER_POS.x + rand(-20, 20), 12, CARRIER_POS.z + rand(-80, 80), 6, 0.95, 10, 4);
      const a = c.t * 0.07;
      this.camTarget.lerp(new THREE.Vector3(CARRIER_POS.x, 5, CARRIER_POS.z), dt * 1.5);
      this.camPos.lerp(new THREE.Vector3(CARRIER_POS.x + Math.sin(a) * 300, 90, CARRIER_POS.z + Math.cos(a) * 300), dt);
    } else {
      const p = this.player;
      this.camTarget.lerp(new THREE.Vector3(p.x, 0, p.z), dt);
      this.camPos.lerp(new THREE.Vector3(p.x + Math.sin(c.t * 0.1) * 200, 150, p.z + Math.cos(c.t * 0.1) * 200), dt * 0.8);
    }
    if (c.t > 10 && c.phase === 0) { c.phase = 1; this.debrief(false); }
  }
}

export { makeFishingBoat, findLandSpot };
export type { Island };
