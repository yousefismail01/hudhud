/**
 * Made-up people for the development previews of the social screens
 * (`?preview=…`), so every state can be seen without a second account or a
 * server. Written as the server would answer and read through the same
 * decoders the real answers go through, so a preview cannot show a shape the
 * app would not accept. Never used in a release build. Pure.
 */
import { juzOfAyah, juzRange, passageRange, surahRange, TOTAL_JUZ, TOTAL_PASSAGES } from '@/data/quran';
import { columnOf } from '@/lib/calendar';
import { shiftDay } from '@/lib/strength';

import { type Feed, readFeed } from './activity';
import { type PartnersView, readPartnersView } from './partners';

import { type Assignment, type AssignmentDone, type Check, readAssignments, readChecks, readDone } from './assignments';
import {
  type AnnouncementsPage,
  type Card,
  type Directory,
  type FriendsView,
  type GroupBrief,
  type GroupExtraBrief,
  type GroupExtras,
  type GroupKhatmView,
  type GroupView,
  readAnnouncements,
  readCards,
  readDirectory,
  readFriendsView,
  readGroupExtraBriefs,
  readGroupExtras,
  readGroupKhatm,
  readGroups,
  readGroupView,
} from './decode';
import { type ClassWeek, readClassWeek } from './report';
import { JUZ_SECTIONS, packStates } from './summary';
import { type Board, PassageShare, PassageStrength } from './types';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const PREVIEW_ME: Card = { id: uid(1), displayName: 'Yousef', handle: 'yousef', avatar: 6 };
export const PREVIEW_IDS = { group: uid(101), teaching: uid(102), attending: uid(103), circle: uid(104) } as const;
export const PREVIEW_FRIEND_CODE = 'HUDHUD2345';
export const PREVIEW_GROUP_CODE = 'QURAN234';

// Avatars: mostly the default (an initial on a colour, 6 to 11), a few of the illustrated ones (0 to 5).
const card = (n: number, display_name: string, handle: string, avatar: number) => ({ id: uid(n), display_name, handle, avatar });

const PEOPLE = {
  maryam: card(2, 'Maryam', 'maryam_h', 7),
  yusuf: card(3, 'Yusuf', 'yusuf_k', 6),
  aisha: card(4, 'Aisha', 'aisha', 8),
  bilal: card(5, 'Bilal', 'bilal_r', 6),
  khadija: card(6, 'Khadija', 'khadija', 3),
  omar: card(7, 'Omar', 'omar_s', 9),
  hamza: card(8, 'Hamza', 'hamza', 6),
  zayd: card(9, 'Zayd', 'zayd_m', 10),
  idris: card(10, 'Sheikh Idris', 'sh_idris', 4),
  safiya: card(11, 'Safiya', 'safiya', 11),
  nuh: card(12, 'Nuh', 'nuh_a', 7),
  ruqayya: card(13, 'Ruqayya', 'ruqayya', 8),
  // The longest a name runs (40 letters), to see rows cut cleanly.
  abdurrahman: card(14, 'Abdurrahman ibn Abdillah al-Qurashi', 'abdurrahman_q', 2),
};

type Shape = {
  /** Juz kept in full. */
  kept?: number[];
  /** Of those, held long enough to show as settled. */
  settled?: number[];
  /** A juz begun: this many of its sections kept, the next being learnt. */
  part?: { juz: number; sections: number };
  show: number;
  streak?: number;
  noor?: number;
  today?: 'done' | 'started' | 'none' | 'rest';
  minutes?: number;
  /** Days since they last recited. */
  away?: number;
  khatm?: number;
};

const juzOfPassage = (p: number) => juzOfAyah(passageRange(p).start);

function statesOf(shape: Shape): Uint8Array {
  const states = new Uint8Array(TOTAL_PASSAGES);
  let partSeen = 0;
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const juz = juzOfPassage(p);
    if (shape.kept?.includes(juz)) states[p - 1] = shape.settled?.includes(juz) ? PassageShare.settled : PassageShare.kept;
    else if (shape.part?.juz === juz) {
      if (partSeen < shape.part.sections) states[p - 1] = PassageShare.kept;
      else if (partSeen === shape.part.sections) states[p - 1] = PassageShare.learning;
      partSeen++;
    }
  }
  return states;
}

/** What social_summary() answers for a person under their `show` bits. */
function summary(shape: Shape, today: string): Record<string, unknown> {
  const states = statesOf(shape);
  const juzKept = Array.from({ length: TOTAL_JUZ }, () => 0);
  for (let p = 1; p <= TOTAL_PASSAGES; p++) if (states[p - 1] >= PassageShare.kept) juzKept[juzOfPassage(p) - 1]++;
  const noor = shape.noor ?? 1200;
  const out: Record<string, unknown> = { day: shiftDay(today, -(shape.away ?? 0)), show: shape.show };
  if (shape.show & 64) Object.assign(out, { noor, level: Math.floor(noor / 500) + 1 });
  if (shape.show & 32) {
    Object.assign(out, {
      sections_kept: juzKept.reduce((a, b) => a + b, 0),
      juz_complete: juzKept.filter((n, j) => n === JUZ_SECTIONS[j]).length,
      goal: 'all',
      goal_juz: [],
    });
  }
  if ((shape.show & 33) === 33) Object.assign(out, { juz_kept: juzKept, passages: packStates(states) });
  if (shape.show & 2) Object.assign(out, { streak: shape.streak ?? 0, best_streak: Math.max(shape.streak ?? 0, 21), last_active: shiftDay(today, -(shape.away ?? 0)) });
  if (shape.show & 4) out.today = shape.today ?? 'none';
  if (shape.show & 8) out.today_minutes = shape.minutes ?? 0;
  if (shape.show & 16 && shape.khatm) Object.assign(out, { khatm_position: shape.khatm, khatm_count: 1 });
  return out;
}

/** A student's coarse strengths: what is kept is solid, but for every `every`th kept section, which slips. */
function strengths(shape: Shape, every: number): string {
  const states = statesOf(shape);
  const out = new Uint8Array(TOTAL_PASSAGES);
  let seen = 0;
  for (let p = 0; p < TOTAL_PASSAGES; p++) {
    if (states[p] < PassageShare.kept) continue;
    seen++;
    out[p] = every > 0 && seen % every === 0 ? PassageStrength.slipping : seen % 5 === 0 ? PassageStrength.shaky : PassageStrength.solid;
  }
  return packStates(out);
}

const SHAPES: Record<string, Shape> = {
  me: { kept: [30], part: { juz: 29, sections: 6 }, show: 127, streak: 9, noor: 2300, today: 'started', minutes: 12 },
  maryam: { kept: [29, 30], settled: [30], part: { juz: 28, sections: 9 }, show: 127, streak: 12, noor: 5400, today: 'done', minutes: 25, khatm: 2400 },
  yusuf: { part: { juz: 30, sections: 10 }, show: 127, streak: 3, noor: 800, today: 'started', minutes: 8 },
  aisha: { kept: [1, 2, 3], settled: [1, 2], part: { juz: 4, sections: 5 }, show: 1 | 16 | 32 | 64, noor: 9100, khatm: 5100 },
  // Keeps what he has memorized private: streak, today and noor only.
  bilal: { kept: [30], show: 2 | 4 | 64, streak: 40, noor: 3900, today: 'none', away: 1 },
  omar: { part: { juz: 30, sections: 22 }, show: 127, streak: 0, noor: 450, today: 'none', away: 6 },
  hamza: { part: { juz: 30, sections: 10 }, show: 127, streak: 5, noor: 700, today: 'rest' },
  zayd: { part: { juz: 30, sections: 3 }, show: 127, streak: 1, noor: 150, today: 'done', minutes: 10 },
  // On lighter days (travelling): last recited five days ago, which without the pause would read as absent.
  ruqayya: { part: { juz: 30, sections: 14 }, show: 127, streak: 6, noor: 900, today: 'rest', away: 5 },
  abdurrahman: { kept: [30, 29, 28, 27], settled: [30, 29], part: { juz: 26, sections: 4 }, show: 127, streak: 7, noor: 21500, today: 'done', minutes: 45 },
};

const METRICS: Record<Board, Record<string, number | null>> = {
  noor_week: { me: 310, maryam: 420, yusuf: 180, aisha: 260, bilal: 310, omar: 0, hamza: 95, zayd: 60, abdurrahman: 200 },
  streak: { me: 9, maryam: 12, yusuf: 3, aisha: null, bilal: 40, omar: 0, hamza: 5, zayd: 1, abdurrahman: 7 },
  sections_month: { me: 6, maryam: 9, yusuf: 10, aisha: 5, bilal: null, omar: 2, hamza: 4, zayd: 3, abdurrahman: 7 },
  days_week: { me: 6, maryam: 7, yusuf: 3, aisha: null, bilal: 6, omar: 0, hamza: 4, zayd: 2, abdurrahman: 5 },
};

/** A preview figure as the server would count it on `today`: days this week never more than the days since Monday. */
function metricOn(board: Board, key: string, today: string): number | null {
  const value = METRICS[board][key] ?? null;
  return value !== null && board === 'days_week' ? Math.min(value, columnOf(today) + 1) : value;
}

export function previewFriends(today: string, board: Board = 'noor_week', empty = false): FriendsView {
  const friend = (key: keyof typeof PEOPLE, since: number) => ({
    profile: PEOPLE[key],
    since: shiftDay(today, -since),
    summary: key === 'khadija' ? { day: today, show: 0 } : SHAPES[key] ? summary(SHAPES[key], today) : null,
    metric: SHAPES[key] ? metricOn(board, key, today) : null,
  });
  const raw = empty
    ? { sharing: true, board, me: metricOn(board, 'me', today), friends: [], incoming: [], outgoing: [], blocked: [] }
    : {
        sharing: true,
        board,
        me: metricOn(board, 'me', today),
        friends: [friend('maryam', 200), friend('yusuf', 90), friend('aisha', 60), friend('bilal', 30), friend('khadija', 12), friend('omar', 8), friend('hamza', 5), friend('zayd', 2), friend('abdurrahman', 1)],
        incoming: [{ profile: PEOPLE.safiya, day: shiftDay(today, -1) }],
        outgoing: [{ profile: PEOPLE.nuh, day: shiftDay(today, -3) }],
        blocked: [card(13, 'Someone', 'someone_else', 6)],
      };
  return readFriendsView(raw, today)!;
}

export function previewGroups(empty = false): GroupBrief[] {
  if (empty) return [];
  return readGroups([
    { id: PREVIEW_IDS.group, kind: 'group', name: 'Fajr circle', emblem: 3, colour: 1, role: 'owner', members: 5 },
    { id: PREVIEW_IDS.teaching, kind: 'class', name: 'Sunday class', emblem: 1, colour: 2, role: 'owner', members: 6 },
    { id: PREVIEW_IDS.attending, kind: 'class', name: 'Sheikh Idris’s class', emblem: 5, colour: 0, role: 'member', members: 14 },
    // A long name (40 letters, the most a name takes) in a group joined as a member.
    { id: PREVIEW_IDS.circle, kind: 'group', name: 'Weekend hifz circle at Masjid an-Noor', emblem: 8, colour: 4, role: 'member', members: 38 },
  ]);
}

const member = (key: keyof typeof PEOPLE | 'me', role: string, today: string, board: Board, extra: Record<string, unknown> = {}) => ({
  profile: key === 'me' ? { id: PREVIEW_ME.id, display_name: PREVIEW_ME.displayName, handle: PREVIEW_ME.handle, avatar: PREVIEW_ME.avatar } : PEOPLE[key],
  role,
  joined_day: shiftDay(today, -40),
  ...(SHAPES[key] ? { summary: summary(SHAPES[key], today), metric: metricOn(board, key, today) ?? undefined } : {}),
  ...extra,
});

/** A group the viewer owns (or is a plain member of, with `asMember`). */
export function previewGroup(today: string, asMember = false): GroupView {
  const board: Board = 'noor_week';
  return readGroupView({
    group: {
      id: PREVIEW_IDS.group,
      kind: 'group',
      name: 'Fajr circle',
      emblem: 3,
      colour: 1,
      description: 'A little every morning.',
      board,
      peers_visible: true,
      joining_open: true,
      goal_juz: [30],
      goal_sections: null,
      goal_from: shiftDay(today, -20),
      goal_date: shiftDay(today, 70),
      created_day: shiftDay(today, -120),
    },
    role: asMember ? 'member' : 'owner',
    sharing: true,
    members: [
      member(asMember ? 'maryam' : 'me', 'owner', today, board),
      member(asMember ? 'me' : 'maryam', asMember ? 'member' : 'admin', today, board),
      member('yusuf', 'member', today, board),
      member('bilal', 'member', today, board),
      member('khadija', 'member', today, board),
    ],
    goal: { kind: 'juz', needed: JUZ_SECTIONS[29], counted: 4, done: 2, kept: 39 + 39 + 10 + 39 },
  }, today)!;
}

/** A class the viewer teaches: students with their teacher detail; one is on lighter days (begun four days ago, three more to go). */
export function previewTeaching(today: string): GroupView {
  const board: Board = 'days_week';
  const detail = (key: string, every: number, days7: number, assigned: number, done: number, lastCheck: number | null, pause: [number, number] | null = null) => ({
    teacher: {
      ...(pause ? { pause_from: shiftDay(today, pause[0]), pause_until: shiftDay(today, pause[1]) } : {}),
      strength: strengths(SHAPES[key], every),
      days_7: days7,
      days_30: Math.min(30, days7 * 4),
      minutes_7: days7 * 14,
      assigned,
      done,
      last_check: lastCheck === null ? undefined : shiftDay(today, -lastCheck),
    },
  });
  return readGroupView({
    group: {
      id: PREVIEW_IDS.teaching,
      kind: 'class',
      name: 'Sunday class',
      emblem: 1,
      colour: 2,
      description: 'Juz 30, Sundays after Asr.',
      board,
      peers_visible: false,
      joining_open: true,
      goal_juz: null,
      goal_sections: null,
      created_day: shiftDay(today, -90),
    },
    role: 'owner',
    sharing: true,
    members: [
      member('me', 'owner', today, board),
      member('maryam', 'admin', today, board),
      member('yusuf', 'member', today, board, detail('yusuf', 0, 5, 3, 2, 7)),
      member('hamza', 'member', today, board, detail('hamza', 3, 4, 3, 1, 7)),
      member('omar', 'member', today, board, detail('omar', 0, 0, 3, 0, 21)),
      member('zayd', 'member', today, board, detail('zayd', 0, 2, 2, 2, null)),
      member('ruqayya', 'member', today, board, detail('ruqayya', 0, 2, 2, 2, 14, [-4, 4])),
      { profile: PEOPLE.khadija, role: 'member', joined_day: shiftDay(today, -3), teacher: { days_7: 0, days_30: 0, minutes_7: 0, assigned: 1, done: 0 } },
    ],
    goal: null,
  }, today)!;
}

/** A class the viewer attends: classmates hidden, so only the teachers and the viewer. */
export function previewAttending(today: string): GroupView {
  const board: Board = 'streak';
  return readGroupView({
    group: {
      id: PREVIEW_IDS.attending,
      kind: 'class',
      name: 'Sheikh Idris’s class',
      emblem: 5,
      colour: 0,
      description: null,
      board,
      peers_visible: false,
      joining_open: false,
      goal_juz: null,
      goal_sections: null,
      created_day: shiftDay(today, -200),
    },
    role: 'member',
    sharing: true,
    members: [{ profile: PEOPLE.idris, role: 'owner', joined_day: shiftDay(today, -200) }, member('me', 'member', today, board)],
    goal: null,
  }, today)!;
}

export function previewGroupView(id: string, today: string, asMember = false): GroupView | null {
  if (id === PREVIEW_IDS.group) return previewGroup(today, asMember);
  // The long-named group is drawn as the group, seen as a member.
  if (id === PREVIEW_IDS.circle) return previewGroup(today, true);
  if (id === PREVIEW_IDS.teaching) return previewTeaching(today);
  if (id === PREVIEW_IDS.attending) return previewAttending(today);
  return null;
}

/** Assignments, who has done them, and checks, for the two preview classes. */
export function previewWork(today: string): { assignments: Assignment[]; done: AssignmentDone[]; checks: Check[] } {
  const mulk = surahRange(67);
  const naba = surahRange(78);
  const juz30 = juzRange(30);
  const row = (n: number, klass: string, student: string | null, memorize: [number, number] | null, review: [number, number] | null, due: number | null, note: string | null) => ({
    id: uid(200 + n),
    class_id: klass,
    student_id: student,
    memorize_from: memorize?.[0] ?? null,
    memorize_to: memorize?.[1] ?? null,
    review_from: review?.[0] ?? null,
    review_to: review?.[1] ?? null,
    due: due === null ? null : shiftDay(today, due),
    note,
    created_at: `${shiftDay(today, -9)}T10:00:00Z`,
  });
  const assignments = readAssignments([
    row(1, PREVIEW_IDS.teaching, null, [naba.start, naba.end], null, 3, 'Slowly, with tajwid.'),
    row(2, PREVIEW_IDS.teaching, PEOPLE.hamza.id, null, [naba.start + 10, naba.end], -2, null),
    row(3, PREVIEW_IDS.teaching, PEOPLE.yusuf.id, [mulk.start, mulk.start + 14], null, null, null),
    row(4, PREVIEW_IDS.attending, null, [mulk.start, mulk.start + 14], null, 2, 'Ayahs 1 to 15 by Sunday.'),
    row(5, PREVIEW_IDS.attending, PREVIEW_ME.id, null, [juz30.start, naba.end], -1, null),
    row(6, PREVIEW_IDS.attending, null, null, [naba.start, naba.end], -8, null),
  ]);
  const done = readDone([
    { assignment_id: uid(201), student_id: PEOPLE.yusuf.id, done_on: shiftDay(today, -1) },
    { assignment_id: uid(201), student_id: PEOPLE.zayd.id, done_on: shiftDay(today, -2) },
    { assignment_id: uid(206), student_id: PREVIEW_ME.id, done_on: shiftDay(today, -9) },
  ]);
  const check = (n: number, klass: string, student: string, day: number, from: number, to: number, rating: string, note: string | null) => ({
    id: uid(300 + n),
    class_id: klass,
    student_id: student,
    teacher_id: klass === PREVIEW_IDS.teaching ? PREVIEW_ME.id : PEOPLE.idris.id,
    day: shiftDay(today, -day),
    ayah_from: from,
    ayah_to: to,
    rating,
    note,
    applied_on: null,
  });
  const checks = readChecks([
    check(1, PREVIEW_IDS.teaching, PEOPLE.hamza.id, 7, naba.start, naba.end, 'shaky', 'Stops at ayah 21.'),
    check(2, PREVIEW_IDS.teaching, PEOPLE.yusuf.id, 7, naba.start, naba.end, 'solid', null),
    check(3, PREVIEW_IDS.teaching, PEOPLE.omar.id, 21, naba.start, naba.start + 15, 'weak', 'Start again from the top.'),
    check(4, PREVIEW_IDS.attending, PREVIEW_ME.id, 6, naba.start, naba.end, 'solid', 'Well done. Mind the madd in 6.'),
    check(5, PREVIEW_IDS.attending, PREVIEW_ME.id, 13, juz30.start + 40, juz30.start + 86, 'shaky', null),
  ]);
  return { assignments, done, checks };
}

/** Someone found by handle, for the add-a-friend preview. */
export const PREVIEW_FOUND: Card = { id: uid(12), displayName: 'Nuh', handle: 'nuh_a', avatar: 7 };

/**
 * A group's khatm board. The group: one going, twelve read, some taken, some
 * open, two of the viewer's own. The class taught: none yet (a teacher may
 * start one). The class attended: one going with classmates' names hidden.
 * `finished`: the group's just completed, nothing open (the celebration).
 */
export function previewKhatm(id: string, today: string, options: { asMember?: boolean; finished?: boolean } = {}): GroupKhatmView | null {
  const me = { id: PREVIEW_ME.id, display_name: PREVIEW_ME.displayName, handle: PREVIEW_ME.handle, avatar: PREVIEW_ME.avatar };
  const cell = (juz: number, who: Record<string, unknown> | null, done: boolean) => ({ juz, done, mine: who === me, ...(who ? { who } : {}) });
  if (id === PREVIEW_IDS.group) {
    if (options.finished) {
      return readGroupKhatm({ count: 3, staff: !options.asMember, last: { id: uid(402), title: 'Ramadan khatm', completed_day: today, mine: 6 } });
    }
    const readers = [PEOPLE.maryam, me, PEOPLE.yusuf, PEOPLE.bilal];
    return readGroupKhatm({
      count: 2,
      staff: !options.asMember,
      open: {
        id: uid(401),
        title: 'Ramadan khatm',
        finish_by: shiftDay(today, 12),
        started_day: shiftDay(today, -17),
        juz: [
          ...Array.from({ length: 12 }, (_, i) => cell(i + 1, readers[i % readers.length], true)),
          cell(13, PEOPLE.maryam, false),
          cell(14, me, false),
          cell(15, PEOPLE.yusuf, false),
          cell(16, PEOPLE.bilal, false),
          cell(17, me, false),
          // Read by someone who has since left: no name.
          cell(18, null, true),
          cell(21, PEOPLE.khadija, false),
          cell(22, PEOPLE.maryam, false),
        ],
      },
      last: { id: uid(400), title: null, completed_day: shiftDay(today, -40), mine: 8 },
    });
  }
  if (id === PREVIEW_IDS.teaching) return readGroupKhatm({ count: 0, staff: true });
  if (id === PREVIEW_IDS.attending) {
    return readGroupKhatm({
      count: 1,
      staff: false,
      open: {
        id: uid(403),
        title: null,
        finish_by: null,
        started_day: shiftDay(today, -6),
        juz: [cell(1, null, true), cell(2, null, true), cell(3, null, false), cell(4, null, false), cell(7, me, false), cell(8, PEOPLE.idris, true)],
      },
      last: { id: uid(404), title: null, completed_day: shiftDay(today, -90), mine: 2 },
    });
  }
  return null;
}

/** Someone banned from the preview group, for Settings. */
export function previewBans(): Card[] {
  return readCards([card(13, 'Someone', 'someone_else', 6)]);
}

/** The directory of public groups: one the viewer is in, one full, one closed, the rest open. `query` filters by name. */
export function previewDirectory(query: string | null = null): Directory {
  const row = (n: number, name: string, emblem: number, colour: number, description: string | null, members: number, extra: Record<string, unknown> = {}) => ({
    id: n === 0 ? PREVIEW_IDS.group : uid(500 + n),
    name,
    emblem,
    colour,
    description,
    board: 'noor_week',
    members,
    open: true,
    full: false,
    member: false,
    ...extra,
  });
  const all = [
    row(1, 'Juz Amma together', 2, 0, 'New memorizers, one surah a week.', 200, { full: true }),
    row(2, 'Daily page', 0, 2, 'A page a day, every day.', 143),
    row(0, 'Fajr circle', 3, 1, 'A little every morning.', 5, { member: true }),
    row(3, 'Sisters’ review', 10, 3, 'Old review, kept gentle.', 61),
    row(4, 'Ramadan khatm', 9, 5, null, 38),
    row(5, 'Night readers', 2, 2, 'After Isha.', 12, { open: false }),
  ];
  const q = query?.trim().toLowerCase();
  return readDirectory({ groups: q ? all.filter((g) => g.name.toLowerCase().includes(q)) : all, more: !q })!;
}

const announcementRows = (id: string, today: string, asMember: boolean) => {
  const me = { id: PREVIEW_ME.id, display_name: PREVIEW_ME.displayName, handle: PREVIEW_ME.handle, avatar: PREVIEW_ME.avatar };
  const owner = !asMember && id !== PREVIEW_IDS.attending;
  const other = id === PREVIEW_IDS.attending ? PEOPLE.idris : PEOPLE.maryam;
  const row = (n: number, body: string, daysAgo: number, mine: boolean, gone = false) => ({
    id: uid(600 + n),
    seq: 100 - n,
    body,
    at: `${shiftDay(today, -daysAgo)}T09:30:00Z`,
    ...(gone ? {} : { author: mine ? me : other }),
    mine,
    can_delete: mine || owner,
  });
  if (id === PREVIEW_IDS.teaching) return [];
  if (id === PREVIEW_IDS.attending) {
    return [row(1, 'No class this Sunday. We meet again next week, in sha Allah.', 0, false), row(2, 'Bring Juz 30 revised up to Al-Mutaffifin.', 6, false)];
  }
  return [
    row(1, 'Our khatm ends in 12 days. Please mark your juz when you finish it.', 0, !asMember),
    row(2, 'Welcome to everyone who joined this week.', 3, false),
    row(3, 'New goal: all of us keep Juz 30 by the end of January.', 20, !asMember),
    row(4, 'We start on Monday.', 41, false, true),
  ];
};

export function previewAnnouncements(id: string, today: string, asMember = false): AnnouncementsPage | null {
  if (id !== PREVIEW_IDS.group && id !== PREVIEW_IDS.teaching && id !== PREVIEW_IDS.attending) return null;
  const staff = id !== PREVIEW_IDS.attending && !asMember;
  return readAnnouncements({ items: announcementRows(id, today, asMember), more: false, can_post: staff, unread: staff ? 0 : 1 });
}

export function previewExtras(id: string, today: string, asMember = false): GroupExtras | null {
  const page = previewAnnouncements(id, today, asMember);
  if (!page) return null;
  return readGroupExtras({ public: id === PREVIEW_IDS.group, can_post: page.canPost, unread: page.unread, latest: announcementRows(id, today, asMember).slice(0, 2) });
}

export function previewExtraBriefs(): GroupExtraBrief[] {
  return readGroupExtraBriefs([
    { id: PREVIEW_IDS.group, public: true, unread: 0 },
    { id: PREVIEW_IDS.teaching, public: false, unread: 0 },
    { id: PREVIEW_IDS.attending, public: false, unread: 1 },
    { id: PREVIEW_IDS.circle, public: true, unread: 3 },
  ]);
}

/** The class taught, day by day for two weeks: who recited when, in step with each student's standing on the class page. */
export function previewWeek(today: string): ClassWeek {
  // Days ago each student recited, [minutes, sections] the same each day.
  const plan: [string, number[], number, number][] = [
    [PEOPLE.yusuf.id, [0, 1, 2, 4, 6, 7, 8, 10, 12], 14, 1],
    [PEOPLE.hamza.id, [0, 2, 3, 5, 7, 8, 9, 11, 12, 13], 14, 0],
    [PEOPLE.omar.id, [6, 8, 9, 10, 12, 13], 9, 0],
    [PEOPLE.zayd.id, [0, 5], 10, 1],
    // Lighter days from four days ago: nothing since, and none of those days is a missed day.
    [PEOPLE.ruqayya.id, [5, 6, 7, 9, 10, 12], 12, 0],
    [PEOPLE.khadija.id, [], 0, 0],
  ];
  return readClassWeek({
    today,
    students: plan.map(([id, ago, minutes, sections]) => ({
      id,
      days: [...ago].reverse().map((d) => ({ day: shiftDay(today, -d), recited: true, minutes, sections: d % 2 === 0 ? sections : 0 })),
    })),
  })!;
}

/**
 * Partners for a preview: Maryam (both close to their aims, she cheered today), Yusuf (keeps his days private), an
 * invite from Bilal, one sent to Aisha. Through the same reader as the server's answer.
 */
export function previewPartners(today: string, empty = false): PartnersView {
  const days = (...back: number[]) => back.map((n) => shiftDay(today, -n));
  const raw = empty
    ? { sharing: true, today, partners: [], incoming: [], outgoing: [] }
    : {
        sharing: true,
        today,
        partners: [
          {
            profile: PEOPLE.maryam,
            since: shiftDay(today, -40),
            my_days: 5,
            their_days: 5,
            my_week: days(0, 1, 3, 4),
            their_week: days(0, 1, 2, 3, 5),
            from_them: { kind: 'keep_going', day: today },
            from_me: { kind: 'mashaallah', day: shiftDay(today, -2) },
          },
          { profile: PEOPLE.yusuf, since: shiftDay(today, -9), my_days: 3, their_days: 4, my_week: days(0, 1, 3, 4), their_week: null, from_them: null, from_me: null },
        ],
        incoming: [{ profile: PEOPLE.bilal, day: shiftDay(today, -1) }],
        outgoing: [{ profile: PEOPLE.aisha, day: shiftDay(today, -2) }],
      };
  return readPartnersView(raw, today)!;
}

/**
 * A feed for a preview: Maryam's Juz 30 today (reacted to by the viewer), Zayd's three short surahs yesterday (one
 * entry), the viewer's own 50 sections with two reactions, Bilal's 30-day streak, Abdurrahman's khatm.
 */
export function previewFeed(today: string, empty = false): Feed {
  if (empty) return readFeed({ sharing: true, feed: true, items: [] })!;
  const item = (id: number, who: Record<string, unknown>, kind: string, value: number, back: number, extra: Record<string, unknown> = {}) => ({
    id,
    profile: who,
    mine: false,
    kind,
    value,
    day: shiftDay(today, -back),
    reactions: {},
    my_reaction: null,
    reactors: null,
    ...extra,
  });
  const me = { id: PREVIEW_ME.id, display_name: PREVIEW_ME.displayName, handle: PREVIEW_ME.handle, avatar: PREVIEW_ME.avatar };
  return readFeed({
    sharing: true,
    feed: true,
    items: [
      item(1, PEOPLE.maryam, 'juz', 30, 0, { reactions: { mashaallah: 3, barakallah: 1 }, my_reaction: 'mashaallah' }),
      item(2, me, 'sections', 50, 0, { mine: true, reactions: { mashaallah: 2 }, reactors: [PEOPLE.maryam, PEOPLE.yusuf] }),
      item(3, PEOPLE.zayd, 'surah', 112, 1, { reactions: { keep_going: 1 } }),
      item(4, PEOPLE.zayd, 'surah', 113, 1),
      item(5, PEOPLE.zayd, 'surah', 114, 1),
      item(6, PEOPLE.bilal, 'streak', 30, 2),
      item(7, PEOPLE.abdurrahman, 'khatm', 1, 4, { reactions: { barakallah: 4 } }),
    ],
  })!;
}
