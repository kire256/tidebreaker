#!/usr/bin/env python3
"""Collect every English string the game shows and check the translation tables.

  python3 tools/i18n.py            writes src/locales/strings.json (the English keys) and reports, per language,
                                   how many keys are missing or unused
  python3 tools/i18n.py --missing de   prints the missing keys for one language as JSON (to hand to a translator)

Sources: first-argument string literals of t(...) in src/*.ts, a few data tables (achievements, operations,
difficulties, speakers, entity labels, debrief rows), voice/lines.json subtitles, and the static text of index.html
(text nodes, title/alt/placeholder/aria-label, and the inner HTML of elements marked data-i18n).
Placeholders such as {n} must survive translation unchanged.
"""
import json, re, sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
SKIP = {'debug.ts', 'voice-clips.ts'}
STR = r"""'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.)*`"""
keys: dict[str, str] = {}
IGNORE = {'carrier', 'lives'}


def unq(lit: str) -> str:
    body = lit[1:-1]
    return re.sub(r"\\(.)", lambda m: {'n': '\n'}.get(m[1], m[1]), body)


def add(s: str, where: str):
    s = re.sub(r'\s+', ' ', s).strip()
    if not s or not re.search('[A-Za-z]', s):
        return
    if where == 'index.html' and len(s) <= 3 and not re.search('[a-z]', s):  # button letters such as A, RT, LB
        return
    if s in IGNORE:
        return
    keys.setdefault(s, where)


def first_arg(text: str, i: int) -> str:
    """the source of the first argument of a call whose '(' is at i"""
    depth, j, n = 0, i, len(text)
    while j < n:
        c = text[j]
        if c in '\'"`':
            m = re.compile(STR).match(text, j) or re.compile(r'`(?:[^`\\]|\\.)*`', re.S).match(text, j)
            j = m.end() if m else j + 1
            continue
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
            if depth == 0:
                return text[i + 1:j]
        elif c == ',' and depth == 1:
            return text[i + 1:j]
        j += 1
    return ''


for f in sorted(SRC.glob('*.ts')):
    if f.name in SKIP:
        continue
    text = f.read_text()
    for m in re.finditer(r'(?<![\w.$])t\(', text):
        arg = first_arg(text, m.end() - 1)
        for lit in re.findall(STR, arg):
            add(unq(lit), f.name)
    for pat in (r"row\((%s)" % STR, r"parts\.push\(\[(%s)" % STR, r"return (%s);" % STR if f.name == 'game.ts' else None,
                r"this\.label = (%s)" % STR, r"\b(?:name|desc|tagline): (%s)" % STR if f.name in ('achievements.ts', 'sim.ts', 'comms.ts') else None):
        if pat:
            for lit in re.findall(pat, text):
                if '${' not in lit:
                    add(unq(lit), f.name)
    if f.name == 'main.ts':  # DIFF_TAGS values
        block = re.search(r'DIFF_TAGS[^{]*\{(.*?)\};', text, re.S)
        for lit in re.findall(STR, block[1] if block else ''):
            if ' ' in lit:
                add(unq(lit), f.name)

# labels built at run time: matched as patterns by t()
for k in ('Leviathan', 'Combat', 'ACE', 'NEAR', 'NORMAL', 'FAR', '{island} Foundry', '{unit} Mk II', '{unit} Mk III', 'Leviathan {n}'):
    add(k, 'entities.ts')

# voice subtitles: lines that differ only by island name or a number become one pattern key
ISLANDS = sorted(re.findall(r"name: '([^']+)'", (SRC / 'world.ts').read_text()), key=len, reverse=True)
def general(s: str) -> str:
    for name in ISLANDS:
        s = s.replace(name, '{island}')
    return re.sub(r'\b\d+\b', '{n}', s)
lines = [l['text'] for l in json.loads((ROOT / 'voice/lines.json').read_text())]
groups: dict[str, list[str]] = {}
for s in lines:
    groups.setdefault(general(s), []).append(s)
for g, members in groups.items():
    if len(set(members)) > 1:
        add(g, 'voice')
    else:
        add(members[0], 'voice')


class Page(HTMLParser):
    VOID = {'meta', 'link', 'img', 'br', 'input', 'hr', 'source'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, bool, bool]] = []  # tag, skip, whole
        self.whole: list[str] | None = None
        self.whole_depth = 0

    def skipping(self):
        return any(s for _, s, _ in self.stack)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        raw = self.get_starttag_text()
        if self.whole is not None:
            self.whole.append(raw)
        for name in ('title', 'alt', 'placeholder', 'aria-label'):
            if a.get(name) and not self.skipping():
                add(a[name], 'index.html')
        if tag in self.VOID:
            return
        skip = tag in ('script', 'style', 'head') or 'data-no-i18n' in a
        whole = 'data-i18n' in a and self.whole is None
        self.stack.append((tag, skip, whole))
        if whole:
            self.whole, self.whole_depth = [], len(self.stack)

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        while self.stack:
            t, _, whole = self.stack.pop()
            if whole and self.whole is not None:
                add(''.join(self.whole), 'index.html')
                self.whole = None
            elif self.whole is not None:
                self.whole.append(f'</{t}>')
            if t == tag:
                break

    def handle_data(self, data):
        if self.whole is not None:
            self.whole.append(data.replace('&', '&amp;'))
        elif not self.skipping():
            add(data, 'index.html')


Page().feed((ROOT / 'index.html').read_text())

out = SRC / 'locales'
out.mkdir(exist_ok=True)
(out / 'strings.json').write_text(json.dumps(sorted(keys), ensure_ascii=False, indent=1) + '\n')

if len(sys.argv) > 2 and sys.argv[1] == '--missing':
    lang = sys.argv[2]
    p = out / f'{lang}.json'
    have = json.loads(p.read_text()) if p.exists() else {}
    print(json.dumps([k for k in sorted(keys) if k not in have], ensure_ascii=False, indent=1))
    sys.exit()

print(f'{len(keys)} strings')
bad = 0
for p in sorted(out.glob('*.json')):
    if p.name == 'strings.json':
        continue
    table = json.loads(p.read_text())
    missing = [k for k in keys if k not in table]
    unused = [k for k in table if k not in keys]
    ph = [k for k, v in table.items() if sorted(re.findall(r'\{\w+\}', k)) != sorted(re.findall(r'\{\w+\}', v))]
    bad += len(ph)
    print(f'{p.stem:6} {len(table) - len(unused):4} done, {len(missing):4} missing, {len(unused):3} unused, {len(ph)} placeholder mismatches')
    for k in ph[:5]:
        print('   placeholder:', k)
sys.exit(1 if bad else 0)
