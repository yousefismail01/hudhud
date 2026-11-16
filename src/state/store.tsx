import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { AyahRange } from '@/data/quran';
import {
  getSetting,
  loadLog,
  loadPlan,
  loadProgress,
  type LogRow,
  saveOnboarding,
  savePlan,
  saveProgress,
  saveRecitation,
  setSetting,
  wipe,
} from '@/lib/db';
import { type Friend, mergeFriend, newProfileId, readFriends, removeFriend as dropFriend, decodeUpdate, type Share } from '@/lib/friends';
import {
  daysToNextFreeze,
  FREEZE_SEEN_KEY,
  FREEZES_KEY,
  type FreezeState,
  MAX_FREEZES,
  NO_FREEZES,
  readFreezes,
  settleFreezes,
  settleRecitation,
  unseenFreeze,
} from '@/lib/freeze';
import { levelFor, longestStreak, streakFor, type Level } from '@/lib/game';
import { type KnownPart, rowsForParts } from '@/lib/parts';
import { type Holds, reconcileHolds } from '@/emblems/tiers';
import { parseJson } from '@/lib/json';
import { buildPlan, DEFAULT_SETTINGS, type PlanSettings, rebuildPlan, type Task, tasksFromLog } from '@/lib/plan';
import { applyRecitation, resolveRecitationDay, rowsFor } from '@/lib/recitation';
import { emptySnapshot, type Snapshot, withRows } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, type Confidence, CONFIDENCE_STRENGTH, dayKey, nextMidnight } from '@/lib/strength';

export type TaskResult = {
  earned: number;
  levelBefore: Level;
  levelAfter: Level;
  streak: number;
  /** This was the first recitation of the day, so the streak just grew. */
  streakGrew: boolean;
  /** Surahs completed by this recitation, whose emblems are now in the collection. */
  newEmblems: number[];
  /** This recitation took the streak to a multiple of 7 and earned a streak freeze. */
  freezeEarned: boolean;
};

/** A streak freeze spent while the reciter was away, not yet shown to them. */
export type FreezeNotice = {
  /** The newest day a freeze covered (YYYY-MM-DD). */
  day: string;
  /** How many covered days have not been shown yet, `day` included. */
  count: number;
};

type Store = {
  ready: boolean;
  /** Set when loading the saved progress failed; `ready` stays false until `retry` succeeds. */
  failure: Error | null;
  /** Loads again after a failure. Does nothing when there is no failure. */
  retry: () => void;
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
  /** The streak shown everywhere, friends updates included. Frozen days keep it alive without adding to it. */
  streak: number;
  /** The longest streak so far, with frozen days joining runs as in `streak`. */
  bestStreak: number;
  /** Streak freezes held now, 0 to `maxFreezes`. */
  freezes: number;
  /** The most freezes that can be held. */
  maxFreezes: number;
  /** Missed days a freeze covered. Pass to `awardsFor` / `recordsFor` / `longestStreak` from `@/lib/game`. */
  frozenDays: ReadonlySet<string>;
  /** Recited days until the streak reaches the next multiple of 7; that earns a freeze only below `maxFreezes`. */
  daysToNextFreeze: number;
  /** The newest freeze spent that the reciter has not been told about, or null. */
  freezeNotice: FreezeNotice | null;
  /** Marks `freezeNotice` (and every frozen day before it) as shown. Saved, so it is shown once. */
  markFreezeSeen: () => Promise<void>;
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
  /** Who the reciter is to friends: set the first time they send an update. */
  profile: Profile | null;
  /** Friends whose update links have been opened, newest first. */
  friends: Friend[];
  /** Saves the name friends see and how much is shared; creates the profile id the first time. */
  setProfile: (name: string, share: Share) => Promise<Profile | null>;
  /** Reads an update link's payload, adds or refreshes that friend, and returns them; null if unreadable. */
  receiveUpdate: (encoded: string) => Promise<Friend | null>;
  removeFriend: (id: string) => Promise<void>;
};

export type Profile = { id: string; name: string; share: Share };

function readProfile(text: string | null): Profile | null {
  const value = parseJson<Partial<Profile> | null>(text, null);
  if (!value || typeof value !== 'object') return null;
  if (typeof value.id !== 'string' || !/^[0-9a-f]{16}$/.test(value.id)) return null;
  const name = typeof value.name === 'string' ? value.name.trim().slice(0, 40) : '';
  if (!name) return null;
  return { id: value.id, name, share: value.share === 'full' ? 'full' : 'summary' };
}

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

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const failed = useRef(false);
  const [onboarded, setOnboarded] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>(emptySnapshot);
  const [settings, setSettings] = useState<PlanSettings>(DEFAULT_SETTINGS);
  const [plan, setPlan] = useState<Task[]>([]);
  const [log, setLog] = useState<LogRow[]>([]);
  const [holds, setHolds] = useState<Holds>({});
  const latestHolds = useRef<Holds>({});
  const [profile, setProfileState] = useState<Profile | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  // The newest friends list, so two links opened back to back both land.
  const latestFriends = useRef<Friend[]>([]);
  const [freezeState, setFreezeState] = useState<FreezeState>(NO_FREEZES);
  const latestFreezes = useRef<FreezeState>(NO_FREEZES);
  const [freezeSeen, setFreezeSeen] = useState<string | null>(null);
  const latestFreezeSeen = useRef<string | null>(null);
  // Freeze settlements run one at a time, and never while a recitation is being saved
  // (that save settles freezes itself); one asked for meanwhile runs when the save ends.
  const freezeQueue = useRef<Promise<void>>(Promise.resolve());
  const freezeSyncPending = useRef(false);
  // Bumped by start over; a settlement queued under an older generation does nothing.
  const freezeGeneration = useRef(0);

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
  // The log and plan settings in memory, so a recitation is computed from current data, not a render's.
  const latestLog = useRef<LogRow[]>([]);
  const latestSettings = useRef<PlanSettings>(DEFAULT_SETTINGS);
  // True while a recitation is being saved; a second one started meanwhile is ignored.
  const completing = useRef(false);

  /**
   * Settles streak freezes up to `time`: covers missed active days found once a day
   * has passed, or gives freezes back when the streak ended anyway. Saved first, then published; a failed
   * save leaves memory as it was and the next launch, foreground or midnight retries.
   */
  const syncFreezes = useCallback(
    (time: number): Promise<void> => {
      const generation = freezeGeneration.current;
      const job = freezeQueue.current.then(async () => {
        // Asked for before a start over: its data is gone, so it must not write or publish.
        if (generation !== freezeGeneration.current) return;
        if (completing.current) {
          freezeSyncPending.current = true;
          return;
        }
        const recited = new Set(latestLog.current.map((row) => row.day));
        const change = settleFreezes(latestFreezes.current, recited, latestSettings.current.days, dayKey(time));
        if (!change.changed) return;
        await setSetting(db, FREEZES_KEY, JSON.stringify(change.state));
        latestFreezes.current = change.state;
        setFreezeState(change.state);
      });
      freezeQueue.current = job.catch(() => {});
      return job;
    },
    [db],
  );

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
      const text = rebuild ? null : await loadPlan(db, day);
      const saved = parseJson<Task[] | null>(text, null);
      const readable = Array.isArray(saved) ? saved : null;
      let tasks: Task[];
      if (readable) tasks = readable;
      else if (previous) tasks = rebuildPlan(current, currentSettings, time, previous);
      else if (text) {
        // The saved plan is unreadable. A blank plan would ask again for what was already
        // recited today, so keep what the log says is done and rebuild the rest.
        const today = latestLog.current.filter((row) => row.day === day);
        tasks = rebuildPlan(current, currentSettings, time, tasksFromLog(today));
      } else tasks = buildPlan(current, currentSettings, time);
      if (!readable) await savePlan(db, day, JSON.stringify(tasks));
      latestPlan.current = tasks;
      planDay.current = day;
      setPlan(tasks);
    },
    [db],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [rows, logRows, flag, savedSettings, direction, savedHolds, savedFreezes, savedSeen] = await Promise.all([
          loadProgress(db),
          loadLog(db),
          getSetting(db, 'onboarded'),
          getSetting(db, 'plan_settings'),
          getSetting(db, 'direction'),
          getSetting(db, 'holds'),
          getSetting(db, FREEZES_KEY),
          getSetting(db, FREEZE_SEEN_KEY),
        ]);
        // Friends are a side feature: if they cannot be read, the app still opens without them.
        const [savedProfile, savedFriends] = await Promise.all([getSetting(db, 'profile'), getSetting(db, 'friends')]).catch(
          () => [null, null] as const,
        );
        if (cancelled) return;
        const loaded = withRows(emptySnapshot(), rows);
        const loadedSettings = readSettings(savedSettings, direction);
        latest.current = loaded;
        setSnapshot(loaded);
        latestLog.current = logRows;
        setLog(logRows);
        latestSettings.current = loadedSettings;
        setSettings(loadedSettings);
        setOnboarded(flag === '1');
        const parsedHolds = parseJson<Holds>(savedHolds, {});
        latestHolds.current = typeof parsedHolds === 'object' ? parsedHolds : {};
        setHolds(latestHolds.current);
        setProfileState(readProfile(savedProfile));
        latestFriends.current = readFriends(parseJson<unknown>(savedFriends, []));
        setFriends(latestFriends.current);
        latestFreezes.current = readFreezes(savedFreezes);
        setFreezeState(latestFreezes.current);
        latestFreezeSeen.current = savedSeen;
        setFreezeSeen(savedSeen);
        // Days missed while the app was closed are settled before anything shows the streak.
        // If that save fails the app still opens; the next foreground or midnight tries again.
        if (flag === '1') await syncFreezes(Date.now()).catch(() => {});
        await syncHolds(loaded, Date.now());
        if (flag === '1') await ensurePlan(loaded, loadedSettings, Date.now());
        setReady(true);
      } catch (error) {
        if (cancelled) return;
        failed.current = true;
        setFailure(error instanceof Error ? error : new Error(String(error)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, ensurePlan, syncHolds, syncFreezes, attempt]);

  const retry = useCallback(() => {
    if (!failed.current) return;
    failed.current = false;
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  // Coming back to the app refreshes decay and, on a new day, the plan.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active') return;
      const time = Date.now();
      setNow(time);
      if (!onboarded) return;
      syncFreezes(time).catch(() => {});
      ensurePlan(snapshot, settings, time).catch(() => {});
    });
    return () => subscription.remove();
  }, [onboarded, snapshot, settings, ensurePlan, syncFreezes]);

  // While the app is active, one timer for the next local midnight: refresh the clock and
  // build the new day's plan, then wait for the one after. Returning from the background
  // is covered by the handler above.
  useEffect(() => {
    if (!onboarded) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const arm = () => {
      clear();
      timer = setTimeout(() => {
        timer = null;
        const time = Date.now();
        setNow(time);
        // Yesterday is over: a freeze may cover it.
        syncFreezes(time).catch(() => {});
        ensurePlan(latest.current, latestSettings.current, time)
          .catch(() => {})
          .finally(arm);
      }, Math.max(1000, nextMidnight(Date.now()) - Date.now()));
    };
    if (AppState.currentState === 'active') arm();
    const subscription = AppState.addEventListener('change', (status) => (status === 'active' ? arm() : clear()));
    return () => {
      clear();
      subscription.remove();
    };
  }, [onboarded, ensurePlan, syncFreezes]);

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
      latestSettings.current = chosen;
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
  const frozenDays = useMemo<ReadonlySet<string>>(() => new Set(freezeState.frozen), [freezeState]);
  const streak = useMemo(() => streakFor(days, now, settings.days, frozenDays), [days, now, settings.days, frozenDays]);
  const bestStreak = useMemo(() => longestStreak(days, settings.days, frozenDays), [days, settings.days, frozenDays]);
  const freezeNotice = useMemo(() => unseenFreeze(freezeState, freezeSeen), [freezeState, freezeSeen]);

  const completeTask = useCallback(
    async (taskId: string, rating: Confidence, startedAt = 0): Promise<TaskResult | null> => {
      if (completing.current) return null;
      completing.current = true;
      try {
        // A freeze settlement already under way finishes first, so this one builds on it.
        await freezeQueue.current;
        const time = Date.now();
        // A recitation belongs to the day it began, which may not be the plan in memory's day.
        const { day, inMemory } = resolveRecitationDay({ startedAt, time, planDay: planDay.current });
        const today = dayKey(time);
        let dayPlan: Task[] | null = inMemory ? latestPlan.current : null;
        if (!dayPlan) {
          const saved = parseJson<Task[] | null>(await loadPlan(db, day), null);
          dayPlan = Array.isArray(saved) ? saved : null;
        }
        const task = dayPlan?.find((t) => t.id === taskId);
        if (!dayPlan || !task || task.done) {
          // Nothing to credit. Make sure the screens show today's plan, and write nothing.
          if (planDay.current !== today && onboarded) {
            await ensurePlan(latest.current, latestSettings.current, time).catch(() => {});
          }
          return null;
        }
        const snapshot = latest.current;
        const log = latestLog.current;
        const settings = latestSettings.current;
        const noor = log.reduce((sum, row) => sum + row.noor, 0);

        // Compute: nothing is written or published yet.
        const { rows, entry, doneTask, after, newEmblems, tunedSettings } = applyRecitation({
          snapshot,
          task,
          rating,
          time,
          startedAt,
          day,
          settings,
          log,
        });
        const donePlan = dayPlan.map((t) => (t.id === taskId ? doneTask : t));
        // The plan in memory afterwards, and every row to save: the credited day's plan,
        // plus today's rebuilt from the new snapshot when that is a different day.
        let nextPlan = donePlan;
        const plans = [{ day, json: JSON.stringify(donePlan) }];
        if (day !== today) {
          let carried: Task[] = [];
          if (planDay.current === today) carried = latestPlan.current;
          else carried = parseJson<Task[]>(await loadPlan(db, today), []);
          nextPlan = rebuildPlan(after, settings, time, Array.isArray(carried) ? carried : []);
          plans.push({ day: today, json: JSON.stringify(nextPlan) });
        }
        const nextHolds = reconcileHolds(after, latestHolds.current, time);
        const extra: { key: string; value: string }[] = [];
        if (nextHolds) extra.push({ key: 'holds', value: JSON.stringify(nextHolds) });
        if (tunedSettings) extra.push({ key: 'plan_settings', value: JSON.stringify(tunedSettings) });
        // Freezes settle with the recitation in it: one earned now, or spent on days missed since the last settlement.
        const nextLog = [...log, entry];
        const recited = new Set(nextLog.map((row) => row.day));
        const freezeChange = settleRecitation(latestFreezes.current, recited, settings.days, today, entry.day);

        // The one thing published early: the task counts as done in the plan from here,
        // so an edit arriving during the write cannot rebuild it as pending. Undone on failure.
        const planBefore = { tasks: latestPlan.current, day: planDay.current };
        latestPlan.current = nextPlan;
        planDay.current = day !== today ? today : day;
        try {
          // Commit: progress, log, plan and settings in one transaction.
          await saveRecitation(db, {
            rows,
            entry,
            plans,
            settings: extra,
            freezes: freezeChange.changed ? freezeChange.state : undefined,
          });
        } catch (error) {
          latestPlan.current = planBefore.tasks;
          planDay.current = planBefore.day;
          throw error;
        }

        // Publish: the data is saved, so memory and the screen can follow.
        // If an edit landed while the write was in flight, apply this recitation on top of it
        // rather than replacing it.
        const published = latest.current === snapshot ? after : withRows(latest.current, rows);
        latest.current = published;
        latestLog.current = nextLog;
        if (nextHolds) latestHolds.current = nextHolds;
        if (tunedSettings) latestSettings.current = tunedSettings;
        if (freezeChange.changed) {
          latestFreezes.current = freezeChange.state;
          setFreezeState(freezeChange.state);
        }
        setSnapshot(published);
        if (nextHolds) setHolds(nextHolds);
        setLog(nextLog);
        setPlan(nextPlan);
        if (tunedSettings) setSettings(tunedSettings);
        setNow(time);

        return {
          earned: entry.noor,
          levelBefore: levelFor(noor),
          levelAfter: levelFor(noor + entry.noor),
          streak: streakFor(recited, time, settings.days, new Set(latestFreezes.current.frozen)),
          streakGrew: !log.some((row) => row.day === entry.day),
          newEmblems,
          freezeEarned: freezeChange.earned.includes(entry.day),
        };
      } finally {
        completing.current = false;
        if (freezeSyncPending.current) {
          freezeSyncPending.current = false;
          syncFreezes(Date.now()).catch(() => {});
        }
      }
    },
    [db, ensurePlan, onboarded, syncFreezes],
  );

  const markFreezeSeen = useCallback(async () => {
    const notice = unseenFreeze(latestFreezes.current, latestFreezeSeen.current);
    if (!notice) return;
    await setSetting(db, FREEZE_SEEN_KEY, notice.day);
    latestFreezeSeen.current = notice.day;
    setFreezeSeen(notice.day);
  }, [db]);

  const updateSettings = useCallback(
    async (chosen: PlanSettings) => {
      const printChanged = chosen.mushaf !== latestSettings.current.mushaf;
      await setSetting(db, 'plan_settings', JSON.stringify(chosen));
      latestSettings.current = chosen;
      setSettings(chosen);
      // Replan today only if nothing has been recited yet; otherwise it applies tomorrow.
      // A new print is the exception: pending tasks are recut into its pages now, and
      // completed ones stay exactly as recited.
      const time = Date.now();
      if (plan.every((task) => !task.done)) await ensurePlan(latest.current, chosen, time, true);
      else if (printChanged) await ensurePlan(latest.current, chosen, time, true, planFor(time));
    },
    [db, plan, ensurePlan, planFor],
  );

  const startOver = useCallback(async () => {
    // The wipe joins the freeze queue: a settlement already writing finishes first, one
    // queued before now is dropped (generation), and one queued after runs on the reset state.
    freezeGeneration.current++;
    const wiped = freezeQueue.current.then(async () => {
      await wipe(db);
      latestFreezes.current = NO_FREEZES;
      latestFreezeSeen.current = null;
      freezeSyncPending.current = false;
    });
    freezeQueue.current = wiped.catch(() => {});
    await wiped;
    latest.current = emptySnapshot();
    setSnapshot(latest.current);
    latestLog.current = [];
    setLog([]);
    latestHolds.current = {};
    setHolds({});
    latestPlan.current = [];
    planDay.current = null;
    setPlan([]);
    latestSettings.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
    // `wipe` cleared the settings table, which holds the profile and friends too.
    setProfileState(null);
    latestFriends.current = [];
    setFriends([]);
    // And the streak freezes (their refs were reset inside the queue, with the wipe).
    setFreezeState(NO_FREEZES);
    setFreezeSeen(null);
    setOnboarded(false);
  }, [db]);

  const setProfile = useCallback(
    async (name: string, share: Share) => {
      const trimmed = name.trim().slice(0, 40);
      if (!trimmed) return null;
      const next: Profile = { id: profile?.id ?? newProfileId(), name: trimmed, share };
      await setSetting(db, 'profile', JSON.stringify(next));
      setProfileState(next);
      return next;
    },
    [db, profile],
  );

  const receiveUpdate = useCallback(
    async (encoded: string): Promise<Friend | null> => {
      const update = decodeUpdate(encoded);
      if (!update) return null;
      const before = latestFriends.current;
      const next = mergeFriend(before, update, Date.now());
      if (next !== before) {
        await setSetting(db, 'friends', JSON.stringify(next));
        latestFriends.current = next;
        setFriends(next);
      }
      return next.find((f) => f.id === update.id) ?? null;
    },
    [db],
  );

  const removeFriend = useCallback(
    async (id: string) => {
      const next = dropFriend(latestFriends.current, id);
      await setSetting(db, 'friends', JSON.stringify(next));
      latestFriends.current = next;
      setFriends(next);
    },
    [db],
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      failure,
      retry,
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
      bestStreak,
      freezes: freezeState.held,
      maxFreezes: MAX_FREEZES,
      frozenDays,
      daysToNextFreeze: daysToNextFreeze(streak),
      freezeNotice,
      markFreezeSeen,
      markRanges,
      markParts,
      finishOnboarding,
      completeTask,
      updateSettings,
      startOver,
      profile,
      friends,
      setProfile,
      receiveUpdate,
      removeFriend,
    }),
    [
      ready,
      failure,
      retry,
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
      bestStreak,
      freezeState,
      frozenDays,
      freezeNotice,
      markFreezeSeen,
      markRanges,
      markParts,
      finishOnboarding,
      completeTask,
      updateSettings,
      startOver,
      profile,
      friends,
      setProfile,
      receiveUpdate,
      removeFriend,
    ],
  );

  return <StoreContext value={value}>{children}</StoreContext>;
}

export function useStore(): Store {
  const value = use(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}
