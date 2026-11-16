import { assignedWork, checkAsRecitation, readAssignments, readChecks, readDone, unappliedChecks } from './assignments';

const CLASS = '11111111-1111-4111-8111-111111111111';
const SAM = '22222222-2222-4222-8222-222222222222';
const SARA = '33333333-3333-4333-8333-333333333333';
const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;

const rows = [
  { id: id(1), class_id: CLASS, student_id: SAM, memorize_from: 6222, memorize_to: 6236, review_from: null, review_to: null, due: '2026-11-20', note: ' Slowly\n', created_at: '2026-11-15T10:00:00Z' },
  { id: id(2), class_id: CLASS, student_id: null, memorize_from: null, memorize_to: null, review_from: 6205, review_to: 6221, due: '2026-11-18', note: null, created_at: '2026-11-15T10:00:00Z' },
  { id: id(3), class_id: CLASS, student_id: SARA, memorize_from: 1, memorize_to: 7, review_from: null, review_to: null, due: null, note: null, created_at: '2026-11-14T10:00:00Z' },
  { id: id(4), class_id: CLASS, student_id: SAM, memorize_from: 9000, memorize_to: 9001, review_from: null, review_to: null, due: null, note: null, created_at: '2026-11-14T10:00:00Z' },
  { id: 'nope', class_id: CLASS },
];

describe('assignments', () => {
  it('reads rows, dropping malformed ones', () => {
    const list = readAssignments(rows);
    expect(list.map((a) => a.id)).toEqual([id(1), id(2), id(3)]);
    expect(list[0]).toMatchObject({ memorize: { start: 6222, end: 6236 }, review: null, due: '2026-11-20', note: 'Slowly', createdDay: '2026-11-15' });
  });

  it("gives a student's open work, soonest due first, without others' or what is done", () => {
    const list = readAssignments(rows);
    const done = readDone([{ assignment_id: id(1), student_id: SARA, done_on: '2026-11-16' }]);
    const work = assignedWork(list, done, SAM, '2026-11-19');
    expect(work.open.map((a) => a.id)).toEqual([id(2), id(1)]);
    expect(work.memorize).toEqual([{ start: 6222, end: 6236 }]);
    expect(work.review).toEqual([{ start: 6205, end: 6221 }]);
    expect(work.late.map((a) => a.id)).toEqual([id(2)]);
    const after = assignedWork(list, readDone([{ assignment_id: id(1), student_id: SAM, done_on: '2026-11-16' }]), SAM, '2026-11-19');
    expect(after.memorize).toEqual([]);
  });

  it("turns a teacher's check into a recitation to record", () => {
    const checks = readChecks([
      { id: id(5), class_id: CLASS, student_id: SAM, teacher_id: null, day: '2026-11-16', ayah_from: 6222, ayah_to: 6236, rating: 'shaky', note: 'Ayah 14', applied_on: null },
      { id: id(6), class_id: CLASS, student_id: SAM, teacher_id: null, day: '2026-11-15', ayah_from: 1, ayah_to: 7, rating: 'solid', note: null, applied_on: '2026-11-15' },
      { id: id(7), class_id: CLASS, student_id: SAM, day: '2026-11-15', ayah_from: 1, ayah_to: 7, rating: 'excellent' },
    ]);
    expect(checks).toHaveLength(2);
    expect(unappliedChecks(checks, SAM).map((c) => c.id)).toEqual([id(5)]);
    expect(checkAsRecitation(checks[0])).toEqual({ range: { start: 6222, end: 6236 }, rating: 'shaky', day: '2026-11-16' });
  });
});
