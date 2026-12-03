import { dayKey, shiftDay } from '@/lib/strength';
import { NOW } from '@/lib/testing';

import { PREVIEW_IDS, previewTeaching, previewWeek, previewWork } from './fixtures';
import { classGlance, lateCounts } from './glance';
import type { MemberEntry } from './decode';
import { classReport, firstName, lighterDays, rangeWord, readClassWeek, reportText, sectionsLine, sortReport, trendLine, weekLine, weekTotals } from './report';

const TODAY = dayKey(NOW);
const view = previewTeaching(TODAY);
const work = previewWork(TODAY);
const assignments = work.assignments.filter((a) => a.classId === PREVIEW_IDS.teaching);
const week = previewWeek(TODAY);
const report = classReport(view.members, week, assignments, work.done);
const of = (name: string) => report.students.find((s) => s.member.profile.displayName === name)!;

describe('reading the server’s week', () => {
  it('keeps each student’s days, one a day, and drops what is malformed', () => {
    const id = '00000000-0000-4000-8000-000000000003';
    const read = readClassWeek({
      today: TODAY,
      students: [
        { id, days: [{ day: TODAY, recited: true, minutes: 12, sections: 1 }, { day: TODAY, recited: true, minutes: 99 }, { day: 'soon' }, { day: shiftDay(TODAY, -1), minutes: 5000, sections: -1 }] },
        { id: 'nope', days: [] },
        7,
      ],
    })!;
    expect([...read.students.keys()]).toEqual([id]);
    expect(read.students.get(id)).toEqual([
      { day: TODAY, recited: true, minutes: 12, sections: 1 },
      { day: shiftDay(TODAY, -1), recited: false, minutes: 0, sections: 0 },
    ]);
    expect(readClassWeek({ today: 'now' })).toBeNull();
    expect(readClassWeek(null)).toBeNull();
  });

  it('cuts a week as the seven days ending on a day', () => {
    const days = [0, 6, 7, 13, 14].map((d) => ({ day: shiftDay(TODAY, -d), recited: true, minutes: 10, sections: 1 }));
    expect(weekTotals(days, TODAY)).toEqual({ days: 2, minutes: 20, sections: 2 });
    expect(weekTotals(days, shiftDay(TODAY, -7))).toEqual({ days: 2, minutes: 20, sections: 2 });
    expect(weekTotals([{ day: TODAY, recited: false, minutes: 0, sections: 0 }], TODAY).days).toBe(0);
  });
});

describe('the class’s week', () => {
  it('is the last seven days beside the seven before, per student', () => {
    expect(report.to).toBe(TODAY);
    expect(report.from).toBe(shiftDay(TODAY, -6));
    expect(of('Yusuf').thisWeek).toEqual({ days: 5, minutes: 70, sections: 4 });
    expect(of('Yusuf').lastWeek).toEqual({ days: 4, minutes: 56, sections: 3 });
    expect(of('Yusuf').trend).toBe('up');
    expect(of('Omar').thisWeek.days).toBe(1);
    expect(of('Omar').lastWeek.days).toBe(5);
    expect(of('Omar').trend).toBe('down');
    expect(of('Khadija').thisWeek).toEqual({ days: 0, minutes: 0, sections: 0 });
    expect(of('Khadija').trend).toBe('same');
  });

  it('stands each student exactly as the class page does', () => {
    const students = view.members.filter((m) => m.role === 'member').map((m) => m.profile.id);
    const glance = classGlance(view.members, TODAY, lateCounts(assignments, work.done, students, TODAY));
    expect(report.counts).toEqual(glance.counts);
    for (const { member, glance: g } of glance.students) {
      expect(report.students.find((s) => s.member.profile.id === member.profile.id)!.glance).toEqual(g);
    }
    // And in the same order: who needs the teacher first.
    expect(report.students.map((s) => s.glance.status)).toEqual(['absent', 'slipped', 'waiting', 'paused', 'on_track', 'on_track']);
    expect(report.attention.map((s) => s.member.profile.displayName)).toEqual(['Omar', 'Hamza']);
  });

  it('counts assignments that fell due this week, and which of those are done', () => {
    // Hamza's own was due two days ago and is open; the class's is due in three days (not yet due).
    expect([of('Hamza').due, of('Hamza').done]).toEqual([1, 0]);
    expect([of('Yusuf').due, of('Yusuf').done]).toEqual([0, 0]);
    const dueToday = assignments.map((a) => (a.studentId === null ? { ...a, due: TODAY } : a));
    const again = classReport(view.members, week, dueToday, work.done);
    const yusuf = again.students.find((s) => s.member.profile.displayName === 'Yusuf')!;
    expect([yusuf.due, yusuf.done]).toEqual([1, 1]);
    const omar = again.students.find((s) => s.member.profile.displayName === 'Omar')!;
    expect([omar.due, omar.done]).toEqual([1, 0]);
  });

  it('adds the class up', () => {
    expect(report.thisWeek.sections).toBe(report.students.reduce((n, s) => n + s.thisWeek.sections, 0));
    expect(sectionsLine(report)).toBe(`${report.thisWeek.sections} sections memorized, ${report.lastWeek.sections} last week`);
    expect(rangeWord(report)).toBe('Nov 10 to Nov 16');
  });

  it('sorts three ways', () => {
    expect(sortReport(report.students, 'name').map((s) => s.member.profile.displayName)).toEqual(['Hamza', 'Khadija', 'Omar', 'Ruqayya', 'Yusuf', 'Zayd']);
    expect(sortReport(report.students, 'days')[0].member.profile.displayName).toBe('Yusuf');
    expect(sortReport(report.students, 'attention')[0].member.profile.displayName).toBe('Omar');
  });

  it('judges standing by the day it is given, the weeks by the server’s', () => {
    const later = classReport(view.members, week, assignments, work.done, shiftDay(TODAY, 5));
    expect(later.to).toBe(TODAY);
    expect(later.counts.absent).toBeGreaterThan(report.counts.absent);
  });
});

describe('lighter days in the week', () => {
  const ruqayya = view.members.find((m) => m.profile.displayName === 'Ruqayya')!;
  const days = (ago: number[]) => ago.map((d) => ({ day: shiftDay(TODAY, -d), recited: true, minutes: 10, sections: 0 }));
  const withPause = (from: number, until: number, recited: number[], glanceDay = TODAY) => {
    const member: MemberEntry = {
      ...ruqayya,
      summary: { ...ruqayya.summary!, lastActive: recited.length ? shiftDay(TODAY, -Math.min(...recited)) : null },
      teacher: { ...ruqayya.teacher!, pause: { from: shiftDay(TODAY, from), until: shiftDay(TODAY, until) } },
    };
    const one = readClassWeek({ today: TODAY, students: [{ id: member.profile.id, days: days(recited) }] })!;
    return classReport([member], one, [], [], glanceDay).students[0];
  };

  it('a paused student is on lighter days in the report as on the class page, and is not "see first"', () => {
    expect(of('Ruqayya').glance.status).toBe('paused');
    expect(report.counts.paused).toBe(1);
    expect(report.attention.map((s) => s.member.profile.displayName)).not.toContain('Ruqayya');
  });

  it('a lighter day with nothing recited is not a missed day', () => {
    // Recited the two days before the pause; the five lighter days since are out of the week.
    expect([of('Ruqayya').thisWeek.days, of('Ruqayya').lighter, of('Ruqayya').lighterBefore]).toEqual([2, 5, 0]);
    expect(weekLine(of('Ruqayya'))).toBe('2 of 2 days · 5 lighter days · 24 min');
    expect(trendLine(of('Ruqayya'))).toBe('Lighter days this week');
    // Without the pause the same days are five missed.
    const plain = classReport([{ ...ruqayya, teacher: { ...ruqayya.teacher!, pause: null } }], week, [], []).students[0];
    expect([plain.glance.status, weekLine(plain), plain.trend]).toEqual(['absent', '2 of 7 days · 24 min', 'down']);
    // Missed two of two open days? No: none missed this week, three last week.
    expect(of('Ruqayya').trend).toBe('up');
  });

  it('a lighter day that was recited is a recited day like any other', () => {
    const s = withPause(-4, 3, [0, 2, 6]);
    expect([s.thisWeek.days, s.lighter]).toEqual([3, 3]);
    expect(weekLine(s)).toBe('3 of 4 days · 3 lighter days · 30 min');
  });

  it('a whole week of lighter days says only that', () => {
    const s = withPause(-8, 2, [9, 10]);
    expect([s.lighter, s.lighterBefore]).toEqual([7, 2]);
    expect(weekLine(s)).toBe('7 lighter days');
    expect(weekLine(withPause(0, 3, [1, 2, 3, 4, 5, 6]))).toBe('6 of 6 days · 1 lighter day · 60 min');
  });

  it('days after the pause ends count as they always did', () => {
    // Lighter days ended three days ago; nothing recited since: three missed days, said as such.
    const s = withPause(-10, -3, [11, 12]);
    expect([s.lighter, s.lighterBefore, s.thisWeek.days]).toEqual([3, 4, 0]);
    expect(weekLine(s)).toBe('0 of 4 days · 3 lighter days');
    expect(s.glance.status).toBe('absent');
    // Back and reciting: on track, and last week's lighter days are why the weeks are not compared.
    const back = withPause(-12, -7, [0, 1, 2, 4, 5, 13]);
    expect([back.glance.status, back.lighter, back.lighterBefore]).toEqual(['on_track', 0, 5]);
    expect(weekLine(back)).toBe('5 of 7 days · 50 min');
    expect(trendLine(back)).toBe('Lighter days last week');
  });

  it('counts only the seven days it is asked about', () => {
    const pause = { from: shiftDay(TODAY, -9), until: shiftDay(TODAY, -4) };
    expect(lighterDays([], TODAY, pause)).toBe(2);
    expect(lighterDays([], shiftDay(TODAY, -7), pause)).toBe(3);
    expect(lighterDays(days([5, 6]), TODAY, pause)).toBe(0);
    expect(lighterDays([{ day: shiftDay(TODAY, -5), recited: false, minutes: 0, sections: 0 }], TODAY, pause)).toBe(2);
    expect(lighterDays([], TODAY, null)).toBe(0);
  });
});

describe('the words', () => {
  it('says a week in a line, leaving out what is nothing', () => {
    expect(weekLine(of('Yusuf'))).toBe('5 of 7 days · 70 min · 4 sections');
    expect(weekLine(of('Hamza'))).toBe('4 of 7 days · 56 min · 0 of 1 done');
    expect(weekLine(of('Khadija'))).toBe('0 of 7 days');
    expect(trendLine(of('Yusuf'))).toBe('1 day more than last week');
    expect(trendLine(of('Omar'))).toBe('4 days fewer than last week');
    expect(trendLine(of('Khadija'))).toBe('Same as last week');
  });

  it('shares first names or handles only, and no ratings or weak sections', () => {
    const text = reportText(report, view.group.name);
    expect(text.split('\n')[0]).toBe('Sunday class: Nov 10 to Nov 16');
    expect(text).toContain('2 on track, 1 slipped, 1 absent, 1 waiting, 1 on lighter days');
    expect(text).toContain('Ruqayya: Lighter days. 2 of 2 days, 5 lighter days, 24 min.');
    expect(text).toContain('Needs attention: Omar, Hamza');
    expect(text).toContain('Yusuf: On track. 5 of 7 days, 70 min, 4 sections.');
    expect(text).not.toMatch(/@|slipping|shaky|solid|forgot|weak/i);
    const named = { ...view.members[2], profile: { ...view.members[2].profile, displayName: 'Yusuf Ali Khan' } };
    expect(firstName(named)).toBe('Yusuf');
    expect(firstName({ ...named, profile: { ...named.profile, displayName: '' } })).toBe('@yusuf_k');
  });
});
