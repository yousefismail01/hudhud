#!/usr/bin/env python3
"""
Builds src/data/translation-20.json: Saheeh International, bundled so the translation view and the ayah
sheet work offline from the first launch (owner's decision, 2026-11-30). Other translations are
downloaded on request (src/lib/translation-files.ts). The text is stored as the API gives it; the app
cleans it with the same `cleanTranslation` it uses for downloads.

    python3 scripts/build-translation.py            fetch, check, write
    python3 scripts/build-translation.py --check    the same, writing nothing; fails if the bundled file differs

Source: Quran.com API v4, /quran/translations/20 (Saheeh International, © its publisher; credited by name).
Checked: 6,236 strings, none empty.
"""
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'src/data/translation-20.json')
URL = 'https://api.quran.com/api/v4/quran/translations/20'

path = os.path.join(tempfile.gettempdir(), 'hudhud-translation-20.json')
# curl, not urllib: python.org's macOS build has no CA certificates until its installer script is run.
if subprocess.run(['curl', '-sfL', '--max-time', '60', '-o', path, URL]).returncode != 0:
    sys.exit('download failed')
texts = [t['text'] for t in json.load(open(path))['translations']]
if len(texts) != 6236 or not all(isinstance(t, str) and t.strip() for t in texts):
    sys.exit(f'{len(texts)} texts')
out = json.dumps({'id': 20, 'name': 'Saheeh International', 'texts': texts}, ensure_ascii=False, separators=(',', ':'))
if '--check' in sys.argv:
    if open(OUT, encoding='utf-8').read() != out:
        sys.exit('translation-20.json is stale')
    print('translation-20.json is current')
else:
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'wrote {OUT} ({len(out.encode()) // 1024} KB)')
