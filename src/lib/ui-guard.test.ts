/**
 * A ratchet on the design system (docs/UI_AUDIT.md §8 Phase 1, docs/DESIGN_STANDARDS.md §3). Screens and components
 * (src/app, src/components) should take sizes, corners and weights from the tokens (ui/tokens `radius`, `space`;
 * ui/type `Txt` variants and `face`), not write them. Each file's count of literal `fontSize: <n>`, `borderRadius: <n>`
 * and 'HankenGrotesk_…' family strings may only go down: a file that loses some gets its lower count recorded here
 * (lower the number in BASELINE); a new file starts at zero. And no element in src takes the radio, radiogroup or
 * checkbox role (CLAUDE.md, UI: a choice is a button with `selected`). And a pressed element fades by `opacity.pressed` or
 * `opacity.pressedFace` (ui/tokens), never a literal.
 */
type Entry = { name: string; isDirectory: () => boolean };
const fs = jest.requireActual<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  readdirSync: (path: string, options: { withFileTypes: true }) => Entry[];
}>('fs');
const path = jest.requireActual<{ join: (...parts: string[]) => string; relative: (from: string, to: string) => string; sep: string }>('path');

/** [fontSize, borderRadius, font-family strings] per file, recorded 2026-12-01. */
const BASELINE: Record<string, [number, number, number]> = {
  'src/app/(tabs)/community.tsx': [0, 0, 0],
  'src/app/awards.tsx': [1, 0, 0],
  'src/app/collection.tsx': [1, 0, 0],
  'src/app/dev/arabic.tsx': [1, 2, 0],
  'src/app/dev/bird.tsx': [0, 1, 0],
  'src/app/dev/perf.tsx': [1, 0, 0],
  'src/app/focus.tsx': [2, 0, 0],
  'src/app/group.tsx': [1, 0, 0],
  'src/app/history.tsx': [5, 2, 0],
  'src/app/mushaf.tsx': [1, 1, 0],
  'src/app/read.tsx': [1, 0, 0],
  'src/app/recite.tsx': [1, 0, 0],
  'src/app/settings.tsx': [1, 0, 0],
  'src/app/streak.tsx': [1, 0, 0],
  'src/components/announcements.tsx': [1, 1, 0],
  'src/components/group-khatm.tsx': [4, 0, 0],
  'src/components/invite.tsx': [1, 0, 0],
  'src/components/memorized-picker.tsx': [0, 1, 0],
  'src/components/onboarding-parts.tsx': [3, 4, 0],
  'src/components/onboarding.tsx': [3, 0, 2],
  'src/components/plan-preview.tsx': [0, 1, 1],
  'src/components/streak-celebration.tsx': [1, 0, 0],
  'src/components/time-steppers.tsx': [3, 0, 0],
};

const ROOT = process.cwd();
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry: Entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}
const relative = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
const KINDS = ['fontSize', 'borderRadius', 'HankenGrotesk family'] as const;

describe('design-system ratchet', () => {
  const files = [...walk(path.join(ROOT, 'src/app')), ...walk(path.join(ROOT, 'src/components'))];

  it('no screen writes more literal sizes, corners or font families than its baseline', () => {
    const over: string[] = [];
    for (const file of files) {
      const text: string = fs.readFileSync(file, 'utf8');
      const found = [count(text, /fontSize:\s*\d/g), count(text, /borderRadius:\s*\d/g), count(text, /'HankenGrotesk_/g)];
      const allowed = BASELINE[relative(file)] ?? [0, 0, 0];
      found.forEach((n, i) => {
        if (n > allowed[i]) over.push(`${relative(file)}: ${n} literal ${KINDS[i]} (baseline ${allowed[i]}); use the tokens`);
      });
    }
    expect(over).toEqual([]);
  });

  it('a press fades by the opacity tokens, never a literal', () => {
    const bad = /pressed\s*&&\s*\{\s*opacity:\s*0?\.\d|pressed\w*:\s*\{\s*opacity:\s*0?\.\d|opacity:\s*\(?\s*(?:pressed|disabled)[^\n]*\?\s*0?\.\d|disabled\s*&&\s*\{\s*opacity:\s*0?\.\d/;
    const found = [...files, ...walk(path.join(ROOT, 'src/ui'))]
      .filter((file) => !relative(file).startsWith('src/app/dev/'))
      .flatMap((file) =>
        fs.readFileSync(file, 'utf8')
          .split('\n')
          .map((line: string, i: number) => (bad.test(line) ? `${relative(file)}:${i + 1}` : null))
          .filter((hit: string | null): hit is string => hit !== null),
      );
    expect(found).toEqual([]);
  });

  it('no element takes a radio, radiogroup or checkbox role', () => {
    const bad = /accessibilityRole=(?:"|\{\s*')(?:radio|radiogroup|checkbox)\b|\brole=(?:"|\{\s*')(?:radio|radiogroup|checkbox)\b|accessibilityRole:\s*'(?:radio|radiogroup|checkbox)'/;
    const found = walk(path.join(ROOT, 'src'))
      .filter((file) => !/\.test\.tsx?$/.test(file))
      .flatMap((file) =>
        fs.readFileSync(file, 'utf8')
          .split('\n')
          .map((line: string, i: number) => (bad.test(line) ? `${relative(file)}:${i + 1}` : null))
          .filter((hit: string | null): hit is string => hit !== null),
      );
    expect(found).toEqual([]);
  });

  // iOS has no live regions and its alert role says nothing (CLAUDE.md, Accessibility): a file that marks a result that
  // way must also speak it, with `announce`, `useAnnounce` or `Notice` (ui/states).
  it('a live region or alert role is also announced', () => {
    const marked = /accessibilityLiveRegion=|accessibilityRole="alert"/;
    const spoken = /\b(?:announce|useAnnounce)\(|<Notice\b/;
    // Being retired by its own batch (docs/quality/BACKLOG.md); remove from here with the file.
    const ALLOWED = new Set(['src/app/focus.tsx']);
    const found = walk(path.join(ROOT, 'src'))
      .filter((file) => !/\.test\.tsx?$/.test(file) && !relative(file).endsWith('ui/states.tsx') && !ALLOWED.has(relative(file)))
      .filter((file) => {
        const text = fs.readFileSync(file, 'utf8');
        return marked.test(text) && !spoken.test(text);
      })
      .map(relative);
    expect(found).toEqual([]);
  });
});
