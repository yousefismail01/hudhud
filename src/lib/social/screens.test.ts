import { juzOfAyah, passageRange, surahRange, TOTAL_PASSAGES } from '@/data/quran';
import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { assignedWork } from './assignments';
import { boardLine, boardRows, friendsBoard, metricText } from './board';
import { circleOf } from './hub';
import { currentJuz, juzPositions, type MemberEntry, readGroupKhatm, slippingPassages } from './decode';
import { PREVIEW_IDS, PREVIEW_ME, previewAttending, previewFriends, previewGroup, previewGroups, previewKhatm, previewTeaching, previewWork } from './fixtures';
import { CELEBRATE_DAYS, cellWord, countWord, khatmCells, khatmCount, khatmToCelebrate, khatmWords, mineWord, myJuz, readSeen, withSeen } from './khatm-board';
import { ABSENT_AFTER_DAYS, classGlance, lateCounts, lighterDaysAfter, lighterOn, STATUS_WORD, studentGlance } from './glance';
import { byJuz, byPassage, hereWord, placeOf, placesOf, stackOf } from './places';
import { findSurahs, rangeOfPick, runsOf } from './range';
import { activeWord, assignmentTitle, dueWord, goalWords, juzListWord, keptWord, refusalOf, REPORT_CHOICES, REPORT_REASONS, requestWord, roleWord, SHOW_ROWS, sharesNothing, summaryLine } from './words';
import { DEFAULT_SHOW, SHOW, SHOW_ALL, showsAll, withBits } from './types';

const TODAY = dayKey(NOW);

describe('the preview fixtures', () => {
  it('pass the same decoders as the server’s answers', () => {
    const friends = previewFriends(TODAY);
    expect(friends.friends).toHaveLength(9);
    expect(friends.incoming).toHaveLength(1);
    expect(friends.outgoing).toHaveLength(1);
    expect(friends.blocked).toHaveLength(1);
    // Everyone's summary was accepted; one keeps every switch off, so hers holds nothing.
    expect(friends.friends.filter((f) => !f.summary)).toEqual([]);
    expect(friends.friends.filter((f) => sharesNothing(f.summary)).map((f) => f.profile.displayName)).toEqual(['Khadija']);
    expect(previewFriends(TODAY, 'streak', true).friends).toHaveLength(0);
    expect(previewGroups()).toHaveLength(4);
    expect(previewGroup(TODAY).members).toHaveLength(5);
    expect(previewGroup(TODAY, true).role).toBe('member');
    expect(previewTeaching(TODAY).members.filter((m) => m.teacher)).toHaveLength(6);
    expect(previewAttending(TODAY).members).toHaveLength(2);
    const work = previewWork(TODAY);
    expect(work.assignments).toHaveLength(6);
    expect(work.done).toHaveLength(3);
    expect(work.checks).toHaveLength(5);
  });

  it('hide what a person hides', () => {
    const friends = previewFriends(TODAY).friends;
    const bilal = friends.find((f) => f.profile.displayName === 'Bilal')!.summary!;
    expect(bilal.passages).toBeUndefined();
    expect(bilal.juzKept).toBeUndefined();
    expect(bilal.sectionsKept).toBeUndefined();
    expect(bilal.juzComplete).toBeUndefined();
    expect(bilal.goal).toBeUndefined();
    expect(juzPositions(bilal)).toBeNull();
    expect(currentJuz(bilal)).toBeNull();
    expect(placeOf(bilal)).toBeNull();
    expect(bilal.noor).toBe(3900);
    expect(bilal.streak).toBe(40);
    // Left off the sections board, not shown as zero.
    const board = friendsBoard(previewFriends(TODAY, 'sections_month'), PREVIEW_ME);
    const row = board.find((r) => r.profile.displayName === 'Bilal')!;
    expect(row.metric).toBeNull();
    expect(row.rank).toBeNull();
    expect(row.text).toBe('Private');
    const khadija = friends.find((f) => f.profile.displayName === 'Khadija')!.summary!;
    expect(Object.keys(khadija).sort()).toEqual(['day', 'lastActive', 'show']);
    expect(khadija.lastActive).toBeNull();
    const aisha = friends.find((f) => f.profile.displayName === 'Aisha')!.summary!;
    expect(aisha.streak).toBeUndefined();
    expect(juzPositions(aisha)![0].complete).toBe(true);
    expect(currentJuz(aisha)).toBe(4);
  });
});

describe('boards', () => {
  it('says each figure in words', () => {
    expect(metricText('streak', 1)).toBe('1 day');
    expect(metricText('streak', 12)).toBe('12 days');
    expect(metricText('noor_week', 1340)).toBe('1,340 Noor');
    expect(metricText('sections_month', 1)).toBe('1 section');
    expect(metricText('days_week', 5)).toBe('5 of 7 days');
    expect(metricText('days_week', null)).toBe('Private');
  });

  it('ranks highest first, ties sharing a rank, hidden last, and marks the viewer', () => {
    const view = previewFriends(TODAY, 'noor_week');
    const rows = friendsBoard(view, PREVIEW_ME);
    expect(rows[0].profile.displayName).toBe('Maryam');
    expect(rows[0].rank).toBe(1);
    // Bilal and the viewer both have 310: one rank, by name.
    const tied = rows.filter((r) => r.metric === 310);
    expect(tied.map((r) => r.rank)).toEqual([2, 2]);
    expect(tied.map((r) => r.profile.displayName)).toEqual(['Bilal', 'Yousef']);
    expect(rows.filter((r) => r.you)).toHaveLength(1);
    expect(rows.find((r) => r.you)!.profile.id).toBe(PREVIEW_ME.id);
    // Khadija shares nothing: last, with no rank.
    expect(rows[rows.length - 1].rank).toBeNull();
    expect(rows[rows.length - 1].text).toBe('Private');
    expect(rows.find((r) => r.metric === 260)!.rank).toBe(4);
  });

  it('ranks a group by its own board', () => {
    const view = previewGroup(TODAY);
    const rows = boardRows(view.members, PREVIEW_ME.id, view.group.board);
    expect(rows.map((r) => r.profile.displayName)).toEqual(['Maryam', 'Bilal', 'Yousef', 'Yusuf', 'Khadija']);
    expect(rows[2].you).toBe(true);
  });
});

describe('a class at a glance', () => {
  const view = previewTeaching(TODAY);
  const work = previewWork(TODAY);
  const students = view.members.filter((m) => m.role === 'member');
  const late = lateCounts(
    work.assignments.filter((a) => a.classId === PREVIEW_IDS.teaching),
    work.done,
    students.map((s) => s.profile.id),
    TODAY,
  );
  const glance = classGlance(view.members, TODAY, late);
  const of = (name: string) => glance.students.find((s) => s.member.profile.displayName === name)!.glance;

  it('sorts each student into on track, slipped, absent or waiting', () => {
    expect(of('Yusuf').status).toBe('on_track');
    expect(of('Yusuf').reason).toBe('5 of 7 days');
    expect(of('Hamza').status).toBe('slipped');
    expect(of('Hamza').reason).toBe('1 assignment late');
    expect(of('Omar').status).toBe('absent');
    expect(of('Omar').reason).toBe('Away 6 days');
    expect(of('Zayd').status).toBe('on_track');
    expect(of('Khadija').status).toBe('waiting');
    expect(glance.counts).toEqual({ on_track: 2, slipped: 1, absent: 1, waiting: 1, paused: 1 });
  });

  it('lists those who need the teacher first, and never the teachers', () => {
    expect(glance.students.map((s) => s.member.profile.displayName)).toEqual(['Omar', 'Hamza', 'Khadija', 'Ruqayya', 'Yusuf', 'Zayd']);
  });

  it('calls a student slipped for weak sections alone, absent before slipped', () => {
    const hamza = students.find((s) => s.profile.displayName === 'Hamza')!;
    const alone = studentGlance(hamza, TODAY, 0);
    expect(slippingPassages(hamza.teacher!).length).toBeGreaterThanOrEqual(3);
    expect(alone.status).toBe('slipped');
    expect(alone.reason).toMatch(/sections slipping$/);
    const gone: MemberEntry = { ...hamza, summary: { ...hamza.summary!, lastActive: shiftDay(TODAY, -ABSENT_AFTER_DAYS) } };
    expect(studentGlance(gone, TODAY, 2).status).toBe('absent');
    const justUnder: MemberEntry = { ...hamza, summary: { ...hamza.summary!, lastActive: shiftDay(TODAY, -(ABSENT_AFTER_DAYS - 1)) } };
    expect(studentGlance(justUnder, TODAY, 0).status).toBe('slipped');
  });

  describe('lighter days', () => {
    const ruqayya = students.find((s) => s.profile.displayName === 'Ruqayya')!;
    const paused = (from: number, until: number, lastActive: number | null, over: Partial<NonNullable<MemberEntry['teacher']>> = {}): MemberEntry => ({
      ...ruqayya,
      summary: { ...ruqayya.summary!, lastActive: lastActive === null ? null : shiftDay(TODAY, lastActive) },
      teacher: { ...ruqayya.teacher!, ...over, pause: { from: shiftDay(TODAY, from), until: shiftDay(TODAY, until) } },
    });

    it('a student whose pause runs today is on lighter days, never absent', () => {
      // Five days without reciting: absent, but for the pause.
      expect(studentGlance({ ...ruqayya, teacher: { ...ruqayya.teacher!, pause: null } }, TODAY, 0)).toMatchObject({ status: 'absent', reason: 'Away 5 days' });
      expect(of('Ruqayya')).toMatchObject({ status: 'paused', awayDays: 0 });
      expect(of('Ruqayya').reason).toBe(`Until ${new Date(`${shiftDay(TODAY, 3)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' })}`);
      expect(STATUS_WORD.paused).toBe('Lighter days');
      // Its last day, the day after, and a late assignment or weak sections beside it.
      expect(studentGlance(paused(-6, 1, -7), TODAY, 0)).toMatchObject({ status: 'paused', reason: 'Until today' });
      expect(studentGlance(paused(-1, 2, -7), TODAY, 3)).toMatchObject({ status: 'paused', reason: 'Until tomorrow', late: 3 });
      expect(studentGlance(paused(0, 21, null), TODAY, 0).status).toBe('paused');
      // Nothing shared at all is still "waiting": there is nothing to stand on.
      expect(studentGlance({ ...paused(0, 3, -1), summary: null }, TODAY, 0).status).toBe('waiting');
    });

    it('the days after a pause count from its end', () => {
      // A week of lighter days ended today; last recited the day before it began.
      expect(studentGlance(paused(-7, 0, -8), TODAY, 0)).toMatchObject({ status: 'on_track', awayDays: 1 });
      // Three days back and still nothing: one short of absent, then absent.
      expect(studentGlance(paused(-10, -3, -11), TODAY, 0).awayDays).toBe(ABSENT_AFTER_DAYS);
      expect(studentGlance(paused(-10, -3, -11), TODAY, 0)).toMatchObject({ status: 'absent', reason: `Away ${ABSENT_AFTER_DAYS} days` });
      expect(studentGlance(paused(-10, -2, -11), TODAY, 0).status).not.toBe('absent');
      // Days missed before the pause began still count once it is over.
      expect(studentGlance(paused(-4, -1, -8), TODAY, 0)).toMatchObject({ status: 'absent', reason: 'Away 5 days' });
      // Recited during the pause: the lighter days before that recitation change nothing.
      expect(studentGlance(paused(-6, -1, -3), TODAY, 0).awayDays).toBe(2);
      // A pause not yet begun (tomorrow, by a phone a day ahead) is no pause today.
      expect(studentGlance(paused(1, 4, -5), TODAY, 0)).toMatchObject({ status: 'absent', awayDays: 5 });
    });

    it('counts lighter days between two days', () => {
      const pause = { from: shiftDay(TODAY, -4), until: shiftDay(TODAY, -1) };
      expect(lighterDaysAfter(pause, shiftDay(TODAY, -10), TODAY)).toBe(3);
      expect(lighterDaysAfter(pause, shiftDay(TODAY, -3), TODAY)).toBe(1);
      expect(lighterDaysAfter(pause, shiftDay(TODAY, -10), shiftDay(TODAY, -4))).toBe(1);
      expect(lighterDaysAfter(pause, shiftDay(TODAY, -1), TODAY)).toBe(0);
      expect(lighterDaysAfter(null, shiftDay(TODAY, -10), TODAY)).toBe(0);
      expect([lighterOn(pause, shiftDay(TODAY, -4)), lighterOn(pause, shiftDay(TODAY, -1)), lighterOn(null, TODAY)]).toEqual([true, false, false]);
    });
  });

  it('names weak sections once per stretch', () => {
    const runs = runsOf([1, 2, 3, 10]);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual({ start: passageRange(1).start, end: passageRange(3).end });
  });
});

describe('a student’s work', () => {
  it('is what is open for them, late first by due day', () => {
    const work = previewWork(TODAY);
    const mine = assignedWork(
      work.assignments.filter((a) => a.classId === PREVIEW_IDS.attending),
      work.done,
      PREVIEW_ME.id,
      TODAY,
    );
    expect(mine.open).toHaveLength(2);
    expect(mine.late).toHaveLength(1);
    expect(dueWord(mine.open[0].due, TODAY)).toMatch(/^Late since /);
    expect(dueWord(mine.open[1].due, TODAY)).toMatch(/^Due /);
    expect(assignmentTitle(mine.open[1])).toBe('Al-Mulk 1–15');
  });
});

describe('where friends are', () => {
  const friends = previewFriends(TODAY).friends;
  const places = placesOf(friends);

  it('places only those who show their map and have begun', () => {
    expect(places.map((p) => p.profile.displayName).sort()).toEqual(['Abdurrahman ibn Abdillah al-Qurashi', 'Aisha', 'Hamza', 'Maryam', 'Omar', 'Yusuf', 'Zayd']);
    expect(placeOf(null)).toBeNull();
  });

  it('puts each on the section they are learning', () => {
    const maryam = places.find((p) => p.profile.displayName === 'Maryam')!;
    expect(maryam.juz).toBe(28);
    expect(juzOfAyah(passageRange(maryam.passage).start)).toBe(28);
    const perJuz = byJuz(places);
    expect(perJuz.get(30)!.map((c) => c.displayName).sort()).toEqual(['Hamza', 'Omar', 'Yusuf', 'Zayd']);
    // Yusuf and Hamza have kept the same ten sections: the same node.
    const perPassage = byPassage(places);
    const shared = [...perPassage.values()].find((cards) => cards.length === 2)!;
    expect(shared.map((c) => c.displayName).sort()).toEqual(['Hamza', 'Yusuf']);
  });

  it('falls back to the first section not kept when nothing is being learnt', () => {
    const maryam = friends.find((f) => f.profile.displayName === 'Maryam')!.summary!;
    const passages = Uint8Array.from(maryam.passages!, (s) => (s === 1 ? 0 : s));
    const place = placeOf({ ...maryam, passages })!;
    expect(place.juz).toBe(28);
    expect(passages[place.passage - 1]).toBe(0);
    expect(place.passage).toBeLessThanOrEqual(TOTAL_PASSAGES);
  });

  it('shows three faces, then a count', () => {
    expect(stackOf([1, 2, 3])).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(stackOf([1, 2, 3, 4])).toEqual({ shown: [1, 2, 3], more: 1 });
    expect(stackOf([])).toEqual({ shown: [], more: 0 });
    const cards = byJuz(places).get(30)!;
    expect(hereWord(cards.slice(0, 1))).toMatch(/ is here$/);
    expect(hereWord(cards.slice(0, 2))).toMatch(/ and .* are here$/);
    expect(hereWord(cards)).toMatch(/ and 3 more are here$/);
  });
});

describe('words', () => {
  it('offers every report reason but a photo, which the app no longer shows', () => {
    expect(REPORT_CHOICES).toEqual(REPORT_REASONS.filter((r) => r !== 'photo'));
    expect(REPORT_CHOICES).not.toContain('photo');
  });

  it('turns the server’s refusals into one short line', () => {
    for (const status of ['limited', 'sharing_off', 'not_found', 'none', 'me', 'unavailable', 'full', 'closed', 'forbidden', 'bad', 'bad_day']) {
      const said = refusalOf(status, 'friend')!;
      expect(said).toBeTruthy();
      expect(said.split(' ').length).toBeLessThanOrEqual(7);
    }
    for (const status of ['ok', 'sent', 'accepted', 'joined', 'member', 'pending', 'friends', 'declined']) expect(refusalOf(status)).toBeNull();
    expect(requestWord('sent')).toBe('Request sent');
    expect(requestWord('limited')).toBeNull();
  });

  it('says only what a person shares', () => {
    const friends = previewFriends(TODAY).friends;
    const line = (name: string) => summaryLine(friends.find((f) => f.profile.displayName === name)!.summary, NOW);
    expect(line('Maryam')).toBe('12 day streak · Done today · 70 sections · 2 juz');
    expect(line('Aisha')).not.toMatch(/streak|today/i);
    // Bilal keeps what he has memorized private: no sections, no juz, in any line.
    expect(line('Bilal')).toBe('40 day streak');
    expect(line('Khadija')).toBe('');
    expect(keptWord({ sectionsKept: 1, juzComplete: 0 })).toBe('1 section');
  });

  it('reads an old summary as nothing today', () => {
    const omar = previewFriends(TODAY).friends.find((f) => f.profile.displayName === 'Omar')!.summary!;
    // Read as nothing today, and so not said at all: never "Not yet today", never a zero streak.
    expect(summaryLine({ ...omar, today: 'done' }, NOW)).not.toMatch(/today|^0| 0 /i);
    expect(summaryLine({ ...omar, streak: 0 }, NOW)).not.toMatch(/streak/);
    expect(activeWord(omar.lastActive, TODAY)).toBe('Active 6 days ago');
    expect(activeWord(TODAY, TODAY)).toBe('Active today');
    expect(activeWord(shiftDay(TODAY, -1), TODAY)).toBe('Active yesterday');
    expect(activeWord(null, TODAY)).toBeNull();
  });

  it('names a goal and how far along it is', () => {
    const view = previewGroup(TODAY);
    const goal = goalWords(view.group, view.goal)!;
    expect(goal.title).toBe('Keep Juz 30');
    expect(goal.detail).toBe('2 of 4 there');
    expect(goal.share).toBeCloseTo(127 / 156);
    expect(goal.by).toMatch(/^By /);
    const together = goalWords({ goalJuz: null, goalSections: 200, goalDate: null }, { kind: 'sections', needed: 200, kept: 250 })!;
    expect(together.title).toBe('200 sections together');
    expect(together.share).toBe(1);
    expect(goalWords({ goalJuz: null, goalSections: null, goalDate: null }, null)).toBeNull();
    expect(juzListWord([30])).toBe('Juz 30');
    expect(juzListWord([30, 29])).toBe('Juz 29–30');
    expect(juzListWord([1, 29, 30])).toBe('Juz 1, 29, 30');
    expect(juzListWord([1, 2, 29, 30])).toBe('4 juz');
  });

  it('names roles by the kind of group', () => {
    expect(roleWord('owner', 'class')).toBe('Teacher');
    expect(roleWord('admin', 'class')).toBe('Assistant');
    expect(roleWord('member', 'class')).toBe('Student');
    expect(roleWord('admin', 'group')).toBe('Admin');
  });
});

describe('a group khatm', () => {
  const view = previewKhatm(PREVIEW_IDS.group, TODAY)!;
  const open = view.open!;

  it('is 30 cells: read, taken or open', () => {
    const cells = khatmCells(open);
    expect(cells).toHaveLength(30);
    expect(cells.map((c) => c.juz)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(khatmCount(open)).toEqual({ read: 13, taken: 7, open: 10, share: 13 / 30 });
    expect(cells[18]).toEqual({ juz: 19, state: 'open', mine: false, who: null });
    // Read by someone who left: read, with no name.
    expect(cells[17]).toEqual({ juz: 18, state: 'read', mine: false, who: null });
    expect(cellWord(cells[17])).toBe('Juz 18, read');
    expect(cellWord(cells[18])).toBe('Juz 19, open');
    expect(cellWord(cells[12])).toBe('Juz 13, taken by Maryam');
    expect(cellWord(cells[13])).toBe('Juz 14, yours, not read yet');
    expect(cellWord(cells[1])).toBe('Juz 2, yours, read');
  });

  it('says the count, the time left and what is the viewer’s', () => {
    expect(khatmWords(open, TODAY)).toEqual({ count: '13 of 30', left: '12 days left' });
    expect(khatmWords({ ...open, finishBy: TODAY }, TODAY).left).toBe('Last day');
    expect(khatmWords({ ...open, finishBy: shiftDay(TODAY, -1) }, TODAY).left).toBe('Past its day');
    expect(khatmWords({ ...open, finishBy: null }, TODAY).left).toBeNull();
    expect(myJuz(open)).toEqual({ toRead: [14, 17], read: [2, 6, 10] });
    expect(mineWord(open)).toBe('Yours: Juz 14 and 17');
    expect(mineWord({ ...open, juz: [] })).toBeNull();
  });

  it('hides classmates’ names where a class hides them', () => {
    const attending = previewKhatm(PREVIEW_IDS.attending, TODAY)!.open!;
    const cells = khatmCells(attending);
    expect(cells.filter((c) => c.state !== 'open' && !c.mine && !c.who)).toHaveLength(4);
    expect(cells[6].mine).toBe(true);
    expect(previewKhatm(PREVIEW_IDS.teaching, TODAY)).toEqual({ count: 0, staff: true, open: null, last: null });
  });

  it('drops a juz listed twice or out of range, and reads nonsense as nothing', () => {
    const id = '00000000-0000-4000-8000-000000000401';
    const read = readGroupKhatm({ count: 1, staff: false, open: { id, juz: [{ juz: 3, done: true }, { juz: 3, done: false }, { juz: 31 }, { juz: 0 }, 'x', { juz: 4, mine: true }] } })!;
    expect(read.open!.juz).toEqual([
      { juz: 3, done: true, mine: false, who: null },
      { juz: 4, done: false, mine: true, who: null },
    ]);
    expect(readGroupKhatm(null)).toBeNull();
    expect(readGroupKhatm({ open: { id: 'nope' } })).toEqual({ count: 0, staff: false, open: null, last: null });
  });

  it('celebrates a finished khatm once, and only for a while', () => {
    const done = previewKhatm(PREVIEW_IDS.group, TODAY, { finished: true })!;
    expect(done.open).toBeNull();
    expect(done.count).toBe(3);
    const id = done.last!.id;
    expect(khatmToCelebrate(done, [], TODAY)).toBe(id);
    expect(khatmToCelebrate(done, withSeen([], id), TODAY)).toBeNull();
    expect(khatmToCelebrate(done, [], shiftDay(TODAY, CELEBRATE_DAYS))).toBe(id);
    expect(khatmToCelebrate(done, [], shiftDay(TODAY, CELEBRATE_DAYS + 1))).toBeNull();
    // The one going has an older last khatm: nothing to celebrate.
    expect(khatmToCelebrate(view, [], TODAY)).toBeNull();
    expect(readSeen('["a","b",3]')).toEqual(['a', 'b']);
    expect(readSeen('not json')).toEqual([]);
    expect(readSeen(null)).toEqual([]);
    expect(withSeen(['a', 'b'], 'a')).toEqual(['b', 'a']);
    expect(countWord(1)).toBe('1 khatm together');
    expect(countWord(3)).toBe('3 khatms together');
  });
});

describe('the sharing switches', () => {
  it('cover every bit exactly once', () => {
    expect(SHOW_ROWS.reduce((sum, row) => sum + row.bits, 0)).toBe(SHOW_ALL);
    expect(SHOW_ROWS.reduce((mask, row) => mask | row.bits, 0)).toBe(SHOW_ALL);
  });

  it('turn what is memorized off as one: the map and the totals together', () => {
    const memorized = SHOW_ROWS.find((row) => row.key === 'memorized')!;
    expect(memorized.bits).toBe(SHOW.map | SHOW.kept);
    const off = withBits(DEFAULT_SHOW.friends, memorized.bits, false);
    expect(off & SHOW.map).toBe(0);
    expect(off & SHOW.kept).toBe(0);
    expect(off & SHOW.streak).toBe(SHOW.streak);
    expect(showsAll(off, memorized.bits)).toBe(false);
    // Half on (an old row with the map bit but not the totals) reads as off, and turning it on sets both.
    expect(showsAll(SHOW.map, memorized.bits)).toBe(false);
    expect(showsAll(withBits(SHOW.map, memorized.bits, true), memorized.bits)).toBe(true);
    expect(withBits(SHOW_ALL, SHOW_ALL, false)).toBe(0);
  });

  it('default to friends seeing everything', () => {
    expect(DEFAULT_SHOW.friends).toBe(SHOW_ALL);
    expect(showsAll(DEFAULT_SHOW.groups, SHOW.map | SHOW.kept | SHOW.noor)).toBe(true);
    expect(DEFAULT_SHOW.groups & SHOW.minutes).toBe(0);
  });
});

describe('choosing a stretch', () => {
  it('finds a surah by number or name', () => {
    expect(findSurahs('67')[0].n).toBe(67);
    expect(findSurahs('mulk')[0].n).toBe(67);
    expect(findSurahs('al mulk')[0].n).toBe(67);
    expect(findSurahs('Al-Baqara')[0].n).toBe(2);
    expect(findSurahs('baq')[0].n).toBe(2);
    expect(findSurahs('')).toEqual([]);
    expect(findSurahs('zzzz')).toEqual([]);
    expect(findSurahs('1').length).toBeGreaterThan(1);
    expect(findSurahs('1')[0].n).toBe(1);
  });

  it('gives the whole surah or the ayahs asked for, and nothing for a stretch that is not one', () => {
    const mulk = surahRange(67);
    expect(rangeOfPick(67)).toEqual(mulk);
    expect(rangeOfPick(67, '1', '15')).toEqual({ start: mulk.start, end: mulk.start + 14 });
    expect(rangeOfPick(67, '16', '')).toEqual({ start: mulk.start + 15, end: mulk.end });
    expect(rangeOfPick(67, '', '5')).toEqual({ start: mulk.start, end: mulk.start + 4 });
    expect(rangeOfPick(67, '20', '10')).toBeNull();
    expect(rangeOfPick(67, '0', '10')).toBeNull();
    expect(rangeOfPick(67, '1', '31')).toBeNull();
    expect(rangeOfPick(67, 'x', '3')).toBeNull();
    expect(rangeOfPick(null)).toBeNull();
    expect(rangeOfPick(115)).toBeNull();
  });
});

describe('the friends board’s lines', () => {
  const view = previewFriends(TODAY);
  const summaryOf = (name: string) => view.friends.find((f) => f.profile.displayName === name)!.summary;

  it('say what the figure does not, never a zero or a “not yet”', () => {
    expect(boardLine('noor_week', summaryOf('Maryam'), NOW)).toBe('Done today');
    expect(boardLine('sections_month', summaryOf('Maryam'), NOW)).toMatch(/sections/);
    expect(boardLine('days_week', summaryOf('Maryam'), NOW)).toBe('12 day streak');
    // Omar: no streak, not yet today: what he keeps instead.
    expect(boardLine('noor_week', summaryOf('Omar'), NOW)).toMatch(/section/);
    expect(boardLine('days_week', summaryOf('Omar'), NOW)).not.toMatch(/^0|Not yet/);
    // Everything hidden, or nothing come yet: no line (the row shows the handle).
    expect(boardLine('noor_week', summaryOf('Khadija'), NOW)).toBeNull();
    expect(boardLine('streak', null, NOW)).toBeNull();
  });

  it('count only friends who share that they recited today', () => {
    const names = circleOf(view, NOW).filter((c) => c.recited).map((c) => c.profile.displayName);
    expect(names).toEqual(expect.arrayContaining(['Maryam', 'Yusuf', 'Zayd']));
    expect(names).not.toContain('Khadija');
    expect(names).not.toContain('Omar');
    expect(names).not.toContain('Hamza');
  });
});
