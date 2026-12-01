/**
 * Text contrast from the tokens themselves (DESIGN_STANDARDS §13, WCAG 2.2 AA): every text role on the surfaces it
 * is drawn on reaches 4.5:1, in light and in dark. `faint` is decorative and disabled only, so a test below keeps it
 * off words that carry meaning on their own. Tokens are the start, never the proof: the rendered screens are still
 * looked at (§13 "Test the rendered interface").
 */
import { type HueName, palettes, type Scheme } from '@/ui/tokens';

type Entry = { name: string; isDirectory: () => boolean };
const fs = jest.requireActual<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  readdirSync: (path: string, options: { withFileTypes: true }) => Entry[];
}>('fs');
const { join } = jest.requireActual<{ join: (...parts: string[]) => string }>('path');

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two opaque #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const AA = 4.5;
const SCHEMES: Scheme[] = ['light', 'dark'];
const HUES: HueName[] = ['emerald', 'gold', 'blue', 'coral', 'sand', 'violet'];

function pairs(): { name: string; fg: string; bg: string }[] {
  const out: { name: string; fg: string; bg: string }[] = [];
  for (const scheme of SCHEMES) {
    const { color: c, hue: h } = palettes[scheme];
    for (const role of ['text', 'muted'] as const) {
      for (const surface of ['canvas', 'raised', 'surface'] as const) out.push({ name: `${scheme} ${role} on ${surface}`, fg: c[role], bg: c[surface] });
    }
    for (const name of HUES) {
      for (const surface of ['canvas', 'raised'] as const) out.push({ name: `${scheme} ${name}.text on ${surface}`, fg: h[name].text, bg: c[surface] });
      out.push({ name: `${scheme} ${name}.text on ${name}.wash`, fg: h[name].text, bg: h[name].wash });
    }
    // The accent and reading buttons: dark words on the hue's bright face.
    for (const name of ['gold', 'violet', 'emerald', 'blue'] as const) out.push({ name: `${scheme} onArt on ${name}.bright`, fg: c.onArt, bg: h[name].bright });
  }
  return out;
}

describe('text contrast from the tokens', () => {
  it.each(pairs())('$name reaches 4.5:1', ({ fg, bg }) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(AA);
  });

  it('measures known pairs correctly', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });
});

/**
 * `faint` is decorative and disabled only. Words drawn in it must repeat something said another way (a week strip's
 * initials beside its marks, a disabled control's label). Files listed here were checked by hand; a new use fails.
 */
const FAINT_TEXT_ALLOWED = new Set<string>([
  // A week's initials and a calendar's future day numbers: each day is spoken whole by its own label.
  'app/review.tsx',
  'app/history.tsx',
  'app/streak.tsx',
  'ui/moments.tsx',
  // The dashes standing for a code that is not available; VoiceOver says "Not available".
  'ui/social.tsx',
]);

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'dev' ? [] : files(path);
    return /\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe('faint is not for reading', () => {
  it('no words are drawn in faint outside the checked files', () => {
    const root = join(process.cwd(), 'src');
    const found = ['app', 'components', 'ui']
      .flatMap((d) => files(join(root, d)))
      .filter((path) => /tone="faint"|color: (color|c)\.faint\b/.test(fs.readFileSync(path, 'utf8')))
      .map((path) => path.slice(root.length + 1))
      .filter((path) => !FAINT_TEXT_ALLOWED.has(path));
    expect(found).toEqual([]);
  });
});
