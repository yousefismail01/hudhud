#!/usr/bin/env python3
"""
Builds src/data/quran-text.json: the Quran's Uthmani text, one string per ayah (global ids 1..6236), for
copying, sharing and search in the mushaf (src/lib/quran-text.ts). The page itself is drawn from the QCF
fonts (build-qcf.py), never from this text.

    python3 scripts/build-quran-text.py            fetch, check, write
    python3 scripts/build-quran-text.py --check    the same, writing nothing; fails if the bundled file differs

Source: Tanzil Quran Text (Uthmani, version 1.1), https://tanzil.net, CC BY 3.0. The text is kept verbatim
and the copyright notice travels in the file (`notice`), as its terms require; Credits links tanzil.net.
Checked: 6,236 ayahs in order, every surah's count as quran-meta.json, nothing empty.
"""
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'src/data/quran-text.json')
URL = 'https://tanzil.net/pub/download/index.php?marks=true&sajdah=true&rub=false&tatweel=true&quranType=uthmani&outType=txt-2&agree=true'


def main():
    check = '--check' in sys.argv
    path = os.path.join(tempfile.gettempdir(), 'hudhud-tanzil-uthmani.txt')
    # curl, not urllib: python.org's macOS build has no CA certificates until its installer script is run.
    if subprocess.run(['curl', '-sfL', '--max-time', '60', '-o', path, URL]).returncode != 0:
        sys.exit('download failed')
    lines = open(path, encoding='utf-8').read().splitlines()
    notice = '\n'.join(l[1:].strip() for l in lines if l.startswith('#')).strip()
    rows = [l.split('|', 2) for l in lines if l and not l.startswith('#')]
    meta = json.load(open(os.path.join(ROOT, 'src/data/quran-meta.json')))
    counts = {s['n']: s['ayahs'] for s in meta['surahs']}
    ayahs = []
    expect_surah, expect_ayah = 1, 1
    for surah, ayah, text in rows:
        surah, ayah = int(surah), int(ayah)
        if (surah, ayah) != (expect_surah, expect_ayah):
            sys.exit(f'{surah}:{ayah} where {expect_surah}:{expect_ayah} was expected')
        if not text.strip():
            sys.exit(f'{surah}:{ayah} is empty')
        ayahs.append(text.strip())
        if ayah == counts[surah]:
            expect_surah, expect_ayah = surah + 1, 1
        else:
            expect_ayah += 1
    if len(ayahs) != meta['totalAyahs'] or expect_surah != 115:
        sys.exit(f'{len(ayahs)} ayahs')
    if 'Tanzil' not in notice:
        sys.exit('the copyright notice is missing')
    out = json.dumps({'notice': notice, 'ayahs': ayahs}, ensure_ascii=False, separators=(',', ':'))
    if check:
        if open(OUT, encoding='utf-8').read() != out:
            sys.exit('quran-text.json is stale')
        print('quran-text.json is current')
    else:
        with open(OUT, 'w', encoding='utf-8') as f:
            f.write(out)
        print(f'wrote {OUT} ({len(out.encode()) // 1024} KB)')


main()
