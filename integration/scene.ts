/**
 * Scenes the scenarios share, each built with the app's own calls: sharing on,
 * two people made friends, a reciter's phone (a snapshot, a log) uploaded the
 * way the app uploads it.
 */
import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import * as api from '@/lib/social/api';
import { buildSummary, type Summary, type SummaryInput } from '@/lib/social/summary';
import { NOTHING_SENT, type Sent, syncOnce } from '@/lib/social/sync';
import type { Visibility } from '@/lib/social/types';
import { dayKey, shiftDay } from '@/lib/strength';
import { type Part, snapshotOf } from '@/lib/testing';

import { admin, ok, type Person } from './harness';

/**
 * Turns sharing on, with the defaults or these bits, as someone who has shared for a week:
 * the server takes no activity from before sharing began, and in the evening west of
 * Greenwich the phone's yesterday is before the server's "began today". `shareNow` is the
 * first minute of sharing, for the scenarios about exactly that.
 */
export async function share(who: Person, show: Partial<Visibility> = {}): Promise<void> {
  await shareNow(who, show);
  admin(`update public.share_settings set since = least(since, current_date - 7) where user_id = '${who.id}'`);
}

export async function shareNow(who: Person, show: Partial<Visibility> = {}): Promise<void> {
  ok(await api.setSharing(who.social, show));
}

export async function shareAll(...whom: Person[]): Promise<void> {
  for (const who of whom) await share(who);
}

/** A asks, B accepts. */
export async function befriend(a: Person, b: Person): Promise<void> {
  expect(ok(await api.sendFriendRequest(a.social, b.id))).toBe('sent');
  expect(ok(await api.respondFriendRequest(b.social, a.id, true))).toBe('accepted');
}

/** What a phone holds, in short. `recited` is noor per day back from today (index 0 = today); 0 is a day with nothing. */
export type Phone = {
  parts?: Part[];
  recited?: number[];
  streak?: number;
  bestStreak?: number;
  noor?: number;
  now?: number;
  over?: Partial<SummaryInput>;
};

/** The store's values as lib/social/summary takes them, for a phone like this. */
export function phoneInput(phone: Phone = {}): SummaryInput {
  const now = phone.now ?? Date.now();
  const today = dayKey(now);
  const log = (phone.recited ?? []).flatMap((noor, back) => (noor > 0 ? [{ day: shiftDay(today, -back), kind: 'old', noor }] : []));
  return {
    snapshot: snapshotOf(phone.parts ?? [], now),
    now,
    settings: { goal: DEFAULT_SETTINGS.goal, goalJuz: [], days: DEFAULT_SETTINGS.days },
    plan: [],
    log,
    streak: phone.streak ?? 0,
    bestStreak: phone.bestStreak ?? phone.streak ?? 0,
    noor: phone.noor ?? log.reduce((sum, row) => sum + row.noor, 0),
    khatm: NO_KHATM,
    reading: null,
    ...phone.over,
  };
}

/** One upload as the app does it (lib/social/sync): the summary, then the days recited. Answers what the uploader was told. */
export async function upload(who: Person, phone: Phone | SummaryInput = {}, sent: Sent = NOTHING_SENT): Promise<{ outcome: string; sent: Sent; summary: Summary }> {
  const input = 'snapshot' in phone ? phone : phoneInput(phone);
  const result = await syncOnce(who.social, input, sent);
  return { ...result, summary: buildSummary(input) };
}
