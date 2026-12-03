import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import PlanScreen from '@/app/plan';
import UpNextScreen from '@/app/up-next';
import { surahRange } from '@/data/quran';
import type { ProgressRow } from '@/lib/db';
import type { LearnOrder } from '@/lib/order';
import { type Agenda, DEFAULT_SETTINGS, upNext } from '@/lib/plan';
import { emptySnapshot, withRows } from '@/lib/snapshot';
import { AyahState, DAY_MS } from '@/lib/strength';
import { benchStore } from '@/lib/bench-store';
import { StoreFixture, useStore } from '@/state/store';

const ORDERS: Record<string, LearnOrder | undefined> = {
  owner: undefined,
  pins: { next: [36, 18], later: [71] },
  relearn: undefined,
};

/**
 * Development only: Up next and Your plan over the owner's account (Juz 30, Al-Mulk to
 * Al-Haqqah, half of Al-Ma'arij), `/dev/up-next?state=owner|pins|relearn&page=plan`.
 * The real store underneath, its snapshot, agenda and Up next swapped for the fixture's.
 */
export default function UpNextBench() {
  const { state = 'owner', page } = useLocalSearchParams<{ state?: string; page?: string }>();
  const real = useStore();
  const value = useMemo(() => {
    const now = real.now;
    const rows: ProgressRow[] = [];
    const put = (start: number, end: number, row: Omit<ProgressRow, 'ayah_id'>) => {
      for (let id = start; id <= end; id++) rows.push({ ayah_id: id, ...row });
    };
    const known = { state: AyahState.Memorized, strength: 0.9, last_reviewed_at: now - 4 * DAY_MS, memorized_at: 0, updated_at: now };
    put(surahRange(78).start, surahRange(114).end, known);
    put(surahRange(67).start, surahRange(69).end, known);
    put(surahRange(70).start, surahRange(70).start + 21, known);
    if (state === 'relearn') put(surahRange(67).start, surahRange(67).end, { ...known, state: AyahState.Memorizing, strength: 0, last_reviewed_at: 0 });
    const snapshot = withRows(emptySnapshot(), rows);
    const order = ORDERS[state];
    const agenda: Agenda = order ? { ...real.agenda, order } : real.agenda;
    const settings = { ...DEFAULT_SETTINGS, ...real.settings, direction: 'juz' as const, goal: 'all' as const, hifz: true };
    return { ...benchStore(real), snapshot, agenda, settings, order: order ?? { next: [], later: [] }, upNext: upNext(snapshot, settings, now, agenda) };
  }, [real, state]);
  if (!__DEV__) return <Redirect href="/" />;
  return <StoreFixture value={value}>{page === 'plan' ? <PlanScreen /> : <UpNextScreen />}</StoreFixture>;
}
