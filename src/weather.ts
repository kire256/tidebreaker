// Random squalls: rain streaks drawn entirely in a vertex shader (cheap on phones), darker skies,
// rougher water, occasional lightning and thunder.
import * as THREE from 'three';
import { clamp, lerp, rand } from './util';

const BOX = 520, TOP = 230;

export class Weather {
  /** 0 = clear, 1 = downpour (smoothed) */
  rain = 0;
  private target = 0;
  private timer: number;
  raining = false;
  flash = 0;
  private boltT = rand(4, 10);
  mesh: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  onChange: ((raining: boolean, heavy: boolean) => void) | null = null;
  onThunder: ((delay: number, power: number) => void) | null = null;

  constructor(scene: THREE.Scene, count: number) {
    this.timer = rand(100, 200); // first squall after a couple of minutes
    const seeds = new Float32Array(count * 2 * 4);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let v = 0; v < 2; v++) { seeds.set(s, (i * 2 + v) * 4); end[i * 2 + v] = v; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uRain: { value: 0 }, uColor: { value: new THREE.Color(0xcfe2f0) } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; attribute float aEnd;
        uniform float uTime; uniform vec3 uCenter; uniform float uRain;
        varying float vA;
        void main() {
          float fall = 300.0 + aSeed.w * 80.0;
          vec3 wind = vec3(70.0, 0.0, 35.0);
          float y = mod(aSeed.y * ${TOP.toFixed(1)} - uTime * fall, ${TOP.toFixed(1)});
          float drift = (${TOP.toFixed(1)} - y) / fall;
          vec2 base = aSeed.xz * ${BOX.toFixed(1)} + wind.xz * drift;
          // keep drops fixed in the world while the box follows the camera
          vec2 xz = uCenter.xz + mod(base - uCenter.xz, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          vec3 p = vec3(xz.x, y, xz.y);
          p -= normalize(vec3(wind.x, -fall, wind.z)) * aEnd * (7.0 + aSeed.w * 5.0);
          vA = step(aSeed.w, uRain) * (0.25 + 0.3 * aSeed.x) * smoothstep(0.0, 25.0, y);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() { if (vA < 0.01) discard; gl_FragColor = vec4(uColor, vA); }`,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.LineSegments(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(dt: number, time: number, center: THREE.Vector3, night: number, active: boolean) {
    if (active) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.raining = !this.raining;
        this.target = this.raining ? rand(0.55, 1) : 0;
        this.timer = this.raining ? rand(45, 110) : rand(90, 240);
        this.onChange?.(this.raining, this.target > 0.8);
      }
    }
    this.rain = lerp(this.rain, this.target, 1 - Math.exp(-dt / 6));
    if (this.rain < 0.005 && !this.raining) this.rain = 0;
    // lightning in heavy rain
    this.flash = Math.max(0, this.flash - dt * 5);
    if (this.rain > 0.7) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = rand(5, 14);
        this.flash = 1;
        this.onThunder?.(rand(0.4, 2.2), rand(0.6, 1));
      }
    }
    const u = this.mat.uniforms;
    u.uTime.value = time; u.uCenter.value.copy(center); u.uRain.value = this.rain;
    u.uColor.value.setRGB(lerp(0.8, 0.35, night), lerp(0.88, 0.42, night), lerp(0.95, 0.6, night));
    if (this.flash > 0) u.uColor.value.lerp(new THREE.Color(1, 1, 1), this.flash);
    this.mesh.visible = this.rain > 0.01;
  }
  /** force clear skies (menus, cinematics) */
  clear() { this.raining = false; this.target = 0; this.rain = 0; this.timer = rand(100, 200); this.mesh.visible = false; }
  get spreadBonus() { return clamp(this.rain, 0, 1) * 8; }
}
