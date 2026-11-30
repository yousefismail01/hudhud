#!/usr/bin/env python3
"""
Builds src/data/ayah-themes.json: the Quran's ayahs grouped by theme, for the mushaf's alternating theme
shading and the theme named in the ayah sheet (src/lib/themes.ts).

    python3 scripts/build-themes.py            check, write
    python3 scripts/build-themes.py --check    the same, writing nothing; fails if the bundled file differs

Source: QUL's "Ayah themes" (qul.tarteel.ai), scripts/mushaf-sources/ayah-themes.db (table `themes`:
theme, surah_number, ayah_from, ayah_to, keywords, total_ayahs). Every row appears twice in the download;
repeats are dropped. Checked: themes within one surah, in order, never overlapping, ayah numbers real.

Output: {"themes": [[firstAyahId, lastAyahId, "theme"], ...]} in mushaf order (global ayah ids). An ayah no
theme covers is left unshaded.
"""
import json
import os
import sqlite3
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/mushaf-sources/ayah-themes.db')
OUT = os.path.join(ROOT, 'src/data/ayah-themes.json')

meta = json.load(open(os.path.join(ROOT, 'src/data/quran-meta.json')))
starts = {s['n']: s['start'] for s in meta['surahs']}
counts = {s['n']: s['ayahs'] for s in meta['surahs']}

rows = sorted(set(sqlite3.connect(SRC).execute('select surah_number, ayah_from, ayah_to, theme from themes').fetchall()))
themes, last, covered = [], 0, 0
for surah, a, b, theme in rows:
    if not (1 <= surah <= 114 and 1 <= a <= b <= counts[surah]) or not theme.strip():
        sys.exit(f'bad row {surah}:{a}-{b}')
    first, end = starts[surah] + a - 1, starts[surah] + b - 1
    if first <= last:
        sys.exit(f'{surah}:{a}-{b} overlaps the theme before')
    themes.append([first, end, ' '.join(theme.split())])
    last = end
    covered += b - a + 1
out = json.dumps({'themes': themes}, ensure_ascii=False, separators=(',', ':'))
print(f'{len(themes)} themes covering {covered} of 6236 ayahs', file=sys.stderr)
if '--check' in sys.argv:
    if open(OUT, encoding='utf-8').read() != out:
        sys.exit('ayah-themes.json is stale')
    print('ayah-themes.json is current')
else:
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'wrote {OUT} ({len(out.encode()) // 1024} KB)')
