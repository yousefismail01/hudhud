/**
 * One press per tap: a control ignores a second press of itself within PRESS_GAP_MS, so a quick
 * double tap never runs an action twice (a second recitation saved, two extras added, a sheet
 * choice applied twice, a request sent twice). Steppers, where rapid taps are the point, opt out.
 * Pure; `useGuardedPress` (src/ui/press-guard.ts) applies it to each control.
 */
export const PRESS_GAP_MS = 500;

/** Whether a press at `now` goes, the last accepted press having been at `last` (0 for none). */
export function pressGoes(last: number, now: number): boolean {
  return last === 0 || now - last >= PRESS_GAP_MS || now < last;
}
