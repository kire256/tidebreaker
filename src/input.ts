// Keyboard, gamepad (dual stick) and touch (two virtual sticks) input.

interface Stick { id: number; ox: number; oy: number; x: number; y: number }

const STICK_R = 62;

export class Input {
  keys = new Set<string>();
  pressed = new Set<string>();
  // gamepad state
  gpFire = false; gpX = 0; gpY = 0; gpAx = 0; gpAy = 0;
  gamepadActive = false;
  /** the gamepad was the last device used (keyboard, mouse or touch clears it) */
  usingPad = false;
  private gpPrev: Record<number, boolean> = {};
  /** gamepad values at the moment focus was lost; each axis or button is ignored until it changes (see dropHeldPad) */
  private gpStale: { axes: (number | null)[]; buttons: boolean[] } | null = null;
  // touch state
  touchActive = false;
  private moveStick: Stick | null = null;
  private aimStick: Stick | null = null;
  /** time since the last stick (gamepad or touch) movement; used to pick the dual-stick flight model */
  private stickIdle = 999;
  onGamepadChange: ((connected: boolean) => void) | null = null;
  releaseTouch: () => void = () => {};

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.stickIdle = 999;
      this.usingPad = false;
    });
    window.addEventListener('pointerdown', () => { this.usingPad = false; });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.releaseTouch(); this.dropHeldPad(); });
    window.addEventListener('gamepadconnected', () => this.onGamepadChange?.(true));
    window.addEventListener('gamepaddisconnected', () => this.onGamepadChange?.(false));
    this.setupTouch();
  }

  // ---- touch -----------------------------------------------------------------
  private setupTouch() {
    const layer = document.getElementById('touch');
    if (!layer) return;
    const bomb = document.getElementById('t-bomb')!;
    const pause = document.getElementById('t-pause')!;
    const flare = document.getElementById('t-flare')!;
    const turbo = document.getElementById('t-turbo')!;
    const mk = (cls: string) => {
      const base = document.createElement('div'); base.className = `t-stick ${cls}`;
      const knob = document.createElement('div'); knob.className = 't-knob';
      base.appendChild(knob); layer.appendChild(base);
      return { base, knob };
    };
    const left = mk('left'), right = mk('right');
    const show = (s: Stick | null, el: { base: HTMLElement; knob: HTMLElement }) => {
      if (!s) { el.base.classList.remove('on'); return; }
      el.base.classList.add('on');
      el.base.style.transform = `translate(${s.ox - STICK_R}px, ${s.oy - STICK_R}px)`;
      const dx = s.x - s.ox, dy = s.y - s.oy, l = Math.hypot(dx, dy), k = l > STICK_R ? STICK_R / l : 1;
      el.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    };
    const markTouch = () => {
      if (!this.touchActive) { this.touchActive = true; document.body.classList.add('touch'); }
    };
    window.addEventListener('touchstart', () => { markTouch(); this.pressed.add('Tap'); }, { passive: true });
    layer.addEventListener('touchstart', (e) => {
      e.preventDefault();
      markTouch();
      this.pressed.add('Tap');
      for (const t of Array.from(e.changedTouches)) {
        const target = t.target as HTMLElement;
        if (bomb.contains(target)) { this.pressed.add('KeyB'); bomb.classList.add('down'); continue; }
        if (turbo.contains(target)) { this.pressed.add('KeyE'); turbo.classList.add('down'); continue; }
        if (flare.contains(target)) { this.pressed.add('KeyF'); flare.classList.add('down'); continue; }
        if (pause.contains(target)) { this.pressed.add('KeyP'); continue; }
        const s: Stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
        if (t.clientX < window.innerWidth / 2) { if (!this.moveStick) { this.moveStick = s; show(s, left); } }
        else if (!this.aimStick) { this.aimStick = s; show(s, right); }
      }
      this.stickIdle = 0;
    }, { passive: false });
    layer.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (this.moveStick && this.moveStick.id === t.identifier) { this.moveStick.x = t.clientX; this.moveStick.y = t.clientY; show(this.moveStick, left); }
        if (this.aimStick && this.aimStick.id === t.identifier) { this.aimStick.x = t.clientX; this.aimStick.y = t.clientY; show(this.aimStick, right); }
      }
      this.stickIdle = 0;
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.moveStick?.id === t.identifier) { this.moveStick = null; show(null, left); }
        if (this.aimStick?.id === t.identifier) { this.aimStick = null; show(null, right); }
        if (bomb.contains(t.target as HTMLElement)) bomb.classList.remove('down');
        if (flare.contains(t.target as HTMLElement)) flare.classList.remove('down');
        if (turbo.contains(t.target as HTMLElement)) turbo.classList.remove('down');
      }
    };
    layer.addEventListener('touchend', end);
    layer.addEventListener('touchcancel', end);
    this.releaseTouch = () => { this.moveStick = null; this.aimStick = null; show(null, left); show(null, right); bomb.classList.remove('down'); flare.classList.remove('down'); turbo.classList.remove('down'); };
  }
  private stickVec(s: Stick | null): [number, number] {
    if (!s) return [0, 0];
    const dx = (s.x - s.ox) / STICK_R, dy = (s.y - s.oy) / STICK_R, l = Math.hypot(dx, dy);
    if (l < 0.15) return [0, 0];
    return l > 1 ? [dx / l, dy / l] : [dx, dy];
  }

  // ---- gamepad ---------------------------------------------------------------
  private findPad(): Gamepad | null {
    try { return Array.from(navigator.getGamepads?.() ?? []).find((x) => x?.connected) ?? null; } catch { return null; }
  }
  private zeroPad() { this.gpX = this.gpY = this.gpAx = this.gpAy = 0; this.gpFire = false; }
  /**
   * Focus lost (notification shade, system dialog, another window): the release of a held stick or button may
   * go to the other window, and the pad would then report it as held. Let go of everything now, and ignore
   * each control until its value changes. A pad that is still live resumes with the next small stick movement.
   */
  private dropHeldPad() {
    const p = this.findPad();
    this.gpStale = p ? { axes: Array.from(p.axes), buttons: p.buttons.map((b) => b.pressed) } : null;
    this.zeroPad();
  }
  pollGamepad() {
    const p = this.findPad();
    if (!p) { this.zeroPad(); this.gpPrev = {}; this.gpStale = null; this.gamepadActive = false; this.usingPad = false; return; }
    const stale = this.gpStale;
    if (stale) {
      stale.axes.forEach((v, i) => { if (v !== null && p.axes[i] !== v) stale.axes[i] = null; });
      stale.buttons.forEach((v, i) => { if (v && !p.buttons[i]?.pressed) stale.buttons[i] = false; });
    }
    const axis = (i: number) => (stale && (stale.axes[i] ?? null) !== null ? 0 : p.axes[i] ?? 0);
    const btn = (i: number) => !!p.buttons[i]?.pressed && !stale?.buttons[i];
    const dz = (x: number, y: number): [number, number] => (Math.hypot(x, y) < 0.2 ? [0, 0] : [x, y]);
    const [lx, ly] = dz(axis(0), axis(1));
    const [rx, ry] = dz(axis(2), axis(3));
    const dpx = (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
    const dpy = (btn(13) ? 1 : 0) - (btn(12) ? 1 : 0);
    this.gpX = lx || dpx; this.gpY = ly || dpy;
    this.gpAx = rx; this.gpAy = ry;
    if (this.gpX || this.gpY || this.gpAx || this.gpAy) { this.stickIdle = 0; this.gamepadActive = true; this.usingPad = true; }
    // A / RT / RB fire; B bomb; LB, LT flares; X, L3 turbo; Start pause; Y camera
    this.gpFire = btn(0) || btn(7) || btn(5);
    if (p.buttons.some((_, i) => i < 17 && btn(i))) this.usingPad = true;
    const edges: [number, string[]][] = [[1, ['KeyB']], [2, ['KeyE']], [10, ['KeyE']], [6, ['KeyF']], [4, ['KeyF']], [9, ['KeyP', 'GamepadStart']], [3, ['KeyC']], [0, ['GamepadA']]];
    for (const [b, codes] of edges) {
      const now = btn(b);
      if (now && !this.gpPrev[b]) { for (const c of codes) this.pressed.add(c); this.gamepadActive = true; this.stickIdle = 0; }
      this.gpPrev[b] = now;
    }
  }

  tick(dt: number) { this.stickIdle += dt; }
  down(...codes: string[]) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes: string[]) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); }

  /** true while a stick (gamepad or touch) is flying the gunship: dual-stick flight model */
  get stickMode() { return this.stickIdle < 2 || !!this.moveStick || !!this.aimStick; }

  // keyboard (classic): rotate + thrust
  get turn() { return (this.down('ArrowLeft', 'KeyA') ? 1 : 0) - (this.down('ArrowRight', 'KeyD') ? 1 : 0); }
  get thrust() { return (this.down('ArrowUp', 'KeyW') ? 1 : 0) - (this.down('ArrowDown', 'KeyS') ? 1 : 0); }
  /** screen-relative move vector (x right, y down) from keys, the left gamepad stick and the left touch stick */
  get moveX() { return (this.down('ArrowRight', 'KeyD') ? 1 : 0) - (this.down('ArrowLeft', 'KeyA') ? 1 : 0) + this.gpX + this.stickVec(this.moveStick)[0]; }
  get moveZ() { return (this.down('ArrowDown', 'KeyS') ? 1 : 0) - (this.down('ArrowUp', 'KeyW') ? 1 : 0) + this.gpY + this.stickVec(this.moveStick)[1]; }
  /** screen-relative aim vector from the right touch stick or the right gamepad stick (null when released) */
  get aim(): [number, number] | null {
    const [tx, ty] = this.stickVec(this.aimStick);
    if (tx || ty) return [tx, ty];
    if (Math.hypot(this.gpAx, this.gpAy) > 0.35) return [this.gpAx, this.gpAy];
    return null;
  }
  /** touch: holding the right stick fires automatically */
  get touchAiming() { const [x, y] = this.stickVec(this.aimStick); return x !== 0 || y !== 0; }
  get fire() { return this.down('Space', 'KeyJ', 'ControlLeft') || this.gpFire || this.touchAiming; }
  get turbo() { return this.hit('KeyE', 'KeyQ'); }
  get flare() { return this.hit('KeyF', 'KeyL'); }
  get bomb() { return this.hit('KeyB', 'KeyK', 'ShiftLeft', 'ShiftRight', 'KeyX'); }
}
