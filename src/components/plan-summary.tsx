import type { SFSymbol } from 'expo-symbols';

import { contrastLine, FIRMS_UP, windowWords } from '@/lib/estimate-words';
import type { PlanSummary, Window } from '@/lib/plan';
import { estimateFirm } from '@/lib/shown';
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

/**
 * The finish in words, as a window (lib/estimate-words): "Finish around March–May 2027". The
 * detail says how sure: the recent pace against every day when they differ, "Estimate firms up
 * after a couple of weeks" while there is little history, else how long from now.
 */
export function finishRow(window: Window, firm: boolean, now: number): { title: string; detail: string } | null {
  const words = windowWords(window, now);
  if (words === null || window.point === null) return null;
  const title = /^(Around|In) /.test(words) ? `Finish ${words.charAt(0).toLowerCase()}${words.slice(1)}` : `Finish ${words}`;
  const detail = !estimateFirm({ firm }) ? `${FIRMS_UP}.` : (contrastLine(window, now) ?? `That is ${howLong(now, window.point)} from now.`);
  return { title, detail };
}

/** The plan in words, one row per fact, shared by every view of the plan so they always say the same thing. */
export function planRows(plan: PlanSummary, now: number, estimate?: { window: Window; firm: boolean }): PlanRow[] {
  const fresh = plan.maintaining
    ? { title: 'Keeping what you know', detail: 'Nothing new to memorize in this plan.' }
    : plan.slowed === 'paused'
      ? { title: 'New memorization is paused', detail: 'Review what slipped first.' }
      : plan.newLater
        ? { title: 'New lines once review eases', detail: 'Review comes first for now.' }
        : plan.weekLines === 0
          ? { title: 'No time left for new lines', detail: 'Add minutes to start.' }
          : {
              title:
                plan.lines === 0
                  ? `About ${plan.weekLines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a week`
                  : `About ${plan.lines} ${plan.relearning ? 'lines to relearn' : 'new lines'} a day`,
              detail:
                plan.slowed === 'halved'
                  ? 'Halved while some is shaky.'
                  : plan.relearning
                    ? 'Forgotten lines come back first.'
                    : 'A mushaf page has 15 lines.',
            };

  const finish = plan.maintaining
    ? null
    : plan.finishAt === null
      ? {
          title: 'Review fills your day first',
          detail: plan.minimumMinutes
            ? `About ${plan.minimumMinutes} min a day reaches the end.`
            : 'Add minutes or days.',
        }
      : ((estimate && finishRow(estimate.window, estimate.firm, now)) ?? { title: `Finish around ${monthYear(plan.finishAt)}`, detail: `That is ${howLong(now, plan.finishAt)} from now.` });

  const rows: PlanRow[] = [
    {
      symbol: 'calendar',
      title: plan.days === 7 ? 'Every day' : `${plan.days} ${plan.days === 1 ? 'day' : 'days'} a week`,
      detail: plan.days === 7 ? 'No rest days.' : 'Rest days never break your streak.',
    },
    { symbol: 'leaf.fill', ...fresh, warn: plan.slowed === 'paused' || (!plan.maintaining && plan.weekLines === 0 && !plan.newLater) },
  ];
  if (plan.hasReview) {
    rows.push({
      symbol: 'arrow.triangle.2.circlepath',
      title: `Everything comes round every ${plan.cycle} days`,
      // "Some will slip" only when something will (lib/plan `slipping`); a missed date alone has its own card.
      detail: plan.slipping
        ? 'Add minutes, or some will slip.'
        : 'Weaker ones come round sooner.',
      warn: plan.slipping,
    });
  }
  if (finish) rows.push({ symbol: 'flag.fill', ...finish, warn: plan.finishAt === null });
  return rows;
}
