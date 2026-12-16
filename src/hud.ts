import { t } from './i18n';
import { FORWARD_PAD } from './player';
import * as THREE from 'three';
import type { Game } from './game';
import { heightAt, WORLD_HALF, CARRIER_POS, ISLANDS, wrapDelta } from './world';
import { fmtTime, clamp } from './util';

const $ = (id: string) => document.getElementById(id)!;

export class HUD {
  root = $('hud');
  mini = $('minimap') as HTMLCanvasElement;
  padGuide = $('pad-guide');
  ctx = this.mini.getContext('2d')!;
  bg: HTMLCanvasElement;
  floats: { el: HTMLElement; pos: THREE.Vector3; t: number }[] = [];
  private hurtT = 0;
  private missileT = 0;
  private bigT = 0;
  private carrierFlashT = 0;
  private sweep = 0;
  constructor(private g: Game) {
    const S = 200;
    this.mini.width = S; this.mini.height = S;
    this.bg = document.createElement('canvas');
    this.bg.width = S; this.bg.height = S;
    const c = this.bg.getContext('2d')!;
    const img = c.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -WORLD_HALF + (i + 0.5) * (WORLD_HALF * 2 / S), z = -WORLD_HALF + (j + 0.5) * (WORLD_HALF * 2 / S);
      const h = heightAt(x, z);
      const k = (j * S + i) * 4;
      let r = 10, gg = 38, b = 52;
      if (h > 0) { const t = clamp(h / 40, 0, 1); r = 40 + t * 60; gg = 90 + t * 40; b = 50 + t * 30; }
      else if (h > -6) { r = 18; gg = 60; b = 72; }
      img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 235;
    }
    c.putImageData(img, 0, 0);
    c.font = '9px monospace';
    c.fillStyle = 'rgba(220,240,255,0.55)';
    c.textAlign = 'center';
    for (const isl of ISLANDS) if (isl.r > 150) {
      const [mx, mz] = this.toMap(isl.x, isl.z + isl.r * 1.25);
      c.fillText(isl.name.toUpperCase(), mx, mz + 6);
    }
  }
  toMap(x: number, z: number): [number, number] {
    const S = this.mini.width;
    return [((x + WORLD_HALF) / (WORLD_HALF * 2)) * S, ((z + WORLD_HALF) / (WORLD_HALF * 2)) * S];
  }

  show(on: boolean) { this.root.classList.toggle('hidden', !on); }

  bigMessage(text: string, kind: 'alert' | 'good' | 'info' = 'info', dur = 3.5) {
    const el = $('bigmsg');
    el.className = `show ${kind}`;
    el.textContent = text;
    this.bigT = dur;
  }
  private zoomTimer = 0;
  zoomTag(name: string) {
    const el = $('zoom-tag'); el.innerHTML = `${t('ZOOM')} <b>${t(name)}</b>`; el.classList.add('show');
    clearTimeout(this.zoomTimer); this.zoomTimer = window.setTimeout(() => el.classList.remove('show'), 1200);
  }
  hurt() { this.hurtT = 0.35; }
  missileWarning() { this.missileT = 1.5; this.g.audio.warn(); }
  flashCarrier() { this.carrierFlashT = 0.5; }
  private achQueue: { name: string; desc: string; icon: string }[] = [];
  private achBusy = false;
  /** slide-in toast for an unlocked achievement; queued so several never overlap */
  achievement(a: { name: string; desc: string; icon: string }) {
    this.achQueue.push(a);
    if (!this.achBusy) this.nextAch();
  }
  private nextAch() {
    const a = this.achQueue.shift();
    const el = document.getElementById('ach-toast');
    if (!a || !el) { this.achBusy = false; return; }
    this.achBusy = true;
    el.innerHTML = `<div class="ach-ico">${a.icon}</div><div><div class="ach-head">${t('ACHIEVEMENT UNLOCKED')}</div><div class="ach-name">${t(a.name)}</div><div class="ach-desc">${t(a.desc)}</div></div>`;
    el.classList.add('show');
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => this.nextAch(), 450); }, 3600);
  }
  flashTurbo() { $('turbo-bar').classList.remove('flash'); void ($('turbo-bar') as HTMLElement).offsetWidth; $('turbo-bar').classList.add('flash'); }
  flashFlares() { $('flares').classList.remove('flash'); void ($('flares') as HTMLElement).offsetWidth; $('flares').classList.add('flash'); }
  flashBombs() { $('bombs').classList.remove('flash'); void ($('bombs') as HTMLElement).offsetWidth; $('bombs').classList.add('flash'); }

  float(x: number, y: number, z: number, text: string, cls = '') {
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.textContent = text;
    $('floats').appendChild(el);
    this.floats.push({ el, pos: new THREE.Vector3(x, y, z), t: 0 });
  }

  update(dt: number) {
    this.padGuide.classList.toggle('show', this.g.input.usingPad && this.g.settings.padGuide);
    const g = this.g, p = g.player;
    // lives
    $('lives').innerHTML = '<span class="heli-ico"></span>'.repeat(Math.max(0, g.lives));
    const hpFrac = clamp(p.hp / p.maxHp, 0, 1);
    const hb = $('hp-fill') as HTMLElement;
    hb.style.width = `${hpFrac * 100}%`;
    hb.style.background = hpFrac > 0.5 ? '#5fe08a' : hpFrac > 0.25 ? '#f2c230' : '#ff4a3a';
    $('bombs').innerHTML = Array.from({ length: p.maxBombs }, (_, i) => `<span class="bomb ${i < p.bombs ? 'on' : ''}"></span>`).join('');
    $('flares').innerHTML = Array.from({ length: p.maxFlares }, (_, i) => `<span class="flare ${i < p.flares ? 'on' : ''}"></span>`).join('');
    const tc = p.turboCharge;
    ($('turbo-fill') as HTMLElement).style.width = `${(p.turboT > 0 ? p.turboT / p.TURBO_DUR : tc) * 100}%`;
    $('turbo-bar').classList.toggle('ready', tc >= 1);
    $('turbo-bar').classList.toggle('active', p.turboT > 0);
    const tb = document.getElementById('t-turbo');
    if (tb) { tb.style.setProperty('--charge', String(p.turboT > 0 ? 1 : tc)); tb.classList.toggle('ready', tc >= 1); }
    $('score').textContent = g.score.toLocaleString();
    const pr = document.getElementById('pass-row');
    if (pr) { pr.style.display = p.passengers > 0 ? '' : 'none'; $('pass').textContent = `${p.passengers} / ${p.cabin}`; }
    // objectives
    $('foundries').innerHTML = g.factories.map((f) => `<span class="fpip ${f.alive ? 'alive' : 'dead'}" title="${f.label}"></span>`).join('');
    const cf = clamp(g.carrier.hp / g.carrier.maxHp, 0, 1);
    ($('carrier-fill') as HTMLElement).style.width = `${cf * 100}%`;
    $('carrier-bar').classList.toggle('flash', this.carrierFlashT > 0);
    $('carrier-bar').classList.toggle('sunk', !g.carrier.alive);
    this.carrierFlashT -= dt;
    const bs = g.sim.battleship;
    if (bs && bs.alive) {
      $('lev-label').textContent = t('{ship} HULL', { ship: t(bs.label).toUpperCase() });
      ($('lev-fill') as HTMLElement).style.width = `${clamp(bs.hp / bs.maxHp, 0, 1) * 100}%`;
      $('lev-bar').classList.add('active');
    } else {
      $('lev-label').textContent = g.sim.building ? t('LEVIATHAN CONSTRUCTION {n}%', { n: Math.floor(g.sim.progress) }) : t('DRYDOCK IDLE');
      ($('lev-fill') as HTMLElement).style.width = `${g.sim.progress}%`;
      $('lev-bar').classList.remove('active');
    }
    $('clock').textContent = fmtTime(g.time);
    // status line
    let status = '';
    if (p.state === 'landed') {
      const deck = p.pad.carrier, busy = p.bombs < p.maxBombs || p.flares < p.maxFlares || (deck && p.hp < p.maxHp);
      status = deck ? (busy ? t('ON DECK — REARMING & REPAIRING') : t('ON DECK — READY. THRUST TO LIFT OFF'))
        : (busy ? t('FORWARD PAD — REARMING (NO REPAIRS)') : t('FORWARD PAD — READY. THRUST TO LIFT OFF'));
    }
    else if (p.state === 'landing') status = t('LANDING');
    else if (p.bombs === 0) status = t('OUT OF BOMBS — RETURN TO MERIDIAN');
    else if (p.hp < 35) status = t('DAMAGE CRITICAL — RETURN TO MERIDIAN');
    $('status-line').textContent = status;
    $('status-line').classList.toggle('warn', p.bombs === 0 || p.hp < 35);
    // vignette
    this.hurtT -= dt; this.missileT -= dt;
    const v = $('vignette');
    v.style.opacity = String(Math.max(this.hurtT > 0 ? 0.8 : 0, p.hp < 30 && p.state === 'flying' ? 0.35 + Math.sin(g.time * 8) * 0.2 : 0));
    $('missile-warn').classList.toggle('show', this.missileT > 0 || g.projs.some((q) => q.kind === 'missile' && !q.dead));
    // big message
    if (this.bigT > 0) { this.bigT -= dt; if (this.bigT <= 0) $('bigmsg').classList.remove('show'); }
    // RTB arrow
    this.updateArrow();
    this.updateFloats(dt);
    this.drawMinimap(dt);
  }

  private updateArrow() {
    const g = this.g, p = g.player;
    const el = $('rtb-arrow');
    const need = (p.bombs === 0 || p.hp < 35) && p.state === 'flying' && g.state === 'playing';
    // Aim at the real landing spot (carrier deck, or Palm Cay once it is gone), taking the shortest way
    // round the wrapping map, so the arrow, the minimap and the flight path all agree.
    const pad = p.basePad();
    const tx = p.x + wrapDelta(p.x, pad.x), tz = p.z + wrapDelta(p.z, pad.z);
    const v = new THREE.Vector3(tx, pad.y, tz).project(g.camera);
    const onScreen = v.z < 1 && Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.9;
    if (!need || onScreen) { el.classList.remove('show'); return; }
    el.classList.add('show');
    const label = el.querySelector('span'); if (label) label.textContent = pad.carrier ? 'MERIDIAN' : 'PALM CAY';
    // Screen direction from a short step toward the target, which stays in front of the camera.
    const d = Math.hypot(tx - p.x, tz - p.z) || 1, step = Math.min(d, 40);
    const a0 = new THREE.Vector3(p.x, p.alt, p.z).project(g.camera);
    const a1 = new THREE.Vector3(p.x + (tx - p.x) / d * step, p.alt, p.z + (tz - p.z) / d * step).project(g.camera);
    const a = Math.atan2(-(a1.y - a0.y), (a1.x - a0.x) * g.camera.aspect);
    const r = 0.42;
    const x = 50 + Math.cos(a) * r * 100, y = 50 + Math.sin(a) * r * 100;
    el.style.left = `${x}%`; el.style.top = `${y}%`;
    el.style.transform = `translate(-50%,-50%) rotate(${a}rad)`;
  }

  private updateFloats(dt: number) {
    const cam = this.g.camera;
    const w = window.innerWidth, h = window.innerHeight;
    this.floats = this.floats.filter((f) => {
      f.t += dt;
      if (f.t > 1.6) { f.el.remove(); return false; }
      const v = f.pos.clone(); v.y += f.t * 14;
      v.project(cam);
      f.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`;
      f.el.style.opacity = String(1 - Math.max(0, f.t - 1) / 0.6);
      return true;
    });
  }

  private drawMinimap(dt: number) {
    const g = this.g, c = this.ctx, S = this.mini.width;
    c.clearRect(0, 0, S, S);
    c.drawImage(this.bg, 0, 0);
    this.sweep += dt * 1.6;
    // radar sweep
    const [px, pz] = this.toMap(g.player.x, g.player.z);
    c.save();
    c.globalAlpha = 0.12;
    c.fillStyle = '#7fffb0';
    c.beginPath(); c.moveTo(px, pz); c.arc(px, pz, 60, this.sweep, this.sweep + 0.6); c.closePath(); c.fill();
    c.restore();
    // view rectangle
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    const [vx, vz] = this.toMap(g.player.x - 330, g.player.z - 300);
    c.strokeRect(vx, vz, 660 / (WORLD_HALF * 2) * S, 520 / (WORLD_HALF * 2) * S);
    const dot = (x: number, z: number, col: string, r = 2) => {
      const [mx, mz] = this.toMap(x, z);
      c.fillStyle = col; c.beginPath(); c.arc(mx, mz, r, 0, Math.PI * 2); c.fill();
    };
    // shipyard progress ring
    const sy = g.shipyard;
    {
      const [mx, mz] = this.toMap(sy.x, sy.z);
      c.strokeStyle = '#ff6a3a'; c.lineWidth = 2;
      c.beginPath(); c.arc(mx, mz, 6, -Math.PI / 2, -Math.PI / 2 + (g.sim.progress / 100) * Math.PI * 2); c.stroke();
      c.lineWidth = 1;
    }
    for (const e of g.entities) {
      if (e.kind === 'factory') {
        const [mx, mz] = this.toMap(e.x, e.z);
        if (e.alive) { c.fillStyle = '#ff8a2a'; c.fillRect(mx - 4, mz - 4, 8, 8); c.strokeStyle = '#000'; c.strokeRect(mx - 4, mz - 4, 8, 8); }
        else { c.strokeStyle = '#888'; c.beginPath(); c.moveTo(mx - 4, mz - 4); c.lineTo(mx + 4, mz + 4); c.moveTo(mx + 4, mz - 4); c.lineTo(mx - 4, mz + 4); c.stroke(); }
      } else if (!e.alive) continue;
      else if (e.kind === 'battleship') { dot(e.x, e.z, '#ff2a2a', 5); }
      else if (e.kind === 'freighter') dot(e.x, e.z, '#ffd24a', 2.2);
      else if (e.kind === 'bomber') dot(e.x, e.z, '#ff4af0', 3);
      else if (e.kind === 'jet') dot(e.x, e.z, '#ff4a4a', 2.2);
      else if (e.kind === 'hangar' || e.kind === 'radar') { const [mx, mz] = this.toMap(e.x, e.z); c.strokeStyle = '#ffb04a'; c.strokeRect(mx - 3, mz - 3, 6, 6); }
      else if (e.kind === 'boat') dot(e.x, e.z, 'rgba(255,120,80,0.7)', 1.5);
      else if (e.kind === 'compound' && (e as unknown as { hostages: number }).hostages > 0) {
        // civilians to rescue: hollow while guarded, filled once the towers are down
        const [mx, mz] = this.toMap(e.x, e.z), free = !(e as unknown as { guarded: boolean }).guarded;
        c.strokeStyle = '#4af0e0'; c.fillStyle = '#4af0e0';
        c.beginPath(); c.arc(mx, mz, 4, 0, Math.PI * 2); free ? c.fill() : c.stroke();
      }
    }
    // carrier (or the forward pad once it is gone)
    if (g.carrier.alive) {
      const [mx, mz] = this.toMap(CARRIER_POS.x, CARRIER_POS.z);
      c.fillStyle = '#4ab4ff'; c.fillRect(mx - 2.5, mz - 9, 5, 18);
    }
    {
      const [mx, mz] = this.toMap(FORWARD_PAD.x, FORWARD_PAD.z);
      c.strokeStyle = '#4ab4ff'; c.lineWidth = 1.5; c.beginPath(); c.arc(mx, mz, 4, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#4ab4ff'; c.font = 'bold 6px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', mx, mz + 0.5);
      c.lineWidth = 1;
    }
    // player
    c.save();
    c.translate(px, pz);
    c.rotate(-g.player.heading + Math.PI);
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(0, -6); c.lineTo(4, 4); c.lineTo(-4, 4); c.closePath(); c.fill();
    c.restore();
  }
}
