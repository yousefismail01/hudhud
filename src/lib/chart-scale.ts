/**
 * A bar chart's value axis (Weekly insights' Progress over time, ui/trend): a top and evenly spaced ticks on round
 * numbers (1, 2 or 5 times a power of ten), at most `MAX_STEPS` steps, the top the first tick at or above the
 * largest value. So 7 days reads 0, 2, 4, 6, 8; 23 ayahs 0, 10, 20, 30; 3.4 page equivalents 0, 1, 2, 3, 4; and
 * nothing at all (every week zero) 0, 1, 2. Pure.
 */
export const MAX_STEPS = 4;

export function niceScale(max: number): { top: number; ticks: number[] } {
  const high = Number.isFinite(max) && max > 0 ? max : 2;
  // The smallest round step that covers `high` in MAX_STEPS steps or fewer.
  const rough = high / MAX_STEPS;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough - 1e-9)!;
  // Whole-number measures never get a fractional step below 1 when their largest value is whole.
  const unit = Number.isInteger(high) ? Math.max(1, step) : step;
  const steps = Math.max(1, Math.ceil(high / unit - 1e-9));
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return { top: round(steps * unit), ticks: Array.from({ length: steps + 1 }, (_, i) => round(i * unit)) };
}

/**
 * Which bars carry a date under them when there is no room for all: every `every`-th counting back from the last (the
 * week in view or this week is always named). `every` is how many bars one label needs.
 */
export function labelledBars(count: number, barWidth: number, labelWidth: number): { every: number; shown: (i: number) => boolean } {
  const every = Math.max(1, Math.ceil(labelWidth / Math.max(1, barWidth)));
  return { every, shown: (i) => (count - 1 - i) % every === 0 };
}
