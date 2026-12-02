/**
 * Scenes the scenarios share, each built with the app's own calls: sharing on,
 * two people made friends, a reciter's phone (a snapshot, a log) uploaded the
 * way the app uploads it.
 */
import { NO_KHATM } from '@/lib/khatm';
import { DEFAULT_SETTINGS } from '@/lib/plan';
import * as api from '@/lib/social/api';
import { type Ledger, newLedger } from '@/lib/social/ledger';
import { buildSummary, type Summary, type SummaryInput } from '@/lib/social/summary';
import { NOTHING_SENT, type Sent, syncOnce } from '@/lib/social/sync';
import type { Visibility } from '@/lib/social/types';
import { columnOf } from '@/lib/calendar';
import { passageRange, TOTAL_PASSAGES } from '@/data/quran';
import { AyahState, dayKey, shiftDay } from '@/lib/strength';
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

/** Sections wholly memorized, by the day the last of their ayahs was. */
function sectionsLearned(snapshot: SummaryInput['snapshot']): Map<string, number> {
  const out = new Map<string, number>();
  for (let p = 1; p <= TOTAL_PASSAGES; p++) {
    const { start, end } = passageRange(p);
    let last = 0;
    let whole = true;
    for (let id = start; id <= end && whole; id++) {
      if (snapshot.state[id] !== AyahState.Memorized) whole = false;
      else last = Math.max(last, snapshot.memorizedAt[id]);
    }
    if (!whole || last <= 0) continue;
    const day = dayKey(last);
    out.set(day, (out.get(day) ?? 0) + 1);
  }
  return out;
}

/** The store's values as lib/social/summary takes them, for a phone like this. */
export function phoneInput(phone: Phone = {}): SummaryInput {
  const now = phone.now ?? Date.now();
  const today = dayKey(now);
  const log = (phone.recited ?? []).flatMap((noor, back) => (noor > 0 ? [{ day: shiftDay(today, -back), kind: 'old', noor }] : []));
  const snapshot = snapshotOf(phone.parts ?? [], now);
  return {
    snapshot,
    // What lib/new-sections would count from the sessions that learned these parts: a section once, the day its
    // last ayah was memorized. (The app reads the log's undo records; a scene has none.)
    sectionsNew: sectionsLearned(snapshot),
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

/** The ledger a person's phone starts with: its device id is the person's, so every upload of theirs is one phone. */
export function phoneLedger(who: Person, device = who.id.replace(/-/g, '')): Ledger {
  return newLedger(device, who.id);
}

/**
 * One upload as the app does it (lib/social/sync): the summary, then the days that differ from what the server
 * acknowledged. `prior` is what an earlier upload answered (what was sent, the ledger). Answers what the uploader was told.
 */
export async function upload(
  who: Person,
  phone: Phone | SummaryInput = {},
  prior: { sent: Sent; ledger: Ledger } = { sent: NOTHING_SENT, ledger: phoneLedger(who) },
): Promise<{ outcome: string; sent: Sent; ledger: Ledger; summary: Summary }> {
  const input = 'snapshot' in phone ? phone : phoneInput(phone);
  const result = await syncOnce(who.social, input, prior.sent, prior.ledger);
  return { ...result, summary: buildSummary(input) };
}

/** The phone's today: the viewer's local date, as the app passes it to the boards. */
export const phoneToday = (): string => dayKey(Date.now());

/** Whether the day `back` days before the phone's today is in the same Monday-to-Sunday week (a board's week). */
export const inWeek = (back: number): boolean => back <= columnOf(phoneToday());

/** What a board for this week counts of figures given per day back from today (index 0 = today). */
export const weekOf = (perDay: number[]): number => perDay.reduce((sum, v, back) => sum + (inWeek(back) ? v : 0), 0);
