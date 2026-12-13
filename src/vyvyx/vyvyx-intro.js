// Vyvyx studio intro: glowing scanline wordmark that draws in, glitches, settles and powers off.
// No dependencies. Usage:
//   import { playVyvyxIntro } from './vyvyx-intro.js';
//   playVyvyxIntro({ audio: true }).then(() => showTitleScreen());
// Any click, tap, key or gamepad button skips it. Returns a Promise that resolves when it is gone.
// Options:
//   parent        element to attach the full-screen canvas to (default document.body)
//   audio         play the synthesized sting (default true; silent if the browser blocks audio)
//   audioContext  reuse your game's AudioContext instead of creating one
//   volume        0..1 master volume of the sting (default 0.5)
//   cover         element (or id) to remove once the intro's first frame is drawn, e.g. a
//                 plain navy div in index.html that hides the page while scripts load
//   zIndex        stacking order of the canvas (default 9999)

const DATA = {"W":418.4,"H":100,"rows":13,"p":[[0,0,0,1.62,26.9,4.46],[0,0,50,1.62,26.9,4.46],[0,1,3.05,9.31,26.95,4.46],[0,1,46.9,9.31,26.95,4.46],[0,2,6.15,17,26.9,4.46],[0,2,43.85,17,26.9,4.46],[0,3,9.2,24.69,26.95,4.46],[0,3,40.75,24.69,26.95,4.46],[0,4,12.3,32.38,52.3,4.46],[0,5,15.4,40.08,46.1,4.46],[0,6,18.45,47.77,40,4.46],[0,7,21.5,55.46,33.9,4.46],[0,8,24.6,63.15,27.7,4.46],[0,9,27.7,70.85,21.5,4.46],[0,10,30.75,78.54,15.4,4.46],[0,11,33.1,86.23,10.71,4.46],[0,12,33.1,93.92,10.71,4.46],[1,0,89,1.62,26.9,4.46],[1,0,127.55,1.62,26.9,4.46],[1,1,92.05,9.31,26.95,4.46],[1,1,124.45,9.31,26.95,4.46],[1,2,95.15,17,53.15,4.46],[1,3,98.2,24.69,47,4.46],[1,4,101.3,32.38,40.85,4.46],[1,5,104.4,40.08,34.65,4.46],[1,6,107.45,47.77,28.55,4.46],[1,7,109.2,55.46,25,4.46],[1,8,109.2,63.15,25,4.46],[1,9,109.2,70.85,25,4.46],[1,10,109.2,78.54,25,4.46],[1,11,109.2,86.23,25,4.46],[1,12,109.2,93.92,25,4.46],[2,0,166.53,1.62,26.9,4.46],[2,0,216.53,1.62,26.9,4.46],[2,1,169.58,9.31,26.95,4.46],[2,1,213.43,9.31,26.95,4.46],[2,2,172.68,17,26.9,4.46],[2,2,210.38,17,26.9,4.46],[2,3,175.73,24.69,26.95,4.46],[2,3,207.28,24.69,26.95,4.46],[2,4,178.83,32.38,52.3,4.46],[2,5,181.93,40.08,46.1,4.46],[2,6,184.98,47.77,40,4.46],[2,7,188.03,55.46,33.9,4.46],[2,8,191.13,63.15,27.7,4.46],[2,9,194.23,70.85,21.5,4.46],[2,10,197.28,78.54,15.4,4.46],[2,11,199.62,86.23,10.71,4.46],[2,12,199.62,93.92,10.71,4.46],[3,0,255.53,1.62,26.9,4.46],[3,0,294.08,1.62,26.9,4.46],[3,1,258.58,9.31,26.95,4.46],[3,1,290.98,9.31,26.95,4.46],[3,2,261.68,17,53.15,4.46],[3,3,264.73,24.69,47,4.46],[3,4,267.83,32.38,40.85,4.46],[3,5,270.93,40.08,34.65,4.46],[3,6,273.98,47.77,28.55,4.46],[3,7,275.73,55.46,25,4.46],[3,8,275.73,63.15,25,4.46],[3,9,275.73,70.85,25,4.46],[3,10,275.73,78.54,25,4.46],[3,11,275.73,86.23,25,4.46],[3,12,275.73,93.92,25,4.46],[4,0,333.8,1.62,29.15,4.46],[4,0,389.25,1.62,29.15,4.46],[4,1,338.4,9.31,29.2,4.46],[4,1,384.6,9.31,29.2,4.46],[4,2,343.05,17,29.15,4.46],[4,2,380,17,29.15,4.46],[4,3,347.65,24.69,56.9,4.46],[4,4,352.3,32.38,47.6,4.46],[4,5,356.9,40.08,38.4,4.46],[4,6,361.5,47.77,29.2,4.46],[4,7,356.9,55.46,38.4,4.46],[4,8,352.3,63.15,47.6,4.46],[4,9,347.65,70.85,56.9,4.46],[4,10,343.05,78.54,29.15,4.46],[4,10,380,78.54,29.15,4.46],[4,11,338.4,86.23,29.2,4.46],[4,11,384.6,86.23,29.2,4.46],[4,12,333.8,93.92,29.15,4.46],[4,12,389.25,93.92,29.15,4.46]]};
const GRAD = [[95, 230, 255], [158, 139, 255], [255, 95, 224]];
const CORE = [[214, 250, 255], [230, 222, 255], [255, 218, 247]];
const NAVY = '#07062A', NAVY2 = '#140B45';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t * t * t;
const mix3 = (c, t) => { const s = clamp(t) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(s)), f = s - i;
  return c[i].map((v, k) => Math.round(lerp(v, c[i + 1][k], f))); };
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
// deterministic hash noise so the glitch looks the same every run
const hash = (n) => { n = (n << 13) ^ n; return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 0x7fffffff; };

// timeline (seconds)
const T = { drawStart: 0.25, drawEnd: 1.35, glitchA: 1.35, glitchB: 1.8, sweep: 1.85, out: 2.75, end: 3.25 };

export function playVyvyxIntro({ parent = document.body, audio = true, background = NAVY, zIndex = 9999, clock = null, audioContext = null, volume = 0.5, cover = null } = {}) {
  return new Promise((resolve) => {
    const cv = document.createElement('canvas');
    Object.assign(cv.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: String(zIndex), background, cursor: 'pointer', touchAction: 'none' });
    parent.appendChild(cv);
    const g = cv.getContext('2d');
    let W = 0, H = 0, dpr = 1;
    const resize = () => { dpr = Math.min(2, window.devicePixelRatio || 1); W = cv.clientWidth * dpr; H = cv.clientHeight * dpr; cv.width = W; cv.height = H; };
    resize(); window.addEventListener('resize', resize);

    // per-pill timing
    const pills = DATA.p.map(([li, r, x, y, w, h], i) => {
      const start = T.drawStart + r * 0.032 + li * 0.07 + hash(i * 7 + 3) * 0.12;
      return { li, r, x, y, w, h, start, dur: 0.28 + hash(i * 11 + 5) * 0.18 };
    });

    const sfx = audio ? makeAudio(audioContext, volume) : null;
    let covered = true;
    let last = null, elapsed = 0, skipAt = null, done = false, raf = 0;
    const skip = () => { if (skipAt === null && !done) { skipAt = clock ? clock() : elapsed; sfx && sfx.stop(); } };
    cv.addEventListener('pointerdown', skip); window.addEventListener('keydown', skip);

    const finish = () => { if (done) return; done = true; cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize); window.removeEventListener('keydown', skip);
      cv.style.pointerEvents = 'none'; cv.style.transition = 'opacity .35s'; cv.style.opacity = '0'; setTimeout(() => cv.remove(), 400); resolve(); };

    const frame = () => {
      // own clock: starts at the first frame and never jumps more than 1/20 s, so a busy main
      // thread (the game loading behind) slows the intro down instead of skipping it
      const now = performance.now(); if (last === null) last = now;
      elapsed += Math.min(0.05, (now - last) / 1000); last = now;
      const t = clock ? clock() : elapsed;
      let fadeAll = 1;
      if (skipAt !== null) { fadeAll = 1 - clamp((t - skipAt) / 0.3); if (fadeAll <= 0) return finish(); }
      if (t > T.end) return finish();
      draw(t, fadeAll);
      if (covered) { covered = false; sfx && sfx.play(); const c = typeof cover === 'string' ? document.getElementById(cover) : cover; c && c.remove(); }
      if (skipAt === null && t > 0.3 && navigator.getGamepads) for (const gp of navigator.getGamepads()) if (gp && gp.buttons.some(b => b.pressed)) skip();
      raf = requestAnimationFrame(frame);
    };

    function draw(t, fadeAll) {
      // background
      const bg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
      bg.addColorStop(0, NAVY2); bg.addColorStop(1, NAVY);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = bg; g.fillRect(0, 0, W, H);

      const s = Math.min(W * 0.62 / DATA.W, H * 0.30 / DATA.H);
      const ox = (W - DATA.W * s) / 2, oy = (H - DATA.H * s) / 2, pitch = DATA.H / DATA.rows;

      // power-off: squash toward the centre line, then shrink to a dot
      let sy = 1, sx = 1, outA = 1;
      if (t > T.out) { const k = clamp((t - T.out) / (T.end - T.out));
        sy = k < 0.45 ? lerp(1, 0.015, easeIn(k / 0.45)) : 0.015;
        sx = k < 0.45 ? 1 + 0.15 * (k / 0.45) : lerp(1.15, 0, easeIn((k - 0.45) / 0.55));
        outA = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55 * 0.4; }
      g.save();
      g.translate(W / 2, H / 2); g.scale(sx, sy); g.translate(-W / 2, -H / 2);
      g.globalAlpha = fadeAll * outA;

      // faint full-width scanlines
      const linesIn = clamp((t - 0.05) / 0.5);
      for (let r = 0; r < DATA.rows; r++) {
        const y = oy + (r + 0.5) * pitch * s, half = W * 0.5 * easeOut(clamp(linesIn * 1.4 - r * 0.03));
        const lg = g.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
        lg.addColorStop(0, 'rgba(120,140,255,0)'); lg.addColorStop(0.5, 'rgba(150,130,255,0.22)'); lg.addColorStop(1, 'rgba(255,100,230,0)');
        g.fillStyle = lg; g.fillRect(W / 2 - half, y - 0.6 * dpr, half * 2, 1.2 * dpr);
      }

      // glitch state
      const inGlitch = (t > T.glitchA && t < T.glitchB) || (t > 0.92 && t < 0.98) || (t > 2.3 && t < 2.34);
      const tick = Math.floor(t * 24);
      const flick = inGlitch && hash(tick * 31) > 0.82 ? 0.45 : 1;
      const split = inGlitch ? (4 + hash(tick * 17) * 10) * dpr : 0;
      const rowShift = (r) => inGlitch && hash(tick * 97 + r * 13) > 0.7 ? (hash(tick * 5 + r) - 0.5) * 60 * dpr : 0;

      // glow breathing + sweep band after the glitch
      const breathe = t > T.glitchB ? 1 + 0.12 * Math.sin((t - T.glitchB) * 6) : 1;
      const sweepY = t > T.sweep ? (t - T.sweep) / 0.7 : -1; // 0..1 across the rows

      const geom = [];
      for (const p of pills) {
        const k = clamp((t - p.start) / p.dur);
        if (k <= 0) continue;
        const e = easeOut(k), w = p.w * e;
        const x = ox + p.x * s + rowShift(p.r), y = oy + p.y * s;
        const ct = (p.x + p.w * 0.5) / DATA.W;
        const head = k < 1 ? 1 - k : 0;
        const sw = sweepY >= 0 && sweepY <= 1.2 ? Math.max(0, 1 - Math.abs(sweepY * DATA.rows - p.r) / 1.5) : 0;
        geom.push({ x, y, w: w * s, h: p.h * s, ct, head, sw, li: p.li });
      }

      const pill = (x, y, w, h) => { const r = h / 2; g.beginPath();
        if (w < h) { g.ellipse(x + w / 2, y + r, w / 2, r, 0, 0, Math.PI * 2); }
        else { g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(x + r, y + h); g.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); }
        g.fill(); };

      // glow pass
      g.globalCompositeOperation = 'lighter';
      const baseA = g.globalAlpha;
      for (const [blur, a] of [[3.2, 0.5], [1.0, 0.8]]) for (const q of geom) {
        const c = mix3(GRAD, q.ct);
        g.shadowColor = rgb(c, 1); g.shadowBlur = pitch * s * (blur + q.head * 2 + q.sw * 1.5) * breathe;
        g.fillStyle = rgb(c, a * flick); pill(q.x, q.y, q.w, q.h);
      }
      g.shadowBlur = 0;
      // chromatic split copies during glitch
      if (split) {
        for (const q of geom) { g.fillStyle = 'rgba(60,220,255,0.55)'; pill(q.x - split, q.y, q.w, q.h);
          g.fillStyle = 'rgba(255,60,200,0.55)'; pill(q.x + split, q.y, q.w, q.h); }
      }
      // core pass
      g.globalCompositeOperation = 'source-over';
      for (const q of geom) {
        const c = mix3(CORE, q.ct), hot = Math.max(q.head, q.sw * 0.8);
        g.fillStyle = rgb([lerp(c[0], 255, hot), lerp(c[1], 255, hot), lerp(c[2], 255, hot)], flick);
        pill(q.x, q.y, q.w, q.h);
        if (q.head > 0) { g.fillStyle = `rgba(255,255,255,${q.head})`; pill(q.x + q.w - q.h * 1.2, q.y, q.h * 1.2, q.h); }
      }

      // glitch noise bands
      if (inGlitch) {
        for (let i = 0; i < 3; i++) { if (hash(tick * 41 + i) < 0.5) continue;
          const y = hash(tick * 7 + i * 3) * H, hh = (2 + hash(tick + i) * 10) * dpr;
          g.fillStyle = `rgba(${i % 2 ? '255,90,220' : '90,230,255'},${0.08 + hash(tick * 3 + i) * 0.15})`; g.fillRect(0, y, W, hh); }
      }
      g.restore();

      // the power-off dot
      if (t > T.out) { const k = clamp((t - T.out) / (T.end - T.out));
        if (k > 0.4) { const a = (1 - k) * 1.6 * fadeAll, rr = (6 + 30 * (1 - k)) * dpr;
          const rg = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, rr);
          rg.addColorStop(0, `rgba(255,255,255,${clamp(a)})`); rg.addColorStop(1, 'rgba(160,140,255,0)');
          g.globalCompositeOperation = 'lighter'; g.fillStyle = rg; g.fillRect(W / 2 - rr, H / 2 - rr, rr * 2, rr * 2); g.globalCompositeOperation = 'source-over'; } }

      // subtle CRT scanline texture
      g.globalAlpha = 0.07 * fadeAll; g.fillStyle = '#000';
      for (let y = 0; y < H; y += 3 * dpr) g.fillRect(0, y, W, dpr);
      g.globalAlpha = 1;
    }
    raf = requestAnimationFrame(frame);
  });
}

// Synthesized sting: rising shimmer as lines draw, glitch zaps, warm chord, power-off blip.
function makeAudio(shared, volume) {
  let ac = shared, own = !shared;
  if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; try { ac = new AC(); } catch { return null; } }
  const out = ac.createGain(); out.gain.value = volume; out.connect(ac.destination);
  const env = (node, t, a, peak, d, end = 0.0001) => { node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(end, t + a + d); };
  const osc = (type, f, t, dur, peak, a = 0.01, dest = out) => { const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(gn); gn.connect(dest); env(gn, t, a, peak, dur); o.start(t); o.stop(t + a + dur + 0.05); return o; };
  const noise = (t, dur, peak, f0, f1) => { const len = Math.ceil(ac.sampleRate * dur), b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(); s.buffer = b;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3; bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const gn = ac.createGain(); s.connect(bp); bp.connect(gn); gn.connect(out); env(gn, t, dur * 0.7, peak, dur * 0.3); s.start(t); };
  return {
    play() {
      ac.resume && ac.resume(); const t = ac.currentTime + 0.05;
      noise(t + T.drawStart, 1.1, 0.25, 400, 5000);                           // shimmer as lines draw in
      for (let i = 0; i < 13; i++) osc('triangle', 880 + i * 90, t + T.drawStart + i * 0.07, 0.06, 0.03);  // ticks per row
      for (let i = 0; i < 6; i++) osc('square', 120 + Math.random() * 900, t + T.glitchA + i * 0.065, 0.04, 0.06, 0.002); // glitch zaps
      osc('square', 1400, t + 0.93, 0.03, 0.04, 0.002);
      const chordT = t + T.glitchB; [130.8, 196, 261.6, 311.1, 392].forEach((f, i) => { osc('sawtooth', f, chordT, 1.0, 0.035, 0.08);
        osc('sine', f / 2, chordT, 1.2, i ? 0.02 : 0.12, 0.05); });  // warm C minor swell
      const o = osc('sine', 900, t + T.out, 0.35, 0.08, 0.01); o.frequency.exponentialRampToValueAtTime(60, t + T.out + 0.35); // power-off blip
    },
    stop() { try { out.gain.setTargetAtTime(0, ac.currentTime, 0.05); setTimeout(() => { out.disconnect(); if (own) ac.close(); }, 400); } catch {} }
  };
}
