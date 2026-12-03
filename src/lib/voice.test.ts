/**
 * Hudhud's voice (docs/CONTENT_STYLE_GUIDE.md), kept by a scan: what a reciter reads has no exclamation marks, no em
 * dashes, no stock motivational phrases, no shouted capitals, and no middle dot joining two clauses (a dot between
 * two facts in a metadata line is allowed: "Al-Mulk · 12 min"). Scans string literals and JSX text in src/app,
 * src/components, src/ui and src/lib (not tests, fixtures, dev benches or comments).
 */
type Entry = { name: string; isDirectory: () => boolean };
const fs = jest.requireActual<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  readdirSync: (path: string, options: { withFileTypes: true }) => Entry[];
}>('fs');
const path = jest.requireActual<{ join: (...parts: string[]) => string; relative: (from: string, to: string) => string }>('path');

const ROOT = process.cwd();
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry: Entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'dev' || entry.name === '__fixtures__' ? [] : walk(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$|fixtures|^testing|^perf-/.test(entry.name) ? [full] : [];
  });
}

/** The words on a line: its quoted strings and, for a line that is only text, the JSX text. Comments are not read. */
function wordsOf(line: string): string[] {
  if (/^\s*(\*|\/\/|\/\*)/.test(line)) return [];
  const code = line.replace(/\{\/\*.*?\*\/\}/g, '').replace(/\s\/\/ .*$/, '');
  const out: string[] = [];
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\\n]|\\.)*)`/g)) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  // A line of JSX text: starts with a letter, no code punctuation.
  if (/^\s*[A-Z][^<>{}=;]*$/.test(code) && !/^\s*(return|const|export|import|if|case|default|type)\b/.test(code)) out.push(code.trim());
  return out;
}

const RULES: { name: string; pattern: RegExp; use: string }[] = [
  { name: 'exclamation mark', pattern: /[A-Za-z’']!(\s|$)/, use: 'a full stop, or nothing' },
  { name: 'em dash', pattern: /\w\s?—\s?\w/, use: 'a comma, a colon or two sentences' },
  { name: 'stock phrase', pattern: /\b(your journey|your \\w+ journey|today’s journey|journey awaits|Oops|Let’s|Let's|unlock your|crushing it|every (ayah|verse) counts|one step at a time)\b/i, use: 'a plain statement of what is true or what to do' },
  // SQL is not read by anyone: its keywords are skipped.
  { name: 'capitals', pattern: /^(?!.*\b(SELECT|INSERT|DELETE|CREATE|UPDATE|PRAGMA|CONFLICT|ALTER|BEGIN|WHERE)\b).*\b[A-Z]{4,}(\s[A-Z]{2,})+\b/, use: 'sentence case' },
  // A middle dot followed by a verb phrase or a question is a second clause, not a second fact.
  { name: 'middle dot joining clauses', pattern: / · (review|Review|the |More |nothing|until |you |needs |returns )| (is|are) ready · /, use: 'two sentences, or a comma' },
  // A day without recitation is never "missed" (CONTENT_STYLE_GUIDE: never shame).
  { name: 'missed day', pattern: /\b[Mm]iss(ed)? (a |the |few |\d+ )?days?\b|\bmissed day\b/, use: 'a day with no recitation' },
  // A question put for effect (the guide bans "Ready to take the next step?" by name).
  // One error shape (Q-019): a save says "Not saved. Try again."; anything else "Couldn’t <do it>. Try again."
  { name: 'other error shape', pattern: /Please try again|did not save|didn’t save/i, use: 'Not saved. Try again. / Couldn’t <do it>. Try again.' },
  { name: 'rhetorical opener', pattern: /^Ready (to|for)\b[^.]*\?$/, use: 'the plain statement' },
];

describe('the voice', () => {
  const files = ['src/app', 'src/components', 'src/ui', 'src/lib'].flatMap((dir) => walk(path.join(ROOT, dir)));

  it('scans the screens and the words behind them', () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it('forces no capitals in a style', () => {
    const found = files.filter((file) => /textTransform:\s*['"]uppercase['"]/.test(fs.readFileSync(file, 'utf8'))).map((file) => path.relative(ROOT, file));
    expect(found).toEqual([]);
  });

  for (const rule of RULES) {
    it(`has no ${rule.name}`, () => {
      const found: string[] = [];
      for (const file of files) {
        fs.readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            for (const words of wordsOf(line)) if (rule.pattern.test(words)) found.push(`${path.relative(ROOT, file)}:${i + 1}: "${words.slice(0, 80)}" (use ${rule.use})`);
          });
      }
      expect(found).toEqual([]);
    });
  }
});
