#!/usr/bin/env python3
"""
Builds src/data/mushaf-qcf.json: the Madinah mushaf in the King Fahd Complex's QPC V4 page fonts, line by line,
from QUL's two tables (qul.tarteel.ai), and nothing else:
  - scripts/mushaf-sources/qpc-v4-15-lines.db: the layout (`pages`: page, line, line_type ayah / surah_name /
    basmallah, is_centered, first_word_id, last_word_id, surah_number);
  - scripts/mushaf-sources/qpc-v4-words.db: the script (`words`: id, location surah:ayah:word, text = the word's
    glyph codes in its page's font).
The page fonts (src/lib/qcf-fonts.ts: tajweed colour light/dark, or plain) are downloaded by the app, never
bundled; this build downloads the plain ones once (cached in $TMPDIR/hudhud-qcf-v4) only to measure widths.

    python3 scripts/build-qcf.py            build, check, write
    python3 scripts/build-qcf.py --check    the same, writing nothing; fails if the bundled file differs

Needs fontTools and brotli. Fonts and layout are by KFGQPC; used with credit to KFGQPC, QUL and Quran.com
(owner's decision, 2026-11-30; see src/data/MUSHAFS.md).

Output: {"pages": Line[][], "widths": ems[][], "centred": [[page, lineIndex], ...], "widest": ems}
  - pages: 604 pages of their lines. A Line is a positive number (that surah's title), 0 (the bismillah line), or
    [[ayahId, "glyphs glyphs ...", ems], ...]: the words grouped by global ayah id, words separated by a space, an
    ayah's end mark its group's last word, the group's width in ems (where a highlight is drawn behind it);
  - widths: each line's width in ems (0 for titles and bismillahs); a line is drawn as one run of glyphs, justified
    by spreading what is left of the width between its words;
  - centred: the lines QUL centres; widest: the widest justified line (the type is sized by it; the few wider lines,
    printed tighter, are set a little smaller by the app).

Checked: 604 pages, 15 lines from page 3; every word 1..83,668 used once, in order; every ayah 1..6,236 in order;
each page's first ayah as src/data/mushaf-madinah-1421.json; 114 surah titles; every glyph in its page's font.
"""
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor

from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'src/data/mushaf-qcf.json')
LAYOUT = os.path.join(ROOT, 'scripts/mushaf-sources/qpc-v4-15-lines.db')
WORDS = os.path.join(ROOT, 'scripts/mushaf-sources/qpc-v4-words.db')
CACHE = os.path.join(tempfile.gettempdir(), 'hudhud-qcf-v4')
FONT_URL = 'https://static.qurancdn.com/fonts/quran/hafs/v4/woff2/p{}.woff2'
PAGES = 604
# A full line is about 15.5 ems; wider lines are printed tighter (the app sets them smaller), so not the measure.
WIDE = 16.5

meta = json.load(open(os.path.join(ROOT, 'src/data/quran-meta.json')))
table = json.load(open(os.path.join(ROOT, 'src/data/mushaf-madinah-1421.json')))['pageStarts']
starts = {s['n']: s['start'] for s in meta['surahs']}


def font(page):
    path = os.path.join(CACHE, f'p{page}.woff2')
    if not (os.path.exists(path) and os.path.getsize(path)):
        # curl, not urllib: python.org's macOS build has no CA certificates until its installer script is run.
        if subprocess.run(['curl', '-sfL', '--max-time', '60', '-o', path + '.part', FONT_URL.format(page)]).returncode:
            raise RuntimeError(f'page {page}: font download failed')
        os.replace(path + '.part', path)
    return TTFont(path)


def main():
    os.makedirs(CACHE, exist_ok=True)
    with ThreadPoolExecutor(8) as pool:
        fonts = list(pool.map(font, range(1, PAGES + 1)))

    words = {}
    for wid, location, surah, ayah, _, text in sqlite3.connect(WORDS).execute('select id, location, surah, ayah, word, text from words order by id'):
        glyphs = ''.join((text or '').split())
        if not glyphs:
            raise RuntimeError(f'word {wid} ({location}) has no glyphs')
        words[wid] = (starts[surah] + ayah - 1, glyphs)
    if sorted(words) != list(range(1, len(words) + 1)):
        raise RuntimeError('word ids are not 1..n')

    def width(page, codes):
        f = fonts[page - 1]
        cmap, hmtx, upm = f.getBestCmap(), f['hmtx'], f['head'].unitsPerEm
        total = 0
        for c in codes:
            if ord(c) not in cmap:
                raise RuntimeError(f'page {page}: glyph U+{ord(c):04X} not in its font')
            total += hmtx[cmap[ord(c)]][0]
        return total / upm

    rows = sqlite3.connect(LAYOUT).execute('select page_number, line_number, line_type, is_centered, first_word_id, last_word_id, surah_number from pages order by page_number, line_number').fetchall()
    pages = [[] for _ in range(PAGES)]
    widths = [[] for _ in range(PAGES)]
    centred, widest, next_word = [], 0, 1
    for page, n, kind, is_centred, first, last, surah in rows:
        lines, row = pages[page - 1], widths[page - 1]
        if kind == 'surah_name':
            lines.append(int(surah))
            row.append(0)
            continue
        if kind == 'basmallah':
            lines.append(0)
            row.append(0)
            continue
        if kind != 'ayah' or first != next_word:
            raise RuntimeError(f'page {page} line {n}: {kind} from word {first}, expected {next_word}')
        next_word = last + 1
        segs = []
        for wid in range(first, last + 1):
            ayah, glyphs = words[wid]
            if segs and segs[-1][0] == ayah:
                segs[-1][1].append(glyphs)
            else:
                segs.append([ayah, [glyphs]])
        w = width(page, ''.join(g for _, gs in segs for g in gs))
        if is_centred:
            centred.append([page, len(lines)])
        elif w <= WIDE:
            widest = max(widest, w)
        lines.append([[a, ' '.join(gs), round(width(page, ''.join(gs)), 3)] for a, gs in segs])
        row.append(round(w, 3))
    if next_word != len(words) + 1:
        raise RuntimeError(f'words end at {next_word - 1} of {len(words)}')

    expect, titles = 1, 0
    for i, lines in enumerate(pages):
        page = i + 1
        if page > 2 and len(lines) != 15:
            raise RuntimeError(f'page {page}: {len(lines)} lines')
        first = None
        for line in lines:
            if isinstance(line, int):
                titles += line > 0
                continue
            for a, _, _ in line:
                if first is None:
                    first = a
                if a == expect:
                    expect += 1
                elif a != expect - 1:
                    raise RuntimeError(f'page {page}: ayah {a} after {expect - 1}')
        if first != table[i]:
            raise RuntimeError(f'page {page}: begins at {first}, the 1421 table says {table[i]}')
    if expect != 6237 or titles != 114:
        raise RuntimeError(f'ended at ayah {expect - 1}, {titles} titles')

    out = json.dumps({'pages': pages, 'widths': widths, 'centred': centred, 'widest': round(widest, 3)}, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(centred)} centred lines; widest {widest:.2f} ems', file=sys.stderr)
    if '--check' in sys.argv:
        if open(OUT, encoding='utf-8').read() != out:
            sys.exit('mushaf-qcf.json is stale')
        print('mushaf-qcf.json is current')
    else:
        with open(OUT, 'w', encoding='utf-8') as f:
            f.write(out)
        print(f'wrote {OUT} ({len(out.encode()) // 1024} KB)')


main()
