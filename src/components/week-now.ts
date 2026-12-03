import { useEffect, useMemo, useState } from 'react';

import { weekStartOf } from '@/lib/calendar';
import { daysShown } from '@/lib/schedule';
import { beganOn } from '@/lib/shown';
import { dayKey } from '@/lib/strength';
import { type WeekReport, weekReport } from '@/lib/week-report';
import { useProgress, useSettings, useStoreActions } from '@/state/store';

/**
 * The week holding today as Weekly insights reports it (lib/week-report `weekReport`, over the store's
 * `weekEntries`, the days set as they were, freezes, lighter and travel days), for You's This week (Q-030), so the
 * tab, Today's card and the page never disagree about what "this week" counts. Read after the log changes.
 * Undefined while it is read; null when it could not be.
 */
export function useWeekNow(): WeekReport | null | undefined {
  const { weekEntries } = useStoreActions();
  const { now, log, pausedDays, frozenDays, schedule, travel } = useProgress();
  const { settings } = useSettings();
  const today = dayKey(now);
  const began = useMemo(() => beganOn(log), [log]);
  // The log's last entry: what changes the week's rows.
  const lastAt = log.length ? log[log.length - 1].at : 0;
  const [report, setReport] = useState<WeekReport | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const travelDays = new Set(travel);
    weekEntries(weekStartOf(today), today)
      .then((rows) => {
        if (!live) return;
        setReport(weekReport({ rows, day: today, today, activeDays: daysShown(schedule, settings.days, today, travelDays), frozenDays, pausedDays, travelDays, began, memorizedNow: () => false }));
      })
      .catch(() => live && setReport(null));
    return () => {
      live = false;
    };
  }, [weekEntries, today, lastAt, log.length, settings.days, schedule, travel, frozenDays, pausedDays, began]);
  return report;
}
