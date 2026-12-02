/**
 * The store's value in narrower contexts, so a change re-renders only the screens that read what changed.
 * `useStore()` is still the whole value (and re-renders on any change); these hooks are for the screens
 * that stay mounted (the tabs, Today, the syncs and the providers beside the store):
 *
 * - `useStoreActions()`: every function the store offers, as one object that never changes. Each
 *   calls the store's current function, so it is never stale and never re-renders anything.
 * - `useToday()`: today's plan and what is worked out from it (extras, skips, status, reading…).
 * - `useProgress()`: what is recited and kept (snapshot, log, streak, noor, khatm…).
 * - `useSettings()`: the settings and the phone's own choices (appearance, feedback).
 *
 * Each slice is the same object until one of its own fields changes (each field is a dependency
 * of its memo, so a new field in a slice goes in its list and in its memo). `ready`, `onboarded` and `now` are in
 * the slices that need them.
 */
import {
  createContext,
  use,
  useInsertionEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { Store } from "@/state/store";

type Fn = (...args: never[]) => unknown;
export type StoreActions = {
  [K in keyof Store as Store[K] extends Fn ? K : never]: Store[K];
};

export type TodaySlice = Pick<
  Store,
  | "ready"
  | "onboarded"
  | "now"
  | "plan"
  | "agenda"
  | "extras"
  | "skippedToday"
  | "todayOnly"
  | "todayOnlyOffered"
  | "focusOffered"
  | "guidance"
  | "status"
  | "asides"
  | "returned"
  | "pause"
  | "reading"
  | "upNext"
  | "heartSuggestion"
  | "freezeNotice"
  | "goals"
  | "order"
  | "lighterMinutes"
  | "motiveHints"
  | "teacherChecks"
  | "asks"
>;
export type ProgressSlice = Pick<
  Store,
  | "ready"
  | "onboarded"
  | "now"
  | "snapshot"
  | "log"
  | "holds"
  | "noor"
  | "level"
  | "streak"
  | "bestStreak"
  | "freezes"
  | "maxFreezes"
  | "frozenDays"
  | "daysToNextFreeze"
  | "pausedDays"
  | "schedule"
  | "daysSet"
  | "travel"
  | "byHeart"
  | "khatm"
  | "pace"
  | "readSpeed"
  | "saved"
  | "estimates"
  | "outlook"
>;
export type SettingsSlice = Pick<
  Store,
  | "ready"
  | "onboarded"
  | "failure"
  | "settings"
  | "appearance"
  | "feedback"
>;

const ActionsContext = createContext<StoreActions | null>(null);
const TodayContext = createContext<TodaySlice | null>(null);
const ProgressContext = createContext<ProgressSlice | null>(null);
const SettingsContext = createContext<SettingsSlice | null>(null);

/** One object for the life of the provider: each entry calls the function the latest value holds. */
function useActions(value: Store): StoreActions {
  const latest = useRef(value);
  // Before any effect of the screens under it runs, so an action called from one is the current one.
  useInsertionEffect(() => {
    latest.current = value;
  });
  const [actions] = useState(() => {
    const out: Record<string, Fn> = {};
    for (const key of Object.keys(value) as (keyof Store)[]) {
      if (typeof value[key] !== "function") continue;
      out[key] = (...args: never[]) => (latest.current[key] as Fn)(...args);
    }
    return out as unknown as StoreActions;
  });
  return actions;
}

/** Provides the narrow contexts from the store's whole value (the real one, or a development fixture's). */
export function StoreSlices({
  value,
  children,
}: {
  value: Store;
  children: React.ReactNode;
}) {
  const actions = useActions(value);
  const {
    ready,
    onboarded,
    now,
    plan,
    agenda,
    extras,
    skippedToday,
    todayOnly,
    todayOnlyOffered,
    focusOffered,
    guidance,
    status,
    asides,
    returned,
    pause,
    reading,
    upNext,
    heartSuggestion,
    freezeNotice,
    goals,
    order,
    lighterMinutes,
    motiveHints,
    teacherChecks,
    asks,
    snapshot,
    log,
    holds,
    noor,
    level,
    streak,
    bestStreak,
    freezes,
    maxFreezes,
    frozenDays,
    daysToNextFreeze,
    pausedDays,
    schedule,
    daysSet,
    travel,
    byHeart,
    khatm,
    pace,
    readSpeed,
    saved,
    estimates,
    outlook,
    failure,
    settings,
    appearance,
    feedback,
  } = value;
  const today = useMemo<TodaySlice>(
    () => ({
      ready,
      onboarded,
      now,
      plan,
      agenda,
      extras,
      skippedToday,
      todayOnly,
      todayOnlyOffered,
      focusOffered,
      guidance,
      status,
      asides,
      returned,
      pause,
      reading,
      upNext,
      heartSuggestion,
      freezeNotice,
      goals,
      order,
      lighterMinutes,
      motiveHints,
      teacherChecks,
      asks,
    }),
    [
      ready,
      onboarded,
      now,
      plan,
      agenda,
      extras,
      skippedToday,
      todayOnly,
      todayOnlyOffered,
      focusOffered,
      guidance,
      status,
      asides,
      returned,
      pause,
      reading,
      upNext,
      heartSuggestion,
      freezeNotice,
      goals,
      order,
      lighterMinutes,
      motiveHints,
      teacherChecks,
      asks,
    ],
  );
  const progress = useMemo<ProgressSlice>(
    () => ({
      ready,
      onboarded,
      now,
      snapshot,
      log,
      holds,
      noor,
      level,
      streak,
      bestStreak,
      freezes,
      maxFreezes,
      frozenDays,
      daysToNextFreeze,
      pausedDays,
      schedule,
      daysSet,
      travel,
      byHeart,
      khatm,
      pace,
      readSpeed,
      saved,
      estimates,
      outlook,
    }),
    [
      ready,
      onboarded,
      now,
      snapshot,
      log,
      holds,
      noor,
      level,
      streak,
      bestStreak,
      freezes,
      maxFreezes,
      frozenDays,
      daysToNextFreeze,
      pausedDays,
      schedule,
      daysSet,
      travel,
      byHeart,
      khatm,
      pace,
      readSpeed,
      saved,
      estimates,
      outlook,
    ],
  );
  const settingsSlice = useMemo<SettingsSlice>(
    () => ({
      ready,
      onboarded,
      failure,
      settings,
      appearance,
      feedback,
    }),
    [
      ready,
      onboarded,
      failure,
      settings,
      appearance,
      feedback,
    ],
  );
  return (
    <ActionsContext value={actions}>
      <SettingsContext value={settingsSlice}>
        <ProgressContext value={progress}>
          <TodayContext value={today}>{children}</TodayContext>
        </ProgressContext>
      </SettingsContext>
    </ActionsContext>
  );
}

function need<T>(value: T | null, name: string): T {
  if (!value) throw new Error(`${name} must be used inside StoreProvider`);
  return value;
}

export const useStoreActions = (): StoreActions =>
  need(use(ActionsContext), "useStoreActions");
export const useToday = (): TodaySlice => need(use(TodayContext), "useToday");
export const useProgress = (): ProgressSlice =>
  need(use(ProgressContext), "useProgress");
export const useSettings = (): SettingsSlice =>
  need(use(SettingsContext), "useSettings");
