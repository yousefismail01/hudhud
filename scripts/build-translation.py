#!/usr/bin/env python3
"""
Builds src/data/translation-20.json: Saheeh International with its footnotes, bundled so the translation view
and the ayah sheet work offline from the first launch, and the default (owner's decisions, 2026-11-30). Other
translations are downloaded on request (src/lib/translation-files.ts), without footnotes.

    python3 scripts/build-translation.py            read, check, write
    python3 scripts/build-translation.py --check    the same, writing nothing; fails if the bundled file differs

Source: QUL (qul.tarteel.ai), "translation with footnote tags", Saheeh International (© its publisher; credited
by name), kept at scripts/translation-sources/en-sahih-international-with-footnote-tags.json:
{"s:a": {"t": text with <sup foot_note="ID">n</sup> markers, "f": {"ID": note}}}.

Output: {"id": 20, "name", "texts": [6236 texts, markers kept as <sup foot_note=ID>n</sup>], "notes": {"ID": note}}.
The app cleans a text with `cleanTranslation` (markers out) and reads the markers with `notedText` (lib/translations).
Notes are plain text: their paragraph tags become line breaks.

Checked: 6,236 texts, none empty, in mushaf order; every marker has its note, every note a marker (an empty
note in the source is dropped with its marker).
"""
import json
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/translation-sources/en-sahih-international-with-footnote-tags.json')
OUT = os.path.join(ROOT, 'src/data/translation-20.json')
META = os.path.join(ROOT, 'src/data/quran-meta.json')

raw = json.load(open(SRC, encoding='utf-8'))
# Mushaf order from the surahs' ayah counts.
counts = [s['ayahs'] for s in json.load(open(META, encoding='utf-8'))['surahs']] if os.path.exists(META) else None
keys = sorted(raw, key=lambda k: tuple(int(x) for x in k.split(':')))
if len(keys) != 6236:
    sys.exit(f'{len(keys)} ayahs')
if counts and [sum(1 for k in keys if int(k.split(':')[0]) == s + 1) for s in range(114)] != counts:
    sys.exit('ayah counts differ from quran-meta')

MARK = re.compile(r'<sup foot_note="?(\d+)"?>(\d+)</sup>')
texts, notes, used = [], {}, set()
for k in keys:
    t = raw[k]['t']
    if not t.strip():
        sys.exit(f'{k} is empty')
    f = raw[k].get('f') or {}
    kept = {}
    for note_id, note in f.items():
        text = re.sub(r'\s*</p>\s*<p>\s*', '\n', note)
        text = re.sub(r'<[^>]+>', '', text).strip()
        # One note in the source is empty (7:143's third): its marker is dropped, never a number leading nowhere.
        if text:
            kept[note_id] = text
    for note_id, _ in MARK.findall(t):
        if note_id not in f:
            sys.exit(f'{k}: no note {note_id}')
        if note_id in kept:
            used.add(note_id)
    notes.update(kept)
    texts.append(MARK.sub(lambda m: f'<sup foot_note={m.group(1)}>{m.group(2)}</sup>' if m.group(1) in kept else '', t))
if set(notes) != used:
    sys.exit(f'{len(set(notes) - used)} notes without a marker')

out = json.dumps({'id': 20, 'name': 'Saheeh International', 'texts': texts, 'notes': notes}, ensure_ascii=False, separators=(',', ':'))
if '--check' in sys.argv:
    if open(OUT, encoding='utf-8').read() != out:
        sys.exit('translation-20.json is stale')
    print('translation-20.json is current')
else:
    with open(OUT, 'w', encoding='utf-8') as fh:
        fh.write(out)
    print(f'wrote {OUT} ({len(out.encode()) // 1024} KB, {len(notes)} notes)')
