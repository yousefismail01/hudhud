/**
 * When "the app became active" should refresh anything. iOS reports `active` not only on a
 * return from the background but each time a system sheet, alert, permission prompt, Face ID,
 * Control Centre or the notification shade closes (`inactive` → `active`). Refreshing the
 * store's clock re-runs every plan figure, forecast and reason on every mounted screen, rebuilds
 * the plan and re-syncs reminders: done on each of those, it froze the app throughout.
 *
 * So: only a return from `background` counts, and even then the clock moves only when the day
 * changed or CLOCK_REFRESH_MS passed (decay over a few minutes changes nothing shown). Pure.
 */
import { dayKey } from '@/lib/strength';

export const CLOCK_REFRESH_MS = 15 * 60 * 1000;

export type AppStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';

/** True for a real return to the foreground: `active` after `background` (or after nothing known). */
export function cameBack(previous: AppStatus | null, next: AppStatus): boolean {
  return next === 'active' && (previous === 'background' || previous === null || previous === 'unknown');
}

/** Whether a return at `time` should move the store's clock, last moved at `last`. */
export function clockStale(last: number, time: number): boolean {
  return dayKey(last) !== dayKey(time) || time - last >= CLOCK_REFRESH_MS || time < last;
}
