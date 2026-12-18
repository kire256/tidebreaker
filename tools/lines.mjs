// Collects every voiced line from the source into voice/lines.json.
// Literal say('speaker', 'text' | ['a','b']) calls are parsed; dynamic lines are expanded below.
import fs from 'fs';
import path from 'path';

export function lineId(speaker, text) {
  let h = 0x811c9dc5;
  const s = `${speaker}|${text}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const STR = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`;
const unq = (s) => s.slice(1, -1).replace(/\\(.)/g, '$1');

export function collect(root) {
  const out = new Map();
  const add = (speaker, text) => out.set(lineId(speaker, text), { id: lineId(speaker, text), speaker, text });
  const src = path.join(root, 'src');
  for (const f of fs.readdirSync(src).filter((f) => f.endsWith('.ts'))) {
    const code = fs.readFileSync(path.join(src, f), 'utf8');
    const re = new RegExp(String.raw`say\(\s*'(\w+)'\s*,\s*(\[(?:\s*(?:${STR})\s*,?)+\]|${STR})`, 'g');
    let m;
    while ((m = re.exec(code))) {
      const speaker = m[1];
      for (const s of m[2].match(new RegExp(STR, 'g'))) add(speaker, unq(s));
    }
    // ternary first branches like say('control', cond ? 'A' : `...`)
    const re2 = new RegExp(String.raw`say\(\s*'(\w+)'\s*,\s*[^,'"\[]+?\?\s*(${STR})\s*:\s*(${STR})?`, 'g');
    while ((m = re2.exec(code))) { add(m[1], unq(m[2])); if (m[3]) add(m[1], unq(m[3])); }
    // ternaries whose branches are arrays: say('pilot', cond ? ['A', 'B'] : ['C'])
    const re4 = new RegExp(String.raw`say\(\s*'(\w+)'\s*,\s*[^,\[\]]+?\?\s*(\[[^\]]*\])\s*:\s*(\[[^\]]*\])`, 'g');
    while ((m = re4.exec(code))) for (const s of (m[2] + m[3]).match(new RegExp(STR, 'g'))) add(m[1], unq(s));
    // intro briefing text
    if (f === 'game.ts') {
      const re3 = new RegExp(String.raw`text:\s*(${STR})`, 'g');
      while ((m = re3.exec(code))) add('narrator', unq(m[1]));
    }
  }
  // dynamic lines
  const factories = ['Ashgrove', 'Kiln Isle', 'Saltmarrow', "Magnate's Anvil", 'Gullrest', 'Cobalt Key'];
  for (const n of factories) {
    for (let left = 2; left <= 5; left++) add('control', `Confirmed kill on ${n}. ${left} foundries remain.`);
    add('control', `Kestrel, the ${n} foundry has expanded. Expect missile sites there now.`);
  }
  // later operations: extra foundry islands and generic kill counts
  for (const n of ['Weir Holm', 'Brightwater', 'Lowtide', 'Gannet Isle']) add('control', `Kestrel, the ${n} foundry has expanded. Expect missile sites there now.`);
  for (let left = 2; left <= 9; left++) add('control', `Confirmed kill. ${left} foundries remain.`);
  for (const m of [50, 75]) add('control', `Intel says the Leviathan is ${m} percent complete.`);
  return [...out.values()];
}

if (process.argv[1] && process.argv[1].endsWith('lines.mjs')) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const lines = collect(root);
  fs.writeFileSync(path.join(root, 'voice', 'lines.json'), JSON.stringify(lines, null, 1));
  const by = {};
  for (const l of lines) by[l.speaker] = (by[l.speaker] || 0) + 1;
  console.log(lines.length, 'lines', by, lines.reduce((a, l) => a + l.text.length, 0), 'chars');
}
