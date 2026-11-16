import { cycleOn, dayAllowance, DEFAULT_SETTINGS, planStatus, type PlanSettings, type Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { mixedStart, simulate } from '@/lib/testing-sim';

const minutesOf = (tasks: Task[], pick: (t: Task) => boolean = () => true) => tasks.filter(pick).reduce((s, t) => s + (t.minutes ?? 0), 0);
const R: Record<string, [() => Snapshot, number]> = { small: [() => mixedStart(30, 30), 30], mid: [() => mixedStart(26, 30), 30], mid45: [() => mixedStart(26, 30), 45], ten: [() => mixedStart(21, 30), 45], large: [() => mixedStart(16, 30), 60], large45: [() => mixedStart(16, 30), 45] };

test('swing', () => {
  const out: string[] = [];
  for (const [name, [start, minutes]] of Object.entries(R)) {
    const s: PlanSettings = { ...DEFAULT_SETTINGS, minutes };
    let late = 0;
    let held = 0;
    let over = 0;
    let jumps = 0;
    let prev = 0;
    let fresh = 0;
    let lateDays = 0;
    simulate({
      start: start(),
      settings: s,
      days: 240,
      pattern: 'mixed',
      onDay: (d) => {
        if (d.day < 30) return;
        const st = planStatus(d.before, s, d.time, d.agenda);
        late += st.behind;
        if (st.behind) lateDays++;
        if (d.plan.some((t) => t.holdsNew)) held++;
        if (minutesOf(d.plan) - minutes > dayAllowance(minutes) && !d.plan.some((t) => t.longAyah)) over++;
        const c = cycleOn(d.before, s, d.time, d.agenda);
        if (prev && prev - c >= 5) jumps++;
        prev = c;
        fresh += minutesOf(d.plan, (t) => t.kind === 'new');
      },
    });
    out.push(`${name} ${minutes}m days 30-239: late passage-days ${late}, days with late ${lateDays}, held-new days ${held}, over-budget ${over}, cycle drops of 5+ in a day ${jumps}, new min/day ${(fresh / 210).toFixed(1)}`);
  }
  console.log(out.join('\n'));
});
