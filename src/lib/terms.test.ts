/**
 * One name per concept (docs/UX_JOURNEY_AUDIT.md recommendation 5, the glossary in docs/DESIGN.md): the names
 * retired from the screens stay retired. Scans src/app, src/components and src/ui (not tests, not comments) for
 * string literals and JSX text that use a retired name.
 */
type Entry = { name: string; isDirectory: () => boolean };
const fs = jest.requireActual<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  readdirSync: (path: string, options: { withFileTypes: true }) => Entry[];
}>('fs');
const path = jest.requireActual<{ join: (...parts: string[]) => string; relative: (from: string, to: string) => string; sep: string }>('path');

const ROOT = process.cwd();
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry: Entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Each retired name, as it would appear in a quoted string or as JSX text, with the name that replaced it. */
const RETIRED: { pattern: RegExp; use: string }[] = [
  // Ratings: Solid / Shaky / Forgot everywhere, setup and the editor included.
  { pattern: /(['"`>]\s*)(Memorized · )?Strong(\s*['"`<])/, use: 'Solid' },
  { pattern: /(['"`>]\s*)Forgotten(\s*['"`<])/, use: 'Forgot' },
  // What is memorized: one place, one name.
  { pattern: /Edit memorized|Edit this juz|Check what you know|Add what you know/, use: 'What you’ve memorized' },
  // "Goal" is the dated goals only; the plan's aim and the streak's number have their own words.
  { pattern: /Streak goal|streak goal(?!s? )|Choose a streak goal/, use: 'Streak target' },
  // The overall ambition is "What you’re memorizing" (a row: "Memorizing"); the day everything is to be memorized by is the finish date.
  { pattern: /Memorization goal|label="Aim"|title="Aim"|title="Goal"/, use: 'Goals for dated goals; Memorizing for the overall ambition' },
  { pattern: /[Tt]arget date|Your target of/, use: 'Finish date' },
  // A goal that is not on track says what it needs, never that the reciter fell short.
  { pattern: /(['"`>·]\s*)(Behind|Late)(\s*['"`<])|days late\b/, use: 'Needs more time / Past its date' },
  // The reciter's date is "due" or "by"; the plan's estimate is "around", never "about".
  { pattern: /(Done|track ·|time ·|done) about /, use: 'around' },
  // The khatm starts one way.
  { pattern: /Begin a khatm|Start a Khatm/, use: 'Start a khatm' },
];

/** Comment lines are not what a reciter reads. */
const spoken = (text: string) =>
  text
    .split('\n')
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .map((line) => line.replace(/\{\/\*.*?\*\/\}/g, '').replace(/\s\/\/ .*$/, ''))
    .join('\n');

describe('one name per concept', () => {
  const files = ['src/app', 'src/components', 'src/ui'].flatMap((dir) => walk(path.join(ROOT, dir)));

  it('no screen uses a retired name', () => {
    const found: string[] = [];
    for (const file of files) {
      const text = spoken(fs.readFileSync(file, 'utf8'));
      for (const { pattern, use } of RETIRED) {
        const hit = text.match(pattern);
        if (hit) found.push(`${path.relative(ROOT, file)}: "${hit[0].trim()}" (use ${use})`);
      }
    }
    expect(found).toEqual([]);
  });

  it('the scan sees the screens', () => {
    expect(files.length).toBeGreaterThan(50);
  });
});
