"""Hudhud's level 3 frames: register each against its base pose and write it to assets/mascot.

The owner's level 3 pack (1254 x 1254, transparent) was drawn as reference-guided
variants: close to the poses they vary, but not pixel-locked. A frame that is
cross-faded or stepped over its base must not jump, so each one is registered
before it is shrunk to the kit's 768 x 768 (Lanczos, as every other frame was):

- `align`  (blinks, looks): the scale and offset that best lay the variant over
  its base, found by minimising a truncated colour difference (what the variant
  changed on purpose, an eye or a beak, costs the same wherever it lands, so
  only the parts that should stand still steer it). Then *patched*: the frame
  written is the base itself with only the changed region (the eye, the beak)
  let through, feathered, so nothing else can shimmer at a blink.
- `body`   (the ruffle): the same, compared on everything but the crest.
- `head`   (the wing cycle, glide, landing): compared on the crest and face only,
  as the body and wings move; not patched.
- `ground` (crouches): feet centred under the base's feet and on its baseline,
  at the drawn size (see `place`).
- `centre` (the back view): on the baseline, its mass centred over the base's.
- `air`    (jumps): centred the same way, kept at the height the drawing gave
  them; the app subtracts that height from the hop (JUMP_LIFT in hudhud.tsx).

Frames not patched have their body teal matched to the base's (`match_teal`).
The corrections found are kept in scripts/mascot-registration.json and reused;
pass --register to search them again.

Usage: python3 scripts/build-mascot-frames.py <level 3 folder> [--check <dir>]
       (--check writes an onion skin and a difference image per frame).
"""

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage, optimize

SRC = 1254
OUT = 768
HERE = os.path.dirname(os.path.abspath(__file__))
MASCOT = os.path.join(HERE, '..', 'assets', 'mascot')

# (output name, source in the pack, base in reference_originals, method)
FRAMES = [
    ('guide_blink', 'expressions/guide_blink', 'guide', 'align'),
    ('guide_look_left', 'expressions/guide_look_left', 'guide', 'align'),
    ('guide_look_right', 'expressions/guide_look_right', 'guide', 'align'),
    ('guide_look_up', 'expressions/guide_look_up', 'guide', 'align'),
    ('proud_blink', 'expressions/proud_blink', 'proud', 'align'),
    # proud_look_left/right/up are left out: proud's eye is closed in contentment, and these open a small
    # dark eye for the glance, which reads as another bird for a moment. Proud only blinks.
    ('thinking_blink', 'expressions/thinking_blink', 'thinking', 'align'),
    ('thinking_look_left', 'expressions/thinking_look_left', 'thinking', 'align'),
    ('thinking_look_right', 'expressions/thinking_look_right', 'thinking', 'align'),
    ('thinking_look_up', 'expressions/thinking_look_up', 'thinking', 'align'),
    ('listening_blink', 'expressions/listening_blink', 'listening', 'align'),
    ('listening_look_left', 'expressions/listening_look_left', 'listening', 'align'),
    ('listening_look_right', 'expressions/listening_look_right', 'listening', 'align'),
    ('listening_look_up', 'expressions/listening_look_up', 'listening', 'align'),
    ('feather_ruffle', 'flight_and_details/feather_ruffle', 'idle', 'body'),
    ('fly_half_open', 'flight_and_details/fly_half_open', 'fly_up', 'head'),
    ('fly_glide', 'flight_and_details/fly_glide', 'fly_mid', 'head'),
    ('fly_landing', 'flight_and_details/fly_landing', 'fly_up', 'head'),
    ('fly_back', 'flight_and_details/fly_back_three_quarter', 'fly_down', 'centre'),
    ('celebrate_crouch', 'actions/celebrate_crouch', 'celebrate', 'ground'),
    ('celebrate_jump', 'actions/celebrate_jump', 'celebrate', 'air'),
    ('proud_crouch', 'actions/proud_crouch', 'proud', 'ground'),
    ('proud_jump', 'actions/proud_jump', 'proud', 'air'),
    ('wave_crouch', 'actions/wave_crouch', 'wave', 'ground'),
    ('wave_jump', 'actions/wave_jump', 'wave', 'air'),
]


def load(path):
    return np.asarray(Image.open(path).convert('RGBA'), dtype=np.float32) / 255.0


def premultiply(a):
    out = a.copy()
    out[..., :3] *= a[..., 3:4]
    return out


def transform(img, s, dx, dy, order=1):
    """Scale by s about the canvas centre, then shift by (dx, dy) pixels."""
    c = (img.shape[0] - 1) / 2
    # output (y, x) samples input ((y - c - dy) / s + c, (x - c - dx) / s + c)
    matrix = np.diag([1 / s, 1 / s])
    offset = np.array([c - (c + dy) / s, c - (c + dx) / s])
    chans = [ndimage.affine_transform(img[..., k], matrix, offset=offset, order=order, mode='constant', cval=0.0) for k in range(4)]
    return np.stack(chans, axis=-1)


def head_mask(base):
    """The crest and face of a pose: warm or cream pixels in the top half of the figure."""
    r, g, b, a = (base[..., k] for k in range(4))
    warm = (r > 0.75) & (r - b > 0.25) & (a > 0.5)
    cream = (r > 0.85) & (g > 0.8) & (b > 0.65) & (a > 0.5)
    ys = np.where(a > 0.5)[0]
    top, bottom = ys.min(), ys.max()
    m = (warm | cream)
    m[int(top + (bottom - top) * 0.55):] = False
    return ndimage.binary_dilation(m, iterations=6)


def body_mask(base):
    """Everything of a pose but its crest, for a frame that changes the crest (the ruffle)."""
    r, g, b, a = (base[..., k] for k in range(4))
    warm = (r > 0.75) & (r - b > 0.45) & (a > 0.5)
    return (a > 0.5) & ~ndimage.binary_dilation(warm, iterations=25)


def match_teal(base, var):
    """Shift the variant's body teal onto the base's, leaving every other colour alone.

    A few of the generated frames came out a brighter cyan than the poses they
    sit between (fly_landing most), which flickers at the swap.
    """
    tb, tv = teal(base) / 255, teal(var) / 255
    shift = tb - tv
    if np.abs(shift).max() < 4 / 255:
        return var
    dist = np.sqrt(((var[..., :3] - tv) ** 2).sum(-1))
    weight = np.exp(-(dist / 0.14) ** 2)[..., None]
    out = var.copy()
    out[..., :3] = np.clip(var[..., :3] + shift * weight, 0, 1)
    return out


def cost_fn(base, var, mask, step):
    b = premultiply(base)[::step, ::step]
    m = None if mask is None else mask[::step, ::step]

    def cost(p):
        s, dx, dy = p
        v = premultiply(transform(var[::step, ::step], s, dx / step, dy / step))
        d = np.abs(v - b).sum(axis=-1)
        d = np.minimum(d, 0.6)  # what changed on purpose costs the same wherever it lands
        return float(d[m].mean() if m is not None else d.mean())

    return cost


def register(base, var, mask):
    p = np.array([1.0, 0.0, 0.0])
    # coarse, then at half size: half a source pixel is a third of a pixel in the kit
    for step in (4, 2):
        f = cost_fn(base, var, mask, step)
        res = optimize.minimize(f, p, method='Powell', bounds=[(0.9, 1.1), (-60, 60), (-60, 60)],
                                options={'xtol': 1e-3, 'ftol': 1e-7, 'maxfev': 300})
        p = res.x
    return p


def feet(img):
    """Bottom, centre x and crest width: the dark navy feet in the lowest tenth of the figure."""
    r, g, b, a = (img[..., k] for k in range(4))
    ys, xs = np.where(a > 0.5)
    top, bottom = ys.min(), ys.max()
    navy = (a > 0.5) & (b > r + 0.05) & (r < 0.35) & (g < 0.4)
    navy[: int(bottom - (bottom - top) * 0.12)] = False
    fy, fx = np.where(navy)
    warm = (r > 0.75) & (r - b > 0.35) & (g < 0.85) & (a > 0.5)
    wy, wx = np.where(warm)
    return fy.max(), (fx.min() + fx.max()) / 2, wx.max() - wx.min()


def place(base, var, airborne, centre=False):
    """Feet under the base's feet, at the drawn size.

    The size is left as drawn: measured by the crest and the face, the jumps
    agree with their poses within 1-3% and the crouches come out 4-8% smaller,
    which is the squash itself (idle's own crouch measures the same, 8%).
    """
    b_bottom, b_cx, _ = feet(base)
    v_bottom, v_cx, _ = feet(var)
    if centre:
        # a view from another side: its feet are not where the base's are, its mass is
        b_cx = ndimage.center_of_mass(base[..., 3])[1]
        v_cx = ndimage.center_of_mass(var[..., 3])[1]
    s = 1.0
    c = (SRC - 1) / 2
    # after scaling about the centre, a point p lands at c + (p - c) * s
    dx = b_cx - (c + (v_cx - c) * s)
    dy = b_bottom - (c + (v_bottom - c) * s)
    lift = 0.0
    if airborne:
        lift = dy  # keep the drawn height off the ground: report it
        dy = 0.0
    return np.array([s, dx, dy]), lift


def patch(base, var):
    """The base, with only what the variant changed on purpose (an eye, a beak, the crest) let through.

    The variant is already registered; what is left between the two outside the
    change is the generator's redrawing (a softer edge, a shade off), which would
    shimmer over the whole body at every blink. Changed: pixels that differ
    clearly, in blobs of some size, grown a little and feathered.
    Returns the patched frame and the share of the figure that was let through.
    """
    d = np.abs(premultiply(var) - premultiply(base)).sum(-1)
    # a redrawn outline is a thin line along an edge: opening drops anything narrower than ~10 px
    changed = ndimage.binary_opening(d > 0.35, iterations=5)
    labels, n = ndimage.label(changed)
    if n:
        sizes = ndimage.sum(changed, labels, range(1, n + 1))
        keep = np.isin(labels, 1 + np.where(sizes >= 150)[0])
    else:
        keep = changed
    m = ndimage.binary_dilation(keep, iterations=10)
    m = ndimage.gaussian_filter(m.astype(np.float32), 3)[..., None]
    out = premultiply(base) * (1 - m) + premultiply(var) * m
    a = out[..., 3:4]
    out[..., :3] = np.where(a > 1e-4, out[..., :3] / np.maximum(a, 1e-4), 0)
    share = float((m[..., 0] > 0.5).sum() / max(1, (base[..., 3] > 0.5).sum()))
    return np.clip(out, 0, 1), share


def save(arr, path):
    im = Image.fromarray(np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8), 'RGBA')
    im.resize((OUT, OUT), Image.LANCZOS).save(path, optimize=True)


def check(base, var, out_dir, name):
    """Onion skin (base red, variant cyan, overlap grey) and a difference image, on white."""
    def flat(x):
        a = x[..., 3:4]
        return x[..., :3] * a + (1 - a)
    gb = flat(base).mean(-1)
    gv = flat(var).mean(-1)
    onion = np.stack([gb, gv, gv], -1)
    diff = 1 - np.clip(np.abs(premultiply(base) - premultiply(var)).sum(-1), 0, 1)
    both = np.concatenate([onion, np.repeat(diff[..., None], 3, -1)], axis=1)
    im = Image.fromarray((both * 255).astype(np.uint8), 'RGB').resize((1000, 500), Image.LANCZOS)
    ImageDraw.Draw(im).text((6, 6), name, fill=(0, 0, 0))
    im.save(os.path.join(out_dir, name + '.png'))


def drift(base, var, region):
    """Mean colour difference (0..1 per channel) over a region: how much would shimmer."""
    d = np.abs(premultiply(var) - premultiply(base))[..., :3].mean(-1)
    return float(d[region].mean())


def teal(img):
    """Mean colour of the body's teal (not the dark wings), to catch a frame drawn off-palette."""
    r, g, b, a = (img[..., k] for k in range(4))
    m = (a > 0.9) & (g > 0.55) & (b > 0.5) & (r < 0.35)
    return img[..., :3][m].mean(0) * 255


REG = os.path.join(HERE, 'mascot-registration.json')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pack')
    ap.add_argument('--check')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--register', action='store_true', help='search the alignment again instead of reusing ' + os.path.basename(REG))
    args = ap.parse_args()
    if args.check:
        os.makedirs(args.check, exist_ok=True)
    saved = {}
    if os.path.exists(REG):
        with open(REG) as f:
            saved = json.load(f)
    k = OUT / SRC
    print(f"{'frame':22} {'base':10} {'method':6} {'scale':>6} {'dx':>6} {'dy':>6} {'lift':>6} {'drift':>13} {'patched':>7}  teal base / frame", flush=True)
    for name, src, base_name, method in FRAMES:
        if args.only and name not in args.only:
            continue
        base = load(os.path.join(args.pack, 'reference_originals', base_name + '.png'))
        var = load(os.path.join(args.pack, src + '.png'))
        lift = 0.0
        if name in saved and not args.register:
            r = saved[name]
            p, lift = np.array([r['scale'], r['dx'] / k, r['dy'] / k]), r['lift'] / k
        elif method in ('align', 'head', 'body'):
            mask = head_mask(base) if method == 'head' else body_mask(base) if method == 'body' else None
            p = register(base, var, mask)
        else:
            p, lift = place(base, var, method == 'air', method == 'centre')
        s, dx, dy = p
        saved[name] = {'base': base_name, 'method': method, 'scale': round(float(s), 4), 'dx': round(float(dx * k), 2), 'dy': round(float(dy * k), 2), 'lift': round(float(lift * k), 2)}
        # resample premultiplied, so no colour bleeds in from the transparent margin
        out = np.clip(transform(premultiply(var), s, dx, dy, order=3), 0, 1)
        alpha = out[..., 3:4]
        out[..., :3] = np.where(alpha > 1e-4, out[..., :3] / np.maximum(alpha, 1e-4), 0)
        out = match_teal(base, np.clip(out, 0, 1))
        figure = (base[..., 3] > 0.5) | (out[..., 3] > 0.5)
        note = f'{drift(base, var, figure):.3f}->{drift(base, out, figure):.3f}'
        share = ''
        if method in ('align', 'body'):
            out, sh = patch(base, out)
            share = f'{sh * 100:5.1f}%'
        save(out, os.path.join(MASCOT, name + '.png'))
        tb, tv = teal(base), teal(out)
        print(f"{name:22} {base_name:10} {method:6} {s:6.3f} {dx * k:6.1f} {dy * k:6.1f} {lift * k:6.1f} {note:>13} {share:>7}  {tb.round().astype(int)} / {tv.round().astype(int)}", flush=True)
        if args.check:
            check(base, out, args.check, name)
    with open(REG, 'w') as f:
        json.dump(saved, f, indent=1)
        f.write('\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
