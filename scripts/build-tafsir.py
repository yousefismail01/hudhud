#!/usr/bin/env python3
"""
Builds site/tafsir/ibn-kathir-en.db: Tafsir Ibn Kathir (English, abridged; Darussalam), served from hudhudhifz.com
and downloaded by the app the first time a reciter opens Tafsir (src/lib/tafsir.ts). Owner's decision, 2026-11-30.

    python3 scripts/build-tafsir.py            read, check, write; prints the size and sha256 for TAFSIRS

Source: QUL (qul.tarteel.ai), scripts/tafsir-sources/en-tafisr-ibn-kathir.db: tafsir(ayah_key, group_ayah_key,
from_ayah, to_ayah, ayah_keys, text HTML), a row per ayah, the commentary on a passage's first row.

Output, read-only SQLite (the app never parses HTML):
  passages(id INTEGER PRIMARY KEY, start INTEGER, end INTEGER, blocks TEXT)  -- global ayah ids; blocks JSON
  ayahs(ayah INTEGER PRIMARY KEY, passage INTEGER)
  meta(key TEXT PRIMARY KEY, value TEXT)                                      -- name, version
blocks: [["h", text], ["t", text], ["ar", text], ["p", [[text, style], ...]]]: a heading, the ayah's translation
line, an Arabic quotation (right to left), a paragraph with runs (style 0 plain, 1 bold, 2 aside: the source's
grey). The source's language tags are unreliable: a paragraph is Arabic when most of its letters are.
"""
import hashlib
import json
import os
import re
import sqlite3
import sys
from html.parser import HTMLParser

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/tafsir-sources/en-tafisr-ibn-kathir.db')
OUT = os.path.join(ROOT, 'assets/tafsir/ibn-kathir-en.db')
META = json.load(open(os.path.join(ROOT, 'src/data/quran-meta.json'), encoding='utf-8'))
VERSION = '1'

starts, total = {}, 0
for i, s in enumerate(META['surahs']):
    starts[i + 1] = total
    total += s['ayahs']
gid = lambda key: starts[int(key.split(':')[0])] + int(key.split(':')[1])
ARABIC = re.compile(r'[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]')
LATIN = re.compile(r'[A-Za-z]')


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks, self.runs, self.kind, self.bold, self.aside = [], [], None, 0, 0

    def flush(self):
        runs = []
        for text, style in self.runs:
            text = re.sub(r'\s+', ' ', text)
            if runs and runs[-1][1] == style:
                runs[-1][0] += text
            elif text:
                runs.append([text, style])
        if runs:
            runs[0][0] = runs[0][0].lstrip()
            runs[-1][0] = runs[-1][0].rstrip()
        runs = [r for r in runs if r[0]]
        if runs:
            plain = ''.join(r[0] for r in runs)
            if self.kind == 'h':
                self.blocks.append(['h', plain])
            elif self.kind == 't':
                self.blocks.append(['t', plain])
            elif len(ARABIC.findall(plain)) > 2 * len(LATIN.findall(plain)):
                self.blocks.append(['ar', plain])
            else:
                self.blocks.append(['p', runs])
        self.runs = []

    def handle_starttag(self, tag, attrs):
        cls = dict(attrs).get('class') or ''
        if tag in ('h1', 'h2', 'h3', 'p'):
            self.flush()
            self.kind = 'h' if tag[0] == 'h' else ('t' if 'translation' in cls else 'p')
        elif tag in ('strong', 'b'):
            self.bold += 1
        elif tag == 'span' and 'gray' in cls:
            self.aside += 1
        elif tag == 'br':
            self.runs.append([' ', 0])

    def handle_endtag(self, tag):
        if tag in ('h1', 'h2', 'h3', 'p'):
            self.flush()
            self.kind = None
        elif tag in ('strong', 'b'):
            self.bold = max(0, self.bold - 1)
        elif tag == 'span' and self.aside:
            self.aside -= 1

    def handle_data(self, data):
        self.runs.append([data, 2 if self.aside else (1 if self.bold else 0)])


src = sqlite3.connect(SRC)
rows = src.execute('select ayah_key, group_ayah_key, from_ayah, to_ayah, text from tafsir').fetchall()
if len(rows) != 6236:
    sys.exit(f'{len(rows)} rows')
passages, ayahs = [], {}
for key, group, frm, to, text in rows:
    ayahs[gid(key)] = gid(group)
    if text and text.strip():
        if key != group:
            sys.exit(f'{key}: text on a row that is not its group')
        p = Blocks()
        p.feed(text)
        p.flush()
        if not p.blocks:
            sys.exit(f'{key}: no blocks')
        passages.append((gid(frm), gid(to), json.dumps(p.blocks, ensure_ascii=False, separators=(',', ':'))))
starts_with_text = {p[0] for p in passages}
if set(ayahs.values()) - starts_with_text:
    sys.exit(f'{len(set(ayahs.values()) - starts_with_text)} ayahs point to a passage with no text')

if os.path.exists(OUT):
    os.remove(OUT)
db = sqlite3.connect(OUT)
db.executescript('''
create table passages(id integer primary key, start integer not null, "end" integer not null, blocks text not null);
create table ayahs(ayah integer primary key, passage integer not null) without rowid;
create table meta(key text primary key, value text not null);
''')
db.executemany('insert into passages(id, start, "end", blocks) values (?, ?, ?, ?)', [(p[0], p[0], p[1], p[2]) for p in passages])
db.executemany('insert into ayahs values (?, ?)', sorted(ayahs.items()))
db.executemany('insert into meta values (?, ?)', [('name', 'Tafsir Ibn Kathir (abridged)'), ('version', VERSION)])
db.commit()
db.execute('vacuum')
db.close()
data = open(OUT, 'rb').read()
print(f'wrote {OUT}: {len(passages)} passages, {len(data)} bytes, sha256 {hashlib.sha256(data).hexdigest()}')
