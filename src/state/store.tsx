import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { AyahRange } from '@/data/quran';
import {
  addLog,
  getSetting,
  loadLog,
  loadPlan,
  loadProgress,
  type LogRow,
  type ProgressRow,
  saveOnboarding,
  savePlan,
  saveProgress,
  setSetting,
  wipe,
} from '@/lib/db';
import { levelFor, streakFor, type Level } from '@/lib/game';
import { type KnownPart, rowsForParts } from '@/lib/parts';
import { type Holds, reconcileHolds } from '@/emblems/tiers';
import { surahOfAyah, surahRange } from '@/data/quran';
import { buildPlan, DEFAULT_SETTINGS, noorFor, type PlanSettings, rebuildPlan, type Task } from '@/lib/plan';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import {
  AyahState,
  type AyahStateValue,
  type Confidence,
  CONFIDENCE_STRENGTH,
  dayKey,
  strengthAfter,
} from '@/lib/strength';

export type TaskResult = {
  earned: number;
  levelBefore: Level;
  levelAfter: Level;
  streak: number;
  /** This was the first recitation of the day, so the streak just grew. */
  streakGrew: boolean;
  /** Surahs completed by this recitation, whose emblems are now in the collection. */
  newEmblems: number[];
};

type Store = {
  ready: boolean;
  onboarded: boolean;
  snapshot: Snapshot;
  /** The time strength decay is measured against; refreshed on changes and on return to the app. */
  now: number;
  settings: PlanSettings;
  plan: Task[];
  log: LogRow[];
  /** When each surah was first held solid; drives emblem tiers. */
  holds: Holds;
  noor: number;
  level: Level;
  streak: number;
  /** Set every ayah in the ranges to a state. Confidence applies to Memorized only. */
  markRanges: (ranges: AyahRange[], state: AyahStateValue, confidence?: Confidence) => Promise<void>;
  /** Records everything the reciter already knows, each part with its own strength and last review. */
  markParts: (parts: KnownPart[]) => Promise<void>;
  /** Ends setup: saves what the reciter already knows and their plan settings together, then builds the first plan. */
  finishOnboarding: (settings: PlanSettings, parts?: KnownPart[]) => Promise<void>;
  /** `startedAt` is when the recitation began; the time taken tunes the plan to the reciter's pace. */
  completeTask: (taskId: string, rating: Confidence, startedAt?: number) => Promise<TaskResult | null>;
  updateSettings: (settings: PlanSettings) => Promise<void>;
  startOver: () => Promise<void>;
};

const StoreContext = createContext<Store | null>(null);

function readSettings(saved: string | null, oldDirection: string | null): PlanSettings {
  const base: PlanSettings = { ...DEFAULT_SETTINGS, direction: oldDirection === 'start' ? 'start' : 'end' };
  if (!saved) return base;
  try {
    const parsed = JSON.parse(saved) as Partial<PlanSettings>;
    return { ...base, ...parsed, speed: { ...base.speed, ...parsed.speed } };
  } catch {
    return base;
  }
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function rowsFor(ranges: AyahRange[], change: (id: number) => ProgressRow | null): ProgressRow[] {
  const rows: ProgressRow[] = [];
  const seen = new Set<number>();
  for (const { start, end } of ranges) {
    for (let id = start; id <= end; id++) {
      if (seen.has(id)) continue;
      seen.add(id);
      const row = change(id);
      if (row) rows.push(row);
    }
  }
  return rows;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [ready, setReady] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [plan, setPlan] = useState<Task[]>([]);
  const [log, setLog] = useState<LogRow[]>([]);
  const [holds, setHolds] = useState<Holds>({});
  const latestHolds = useRef<Holds>({});

  /** Starts or clears each surah's solid clock after progress changes. */
  const syncHolds = useCallback(
    async (current: Snapshot, time: number) => {
      const next = reconcileHolds(current, latestHolds.current, time);
      if (!next) return;
      latestHolds.current = next;
      setHolds(next);
      await setSetting(db, 'holds', JSON.stringify(next));
    },
    [db],
  );
  const [now, setNow] = useState(() => Date.now());
  // The newest snapshot, for actions that run back to back before React re-renders.
  const latest = useRef(snapshot);
  // The plan in memory and the day it was built for, for the same reason: edits made
  // right after a recitation must see that recitation as done before React re-renders.
  const latestPlan = useRef<Task[]>([]);
  const planDay = useRef<string | null>(null);

  /** The plan to carry into a rebuild at `time`: today's, or nothing if the one in memory is for another day. */
  const planFor = useCallback(
    (time: number): Task[] => (planDay.current === dayKey(time) ? latestPlan.current : []),
    [],
  );

  /**
   * Loads today's saved plan, or builds and saves one. With `previous`, a rebuild
   * keeps the tasks already completed in it instead of starting them over.
   */
  const ensurePlan = useCallback(
    async (current: Snapshot, currentSettings: PlanSettings, time: number, rebuild = false, previous?: Task[]) => {
      const day = dayKey(time);
      const saved = rebuild ? null : await loadPlan(db, day);
      const tasks = saved
        ? (JSON.parse(saved) as Task[])
        : previous
          ? rebuildPlan(current, currentSettings, time, previous)
          : buildPlan(current, currentSettings, time);
      if (!saved) await savePlan(db, day, JSON.stringify(tasks));
      latestPlan.current = tasks;
      planDay.current = day;
      setPlan(tasks);
    },
    [db],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [rows, logRows, flag, savedSettings, direction, savedHolds] = await Promise.all([
        loadProgress(db),
        loadLog(db),
        getSetting(db, 'onboarded'),
        getSetting(db, 'plan_settings'),
        getSetting(db, 'direction'),
        getSetting(db, 'holds'),
      ]);
      if (cancelled) return;
      const loaded = withRows(emptySnapshot(), rows);
      const loadedSettings = readSettings(savedSettings, direction);
      latest.current = loaded;
      setSnapshot(loaded);
      setLog(logRows);
      setSettings(loadedSettings);
      setOnboarded(flag === '1');
      latestHolds.current = savedHolds ? (JSON.parse(savedHolds) as Holds) : {};
      setHolds(latestHolds.current);
      await syncHolds(loaded, Date.now());
      if (flag === '1') await ensurePlan(loaded, loadedSettings, Date.now());
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [db, ensurePlan, syncHolds]);

  // Coming back to the app refreshes decay and, on a new day, the plan.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active') return;
      const time = Date.now();
      setNow(time);
      if (onboarded) ensurePlan(snapshot, settings, time);
    });
    return () => subscription.remove();
  }, [onboarded, snapshot, settings, ensurePlan]);

  const markRanges = useCallback(
    async (ranges: AyahRange[], state: AyahStateValue, confidence: Confidence = 'solid') => {
      const time = Date.now();
      const memorized = state === AyahState.Memorized;
      const base = latest.current;
      const rows = rowsFor(ranges, (id) => ({
        ayah_id: id,
        state,
        strength: memorized ? CONFIDENCE_STRENGTH[confidence] : 0,
        last_reviewed_at: memorized ? time : 0,
        // Marked by hand, so it counts as older material, not as freshly memorized.
        memorized_at: 0,
        updated_at: time,
      }));
      await saveProgress(db, rows);
      const next = withRows(base, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      await syncHolds(next, time);
      if (onboarded) await ensurePlan(next, settings, time, true, planFor(time));
    },
    [db, onboarded, settings, ensurePlan, planFor, syncHolds],
  );

  const markParts = useCallback(
    async (parts: KnownPart[]) => {
      const time = Date.now();
      const rows = rowsForParts(parts, time);
      await saveProgress(db, rows);
      const next = withRows(latest.current, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      await syncHolds(next, time);
      if (onboarded) await ensurePlan(next, settings, time, true, planFor(time));
    },
    [db, onboarded, settings, ensurePlan, planFor, syncHolds],
  );

  const finishOnboarding = useCallback(
    async (chosen: PlanSettings, parts: KnownPart[] = []) => {
      const time = Date.now();
      const rows = rowsForParts(parts, time);
      // One transaction: if this throws, nothing was saved and setup can simply be retried.
      await saveOnboarding(db, rows, JSON.stringify(chosen));
      const next = withRows(latest.current, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      setSettings(chosen);
      try {
        await syncHolds(next, time);
        await ensurePlan(next, chosen, time, true);
      } catch {
        // Setup is already saved. Holds and today's plan are both rebuilt from
        // saved progress the next time the app opens or returns to the foreground.
      }
      setOnboarded(true);
    },
    [db, ensurePlan, syncHolds],
  );

  const noor = useMemo(() => log.reduce((sum, row) => sum + row.noor, 0), [log]);
  const days = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const level = useMemo(() => levelFor(noor), [noor]);
  const streak = useMemo(() => streakFor(days, now, settings.days), [days, now, settings.days]);

  const completeTask = useCallback(
    async (taskId: string, rating: Confidence, startedAt = 0): Promise<TaskResult | null> => {
      const task = plan.find((t) => t.id === taskId);
      if (!task || task.done) return null;
      const time = Date.now();
      const rows = rowsFor(task.ranges, (id) => {
        const known = snapshot.state[id] === AyahState.Memorized;
        if (task.kind !== 'new' && !known) return null;
        return {
          ayah_id: id,
          state: AyahState.Memorized,
          strength: known ? strengthAfter(snapshot.strength[id], rating) : CONFIDENCE_STRENGTH[rating],
          last_reviewed_at: time,
          memorized_at: known ? snapshot.memorizedAt[id] : time,
          updated_at: time,
        };
      });
      const earned = noorFor(task, rating);
      const entry: LogRow = {
        day: dayKey(time),
        kind: task.kind,
        title: task.title,
        rating,
        noor: earned,
        at: time,
      };
      const nextPlan = plan.map((t) => (t.id === taskId ? { ...t, done: true, rating, earned } : t));
      // The task counts as done from this point, not from the next render or the end
      // of the writes, so an edit arriving meanwhile cannot rebuild it as pending.
      const planBefore = { tasks: latestPlan.current, day: planDay.current };
      latestPlan.current = nextPlan;
      planDay.current = entry.day;
      try {
        await saveProgress(db, rows);
        await addLog(db, entry);
        await savePlan(db, entry.day, JSON.stringify(nextPlan));
      } catch (error) {
        latestPlan.current = planBefore.tasks;
        planDay.current = planBefore.day;
        throw error;
      }

      const nextLog = [...log, entry];
      const after = withRows(snapshot, rows);
      // A surah is newly complete if this recitation filled its last gap.
      const touched = new Set(rows.map((row) => surahOfAyah(row.ayah_id).n));
      const complete = (snap: Snapshot, surah: number) => {
        const { start, end } = surahRange(surah);
        for (let id = start; id <= end; id++) if (snap.state[id] !== AyahState.Memorized) return false;
        return true;
      };
      const newEmblems = [...touched].filter((surah) => complete(after, surah) && !complete(snapshot, surah));
      latest.current = after;
      setSnapshot(after);
      await syncHolds(after, time);
      setLog(nextLog);
      setPlan(nextPlan);
      setNow(time);

      // Nudge the assumed speeds towards how long this really took. Very short
      // times are taps without a recitation, so they are ignored.
      const seconds = startedAt ? (time - startedAt) / 1000 : 0;
      if (task.minutes && seconds >= 20) {
        const ratio = clamp(seconds / 60 / task.minutes, 0.5, 2);
        const key = task.kind === 'new' ? 'fresh' : 'review';
        const tuned: PlanSettings = {
          ...settings,
          speed: { ...settings.speed, [key]: clamp(settings.speed[key] * (0.7 + 0.3 * ratio), 0.5, 2.5) },
        };
        setSettings(tuned);
        await setSetting(db, 'plan_settings', JSON.stringify(tuned));
      }
      return {
        earned,
        levelBefore: levelFor(noor),
        levelAfter: levelFor(noor + earned),
        streak: streakFor(new Set(nextLog.map((row) => row.day)), time, settings.days),
        streakGrew: !log.some((row) => row.day === entry.day),
        newEmblems,
      };
    },
    [db, plan, snapshot, log, noor, settings, syncHolds],
  );

  const updateSettings = useCallback(
    async (chosen: PlanSettings) => {
      await setSetting(db, 'plan_settings', JSON.stringify(chosen));
      setSettings(chosen);
      // Replan today only if nothing has been recited yet; otherwise it applies tomorrow.
      if (plan.every((task) => !task.done)) await ensurePlan(latest.current, chosen, Date.now(), true);
    },
    [db, plan, ensurePlan],
  );

  const startOver = useCallback(async () => {
    await wipe(db);
    latest.current = emptySnapshot();
    setSnapshot(latest.current);
    setLog([]);
    latestHolds.current = {};
    setHolds({});
    latestPlan.current = [];
    planDay.current = null;
    setPlan([]);
    setSettings(DEFAULT_SETTINGS);
    setOnboarded(false);
  }, [db]);

  const value = useMemo<Store>(
    () => ({
      ready,
      onboarded,
      snapshot,
      now,
      settings,
      plan,
      log,
      holds,
      noor,
      level,
      streak,
      markRanges,
      markParts,
      finishOnboarding,
      completeTask,
      updateSettings,
      startOver,
    }),
    [
      ready,
      onboarded,
      snapshot,
      now,
      settings,
      plan,
      log,
      holds,
      noor,
      level,
      streak,
      markRanges,
      markParts,
      finishOnboarding,
      completeTask,
      updateSettings,
      startOver,
    ],
  );

  return <StoreContext value={value}>{children}</StoreContext>;
}

export function useStore(): Store {
  const value = use(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}
