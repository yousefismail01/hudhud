import { CRASH_REPORTING, FILTERED_ROUTE_PARAMS, REPORT_FRAMES, reportOf, reportingOn, scrubRoute, scrubText } from '@/lib/crash-report';
import { sendReport, startCrashReporting, trailRoute, withCrashReporting } from '@/lib/crash-reporter';
import { buildRecord, type ErrorSource } from '@/lib/last-error';

const now = new Date('2026-11-17T12:00:00Z');
const record = (thrown: unknown, source: ErrorSource, route: string | null = '/juz/3') => buildRecord(thrown, { source, now, route });

describe('reportingOn', () => {
  it('is on only in a release build outside tests, and only while the switch is on', () => {
    expect(reportingOn({ dev: false, test: false, on: true })).toBe(true);
    expect(reportingOn({ dev: true, test: false, on: true })).toBe(false);
    expect(reportingOn({ dev: false, test: true, on: true })).toBe(false);
    expect(reportingOn({ dev: false, test: false, on: false })).toBe(false);
    expect(reportingOn({ dev: false, test: false })).toBe(CRASH_REPORTING);
  });
});

describe('scrubText', () => {
  it('takes out emails, handles, ids, tokens, long numbers and URL queries', () => {
    expect(scrubText('User amina@example.com already registered')).toBe('User [email] already registered');
    expect(scrubText('No profile for @amina_k')).toBe('No profile for [handle]');
    expect(scrubText('row 3f2b8c1e-7a4d-4e5f-9a1b-2c3d4e5f6a7b missing')).toBe('row [id] missing');
    expect(scrubText('bad token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 given')).toBe('bad token [token] given');
    expect(scrubText('code 12345678 refused')).toBe('code [number] refused');
    expect(scrubText('GET https://x.supabase.co/rest/v1/profiles?handle=eq.amina&select=* failed')).toBe(
      'GET https://x.supabase.co/rest/v1/profiles failed',
    );
  });

  it('leaves ordinary error words alone, and caps them', () => {
    expect(scrubText("Cannot read property 'start' of undefined")).toBe("Cannot read property 'start' of undefined");
    expect(scrubText('database is locked (code 5)')).toBe('database is locked (code 5)');
    expect(scrubText('x'.repeat(900))).toHaveLength(300);
    expect(scrubText(undefined)).toBe('');
  });
});

describe('scrubRoute', () => {
  it('keeps route words and small numbers, hides codes, queries and anything else', () => {
    expect(scrubRoute('/')).toBe('/');
    expect(scrubRoute('/juz/3')).toBe('/juz/3');
    expect(scrubRoute('/recite?task=old')).toBe('/recite');
    expect(scrubRoute('/friend?handle=amina')).toBe('/friend');
    expect(scrubRoute('/join/ABCD1234')).toBe('/join/[code]');
    expect(scrubRoute('/add/amina')).toBe('/add/[code]');
    expect(scrubRoute('/auth/callback?code=secret#x')).toBe('/auth/callback');
    expect(scrubRoute('/group/3f2b8c1e-7a4d-4e5f-9a1b-2c3d4e5f6a7b')).toBe('/group/[x]');
    expect(scrubRoute('/friend/Amina')).toBe('/friend/[x]');
    expect(scrubRoute(null)).toBeNull();
    expect(scrubRoute('')).toBeNull();
  });
});

describe('reportOf', () => {
  const thrown = new TypeError('No profile for amina@example.com');
  thrown.stack = [
    'TypeError: No profile for amina@example.com',
    '    at anonymous (address at index.ios.bundle:1:481231)',
    '    at render (address at index.ios.bundle:1:5520)',
  ].join('\n');

  it('carries the kind, scrubbed words, frames and route pattern, and nothing else', () => {
    const report = reportOf(thrown, record(thrown, 'fatal', '/join/ABCD1234?from=amina'));
    expect(report).toEqual({
      source: 'global',
      type: 'TypeError',
      message: 'No profile for [email]',
      stacktrace: [
        'TypeError: No profile for [email]',
        '    at anonymous (address at index.ios.bundle:1:481231)',
        '    at render (address at index.ios.bundle:1:5520)',
      ].join('\n'),
      componentStack: undefined,
      isFatal: true,
      context: { route: '/join/[code]', caught: 'fatal' },
    });
    expect(JSON.stringify(report)).not.toContain('amina');
  });

  it('files a boundary error as a render error that did not end the app, with its component stack', () => {
    const report = reportOf(thrown, record(thrown, 'screen'), '\n    at Today (index.ios.bundle:1:10)\n    at Gate (index.ios.bundle:1:20)');
    expect(report.source).toBe('errorBoundary');
    expect(report.isFatal).toBe(false);
    expect(report.componentStack).toBe('    at Today (index.ios.bundle:1:10)\n    at Gate (index.ios.bundle:1:20)');
    expect(reportOf(thrown, record(thrown, 'error')).isFatal).toBe(false);
  });

  it('takes anything thrown, and caps the frames', () => {
    expect(reportOf('plain words', record('plain words', 'error', null))).toMatchObject({
      type: 'Error',
      message: 'plain words',
      stacktrace: undefined,
      context: { route: 'unknown', caught: 'error' },
    });
    expect(reportOf(undefined, record(undefined, 'fatal')).message).toBe('Thrown: undefined');
    const long = new Error('deep');
    long.stack = ['Error: deep', ...Array.from({ length: 200 }, (_, i) => `    at f${i} (index.ios.bundle:1:${i})`)].join('\n');
    expect(reportOf(long, record(long, 'fatal')).stacktrace?.split('\n')).toHaveLength(REPORT_FRAMES + 1);
  });
});

describe('the reporter in tests and development', () => {
  it('loads nothing and does nothing', () => {
    const Root = () => null;
    expect(() => startCrashReporting()).not.toThrow();
    expect(withCrashReporting(Root)).toBe(Root);
    expect(() => trailRoute('/juz/3')).not.toThrow();
    expect(() => sendReport(reportOf(new Error('x'), record(new Error('x'), 'fatal')))).not.toThrow();
  });
});

describe('per-screen timings carry no parameter the app reads', () => {
  test('every route and query parameter read anywhere in src is filtered', () => {
    const { readdirSync, readFileSync, statSync } = jest.requireActual<{
      readdirSync: (dir: string) => string[];
      readFileSync: (path: string, encoding: 'utf8') => string;
      statSync: (path: string) => { isDirectory: () => boolean };
    }>('fs');
    const join = (...parts: string[]) => parts.join('/');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(path);
      }
    };
    walk(`${process.cwd()}/src`);
    const read = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/const \{([^}]*)\} = useLocalSearchParams/g)) for (const key of m[1].split(',')) read.add(key.trim().split(/[:\s=]/)[0]);
      for (const m of text.matchAll(/useLocalSearchParams<\{([^}]*)\}>/g)) for (const key of m[1].split(/[;,]/)) read.add(key.trim().split(/[?:\s]/)[0]);
      // Dynamic segments: src/app/join/[code].tsx reads `code`.
      for (const m of file.matchAll(/\[([a-z]+)\]\.tsx$/g)) read.add(m[1]);
    }
    read.delete('');
    expect(read.size).toBeGreaterThan(10);
    const missing = [...read].filter((key) => !FILTERED_ROUTE_PARAMS.includes(key));
    expect(missing).toEqual([]);
  });
});
