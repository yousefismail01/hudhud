#!/usr/bin/env python3
"""Write the app's smaller copies of the owner's art from the originals.

The owner's files are kept as delivered in `assets-src/` (never required by the
app, so Metro never bundles them); this writes each one into `assets/` at most
three times the largest size, in points, at which the app draws it, so a 3x
phone shows it pixel for pixel and nothing larger is decoded. Run it after
replacing an original or changing where a picture is drawn larger:

    python3 scripts/build-image-sizes.py          # rewrite assets/ from assets-src/
    python3 scripts/build-image-sizes.py --check  # list what would change, write nothing

Only the groups below are resized. Everything else in `assets/` is already within
three times its largest drawn size and stays as delivered (measured 2026-11-18):

- Hudhud's frames (768 px): drawn up to about 270 pt (Lock in, the rest-day
  page at 60% of a 440-pt phone), so 810 px would be the cap.
- The heroes in assets/art (768, 1024 px): up to 330 pt on Today (75% of 440).
- Emblems (360 px) and medals (384 px): the share card draws them at 202 pt and
  captures at 1080 px for 360 pt, so about 605 px.
- Onboarding tiles (512 px): up to 220 pt on the reminders ask.

Uses macOS `sips` (high-quality resampling, alpha kept). Output is PNG: every
file has transparency, and expo-image downsamples on decode anyway, so memory
is set by the drawn size; these sizes bound the worst case and the bundle.
"""

import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets-src'
OUT = ROOT / 'assets'

# (glob under assets-src/, longest side in pixels, where it is drawn largest)
GROUPS = [
    ('path/*.png', 384, 'PathNode: a juz path node at 27% of min(width, 480), 119 pt'),
    ('social/avatar_*.png', 320, 'Avatar: 104 pt on the account page'),
    ('catalogue/juz_*.png', 288, 'JuzBadge: 96 pt'),
    ('catalogue/section_*.png', 192, 'SectionIcon: 48 pt (its default; drawn at 32-36)'),
    ('catalogue/league_*.png', 256, 'Shield: 48 pt (its default; an emblem badge is 36% of 120)'),
    ('catalogue/empty_*.png', 672, 'Scene: 220 pt (its default; drawn at up to 200)'),
    ('you/icon_*.png', 192, 'You: a stat tile or the goal row, 30-34 pt'),
    ('you/scene_*.png', 540, 'You: the journey card and the khatm banner, up to 180 pt wide'),
]


def size_of(path: pathlib.Path) -> tuple[int, int]:
    out = subprocess.run(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', str(path)], check=True, capture_output=True, text=True).stdout
    values = [int(line.split(':')[1]) for line in out.splitlines() if 'pixel' in line]
    return values[0], values[1]


def main() -> int:
    check = '--check' in sys.argv
    changed = 0
    for pattern, cap, why in GROUPS:
        files = sorted(SRC.glob(pattern))
        if not files:
            print(f'no originals for {pattern}', file=sys.stderr)
            return 1
        for original in files:
            target = OUT / original.relative_to(SRC)
            w, h = size_of(original)
            if max(w, h) <= cap:
                if not check:
                    shutil.copyfile(original, target)
                continue
            if target.exists() and max(size_of(target)) == cap and target.stat().st_mtime >= original.stat().st_mtime:
                continue
            changed += 1
            print(f'{original.relative_to(SRC)}: {w}x{h} -> {cap} ({why})')
            if not check:
                target.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run(['sips', '-s', 'format', 'png', '-Z', str(cap), str(original), '--out', str(target)], check=True, capture_output=True)
    print(f'{changed} file(s) {"to write" if check else "written"}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
