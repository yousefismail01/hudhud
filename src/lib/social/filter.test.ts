import { surahs } from '@/data/quran';

import { BLOCKED_TERMS, FILTER_CODES, fold, hasBlocked, hasContact, PROBLEM_WORD, termPattern, textProblem } from './filter';

const fs = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const SQL = fs.readFileSync(`${process.cwd()}/supabase/migrations/20261116180000_language_filter.sql`, 'utf8');

describe('the phone’s copy of the list', () => {
  it('is the server’s starting list, term for term', () => {
    const seed = /-- BEGIN SEED[\s\S]*?values([\s\S]*?)on conflict/.exec(SQL)![1];
    const pairs = [...seed.matchAll(/\('([^']+)', '(word|part)'\)/g)].map((m) => [m[1], m[2]]);
    expect(pairs.length).toBeGreaterThan(100);
    expect(BLOCKED_TERMS.map(([term, kind]) => [term, kind])).toEqual(pairs);
  });

  it('folds with the server’s own table', () => {
    const [, from, to] = /E'(àá[^']+)',\s*E'(aaa[^']+)'\)/.exec(SQL)!;
    const unescape = (s: string) => s.replace(/\\u([0-9a-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    const a = [...unescape(from)];
    const b = [...unescape(to)];
    expect(a.length).toBe(b.length);
    a.forEach((c, i) => expect(fold(c)).toBe(b[i]));
  });

  it('makes every term a pattern, as the server does', () => {
    expect(termPattern('ass', 'word')).toBe('^a+s{2,}s?$');
    expect(termPattern('fuck', 'part')).toBe('f+u+c+k+');
    expect(termPattern('two words', 'word')).toBeNull();
    for (const [term, kind] of BLOCKED_TERMS) expect(termPattern(term, kind)).not.toBeNull();
  });
});

describe('what is caught', () => {
  it.each([
    'fuck', 'FUCK', 'Fuck you', 'what the fuck?', 'fuuuuck', 'f u c k', 'f.u.c.k', 'f-u-c-k', 'f_u_c_k', 'fück', 'fu​ck',
    'fuckyou', 'motherfucker', 'sh1t', 'shit!', 'sh!t', '$hit', 'shiiit', 'bullshit', 'a$$', 'ass', 'asss', 'a55', 'you ass',
    'b1tch', 'biiitch', 'bitches', 'n1gger', 'nigga', 'cunt', 'c u n t', 'd1ck', 'wh0re', 'p0rn', 'sexy', 'send nudes', 'kys',
    'sharmouta', 'ya sharmoota', 'kuss', 'kosomak', 'kuss ummak', 'khara', 'manyak', 'qahba',
    'كس', 'شرموطة', 'يا شرموط', 'كُسّ', 'قحبة', 'طيز', 'منيوك',
  ])('%s', (text) => {
    expect(hasBlocked(text)).toBe(true);
  });
});

describe('what is left alone', () => {
  it.each([
    'Hassan', 'Hasan', 'assess', 'assessment', 'class', 'classes', 'Sunday class', 'assignment', 'pass', 'passage', 'Abbas', 'bass', 'mass', 'as', 'As-Saff',
    'Scunthorpe', 'Essex', 'Sussex', 'Middlesex', 'Dickens', 'Dickson', 'Hancock', 'cockpit', 'peacock', 'Shitara', 'Akshit', 'Harshit', 'mishit',
    'cumulative', 'document', 'circumstance', 'title', 'titles', 'analyst', 'therapist', 'grape', 'drape', 'spice', 'spices', 'shoes', 'whose',
    'hello', 'hell', 'the fire of hell', 'kafir', 'kalb', 'Musa', 'Yusuf', 'Maryam', 'Fajr circle', 'Juz 30', 'Read 5 pages', 'Sharm', 'Kuwait', 'Kashif',
    'night', 'Nigeria', 'niger', 'snigger', 'manga', 'Mansour', 'Khadija', 'Zubair', 'Zaynab', 'Nikhil', 'Nike', 'Tizi',
    'الكهف', 'كسب', 'يكسبون', 'كلبهم', 'الحمار', 'زبور', 'الزبير', 'الناس', 'محمد', 'سورة البقرة', 'خرج', 'نيكولا',
  ])('%s', (text) => {
    expect(hasBlocked(text)).toBe(false);
  });

  it('every surah’s name, in English and Arabic', () => {
    for (const s of surahs) {
      expect([s.en, hasBlocked(s.en)]).toEqual([s.en, false]);
      expect([s.ar, hasBlocked(s.ar)]).toEqual([s.ar, false]);
      expect([s.meaning, hasBlocked(s.meaning)]).toEqual([s.meaning, false]);
      expect([s.en, hasContact(s.en)]).toEqual([s.en, false]);
    }
  });
});

describe('contact details', () => {
  it.each([
    'https://example.com', 'http://x.io/y', 'www.example.org', 'see example.com', 'mysite.net now', 'join at foo dot com', 'foo(dot)com',
    'me@example.com', 'mail me a.b@c.co', 'call 0501234567', '+971 50 123 4567', '050-123-4567', '(050) 123.4567', '٠٥٠١٢٣٤٥٦٧', 'call 0 5 0 1 2 3 4 5 6 7',
    '@my_handle', 'add me @someone', 'my insta is x', 'whatsapp me', 'on Telegram', 'snapchat: abc', 'discord?',
  ])('refused: %s', (text) => {
    expect(hasContact(text)).toBe(true);
  });

  it.each([
    'Done. In sha Allah', 'Read it. Me too', 'ok.de nada', 'A little every morning.', 'Juz 30, Sundays after Asr.', '2026-11-16', 'Al-Baqara 2:255', 'ayah 255 to 286',
    '6236 ayahs in 114 surahs', 'pages 249-252', '10 20 30 40', 'I read 3 juz, 60 pages', 'instant', 'Instagramless', 'email later', 'at 5 pm', 'a@b',
  ])('allowed: %s', (text) => {
    expect(hasContact(text)).toBe(false);
  });
});

describe('the one check a screen makes', () => {
  it('says which rule, language first', () => {
    expect(textProblem('Fajr circle')).toBeNull();
    expect(textProblem('sh1t circle')).toBe('language');
    expect(textProblem('see example.com')).toBeNull();
    expect(textProblem('see example.com', { contact: true })).toBe('contact');
    expect(textProblem('shit, see example.com', { contact: true })).toBe('language');
    expect(textProblem(null)).toBeNull();
    expect(PROBLEM_WORD.language.split(' ').length).toBeLessThanOrEqual(6);
    expect(FILTER_CODES.HB001).toBe('language');
    expect(FILTER_CODES.HB002).toBe('contact');
  });
});
