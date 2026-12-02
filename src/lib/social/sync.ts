/**
 * One upload: builds the summary and each recent day's activity from the store's values, sends only what changed
 * since the server last acknowledged it, and says what the uploader should do next. Pure apart from the client.
 *
 * The days: every day of the last ACTIVITY_DAYS (the whole calendar month) is worked out on every run and compared
 * with what the server acknowledged (lib/social/ledger), so an entry deleted or corrected on the phone reaches
 * friends however it came about, and an upload that failed (offline) goes again on the next run. One put_activity
 * call carries every day that differs. A server from before put_activity is sent today and yesterday the old way.
 */
import { dayKey, shiftDay } from '@/lib/strength';

import { putActivity, putPause, putSummary, recordActivity, type Result, type PutStatus, type SocialClient } from './api';
import { acknowledge, ACTIVITY_DAYS, type Ledger, observe, oldestDay, pendingDays, reissue, uploadOf } from './ledger';
import { activityWindow, buildPause, buildSummary, type SummaryInput } from './summary';
import type { Outcome } from './uploader';

/**
 * What was last sent successfully this session, by content: the summary's, each day's activity sent the old way (to
 * a server without put_activity), and a student's lighter days (absent: not sent yet). The days sent the new way
 * are the ledger's.
 */
export type Sent = { summary: string | null; activity: Record<string, string>; pause?: string };
export const NOTHING_SENT: Sent = { summary: null, activity: {} };

export type SyncResult = { outcome: Outcome; sent: Sent; ledger: Ledger };

function next(result: Result<PutStatus>): Outcome | 'ok' {
  if (!result.ok) return 'retry';
  if (result.value === 'ok') return 'ok';
  // Sharing went off elsewhere, or the data was refused: do not hammer the server.
  return 'stop';
}

/** Today and yesterday the old way (highest value wins), for a server from before put_activity. */
async function sendOldWay(client: SocialClient, input: SummaryInput, sent: Sent): Promise<{ outcome: Outcome | 'ok'; sent: Sent }> {
  let state = sent;
  const today = dayKey(input.now);
  // Days with nothing recited are not sent: no row is the same as an empty one.
  for (const { activity } of activityWindow(input, 2).filter((d) => d.activity.recited)) {
    const key = JSON.stringify(activity);
    if (state.activity[activity.day] === key) continue;
    const result = await recordActivity(client, activity);
    // An earlier day the server will not take (before sharing began, by the server's date) is let go, and today still goes up.
    const letGo = result.ok && result.value === 'bad_day' && activity.day !== today;
    const outcome = letGo ? 'ok' : next(result);
    if (outcome !== 'ok') return { outcome, sent: state };
    const days = { ...state.activity, [activity.day]: key };
    state = { ...state, activity: Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).slice(-3)) };
  }
  return { outcome: 'ok', sent: state };
}

export async function syncOnce(client: SocialClient, input: SummaryInput, sent: Sent, ledger: Ledger): Promise<SyncResult> {
  let state = sent;
  const today = dayKey(input.now);
  // What the days are now, recorded before anything is sent: a change is dated when it is seen, even offline.
  // A day first seen before yesterday is the server's already (lib/social/ledger `held`): only today and yesterday are new.
  let book = observe(ledger, activityWindow(input, ACTIVITY_DAYS), input.now, oldestDay(today), shiftDay(today, -1));
  const summary = buildSummary(input);
  const key = JSON.stringify(summary);
  if (key !== state.summary) {
    const outcome = next(await putSummary(client, summary));
    if (outcome !== 'ok') return { outcome, sent: state, ledger: book };
    state = { ...state, summary: key };
  }
  const pending = pendingDays(book);
  if (pending.length > 0) {
    const result = await putActivity(client, book.device, pending.map((day) => uploadOf(book.days[day])));
    if (!result.ok) return { outcome: 'retry', sent: state, ledger: book };
    const answer = result.value;
    if (answer.status !== 'ok') {
      if (answer.status !== 'unsupported') return { outcome: 'stop', sent: state, ledger: book };
      const old = await sendOldWay(client, input, state);
      state = old.sent;
      if (old.outcome !== 'ok') return { outcome: old.outcome, sent: state, ledger: book };
    } else {
      let stop = false;
      let again = false;
      for (const day of pending) {
        const word = answer.days[day];
        if (word === 'ok') book = acknowledge(book, day);
        else if (word === 'stale') {
          // The server holds a newer revision from this id (a copy of this phone): go again above it.
          book = reissue(book, day, input.now);
          again = true;
        } else if (word === 'bad_day' && day === today) {
          // Today refused: the phone's clock is wrong. Do not hammer the server.
          stop = true;
        } else if (word === 'bad_day' || word === 'bad') {
          // An older day the server will not take (a rise outside the recent days, before sharing began): let go,
          // not asked again until its figures change.
          book = acknowledge(book, day);
        } else again = true;
      }
      if (stop) return { outcome: 'stop', sent: state, ledger: book };
      if (again) return { outcome: 'retry', sent: state, ledger: book };
    }
  }
  // A student's lighter days, for their teachers: last, so nothing above ever waits on it. Once a session even
  // when there are none, since a pause ended elsewhere (or while offline) must be cleared. Nobody else sends it.
  if (input.forTeacher) {
    const pause = buildPause(input);
    const key = JSON.stringify(pause);
    if (key !== state.pause) {
      const result = await putPause(client, pause);
      if (!result.ok) return { outcome: 'retry', sent: state, ledger: book };
      if (result.value === 'sharing_off') return { outcome: 'stop', sent: state, ledger: book };
      // Kept, not a student after all, refused, or a server from before the function: none is asked again until it changes.
      state = { ...state, pause: key };
    }
  }
  return { outcome: 'done', sent: state, ledger: book };
}
