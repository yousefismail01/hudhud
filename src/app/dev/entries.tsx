import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';

import { type LogKind, LogSession } from '@/components/log-session';
import { todayFixture } from '@/components/today-fixtures';
import { surahRange } from '@/data/quran';
import type { LogRow } from '@/lib/db';
import { dayKey, shiftDay } from '@/lib/strength';
import HistoryScreen from '@/app/history';
import JuzScreen from '@/app/juz/[juz]';
import QuranScreen from '@/app/(tabs)/journey';
import YouScreen from '@/app/(tabs)/you';
import { benchStore } from '@/lib/bench-store';
import { type Store, StoreFixture, useStore } from '@/state/store';

/**
 * Development only: the screens that delete entries, edit what is memorized and log a session, over a
 * made-up reciter (Today's fixture), so each can be opened by URL and seen without tapping. Nothing is
 * saved: every action answers after a moment and changes nothing.
 *   /dev/entries?screen=history[&entry=1]   History, an entry's sheet open with `entry`
 *   /dev/entries?screen=juz&juz=30[&sheet=section|surah|log|note]
 *   /dev/entries?screen=quran | you
 *   /dev/entries?screen=log[&kind=review|new|read&start=&end=]
 */
export default function EntriesBench() {
  const { screen, kind, start, end } = useLocalSearchParams<{ screen?: string; kind?: string; start?: string; end?: string }>();
  const real = useStore();
  const [now] = useState(() => Date.now());
  const fixture = useMemo(() => todayFixture('plan', now, real), [now, real]);
  const log = useMemo(() => {
    const today = dayKey(now);
    const rows: LogRow[] = [];
    let id = 1;
    for (let d = 6; d >= 0; d--) {
      const day = shiftDay(today, -d);
      rows.push({ id: id++, day, kind: 'old', title: "An-Naba to An-Nazi'at", rating: d % 3 ? 'solid' : 'shaky', noor: 80, at: now - d * 86_400_000 - 3_600_000 });
      if (d % 2 === 0) rows.push({ id: id++, day, kind: 'new', title: 'Al-Mulk 1–5', rating: 'solid', noor: 60, at: now - d * 86_400_000 - 1_800_000 });
      if (d === 1) rows.push({ id: id++, day, kind: 'read', title: 'Al-Baqarah 142–176', rating: 'read', noor: 12, at: now - d * 86_400_000 });
    }
    return rows;
  }, [now]);
  const wait = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 300));
  const value: Store = {
    ...benchStore(real),
    ...fixture.values,
    log,
    noor: log.reduce((n, r) => n + r.noor, 0),
    deletionOf: () => wait('exact' as const),
    deleteEntry: () => wait('exact' as const),
    markRanges: () => wait(1),
    undoEdit: () => wait(true),
    logSession: () => wait({ ok: false as const, message: 'Not saved on the bench.' }),
    logRead: () => wait(null),
    reciteNow: () => wait({ ok: false as const, message: 'Not saved on the bench.' }),
  };
  const a = Number(start);
  const b = Number(end);
  const stretch = kind && Number.isInteger(a) && Number.isInteger(b) ? { kind: kind as LogKind, range: { start: a, end: b } } : kind ? { kind: kind as LogKind, range: surahRange(67) } : null;
  return (
    <StoreFixture value={value}>
      {screen === 'juz' ? <JuzScreen /> : screen === 'quran' ? <QuranScreen /> : screen === 'you' ? <YouScreen /> : screen === 'log' ? <LogSession stretch={stretch} onDone={() => {}} /> : <HistoryScreen />}
    </StoreFixture>
  );
}
