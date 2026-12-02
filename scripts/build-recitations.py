#!/usr/bin/env python3
"""
Builds assets/recitations/surah-recitations.db: the reciters' surah-by-surah (gapless) recitations from QUL
(qul.tarteel.ai), bundled with the app and read a surah at a time by src/lib/recitations.ts. Owner's decision,
2026-12-01: recitation from QUL, gapless only (one file per surah), with each ayah's place in the file.

    python3 scripts/build-recitations.py        read, check, write; prints each reciter and the file's size

Sources: QUL's "Download sqlite" of each surah-by-surah recitation, in scripts/recitation-sources/:
  surah_list(surah_number, audio_url, duration)                         -- duration in seconds
  segments(surah_number, ayah_number, duration_sec, timestamp_from, timestamp_to, segments)   -- ms in the file
Ayah-by-ayah sources (`AYAH_SOURCES`): verses(surah_number, ayah_number, audio_url, duration, segments).
Two sources list every surah twice under two URLs: the one the server answers is kept (checked 2026-12-01).
husary's lists its murattal under .../khalil_al_husary/murattal/ (not served) and his teaching recording (which the
timings do not fit): the murattal is served at .../husary/murattal/, the length its timings say (`MOVED`).
Word segments are not kept (nothing reads them yet).

Output, read-only SQLite:
  surahs(reciter TEXT, surah INTEGER, url TEXT, duration_ms INTEGER, ayahs TEXT, files TEXT, PRIMARY KEY (reciter, surah))
      ayahs: JSON [[from_ms, to_ms], ...], one pair per ayah of the surah, in order (gapless; files NULL)
      files: JSON [url, ...], one file per ayah (ayah-by-ayah; url '' and ayahs '')
  meta(key TEXT PRIMARY KEY, value TEXT)                                -- version
The reciter ids are src/lib/audio-reciters.ts RECITERS' ids.
"""
import json
import os
import sqlite3
import subprocess
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'scripts/recitation-sources')
OUT = os.path.join(ROOT, 'assets/recitations/surah-recitations.db')
META = json.load(open(os.path.join(ROOT, 'src/data/quran-meta.json'), encoding='utf-8'))
VERSION = '1'
AYAHS = [s['ayahs'] for s in META['surahs']]

# id (the app's) -> QUL file, and, for a source listing two URLs a surah, the part of the URL that works.
SOURCES = {
    'afasy': ('surah-recitation-mishari-al-afasy.db', None),
    'husary': ('surah-recitation-mahmoud-husary-murattal.db', '/khalil_al_husary/'),
    'minshawi': ('surah-recitation-muhammad-siddiq-al-minshawy-murattal.db', None),
    'abdul-basit': ('surah-recitation-abdul-basit-abd-us-samad-murattal.db', '/abdulBasit/'),
    'muaiqly': ('surah-recitation-maher-al-muaiqly.db', None),
    'dosari': ('surah-recitation-yasser-al-dosari.db', None),
    'ali-jaber': ('surah-recitation-abdullah-ali-jabir.db', None),
    'qatami': ('surah-recitation-nasser-al-qatami.db', None),
    'baleela': ('surah-recitation-bandar-baleela.db', None),
    'hady-toure': ('surah-recitation-hady-toure.db', None),
    'salimi': ('surah-recitation-mansour-al-salimi-1444h.db', None),
}


MEASURED_FILE = os.path.join(ROOT, 'scripts/recitation-sources/measured.txt')


def load_measured():
    """Each file's real length in ms, measured with ffprobe (scripts/recitation-sources/measured.txt, one "url seconds"
    a line; made 2026-12-01 with: ffprobe -v error -show_entries format=duration -of csv=p=0 <url>). QUL's listed
    lengths are rounded and sometimes wrong (abdul-basit's Al-Baqarah: listed 8655 s, really 9685 s)."""
    out = {}
    for line in open(MEASURED_FILE, encoding='utf-8'):
        url, seconds = line.rstrip('\n').rsplit(' ', 1)
        out[url] = int(float(seconds) * 1000)
    return out


MEASURED = load_measured()


# Ayah-by-ayah recitations (a file per ayah, no timings needed: the file is the ayah), owner's yes 2026-12-01.
#   verses(surah_number, ayah_number, audio_url, duration, segments)
AYAH_SOURCES = {
    'husary-mujawwad': 'ayah-recitation-mahmoud-khalil-al-husary-mujawwad-hafs-956.db',
    # Minshawi's mujawwad, ayah by ayah (owner's yes, 2026-12-02). QUL's surah-by-surah one
    # ('surah-recitation-muhammad-siddiq-al-minshawi') cannot be used: its files' addresses 404, and the surah files
    # served elsewhere are another recording than the one timed (Al-Ikhlas timed 28 s, the files 103 s; Al-Fatiha's
    # timings run past its file). Its timings are of this ayah-by-ayah recording laid end to end (1:1 is 13.32 s in
    # both), which Quran.com serves a file an ayah at verses.quran.com. The table here was made from Quran.com's public
    # list of those files (api.quran.com recitation 8, `by_chapter`), every ayah's name checked against its place:
    # 6236 files, 291 of them asked for and all answered (2026-12-02). Same shape as QUL's ayah tables.
    'minshawi-mujawwad': 'ayah-recitation-muhammad-siddiq-al-minshawi-mujawwad.db',
}

# A source's URL the server does not answer, and where the same file is (checked with curl and ffprobe, 2026-12-01).
MOVED = {'/quran/surah/khalil_al_husary/murattal/': '/quran/surah/husary/murattal/'}


def read(reciter, file, keep):
    db = sqlite3.connect(os.path.join(SRC, file))
    urls = {}
    for n, url, duration in db.execute('SELECT surah_number, audio_url, duration FROM surah_list'):
        if keep and keep not in url:
            continue
        for old, new in MOVED.items():
            url = url.replace(old, new)
        if n in urls:
            sys.exit(f'{reciter}: surah {n} listed twice')
        if url not in MEASURED:
            sys.exit(f'{reciter}: surah {n} not measured ({url}): add it to {MEASURED_FILE}')
        urls[n] = (url, MEASURED[url])
    times = {}
    words = {}
    for n, a, start, end, seg in db.execute('SELECT surah_number, ayah_number, timestamp_from, timestamp_to, segments FROM segments'):
        times[(n, a)] = (start, end)  # duplicated sources repeat identical rows (checked)
        try:
            words[(n, a)] = max(1, len(json.loads(seg or '[]')))
        except ValueError:
            words[(n, a)] = 1
    rows, fixed, left = [], 0, []
    for n in range(1, 115):
        if n not in urls:
            sys.exit(f'{reciter}: no file for surah {n}')
        url, duration = urls[n]
        pairs = []
        for a in range(1, AYAHS[n - 1] + 1):
            if (n, a) not in times:
                sys.exit(f'{reciter}: no timing for {n}:{a}')
            start, end = times[(n, a)]
            if start is None or end is None:
                sys.exit(f'{reciter}: {n}:{a} has no time')
            pairs.append([start, end])
        # Timings from another recording than the file (an ayah begins after the file ends): unusable; the reciter is
        # then not offered (main).
        if max(p[0] for p in pairs) >= duration:
            left.append(n)
            continue
        # An ayah of no length inside the surah (husary's 2:7 runs 99743 to 99743, 2:8 beginning 24 s later) fills the gap
        # between its neighbours, where it is recited.
        for i in range(1, len(pairs) - 1):
            if pairs[i][1] <= pairs[i][0] and pairs[i - 1][1] < pairs[i + 1][0]:
                print(f'  note: {reciter} {n}:{i + 1} at {pairs[i]} put between {pairs[i - 1][1]} and {pairs[i + 1][0]}')
                pairs[i] = [pairs[i - 1][1], pairs[i + 1][0]]
                fixed += 1
        # A last ayah cut short of its start by a wrong listed length ends with the file; no ayah ends past it.
        if pairs[-1][1] <= pairs[-1][0]:
            pairs[-1][1] = duration
            fixed += 1
        for p in pairs:
            if p[1] > duration:
                p[1] = duration
        for i, (start, end) in enumerate(pairs):
            if end <= start:
                sys.exit(f'{reciter}: {n}:{i + 1} runs {start} to {end}')
        # An ayah timed out of order (abdul-basit's 55:70 sits a minute late, after 55:71) is put in the gap between
        # its neighbours, where it is recited.
        for i in range(len(pairs)):
            before = pairs[i - 1][1] if i else 0
            after = pairs[i + 1][0] if i + 1 < len(pairs) else None
            if after is not None and pairs[i][0] > after and after > before:
                print(f'  note: {reciter} {n}:{i + 1} at {pairs[i]} put between {before} and {after}')
                pairs[i] = [before, after]
                fixed += 1
        # An ayah that runs to or past the next one's end (husary-mujawwad's 24:32 ends at 160277300 ms, digits doubled;
        # 94:6 ends with 94:7)
        # ends where the next begins.
        for i in range(len(pairs) - 1):
            if pairs[i][1] >= pairs[i + 1][1] and pairs[i][0] < pairs[i + 1][0]:
                print(f'  note: {reciter} {n}:{i + 1} at {pairs[i]} ended at {pairs[i + 1][0]}')
                pairs[i][1] = pairs[i + 1][0]
                fixed += 1
        # An ayah never begins before the one before it ends (a few sources overlap by milliseconds).
        for i in range(1, len(pairs)):
            if pairs[i][0] < pairs[i - 1][1]:
                pairs[i][0] = pairs[i - 1][1]
                fixed += 1
                if pairs[i][1] <= pairs[i][0]:
                    sys.exit(f'{reciter}: {n}:{i + 1} overlaps the ayah before it: {pairs[i - 1]} {pairs[i]}')
        rows.append((reciter, n, url, duration, json.dumps(pairs, separators=(',', ':'))))
    return rows, fixed, left


def read_ayahs(reciter, file):
    db = sqlite3.connect(os.path.join(SRC, file))
    # Its ayah_number is the global ayah id (2:1 is 8): the place is read from the file's name (002001.mp3) and the two
    # must agree.
    start = [0]
    for count in AYAHS:
        start.append(start[-1] + count)
    urls = {}
    for n, gid, u in db.execute('SELECT surah_number, ayah_number, audio_url FROM verses'):
        name = os.path.basename(u or '')[:6]
        if len(name) != 6 or not name.isdigit():
            sys.exit(f'{reciter}: no place in {u}')
        sn, an = int(name[:3]), int(name[3:])
        if sn != n or start[sn - 1] + an != gid:
            sys.exit(f'{reciter}: {u} is not ayah {gid} of surah {n}')
        urls[(sn, an)] = u
    rows = []
    for n in range(1, 115):
        files = []
        for a in range(1, AYAHS[n - 1] + 1):
            url = urls.get((n, a))
            if not url or not url.startswith('https://'):
                sys.exit(f'{reciter}: no file for {n}:{a}')
            files.append(url)
        rows.append((reciter, n, '', 0, '', json.dumps(files, separators=(',', ':'))))
    return rows


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if os.path.exists(OUT):
        os.remove(OUT)
    out = sqlite3.connect(OUT)
    out.execute('CREATE TABLE surahs (reciter TEXT, surah INTEGER, url TEXT, duration_ms INTEGER, ayahs TEXT, files TEXT, PRIMARY KEY (reciter, surah)) WITHOUT ROWID')
    out.execute('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)')
    out.execute("INSERT INTO meta VALUES ('version', ?)", (VERSION,))
    for reciter, (file, keep) in SOURCES.items():
        rows, fixed, left = read(reciter, file, keep)
        # Every surah timed, or the reciter is not offered (owner, 2026-12-01: no timings, no reciter). Left out on
        # that rule: husary-mujawwad (62), juhani (4), jibreel (8-10), nufais (37): their timings for those surahs
        # are of another recording than the file (an ayah begins after the file ends).
        if left:
            sys.exit(f'{reciter}: no usable timings for surahs {left}: take it out of SOURCES')
        out.executemany('INSERT INTO surahs VALUES (?, ?, ?, ?, ?, NULL)', rows)
        print(f'{reciter:16} {len(rows)} surahs{f", left out {left}" if left else ""}{f", {fixed} timings repaired" if fixed else ""}')
    for reciter, file in AYAH_SOURCES.items():
        rows = read_ayahs(reciter, file)
        out.executemany('INSERT INTO surahs VALUES (?, ?, ?, ?, ?, ?)', rows)
        print(f'{reciter:16} {len(rows)} surahs, a file per ayah')
    out.commit()
    out.execute('VACUUM')
    out.close()
    print(f'{OUT}: {os.path.getsize(OUT)} bytes')


main()
