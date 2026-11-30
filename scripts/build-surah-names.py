#!/usr/bin/env python3
"""
Builds the surah-name artwork font (assets/surah-banners/surah-names.ttf) and its table
(src/data/surah-name-glyphs.json) from QUL's colour surah-name font, scripts/mushaf-sources/qul-surah-names.woff2
("QCF_FullSurah_HD_COLOR", qul.tarteel.ai): "سورة <name>" in calligraphy, one glyph per surah, all 114.

    python3 scripts/build-surah-names.py            build, check, write
    python3 scripts/build-surah-names.py --check    the same, writing nothing; fails if either output differs

What the build does, and why:
  - Keeps the 114 names only: glyph ids 4..117 in surah order (glyph id = surah + 3, checked by eye on 1 and 22
    and by the count here); the 48 decorative glyphs after them are dropped.
  - Drops the SVG colour layer (its ink is fixed black, unreadable on a dark page) and keeps the outlines, so a
    name is drawn in the text's colour like any text.
  - Sets the ascent and descent to the names' ink, so the line box is exactly the artwork's height: at font size
    `s / lineEms` the artwork is `s` tall (ui/surah-name-art.tsx).

Output table: {"codes": [114 characters], "advance": [114 widths in ems], "lineEms": the line box in ems}.
"""
import json
import os
import sys
import tempfile

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/mushaf-sources/qul-surah-names.woff2')
FONT = os.path.join(ROOT, 'assets/surah-banners/surah-names.ttf')
TABLE = os.path.join(ROOT, 'src/data/surah-name-glyphs.json')

# The source's own timestamp, not the build's: the same input always gives the same font (for --check).
f = TTFont(SRC, recalcTimestamp=False)
order = f.getGlyphOrder()
by_glyph = {g: code for code, g in f.getBestCmap().items()}
names = order[4:118]
if len(names) != 114 or any(g not in by_glyph for g in names):
    sys.exit('glyphs 4..117 are not 114 mapped names')
codes = [chr(by_glyph[g]) for g in names]
if len(set(codes)) != 114:
    sys.exit('two surahs share a code')
for t in ('SVG ', 'CPAL', 'COLR'):
    if t in f:
        del f[t]
opts = subset.Options()
opts.hinting = False
opts.glyph_names = False
s = subset.Subsetter(opts)
s.populate(glyphs=names)
s.subset(f)
upm = f['head'].unitsPerEm
glyf = f['glyf']
top = max(glyf[g].yMax for g in names)
foot = min(glyf[g].yMin for g in names)
f['hhea'].ascent, f['hhea'].descent, f['hhea'].lineGap = top, foot, 0
os2 = f['OS/2']
os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = top, foot, 0
os2.usWinAscent, os2.usWinDescent = top, -foot
f.flavor = None
tmp = os.path.join(tempfile.gettempdir(), 'surah-names.ttf')
f.save(tmp)
hmtx = f['hmtx']
table = json.dumps({'codes': codes, 'advance': [round(hmtx[g][0] / upm, 4) for g in names], 'lineEms': round((top - foot) / upm, 4)}, ensure_ascii=False, separators=(',', ':'))
font = open(tmp, 'rb').read()
if '--check' in sys.argv:
    if open(FONT, 'rb').read() != font or open(TABLE, encoding='utf-8').read() != table:
        sys.exit('surah-names.ttf or surah-name-glyphs.json is stale')
    print('surah names are current')
else:
    open(FONT, 'wb').write(font)
    open(TABLE, 'w', encoding='utf-8').write(table)
    print(f'wrote {FONT} ({len(font) // 1024} KB) and {TABLE}')
