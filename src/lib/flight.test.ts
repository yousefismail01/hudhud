import { cleanPath, describeSession, MAX_PATHS, MAX_SAMPLES, newSession, readSession, type Sample, withRequest, withSample } from '@/lib/flight';

const sample = (s: number, over: Partial<Sample> = {}): Sample => ({ s, route: '/', heap: 20, req: 0, kb: 0, warn: 0, lag: 0, ...over });

describe('cleanPath', () => {
  test('keeps names, replaces ids and codes', () => {
    expect(cleanPath('https://x.supabase.co/rest/v1/rpc/group_view?x=1')).toBe('/rest/v1/rpc/group_view');
    expect(cleanPath('/friend/3f2a9c1e-1111-4111-8111-111111111111')).toBe('/friend/:id');
    expect(cleanPath('/join/ABCD2345')).toBe('/join/:id');
    expect(cleanPath('/juz/30')).toBe('/juz/30');
    expect(cleanPath('/rest/v1/profiles')).toBe('/rest/v1/profiles');
    expect(cleanPath('')).toBeNull();
    expect(cleanPath(null)).toBeNull();
  });

  test('never keeps a long number or an email', () => {
    expect(cleanPath('/u/12345678')).toBe('/u/:id');
    expect(cleanPath('/u/someone@example.com')).toBe('/u/:id');
  });
});

describe('a session', () => {
  test('keeps the last samples only, and the peaks of all', () => {
    let s = newSession(0, '1.0.9');
    for (let i = 1; i <= MAX_SAMPLES + 10; i++) s = withSample(s, sample(i * 10, { heap: i === 3 ? 500 : 20, lag: i === 5 ? 4000 : 0, route: i === 5 ? '/community' : '/' }));
    expect(s.samples).toHaveLength(MAX_SAMPLES);
    expect(s.samples[0].s).toBe(110);
    expect(s.peakHeap).toBe(500);
    expect(s.peakLag).toBe(4000);
    expect(s.peakLagRoute).toBe('/community');
  });

  test('counts request paths up to MAX_PATHS, the rest as other', () => {
    let s = newSession(0, 'v');
    for (let i = 0; i < MAX_PATHS + 5; i++) s = withRequest(s, `/rest/v1/rpc/f${String.fromCharCode(97 + i)}`);
    s = withRequest(s, '/rest/v1/rpc/fa');
    expect(Object.keys(s.paths)).toHaveLength(MAX_PATHS);
    expect(s.paths['/rest/v1/rpc/fa']).toBe(2);
    expect(s.paths.other).toBe(6);
  });

  test('does not change the session it was given', () => {
    const s = newSession(0, 'v');
    withSample(s, sample(10));
    withRequest(s, '/a');
    expect(s.samples).toHaveLength(0);
    expect(s.paths).toEqual({});
  });

  test('round-trips, and anything unreadable is none', () => {
    const s = withRequest(withSample(newSession(5, '1.0.9'), sample(10, { heap: 30 })), '/a');
    expect(readSession(JSON.stringify(s))).toEqual(s);
    expect(readSession(null)).toBeNull();
    expect(readSession('{')).toBeNull();
    expect(readSession('{"at":"x"}')).toBeNull();
    expect(readSession('{"at":1,"samples":[{"s":1}]}')?.samples).toEqual([]);
  });
});

describe('describeSession', () => {
  test('says how it ended, what grew and what was busiest', () => {
    let s = newSession(0, '1.0.9');
    s = withSample(s, sample(10, { heap: 22, req: 4 }));
    s = withSample(s, sample(20, { heap: 300, req: 900, kb: 1200, warn: 2, lag: 3500, route: '/community' }));
    for (let i = 0; i < 3; i++) s = withRequest(s, '/rest/v1/rpc/friends_view');
    s = withRequest(s, '/auth/v1/token');
    const text = describeSession(s);
    expect(text).toContain('ended while open after 20 s, on /community');
    expect(text).toContain('Memory 22 → 300 MB (peak 300)');
    expect(text).toContain('Requests 900, 1200 KB sent. Memory warnings 2');
    expect(text).toContain('3.5 s late, on /community');
    expect(text).toContain('/rest/v1/rpc/friends_view ×3, /auth/v1/token ×1');
    expect(describeSession({ ...s, away: true })).toContain('ended in the background');
  });

  test('a session with no samples', () => {
    expect(describeSession(newSession(0, '1.0.9'))).toBe('Last session (1.0.9): under 10 s.');
  });
});
