export class Input {
  keys = new Set<string>();
  pressed = new Set<string>();
  gpFire = false; gpBomb = false; gpX = 0; gpY = 0;
  private gpPrev: boolean[] = [];
  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }
  pollGamepad() {
    let pads: (Gamepad | null)[] = [];
    try { pads = navigator.getGamepads ? navigator.getGamepads() : []; } catch { pads = []; }
    const p = pads && Array.from(pads).find((x) => x);
    if (!p) { this.gpX = this.gpY = 0; this.gpFire = this.gpBomb = false; return; }
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    this.gpX = dz(p.axes[0] ?? 0) || (p.buttons[15]?.pressed ? 1 : 0) - (p.buttons[14]?.pressed ? 1 : 0);
    this.gpY = dz(p.axes[1] ?? 0) || (p.buttons[13]?.pressed ? 1 : 0) - (p.buttons[12]?.pressed ? 1 : 0);
    this.gpFire = !!(p.buttons[0]?.pressed || p.buttons[7]?.pressed);
    const map: [number, string][] = [[1, 'KeyB'], [2, 'KeyB'], [6, 'KeyB'], [9, 'KeyP'], [3, 'KeyC']];
    map.forEach(([b, code], i) => {
      const now = !!p.buttons[b]?.pressed;
      if (now && !this.gpPrev[i]) this.pressed.add(code);
      this.gpPrev[i] = now;
    });
  }
  down(...codes: string[]) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes: string[]) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); }

  get turn() { return (this.down('ArrowLeft', 'KeyA') ? 1 : 0) - (this.down('ArrowRight', 'KeyD') ? 1 : 0) - this.gpX; }
  get thrust() { return (this.down('ArrowUp', 'KeyW') ? 1 : 0) - (this.down('ArrowDown', 'KeyS') ? 1 : 0) - this.gpY; }
  /** screen-relative move vector for "direct" control mode (x right, z down) */
  get moveX() { return (this.down('ArrowRight', 'KeyD') ? 1 : 0) - (this.down('ArrowLeft', 'KeyA') ? 1 : 0) + this.gpX; }
  get moveZ() { return (this.down('ArrowDown', 'KeyS') ? 1 : 0) - (this.down('ArrowUp', 'KeyW') ? 1 : 0) + this.gpY; }
  get fire() { return this.down('Space', 'KeyJ', 'ControlLeft') || this.gpFire; }
  get bomb() { return this.hit('KeyB', 'KeyK', 'ShiftLeft', 'ShiftRight', 'KeyX'); }
}
