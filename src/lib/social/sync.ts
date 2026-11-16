/**
 * One upload: builds the summary and the last two days' activity from the
 * store's values, sends only what changed since the last success, and says
 * what the uploader should do next. Pure apart from the client it is given.
 */
import { putSummary, recordActivity, type Result, type PutStatus, type SocialClient } from './api';
import { buildSummary, recentActivity, type SummaryInput } from './summary';
import type { Outcome } from './uploader';

/** What was last sent successfully, by content: the summary's and each day's activity. */
export type Sent = { summary: string | null; activity: Record<string, string> };
export const NOTHING_SENT: Sent = { summary: null, activity: {} };

function next(result: Result<PutStatus>): Outcome | 'ok' {
  if (!result.ok) return 'retry';
  if (result.value === 'ok') return 'ok';
  // Sharing went off elsewhere, or the data was refused: do not hammer the server.
  return 'stop';
}

export async function syncOnce(client: SocialClient, input: SummaryInput, sent: Sent): Promise<{ outcome: Outcome; sent: Sent }> {
  let state = sent;
  const summary = buildSummary(input);
  const key = JSON.stringify(summary);
  if (key !== state.summary) {
    const outcome = next(await putSummary(client, summary));
    if (outcome !== 'ok') return { outcome, sent: state };
    state = { ...state, summary: key };
  }
  // Days with nothing recited are not sent: no row is the same as an empty one.
  for (const activity of recentActivity(input).filter((a) => a.recited)) {
    const dayKey = JSON.stringify(activity);
    if (state.activity[activity.day] === dayKey) continue;
    const outcome = next(await recordActivity(client, activity));
    if (outcome !== 'ok') return { outcome, sent: state };
    // Remember the last few days only.
    const days = { ...state.activity, [activity.day]: dayKey };
    state = { ...state, activity: Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).slice(-3)) };
  }
  return { outcome: 'done', sent: state };
}
