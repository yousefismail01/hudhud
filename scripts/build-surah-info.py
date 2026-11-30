#!/usr/bin/env python3
"""
Builds src/data/surah-info.json: each surah's introduction (its name, period of revelation, theme and topics),
shown when a surah's title is held in the mushaf (app/surah-info.tsx). Owner's request, 2026-11-30.

    python3 scripts/build-surah-info.py            read, check, write
    python3 scripts/build-surah-info.py --check    fails if the bundled file differs

Source: QUL (qul.tarteel.ai) surah info, English (scripts/surah-info-sources/surah-info-en.json:
{"n": {"surah_number", "surah_name", "text": HTML, "short_text"}}), the introductions of Tafhim al-Qur'an
(Sayyid Abul A'la Maududi), credited by name.

The HTML (h2, h3, p, ol/li, strong, em, a, span, s) becomes blocks, so the app parses nothing:
  {"n": {"short": "...", "blocks": [["h", "Name"], ["p", [["text", style], ...]], ["li", runs], ...]}}
style: 0 plain, 1 bold, 2 italic, 3 both. Links (to ayah ranges on Quran.com) are kept as their words;
spans and stray <s> are dropped; entities decoded; spaces tidied.
"""
import html
import json
import os
import re
import sys
from html.parser import HTMLParser

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/surah-info-sources/surah-info-en.json')
OUT = os.path.join(ROOT, 'src/data/surah-info.json')


class Blocks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []
        self.kind = None
        self.runs = []
        self.bold = 0
        self.italic = 0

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
            if self.kind == 'h':
                self.blocks.append(['h', ''.join(r[0] for r in runs)])
            else:
                self.blocks.append([self.kind or 'p', runs])
        self.runs = []

    def handle_starttag(self, tag, attrs):
        if tag in ('h2', 'h3', 'p', 'li'):
            self.flush()
            self.kind = 'h' if tag in ('h2', 'h3') else tag
        elif tag == 'strong':
            self.bold += 1
        elif tag == 'em':
            self.italic += 1

    def handle_endtag(self, tag):
        if tag in ('h2', 'h3', 'p', 'li'):
            self.flush()
            self.kind = None
        elif tag == 'strong':
            self.bold = max(0, self.bold - 1)
        elif tag == 'em':
            self.italic = max(0, self.italic - 1)

    def handle_data(self, data):
        style = (1 if self.bold else 0) + (2 if self.italic else 0)
        self.runs.append([data, style])


raw = json.load(open(SRC, encoding='utf-8'))
if sorted(int(k) for k in raw) != list(range(1, 115)):
    sys.exit('not 114 surahs')
out = {}
for n in range(1, 115):
    item = raw[str(n)]
    if int(item['surah_number']) != n:
        sys.exit(f'{n}: numbered {item["surah_number"]}')
    text = re.sub(r'<s>\s*\.?\s*</s>', '', item['text'])
    parser = Blocks()
    parser.feed(text)
    parser.flush()
    if not parser.blocks or not any(b[0] == 'p' for b in parser.blocks):
        sys.exit(f'{n}: no paragraphs')
    short = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', item['short_text']))).strip()
    out[str(n)] = {'short': short, 'blocks': parser.blocks}

data = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
if '--check' in sys.argv:
    if open(OUT, encoding='utf-8').read() != data:
        sys.exit('surah-info.json is stale')
    print('surah-info.json is current')
else:
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(data)
    print(f'wrote {OUT} ({len(data.encode()) // 1024} KB)')
