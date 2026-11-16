import type { SFSymbol } from 'expo-symbols';

import type { PlanSummary } from '@/lib/plan';
import { DAY_MS } from '@/lib/strength';

export const MIN_MINUTES = 10;
export const MAX_MINUTES = 300;
export const STEP = 5;

export function monthYear(time: number): string {
  return new Date(time).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** "about 5 years", "about 8 months", "a few weeks". */
function howLong(from: number, to: number): string {
  const months = Math.round((to - from) / (30.44 * DAY_MS));
  if (months < 2) return 'a few weeks';
  if (months < 18) return `about ${months} months`;
  const years = Math.round(months / 12);
  return `about ${years} years`;
}

export type PlanRow = { symbol: SFSymbol; title: string; detail: string; warn?: boolean };

/** The plan in words, one row per fact, shared by every view of the plan so they always say the same thing. */
export function planRows(plan: PlanSummary, now: number): PlanRow[] {
  const fresh = plan.maintaining
    ? { title: 'Keeping what you know', detail: 'Nothing new to memorize in this plan.' }
    : plan.slowed === 'paused'
      ? { title: 'New memorization is paused', detail: 'More than half of what you know needs repair. Review it first; new lines start by themselves.' }
      : plan.lines === 0
        ? { title: 'No time left for new lines', detail: 'Review fills your minutes. Add minutes to start memorizing.' }
        : {
            title: `About ${plan.lines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a day`,
            detail:
              plan.slowed === 'halved'
                ? 'Halved for now, because a good part of what you know is shaky.'
                : plan.relearning
                  ? 'What you have forgotten comes back first. It goes faster than new.'
                  : 'A mushaf page has 15 lines.',
          };

  const finish = plan.maintaining
    ? null
    : plan.finishAt === null
      ? {
          title: 'Review will fill your day before you finish',
          detail: plan.minimumMinutes
            ? `The more you memorize, the more there is to keep. About ${plan.minimumMinutes} minutes a day reaches the end.`
            : 'The more you memorize, the more there is to keep. Add minutes or more days.',
        }
      : { title: `Finish around ${monthYear(plan.finishAt)}`, detail: `That is ${howLong(now, plan.finishAt)} from now, if you keep to the plan.` };

  const rows: PlanRow[] = [
    {
      symbol: 'calendar',
      title: plan.days === 7 ? 'Every day' : `${plan.days} ${plan.days === 1 ? 'day' : 'days'} a week`,
      detail: plan.days === 7 ? 'No rest days.' : 'Rest days never break your streak.',
    },
    { symbol: 'leaf.fill', ...fresh, warn: plan.slowed === 'paused' || (!plan.maintaining && plan.lines === 0) },
  ];
  if (plan.hasReview) {
    rows.push({
      symbol: 'arrow.triangle.2.circlepath',
      title: `Everything comes round every ${plan.cycle} days`,
      detail: plan.overloaded
        ? 'Review does not fit in your minutes. Add minutes or some of it will slip.'
        : 'Review comes first each day. Weaker pages come round twice as often. Pages you keep solid rest for longer.',
      warn: plan.overloaded,
    });
  }
  if (finish) rows.push({ symbol: 'flag.fill', ...finish, warn: plan.finishAt === null });
  return rows;
}
