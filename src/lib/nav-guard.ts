/**
 * The one rule against a double tap opening a screen twice: the same navigation (same method, same
 * href) asked for again within REPEAT_MS is dropped. A different screen, or the same one a moment
 * later, goes through. Pure; `src/lib/router.ts` applies it to the app's router.
 */

/** Long enough to cover a quick double tap and a slide-in starting, short enough never to swallow a deliberate second visit. */
export const REPEAT_MS = 800;

export type Last = { key: string; at: number } | null;

/** A stable key for a navigation: the method and the href, whatever shape the href takes. */
export function navKey(method: string, href: unknown): string {
  return `${method} ${typeof href === 'string' ? href : stable(href)}`;
}

/** JSON with object keys sorted, so `{ pathname, params }` written in any order is one key. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** Whether to go: false for a repeat of `last` within REPEAT_MS. Returns what to remember either way. */
export function shouldNavigate(last: Last, key: string, now: number): { go: boolean; last: Last } {
  if (last && last.key === key && now - last.at >= 0 && now - last.at < REPEAT_MS) return { go: false, last };
  return { go: true, last: { key, at: now } };
}
