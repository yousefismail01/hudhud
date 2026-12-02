import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { previewPartners } from './fixtures';
import {
  aimWord,
  CHEER_WORD,
  CHEERS,
  cheerLine,
  DEFAULT_AIM,
  inviteWord,
  mayCheer,
  type Partner,
  partnerRefusal,
  readPartnersView,
  sharedWeek,
  standingOf,
  standingWord,
  togetherLine,
} from './partners';

const TODAY = dayKey(NOW);
const ID = '00000000-0000-4000-8000-000000000002';
const profile = { id: ID, display_name: 'Maryam', handle: 'maryam_h', avatar: 3 };
const back = (...n: number[]) => n.map((d) => shiftDay(TODAY, -d));
const partner = (over: Partial<Partner> = {}): Partner => ({
  profile: { id: ID, displayName: 'Maryam', handle: 'maryam_h', avatar: 3 },
  since: null,
  myAim: 5,
  theirAim: 5,
  myWeek: [],
  theirWeek: [],
  fromThem: null,
  fromMe: null,
  ...over,
});

describe('reading the partners view', () => {
  it('reads what the server sends', () => {
    const view = readPartnersView(
      {
        sharing: true,
        today: TODAY,
        partners: [{ profile, since: TODAY, my_days: 3, their_days: 7, my_week: back(0, 2), their_week: null, from_them: { kind: 'dua', day: TODAY }, from_me: null }],
        incoming: [{ profile, day: TODAY }],
        outgoing: [],
      },
      TODAY,
    )!;
    expect(view.partners[0]).toMatchObject({ myAim: 3, theirAim: 7, myWeek: back(2, 0), theirWeek: null, fromThem: { kind: 'dua', day: TODAY }, fromMe: null });
    expect(view.incoming).toHaveLength(1);
  });

  it('drops what is malformed, never trusting a field', () => {
    expect(readPartnersView(null, TODAY)).toBeNull();
    expect(readPartnersView([], TODAY)).toBeNull();
    const view = readPartnersView(
      {
        today: 'soon',
        partners: [
          { profile: { id: 'nope' } },
          { profile, my_days: 0, their_days: 9.5, my_week: [TODAY, TODAY, 'x', shiftDay(TODAY, -7), shiftDay(TODAY, 1)], their_week: 'all', from_them: { kind: 'hello', day: TODAY }, from_me: { kind: 'dua' } },
        ],
      },
      TODAY,
    )!;
    expect(view.today).toBe(TODAY);
    expect(view.sharing).toBe(false);
    expect(view.partners).toHaveLength(1);
    // Aims out of range read as the default; days outside the week, repeats and junk are dropped; unknown words are no word.
    expect(view.partners[0]).toMatchObject({ myAim: DEFAULT_AIM, theirAim: DEFAULT_AIM, myWeek: [TODAY], theirWeek: null, fromThem: null, fromMe: null });
    expect(view.incoming).toEqual([]);
  });

  it('reads the preview through the same reader', () => {
    const view = previewPartners(TODAY);
    expect(view.partners.map((p) => p.profile.displayName)).toEqual(['Maryam', 'Yusuf']);
    expect(previewPartners(TODAY, true).partners).toEqual([]);
  });
});

describe('the shared week', () => {
  it('is the seven days ending today, oldest first, each marked for both', () => {
    const week = sharedWeek({ myWeek: back(0, 3), theirWeek: back(0, 1) }, TODAY);
    expect(week).toHaveLength(7);
    expect(week[0].day).toBe(shiftDay(TODAY, -6));
    expect(week[6]).toMatchObject({ day: TODAY, today: true, me: true, them: true });
    expect(week[5]).toMatchObject({ me: false, them: true });
    expect(week[3]).toMatchObject({ me: true, them: false });
    expect(week.every((c) => c.letter.length === 1 && c.name.endsWith('day'))).toBe(true);
  });

  it('never marks a private partner as not reciting', () => {
    expect(sharedWeek({ myWeek: [], theirWeek: null }, TODAY).every((c) => c.them === null)).toBe(true);
  });
});

describe('standing and celebration', () => {
  it('counts days of an aim, in words that never say "missed"', () => {
    expect(standingOf(null, 5)).toBeNull();
    expect(standingOf(back(0, 1, 2), 3)).toEqual({ days: 3, aim: 3, met: true });
    expect(standingWord(standingOf(back(0), 5))).toBe('1 of 5 days');
    expect(standingWord(standingOf([], 1))).toBe('Aim: 1 day a week');
    expect(standingWord(standingOf([], 7))).toBe('Aim: every day');
    expect(standingWord(null)).toBeNull();
  });

  it('celebrates only what happened', () => {
    expect(togetherLine(partner({ myWeek: back(0, 1, 2, 3, 4), theirWeek: back(0, 1, 2, 3, 4) }), TODAY)).toBe('You both met your aims this week');
    expect(togetherLine(partner({ theirWeek: back(0, 1, 2, 3, 4) }), TODAY)).toBe('Maryam met their aim this week');
    expect(togetherLine(partner({ myAim: 1, myWeek: back(2) }), TODAY)).toBe('You met your aim this week');
    expect(togetherLine(partner({ myWeek: back(0), theirWeek: back(0) }), TODAY)).toBe('You both recited today');
    // Neither met, nothing shared today: nothing said, never a shortfall.
    expect(togetherLine(partner({ myWeek: back(3), theirWeek: back(1) }), TODAY)).toBeNull();
    expect(togetherLine(partner({ myWeek: back(0), theirWeek: null }), TODAY)).toBeNull();
  });
});

describe('encouragement', () => {
  it('is a fixed list, each with its words', () => {
    expect(CHEERS.every((c) => CHEER_WORD[c].length > 0)).toBe(true);
    expect(new Set(CHEERS).size).toBe(CHEERS.length);
  });

  it('is once a day', () => {
    expect(mayCheer({ fromMe: null }, TODAY)).toBe(true);
    expect(mayCheer({ fromMe: { kind: 'dua', day: TODAY } }, TODAY)).toBe(false);
    expect(mayCheer({ fromMe: { kind: 'dua', day: shiftDay(TODAY, -1) } }, TODAY)).toBe(true);
  });

  it('says when it came', () => {
    expect(cheerLine(null, TODAY)).toBeNull();
    expect(cheerLine({ kind: 'keep_going', day: TODAY }, TODAY)).toBe('Keep going, today');
    expect(cheerLine({ kind: 'dua', day: shiftDay(TODAY, -1) }, TODAY)).toBe('Making du’a for you, yesterday');
    expect(cheerLine({ kind: 'mashaallah', day: shiftDay(TODAY, -3) }, TODAY)).toMatch(/^MashaAllah, [A-Z][a-z]+day$/);
  });
});

describe('words', () => {
  it('for aims', () => {
    expect(aimWord(1)).toBe('1 day a week');
    expect(aimWord(4)).toBe('4 days a week');
    expect(aimWord(7)).toBe('Every day');
  });
  it('for every answer the server gives', () => {
    for (const status of ['sharing_off', 'unavailable', 'unsupported', 'full', 'limited', 'none', 'already', 'bad']) expect(partnerRefusal(status)).not.toBeNull();
    for (const status of ['sent', 'accepted', 'pending', 'partners']) {
      expect(partnerRefusal(status)).toBeNull();
      expect(inviteWord(status)).not.toBeNull();
    }
  });
  it('keep the database’s keys', () => {
    const sql: string = jest.requireActual<{ readFileSync: (p: string, e: 'utf8') => string }>('fs').readFileSync('supabase/migrations/20261201100000_partners.sql', 'utf8');
    const listed = sql.match(/kind in \(([^)]*)\)/)![1];
    expect(listed.split(',').map((k) => k.trim().replace(/'/g, '')).sort()).toEqual([...CHEERS].sort());
  });
});
