import { PREVIEW_FRIEND_CODE, PREVIEW_GROUP_CODE } from './fixtures';
import {
  cleanCode,
  CODE_LENGTH,
  codeFits,
  INVITE_HOST,
  INVITE_SCHEME,
  inviteLink,
  inviteMessage,
  inviteOf,
  invitePath,
  inviteSchemeLink,
  parseInvite,
  PENDING_TTL_MS,
  pendingText,
  readPending,
} from './invite';
import { CODE_ALPHABET, LIMITS } from './types';

const { readFileSync } = jest.requireActual<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const root = process.cwd();
const join = (...parts: string[]) => parts.join('/');
const sql = readFileSync(join(root, 'supabase', 'migrations', '20261116120000_social.sql'), 'utf8');
const GROUP = PREVIEW_GROUP_CODE;
const FRIEND = PREVIEW_FRIEND_CODE;
const NOW = Date.UTC(2026, 10, 16, 12);

describe('code shapes mirror the database', () => {
  it('has the tables’ own checks and lengths', () => {
    expect(sql).toContain("code text not null unique check (code ~ '^[A-Z2-9]{8}$')");
    expect(sql).toContain("code text not null unique check (code ~ '^[A-Z2-9]{10}$')");
    expect(sql).toContain('public.social_new_code(8)');
    expect(sql).toContain('public.social_new_code(10)');
    expect(CODE_LENGTH).toEqual({ join: 8, add: 10 });
    expect(CODE_LENGTH.join).toBe(LIMITS.groupCodeLength);
    expect(CODE_LENGTH.add).toBe(LIMITS.friendCodeLength);
  });

  it('accepts every letter a code is made of, at the right length only', () => {
    expect(sql).toContain(`'${CODE_ALPHABET}'`);
    for (const letter of CODE_ALPHABET) {
      expect(codeFits('join', letter.repeat(8))).toBe(true);
      expect(codeFits('add', letter.repeat(10))).toBe(true);
    }
    expect(codeFits('join', GROUP)).toBe(true);
    expect(codeFits('add', FRIEND)).toBe(true);
    expect(codeFits('join', FRIEND)).toBe(false);
    expect(codeFits('add', GROUP)).toBe(false);
    for (const bad of ['', 'QURAN23', 'QURAN2345', 'quran234', 'QURAN23!', 'QURAN 23', 'QURAN231', 'QURAN230', 'ＱURAN234']) expect(codeFits('join', bad)).toBe(false);
  });

  it('cleans as the server does: upper case, spaces and dashes gone', () => {
    expect(sql).toContain("upper(regexp_replace(coalesce(input, ''), '[\\s-]+', '', 'g'))");
    expect(cleanCode(' qura-n2 34\n')).toBe(GROUP);
    expect(cleanCode(null)).toBe('');
    expect(inviteOf('join', 'qura n234')).toEqual({ kind: 'join', code: GROUP });
    expect(inviteOf('add', 'hudhud-2345')).toEqual({ kind: 'add', code: FRIEND });
    expect(inviteOf('join', 'nope')).toBeNull();
    expect(inviteOf('add', undefined)).toBeNull();
  });
});

describe('parsing a link', () => {
  const join8 = { kind: 'join', code: GROUP };
  const add10 = { kind: 'add', code: FRIEND };

  it('reads the site’s links, the scheme, Expo Go links and bare paths', () => {
    expect(parseInvite(`https://hudhudhifz.com/join/${GROUP}`)).toEqual(join8);
    expect(parseInvite(`https://www.hudhudhifz.com/add/${FRIEND}`)).toEqual(add10);
    expect(parseInvite(`HTTPS://HudhudHifz.com/Join/${GROUP.toLowerCase()}/`)).toEqual(join8);
    expect(parseInvite(`hifzapp://join/${GROUP}`)).toEqual(join8);
    expect(parseInvite(`hifzapp:///add/${FRIEND}`)).toEqual(add10);
    expect(parseInvite(`exp://127.0.0.1:8131/--/join/${GROUP}?preview=full`)).toEqual(join8);
    expect(parseInvite(`exp://192.168.1.4:8131/--/add/${FRIEND}`)).toEqual(add10);
    expect(parseInvite(`/join/${GROUP}`)).toEqual(join8);
    expect(parseInvite(`add/${FRIEND}?x=1#y`)).toEqual(add10);
    expect(parseInvite(`  https://hudhudhifz.com/join/QURA-N234  `)).toEqual(join8);
    expect(parseInvite(`https://hudhudhifz.com/join/QURA%20N234`)).toEqual(join8);
  });

  it('refuses other sites, other paths and codes of the wrong shape', () => {
    for (const link of [
      null,
      undefined,
      '',
      'https://hudhudhifz.com',
      'https://hudhudhifz.com/join',
      'https://hudhudhifz.com/join/',
      `https://hudhudhifz.com/reset/${GROUP}`,
      `https://hudhudhifz.com/join/${GROUP}/more`,
      `https://hudhudhifz.com/join/${FRIEND}`,
      `https://hudhudhifz.com/add/${GROUP}`,
      `https://example.com/join/${GROUP}`,
      `https://hudhudhifz.com.evil.example/join/${GROUP}`,
      `https://evil.example/hudhudhifz.com/join/${GROUP}`,
      `https://hudhudhifz.com@evil.example/join/${GROUP}`,
      `otherapp://join/${GROUP}`,
      `exp://127.0.0.1:8131/join/${GROUP}`,
      'hifzapp://auth/callback?code=abc',
      'hifzapp://join/%E0%A4%A',
      `https://hudhudhifz.com/join/${'A'.repeat(400)}`,
    ])
      expect(parseInvite(link)).toBeNull();
  });

  it('round-trips the links it makes', () => {
    expect(INVITE_HOST).toBe('hudhudhifz.com');
    expect(inviteLink('join', GROUP)).toBe(`https://hudhudhifz.com/join/${GROUP}`);
    expect(inviteSchemeLink('add', FRIEND)).toBe(`hifzapp://add/${FRIEND}`);
    expect(invitePath({ kind: 'join', code: GROUP })).toBe(`/join/${GROUP}`);
    for (const kind of ['join', 'add'] as const) {
      const code = kind === 'join' ? GROUP : FRIEND;
      expect(parseInvite(inviteLink(kind, code))).toEqual({ kind, code });
      expect(parseInvite(inviteSchemeLink(kind, code))).toEqual({ kind, code });
      expect(parseInvite(invitePath({ kind, code }))).toEqual({ kind, code });
    }
  });

  it('uses the app’s scheme and associated domain', () => {
    const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
    expect(app.scheme).toBe(INVITE_SCHEME);
    expect(app.ios.associatedDomains).toContain(`applinks:${INVITE_HOST}`);
  });
});

describe('the words that go out', () => {
  it('carry the link and the code to type', () => {
    expect(inviteMessage('join', GROUP, { name: 'Fajr circle' })).toBe(`Join “Fajr circle” on Hudhud: https://hudhudhifz.com/join/${GROUP}\nOr type the code: ${GROUP}`);
    expect(inviteMessage('join', GROUP, { name: 'Sunday class', isClass: true })).toContain('Join my class “Sunday class” on Hudhud: ');
    expect(inviteMessage('join', GROUP)).toContain('Join me on Hudhud: ');
    expect(inviteMessage('add', FRIEND, { handle: 'yousef' })).toBe(`Add me on Hudhud: https://hudhudhifz.com/add/${FRIEND}\nOr type my code: ${FRIEND} (or @yousef)`);
  });
});

describe('an invite that waits', () => {
  const invite = { kind: 'join', code: GROUP } as const;

  it('is kept for a day, then dropped', () => {
    const saved = pendingText(invite, NOW);
    expect(readPending(saved, NOW)).toEqual(invite);
    expect(readPending(saved, NOW + PENDING_TTL_MS - 1)).toEqual(invite);
    expect(readPending(saved, NOW + PENDING_TTL_MS)).toBeNull();
    expect(PENDING_TTL_MS).toBe(86_400_000);
  });

  it('drops what is malformed or from the future', () => {
    expect(readPending(null, NOW)).toBeNull();
    expect(readPending('', NOW)).toBeNull();
    expect(readPending('{', NOW)).toBeNull();
    expect(readPending('[]', NOW)).toBeNull();
    expect(readPending(JSON.stringify({ kind: 'steal', code: GROUP, at: NOW }), NOW)).toBeNull();
    expect(readPending(JSON.stringify({ kind: 'join', code: 'short', at: NOW }), NOW)).toBeNull();
    expect(readPending(JSON.stringify({ kind: 'join', code: GROUP }), NOW)).toBeNull();
    expect(readPending(JSON.stringify({ kind: 'join', code: GROUP, at: '1' }), NOW)).toBeNull();
    expect(readPending(pendingText(invite, NOW + 3_600_000), NOW)).toBeNull();
  });
});

describe('the site', () => {
  const site = (name: string) => readFileSync(join(root, 'site', name), 'utf8');

  it('serves each invite page for any code, and the association file as JSON', () => {
    const vercel = JSON.parse(site('vercel.json'));
    expect(vercel.rewrites).toEqual(
      expect.arrayContaining([
        { source: '/join/:code', destination: '/join' },
        { source: '/add/:code', destination: '/add' },
      ]),
    );
    const header = vercel.headers.find((h: { source: string }) => h.source === '/.well-known/apple-app-site-association');
    expect(header.headers).toContainEqual({ key: 'Content-Type', value: 'application/json' });
  });

  it('claims only the invite paths for the app', () => {
    const aasa = JSON.parse(site('.well-known/apple-app-site-association'));
    const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
    expect(aasa.applinks.details).toHaveLength(1);
    const [detail] = aasa.applinks.details;
    expect(detail.appIDs).toHaveLength(1);
    expect(detail.appIDs[0]).toMatch(new RegExp(`^[A-Z0-9_]+\\.${app.ios.bundleIdentifier.replace(/\./g, '\\.')}$`));
    expect(detail.components.map((c: Record<string, string>) => c['/'])).toEqual(['/join/*', '/add/*']);
  });

  it.each(['join', 'add'] as const)('the %s page keeps the code to itself', (kind) => {
    const page = site(`${kind}.html`);
    expect(page).toContain('<meta name="robots" content="noindex">');
    expect(page).toContain('<meta name="referrer" content="no-referrer">');
    expect(page).toContain(`'${INVITE_SCHEME}://${kind}/'`);
    expect(page).toContain(`{${CODE_LENGTH[kind]}}`);
    // Nothing is fetched or sent: no network calls, no third-party scripts, no forms.
    expect(page).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|supabase|<form|<script src=/);
  });
});
