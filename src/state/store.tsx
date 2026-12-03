import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { AyahRange } from '@/data/quran';
import {
  KHATM_KEY,
  type KhatmPace,
  type KhatmState,
  linesOf,
  NO_KHATM,
  READ_LOG,
  READ_RATING,
  readingToday,
  type ReadingToday,
  readKhatm,
  readNoor,
  readTitle,
  readIntoKhatm,
  recordReading,
  settleKhatm,
  startKhatm,
  stopKhatm,
  withPace,
} from '@/lib/khatm';
import { clearSession } from '@/lib/reading-session';
import { type HighlightColor, type Marks, MARKS_KEY, NO_MARKS, readMarks, withBookmark, withHighlight } from '@/lib/marks';
import { type Backup, type Dump, dumpOf, isLocalKey } from '@/lib/backup';
import {
  exportAll,
  getSetting,
  importAll,
  loadEdit,
  loadEntry,
  loadEdits,
  loadLogDetail,
  loadKeptBefore,
  loadLater,
  loadDayLog,
  loadLogFrom,
  loadEmptyPlanDays,
  loadLog,
  loadPlan,
  loadProgress,
  type LogRow,
  type ProgressRow,
  saveDeletion,
  saveEdit,
  saveOnboarding,
  saveDay,
  saveRecitation,
  setSetting,
  wipe,
  readLogUndos,
} from '@/lib/db';
import {
  addAside,
  agendaRows,
  ASIDE_KEY,
  type AsideResult,
  type AsideTarget,
  type AsideView,
  asideViews,
  asideWarning as asideWarningOf,
  bringBack as bringBackAside,
  DEFAULT_ASIDE_DAYS,
  ASSIGNED_KEY,
  GOALS_KEY,
  PAUSE_KEY,
  LONG_AYAH_KEY,
  readAgenda,
  type ReturnedView,
  returnedViews,
  settleAgenda,
  clearTodayOnly as clearOnly,
  ONLY_DROPS,
  setTodayOnly as setOnly,
  skipMissesDay as missesDay,
  skipTask as skipPlanTask,
  SKIPS_KEY,
  todayOnlyOffered,
  unskip,
  WALK_KEY,
} from '@/lib/agenda';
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
import { type Away, awayOf } from '@/lib/away';
import {
  BY_HEART_KEY,
  declineHeart,
  heartMask,
  heartSuggestion as suggestionOf,
  type HeartSuggestion,
  type HeartTarget,
  type HeartView,
  heartViews,
  autoHeart,
  markHeart,
  NO_HEART,
  unmarkHeart,
} from '@/lib/heart';
import { levelFor, longestStreak, streakFor, type Level } from '@/lib/game';
import { MOTIVE_HINTS_KEY, type MotiveHints, NO_HINTS, readHints } from '@/lib/motives';
import { type Asked, ASKED_BEFORE, type Asks, ASKS_KEY, newAsks, readAsks, withAsked } from '@/lib/asks';
import { addExtra, type ExtraChoices, extraChoices, type ExtraKind } from '@/lib/extra';
import { type AppStatus, cameBack, clockStale } from '@/lib/foreground';
import { type Focus, migrateFocus } from '@/lib/focus';
import { clearOrder as withoutPlace, type LearnOrder, migrateDirection, movePin as withPinMoved, NO_ORDER, ORDER_KEY, pinNext as withPin, pushLater as withLater } from '@/lib/order';
import { dismissGuidance as dismissedHints, focusMoved, type Guidance, guidanceOf } from '@/lib/guidance';
import { type KnownPart, rowsForParts } from '@/lib/parts';
import { type Holds, reconcileHolds } from '@/emblems/tiers';
import { parseJson } from '@/lib/json';
import { DEFAULT_FEEDBACK, FEEDBACK_KEY, type Feedback, readFeedback } from '@/lib/feedback';
import { withRecitation } from '@/lib/forecast';
import { APPEARANCE_KEY, type AppearanceChoice, startAppearance, switchAppearance } from '@/lib/appearance';
import { addEvidence, withoutEvidenceAt, type Evidence, MEMORY_LOG_KEY } from '@/lib/memory-model';
import { addSample, NO_PACE, PACE_KEY, type PaceState, type PaceView, paceView, readPace, readSampleOf, readSpeedOf, speedOf, speedsFrom } from '@/lib/pace';
import { type Queue, serialQueue } from '@/lib/queue';
import { ATTENDANCE_WINDOW_DAYS, attendanceOf, outlookOf, paceSpread } from '@/lib/attendance';
import { StoreSlices } from '@/state/store-slices';
import { overview } from '@/lib/overview';
import { biasOf, type EstimateRecord, ESTIMATES_KEY, readEstimates, recordDue, recordOf, withRecord } from '@/lib/selfcheck';
import {
  type Agenda,
  type AsidePurpose,
  buildPlan,
  DEFAULT_SETTINGS,
  focusOffered,
  isStalePlan,
  NO_AGENDA,
  type PartRating,
  NO_OUTLOOK,
  type Outlook,
  type PlanSettings,
  type PlanStatus,
  planStatus,
  projectCurve,
  kindOfLog,
  nextExtraId,
  readPlan,
  settleGapsFor,
  type Task,
  tasksFromLog,
  type TodayOnly,
  type UpNext,
  upNext as upNextOf,
  withFocus,
} from '@/lib/plan';
import { fingerprintOf, resolveCompletion } from '@/lib/completion';
import { type DayBasis, rebuildDay } from '@/lib/rebuild';
import { type Assigned, assignedText, cleanAssigned } from '@/lib/assigned';
import { addGoal as withGoal, type GoalOutlook, goalRefusal, type GoalStep, goalSteps, goalTitle, moveGoal, type NewGoal, removeGoal as withoutGoal } from '@/lib/goals';
import { endPause as withoutPause, pausedDays as pausedDaysOf, pausedOn, pauseMinutes, type PauseView, pauseView, startPause as withPause } from '@/lib/pause';
import { LOG_REFUSAL, type SessionRequest, sessionTask } from '@/lib/log-session';
import { applyRecitation, resolveRecitationDay, rowsFor } from '@/lib/recitation';
import { attemptBefore, type KeptEntry, longAyahRatings } from '@/lib/long-ayah';
import { emitRecited } from '@/lib/recited';
import { answerOf, applyCheck as checkOutcome, type CheckInput, NO_CHECKS, readTeacherChecks, TEACHER_CHECKS_KEY, type TeacherChecks, withAnswer } from '@/lib/checks';
import {
  checkUndo,
  type DeletionCase,
  deletion,
  deletionCase,
  editUndo,
  eventOfEdit,
  type LaterEdit,
  type LaterLog,
  readEditUndo,
  readKeptEdit,
  readingUndo,
  readRecord,
  readUndo,
  recoveryOf,
  workedOn,
  walkFromLog,
  dayBasis,
  type KeptEdit,
  type Undo,
  recitationUndo,
  rewindProgress,
  evidenceOfLog,
  evidenceOfUndo,
} from '@/lib/rewind';
import type { DetailRow } from '@/lib/week-report';
import type { PastEdit } from '@/lib/new-sections';
import { daysAsSet, type DaysSet, daysOn, readSchedule, SCHEDULE_KEY, type ScheduleHistory, withDays } from '@/lib/schedule';
import Storage from 'expo-sqlite/kv-store';
import { CLOCK_STORE_KEY, floorDay, nextSample, offsetAt, readClock, readTravel, setWithTravel, skippedBySetBack, skippedByTravel, TRAVEL_KEY, withTravel } from '@/lib/travel';
import { emptySnapshot, type Snapshot, withHeart, withRows } from '@/lib/snapshot';
import { stoppedTask } from '@/lib/stopped';
import { AyahState, type AyahStateValue, type Confidence, CONFIDENCE_STRENGTH, dayKey, dayStart, nextMidnight, resetDayCache, shiftDay } from '@/lib/strength';

const NO_GOALS: GoalOutlook[] = [];
const NO_UP_NEXT: UpNext = { relearning: false, items: [] };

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
  /** What was known by heart and is back in ordinary review because this recitation was not Solid: say so in one line. */
  leftByHeart: string[];
  /** Dated goals this recitation completed (lib/goals), by name: each gets its moment, once. */
  goalsMet: string[];
  /** Every open goal this recitation moved (lib/goals `goalSteps`): its count before and after, the nearest day first. Empty for a review: only memorizing moves a goal. */
  goalSteps: GoalStep[];
  /** The log row this recitation wrote (its `id`): Undo deletes it through `deleteEntry`. */
  entry?: number;
};

/**
 * Why a completion wrote nothing (lib/completion, PLAN §7.6), always said on screen (`refusalLine`): `busy` (a save is
 * under way), `already` (this very task was saved), `stale` (the data or a long ayah's turn changed while reciting),
 * `nothing` (no ayah of what was shown, up to the stop, can be credited), `gone` (no plan to credit it to).
 */
export type Refusal = { refused: 'busy' | 'already' | 'stale' | 'nothing' | 'gone' };

export function isRefusal(result: TaskResult | Refusal | null | undefined): result is Refusal {
  return !!result && 'refused' in result;
}

/** What applying a teacher's check did (lib/checks): how many ayahs it moved, and how many kept the student's own newer recitation. */
export type CheckApplied = { status: 'applied'; applied: number; newer: number; notMemorized: number } | { status: 'already' };

/** What logging a session did: the recitation's result and what was logged, or the line saying why not. */
export type LogSessionResult = { ok: true; result: TaskResult; title: string } | { ok: false; message: string };

/** What a reading session gave, with whether it completed the khatm. */
export type ReadResult = Omit<TaskResult, 'newEmblems' | 'leftByHeart' | 'goalsMet' | 'goalSteps'> & {
  /** What was read. */
  range: AyahRange;
  /** This reading reached An-Nas 6: the khatm is complete. */
  finished: boolean;
  /** Khatms completed, this one included. */
  completed: number;
};

/** A streak freeze spent while the reciter was away, not yet shown to them. */
export type FreezeNotice = {
  /** The newest day a freeze covered (YYYY-MM-DD). */
  day: string;
  /** How many covered days have not been shown yet, `day` included. */
  count: number;
};

export type Store = {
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
  /** What Today's motive hints remember (lib/motives): when the fewer-minutes hint was last dismissed. */
  motiveHints: MotiveHints;
  /** Dismisses the fewer-minutes hint today; it stays away PACE_HINT_QUIET_DAYS. Saved in settings. */
  dismissPaceHint: () => Promise<void>;
  /** The focus dial means something for this reciter (lib/focus): memorizing, something left to learn, half a juz memorized. */
  focusOffered: boolean;
  /** At most one suggestion about the focus, for Today's notes (lib/guidance), or null. */
  guidance: Guidance | null;
  /** Dismisses the focus suggestion (or the one-time "You can now choose your focus") for its quiet period. Saved in settings. */
  dismissGuidance: (kind: Guidance['kind']) => Promise<void>;
  /** Moves the focus dial. A shorter cycle is phased in (`withFocus`); replans as any setting does. */
  setFocus: (focus: Focus) => Promise<void>;
  /** What "Do more" can add once the day's plan is done (lib/extra). */
  extras: ExtraChoices;
  /** Adds one extra task for today from what tomorrow would ask for first; resolves its id, or null when not offered. */
  doMore: (kind: ExtraKind) => Promise<string | null>;
  /** Today's "Today only", or null (lib/agenda). */
  todayOnly: TodayOnly | null;
  /** "Today only" can be offered now: a new task and a review task are both pending, and none is set. */
  todayOnlyOffered: boolean;
  /** Only new work, or only review, today: the other kinds are skipped as "Not today" skips them; the floor stays. */
  setTodayOnly: (keep: TodayOnly['keep']) => Promise<boolean>;
  /** Takes back today's "Today only": what it skipped comes back. */
  clearTodayOnly: () => Promise<boolean>;
  /**
   * Set every ayah in the ranges to a state. Confidence applies to Memorized only. Resolves the edit's
   * number (`undoEdit` takes it back exactly), 0 when nothing changed.
   */
  markRanges: (ranges: AyahRange[], state: AyahStateValue, confidence?: Confidence) => Promise<number>;
  /** Records everything the reciter already knows, each part with its own strength and last review. */
  markParts: (parts: KnownPart[]) => Promise<number>;
  /**
   * Saves a batch edit of what is memorized (lib/memorized `diffMemorized().rows`) in one transaction, then
   * rebuilds as any progress edit does: holds reconciled, completed tasks kept, pending ones rebuilt, by heart
   * and goals settled by the plan. If the save fails, nothing in memory has changed.
   */
  editMemorized: (rows: ProgressRow[]) => Promise<number>;
  /**
   * Takes back an edit of what is memorized (a quick fix's Undo): its ayahs are as they were before it, and
   * anything recited since is worked out again on top (lib/rewind). False when there is no such edit.
   */
  undoEdit: (seq: number) => Promise<boolean>;
  /**
   * Deletes a History entry (lib/rewind) as if it had never happened: the log row goes (its noor, its day for
   * the streak and freezes), progress goes back to how the history without it gives (later entries worked out
   * again), and with it the walk, goals it met, by heart it ended, a reading's khatm position, its pace sample,
   * holds and today's plan (a task it completed today is pending again). An entry saved before entries kept
   * anything comes off the log only. Resolves what was done (`DeletionCase`), or null when there is no such entry.
   */
  deleteEntry: (id: number) => Promise<DeletionCase | null>;
  /** What deleting this entry would do, for the confirmation's words; null when there is no such entry. */
  deletionOf: (id: number) => Promise<DeletionCase | null>;
  /** The log from day `from` to `to` with each row's undo record, for Weekly insights (lib/week-report). Reads only. */
  weekEntries: (from: string, to: string) => Promise<DetailRow[]>;
  /** Every edit of what is memorized, as new sections read them (lib/new-sections `PastEdit`), oldest first. */
  pastEdits: () => Promise<PastEdit[]>;
  /**
   * "Recite now" for a stretch (the path's section or surah): today's own task when it is exactly that,
   * else an extra of today's plan of the right kind (new lines of what is not memorized, else review),
   * pending, to open in `/recite?task=<id>` so the timer and the rating apply. Refused in one line
   * (lib/log-session `LOG_REFUSAL`) as a logged session is.
   */
  reciteNow: (request: { kind: SessionRequest['kind']; ranges: AyahRange[] }) => Promise<{ ok: true; id: string } | { ok: false; message: string }>;
  /**
   * Reading a stretch (a reading session, Log a session's Reading, the path's "Read today"): read into the khatm
   * going, wherever it is in it and in any order (lib/khatm `readIntoKhatm`), unless `options.khatm` is false;
   * with no khatm going, or kept out, logged as reading and the khatm stays. A read day, for the streak, either way.
   * Untimed unless `seconds`.
   */
  logRead: (range: AyahRange, startedAt?: number, seconds?: number | null, options?: { khatm?: boolean }) => Promise<ReadResult | null>;
  /** What has been asked outside setup, and when (lib/asks): the questions after a recitation and Today's by-heart line. */
  asks: Asks;
  /** Records a question as answered or dismissed today and resolves the new state. Saved, so each is asked once. */
  markAsked: (kind: Asked) => Promise<Asks>;
  /**
   * Ends setup: saves what the reciter already knows, their plan settings and any khatm
   * together (and that nothing has been asked since: lib/asks), then builds the first plan.
   */
  finishOnboarding: (settings: PlanSettings, parts?: KnownPart[], reading?: KhatmPace | null) => Promise<void>;
  /**
   * `startedAt` is when the recitation began (it decides the day). `seconds` is the active time the
   * reciter timed, pauses and time away left out, or null when they did not time it: only a timed
   * recitation teaches the pace model (lib/pace), and the plan follows it from its next build.
   * `upTo` ("Stopped early?", lib/stopped): the ayah the reciter stopped after; only what came before
   * it is credited, as the task trimmed by `stoppedTask`. A stop point the task does not have credits nothing.
   */
  completeTask: (
    task: string | Task,
    rating: Confidence,
    startedAt?: number,
    seconds?: number | null,
    parts?: PartRating[] | null,
    upTo?: number | null,
    generation?: number,
  ) => Promise<TaskResult | Refusal>;
  /**
   * Bumped by restore and Start over (in memory: Recite does not survive a restart). Recite passes the value it
   * opened with, so a recitation of data that has since been replaced is refused with a reason, never credited.
   */
  dataGeneration: number;
  /** The recite screen said "Timing helps the plan learn your pace." today (lib/shown `showsTimerNote`): saved in the hints. */
  markTimerNoted: () => Promise<void>;
  /**
   * Teacher checks (lib/checks): whether they apply automatically, and what this phone answered.
   * Only the social layer reads the server; the store applies and remembers.
   */
  teacherChecks: TeacherChecks;
  /**
   * Applies a teacher's check to progress through the recitation's computation: memorized ayahs only, an
   * ayah recited on the check's day or later keeps its own, credited to the check's day, with no log row
   * (no noor, streak or History). Compute, commit (progress, plan, agenda, holds and the answer in one
   * transaction), publish; tell the server only after it resolves. 'already' when this phone applied it.
   */
  applyCheck: (check: CheckInput) => Promise<CheckApplied>;
  /** "Not now" for a check: not asked about again on this phone (it can still be applied from the class page). */
  declineCheck: (id: string) => Promise<void>;
  /** "Apply teacher checks automatically", off by default. */
  setAutoChecks: (on: boolean) => Promise<void>;
  /** The mushaf's bookmarks and highlights (lib/marks): the reciter's own, backed up with everything else. */
  marks: Marks;
  /** Bookmarks an ayah, or takes its bookmark off. */
  toggleBookmark: (ayah: number) => Promise<void>;
  /** Highlights an ayah in a colour, or clears it with null. */
  setHighlight: (ayah: number, color: HighlightColor | null) => Promise<void>;
  /**
   * Records a session recited outside the app today (lib/log-session): new lines or review of a stretch,
   * rated, optionally with its minutes. Completed through the recitation's own path (progress, log, noor,
   * streak, freezes, goals, by heart, History), untimed. Refused in one line when the stretch has nothing
   * of that kind; today's own task when the request is exactly it.
   */
  logSession: (request: SessionRequest & { rating: Confidence }) => Promise<LogSessionResult>;
  /** The reciter's pace as the model has it: each kind's time a line and how sure it is. */
  pace: PaceView;
  /** Forgets every timed recitation and goes back to the default assumptions. Today's plan is re-costed only if nothing is recited yet. */
  resetPace: () => Promise<void>;
  updateSettings: (settings: PlanSettings) => Promise<void>;
  startOver: () => Promise<void>;
  /**
   * Plan state beyond progress: the review walk's position, today's skips, what
   * is set aside. Pass it to `forecast`, `whyOf`, `passageOutlook` and
   * `summarizePlan` so they see what the plan sees.
   */
  agenda: Agenda;
  /** Takes a pending task out of today's plan; its material is first in line tomorrow. False if there is no such pending task. */
  skipTask: (taskId: string) => Promise<boolean>;
  /** Puts a task skipped today back into today's plan, rebuilt as things stand now. */
  undoSkip: (taskId: string) => Promise<boolean>;
  /** Tasks skipped today, as they were when skipped. */
  skippedToday: Task[];
  /** True when skipping this task leaves today with nothing recited and nothing pending: a missed day, for streak and freezes. */
  skipMissesDay: (taskId: string) => boolean;
  /**
   * Sets a surah, quarter, hizb, juz or passage aside for review or for
   * memorizing, for `days` days (default 7; null until brought back). Today's
   * plan is rebuilt; completed tasks stay as they were.
   */
  setAside: (target: AsideTarget, purpose: AsidePurpose, days?: number | null) => Promise<AsideResult | false>;
  /**
   * Whether setting this aside would put away material that is already slipping ('weak': below
   * repair strength; 'overdue': twice its interval unreviewed), to say so before confirming. Null if not.
   * A set-aside always holds at least ASIDE_MIN_DAYS whatever its state.
   */
  asideWarning: (target: AsideTarget, purpose?: AsidePurpose) => 'weak' | 'overdue' | null;
  /**
   * Whether the daily minutes are enough: `overloaded` (lib/plan `overloadedOf`: also below the
   * needed figure, or while late material is still being paid),
   * the one "minutes a day needed" figure (`neededMinutes`, the summary's), and how many passages
   * are already late (`behind`). Why new work is slowed (`slowed`, `repairPercent`) or given to
   * relearning (`relearning`). And `away`: the absence before today, when there was one (see
   * lib/away). For Today: never fall behind, or change the day, silently.
   */
  status: StoreStatus;
  /** Brings set-aside material back now (an `asides[].id`). */
  bringBack: (id: string) => Promise<boolean>;
  /** What is set aside, with when each comes back, and a suggestion to bring back open-ended ones that are slipping. */
  asides: AsideView[];
  /** What came back in the last few weeks, newest first, with why. */
  returned: ReturnedView[];
  /**
   * Marks a surah or passage known by heart (lib/heart): its memorized ayahs leave ordinary
   * review and come up once a year as a check. Today's plan is rebuilt; completed tasks stay
   * as they were. False when nothing in it is memorized.
   */
  markByHeart: (target: HeartTarget) => Promise<boolean>;
  /** Returns by-heart passages to ordinary review. False when none was by heart. */
  reviewAgain: (passages: number[]) => Promise<boolean>;
  /** What is by heart, a row per stretch, with its next check. */
  byHeart: HeartView[];
  /** One short surah that has held settled long enough to offer by heart, or null. */
  heartSuggestion: HeartSuggestion | null;
  /** Answers the suggestion: by heart, or keep reviewing (not offered again for that surah for a year). */
  answerHeartSuggestion: (surah: number, byHeart: boolean) => Promise<void>;
  /**
   * Dated goals (lib/goals) as they stand today: unmet ones the nearest day first, then the met.
   * The same list as `status.goals`. Empty for a reader who does no hifz.
   */
  goals: GoalOutlook[];
  /**
   * Sets a dated goal: a surah, juz or hizb, or an amount more, to have memorized by `by`
   * (YYYY-MM-DD, after today). Refused, with a short line to show, when it cannot be: MAX_GOALS
   * (10) already open ("You have 10 goals. Remove one first."), the same one already set, a
   * reader who does no hifz. Today is replanned only while nothing is recited.
   */
  addGoal: (wanted: NewGoal, by: string) => Promise<{ ok: boolean; message: string | null }>;
  /** Moves a goal's day. False when there is no such unmet goal or the day is not after today. */
  updateGoal: (id: string, by: string) => Promise<boolean>;
  /** Removes a goal, met or not. */
  removeGoal: (id: string) => Promise<boolean>;
  /**
   * The order of new lines as the reciter steered it (lib/order): surahs pinned "Memorize next"
   * and pushed "Later". Review never reads it.
   */
  order: LearnOrder;
  /** What new work will learn next, in order (`upNext` in lib/plan): Your plan → Up next. Empty for a reader. */
  upNext: UpNext;
  /** Pins a surah to the front of new work, after any pinned before. Today is replanned only while nothing is recited. */
  pinNext: (surah: number) => Promise<boolean>;
  /** Moves a surah behind everything else in new work, until taken back. */
  pushLater: (surah: number) => Promise<boolean>;
  /** Takes a surah out of "Memorize next" or "Later": back to its place in the reciter's order. */
  clearOrder: (surah: number) => Promise<boolean>;
  /** Moves a pin one place earlier (-1) or later (+1). */
  movePin: (surah: number, by: -1 | 1) => Promise<boolean>;
  /**
   * A class's open assignments as the plan is to see them (lib/assigned): the whole list each
   * time, from the social layer, which reads the server; an empty list when signed out, not
   * sharing or in no class. Checked entry by entry, saved on the phone only, and carried as
   * `agenda.assigned`. Today is replanned only while nothing is recited (as a settings change
   * is). False when nothing changed. A reader who does no hifz holds none.
   */
  setAssigned: (list: Assigned[]) => Promise<boolean>;
  /**
   * Lighter days (lib/pause), for travel or illness: the pause running today (its last day, days
   * left), or null. While it runs the day is `lighterMinutes` at most, review only.
   */
  pause: PauseView | null;
  /**
   * Lighter days (past, today's and those still to come) with nothing recited. The streak passes over them, so they are
   * in `frozenDays` too: a calendar asks this set first, and draws such a day as a day off, never as a spent freeze.
   */
  pausedDays: ReadonlySet<string>;
  /** Which days were set, as they were (lib/schedule `daysOn`); empty until first kept. */
  schedule: ScheduleHistory;
  /**
   * The days set on each date, as streaks, freezes, awards and attendance judge a past day (lib/schedule
   * `daysAsSet`): pass it where a lib takes `active` / `weekDays`, never `settings.days`, for any day but today.
   */
  daysSet: DaysSet;
  /** Dates skipped by travel (lib/travel), ascending: drawn as their own mark, never missed or recited. */
  travel: readonly string[];
  /** The minutes a lighter day asks for at most. */
  lighterMinutes: number;
  /** Starts lighter days from today for 3, 7 or 14 days, or until ended (null: 21 at most). Today's pending tasks are rebuilt. */
  startPause: (days: number | null) => Promise<boolean>;
  /** Ends the pause today. False when none is running. */
  endPause: () => Promise<boolean>;
  /** The theme: System, Light or Dark. Applied before the first screen shows. */
  appearance: AppearanceChoice;
  /** Saves a theme and applies it, reopening the app when the colours must change. */
  setAppearance: (choice: AppearanceChoice) => Promise<void>;
  /**
   * Reading the Quran cover to cover (lib/khatm): the khatm going, if any, and how many are
   * done. Reading lives beside hifz: it never touches progress, the plan or its budget.
   */
  khatm: KhatmState;
  /** Today's reading for the khatm going (its portion, what is left of it), or null with none. */
  reading: ReadingToday | null;
  /** The reading multiplier from the pace model (1 as assumed). */
  readSpeed: number;
  /** Starts a khatm from Al-Fatihah with this pace. The count of khatms done is kept. */
  startReading: (pace: KhatmPace) => Promise<void>;
  /** Changes the khatm's pace; today's portion is worked out again from where the day began. */
  setReadingPace: (pace: KhatmPace) => Promise<void>;
  /** Stops the khatm going (its count of finished khatms stays). */
  stopReading: () => Promise<void>;
  /**
   * Records reading from where the reader stands to ayah `to`, inclusive. `startedAt` decides
   * the day as a recitation's does; `seconds` (timed) teaches the reading pace. Null when there
   * is nothing to record (no khatm, or `to` before the position).
   */
  logReading: (to: number, startedAt?: number, seconds?: number | null) => Promise<ReadResult | null>;
  /** The Sounds, Haptics and Time my recitations switches (lib/feedback), all on by default. */
  feedback: Feedback;
  setFeedback: (next: Feedback) => Promise<void>;
  /** Everything saved on this phone, read only: what a backup is made from (lib/backup `snapshotOf`). */
  exportData: () => Promise<Dump>;
  /** Replaces everything on this phone with a backup. Rejects, with nothing changed, if it cannot be saved. */
  restoreFrom: (backup: Backup) => Promise<void>;
  /** A new token whenever anything saved may have changed; the backup layer watches it. */
  saved: object;
  /**
   * How the reciter really goes, for the estimates (lib/attendance): attendance lately, the
   * self-check's bias, the window's ends. Pass it to `summarizePlan`, `finishWindow` and
   * `previewGoal` so they say what `status` says; `buildPlan` never takes it.
   */
  outlook: Outlook;
  /** What the projection said week by week (lib/selfcheck), oldest first: the self-check reads it. */
  estimates: EstimateRecord[];
};

/** `planStatus` plus the absence before today, if any. */
export type StoreStatus = PlanStatus & { away: Away | null };

const StoreContext = createContext<Store | null>(null);

/** The status before the launch has read anything: nothing to say yet. */
/** Plan statuses kept for reuse, a snapshot's: enough for a change and its undo. */
const STATUS_CACHE = 4;
const statusCache = new WeakMap<Snapshot, { key: string; value: PlanStatus }[]>();

/**
 * `planStatus`, once per (day, snapshot, settings, agenda, outlook): a change that comes back to what was (a pause
 * started and ended, a skip undone) or only moves the clock within the day reuses the answer. The snapshot is
 * compared by identity (it is immutable), the rest by content.
 */
function cachedStatus(snapshot: Snapshot, settings: PlanSettings, now: number, agenda: Agenda, outlook: Outlook): PlanStatus {
  const key = `${dayKey(now)}|${JSON.stringify(settings)}|${JSON.stringify(agenda)}|${JSON.stringify(outlook)}`;
  const kept = statusCache.get(snapshot) ?? [];
  const hit = kept.find((c) => c.key === key);
  if (hit) return hit.value;
  // Projected from the day's start, not the store's `now`: the status is one answer a day (as the cache is keyed),
  // and `now` is whenever it was last refreshed (midnight, a mutation, a launch), so projecting from it gave a goal a
  // different landing day after a plain relaunch (decay over the hours between moved the estimate).
  const value = planStatus(snapshot, settings, startOfDay(now), agenda, outlook);
  statusCache.set(snapshot, [{ key, value }, ...kept].slice(0, STATUS_CACHE));
  return value;
}

/**
 * The days each date is judged by for streaks, freezes, Perfect week and attendance: the set days as they were
 * (lib/schedule `daysAsSet`), a date skipped by travel passed over (lib/travel `setWithTravel`).
 */
function judgedDays(schedule: ScheduleHistory, days: readonly boolean[], travel: readonly string[]): DaysSet {
  return setWithTravel(daysAsSet(schedule, days), new Set(travel));
}

/** The phone's last look at the clock (lib/travel), kept on the phone only; unreadable is none. */
function loadClock() {
  try {
    return readClock(Storage.getItemSync(CLOCK_STORE_KEY));
  } catch {
    return null;
  }
}
function saveClock(sample: ReturnType<typeof nextSample>) {
  try {
    Storage.setItemSync(CLOCK_STORE_KEY, JSON.stringify(sample));
  } catch {
    // A look not kept is taken again next time.
  }
}

const startOfDay = dayStart;

/**
 * The set days a day's reading portion is judged by: the days that day began with (lib/schedule, forward-effective),
 * so turning today off after a recitation leaves today's reading until tomorrow, as the sheet says (Q-062).
 * Before anything is recited a change holds from today, so it is today's at once. Unknown history: today's settings.
 */
function readingDays(schedule: ScheduleHistory, day: string, days: boolean[]): boolean[] {
  return daysOn(schedule, day) ?? days;
}
/**
 * The settings today's plan is built and rebuilt with: `settings` with the days set today (lib/schedule `daysOn`,
 * forward-effective), never days that take effect tomorrow (D-G). A change of set days after something is recited
 * today is tomorrow's, so every rebuild later today (an aside, a check, a recitation, an edit) still plans the day as
 * it began; before anything is recited the change holds from today, so it is today's at once. Unknown history: as set.
 */
function planSettingsOn(settings: PlanSettings, schedule: ScheduleHistory, time: number): PlanSettings {
  const days = daysOn(schedule, dayKey(time));
  return !days || days.every((on, i) => on === settings.days[i]) ? settings : { ...settings, days };
}
const NOT_READY: PlanStatus = { overloaded: false, neededMinutes: 0, behind: 0, slowed: 'none', repairPercent: 0, relearning: false, targetMissed: false, finishAt: null, goals: [] };

function readSettings(saved: string | null, oldDirection: string | null): PlanSettings {
  const base: PlanSettings = { ...DEFAULT_SETTINGS, direction: oldDirection === 'start' ? 'start' : DEFAULT_SETTINGS.direction };
  if (!saved) return base;
  try {
    const parsed = JSON.parse(saved) as Partial<PlanSettings>;
    // "Stop forgetting old parts" is the focus dial's Keep it strong now (lib/focus).
    // A saved 'end' nobody chose was the old default: "Juz 'Amma first" now (lib/order).
    return migrateDirection(migrateFocus({ ...base, ...parsed, speed: { ...base.speed, ...parsed.speed } }));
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
  const [agenda, setAgenda] = useState<Agenda>(NO_AGENDA);
  // The newest agenda, for actions that run back to back before React re-renders.
  const latestAgenda = useRef<Agenda>(NO_AGENDA);
  const [log, setLog] = useState<LogRow[]>([]);
  const [holds, setHolds] = useState<Holds>({});
  const latestHolds = useRef<Holds>({});
  const [freezeState, setFreezeState] = useState<FreezeState>(NO_FREEZES);
  const latestFreezes = useRef<FreezeState>(NO_FREEZES);
  const [freezeSeen, setFreezeSeen] = useState<string | null>(null);
  const [motiveHints, setMotiveHints] = useState<MotiveHints>(NO_HINTS);
  // The newest hints, so a dismissal and a focus move back to back both land.
  const latestHints = useRef<MotiveHints>(NO_HINTS);
  // Until read, nothing is asked: the same as a reciter set up before the asks existed.
  const [asks, setAsks] = useState<Asks>(ASKED_BEFORE);
  const [estimates, setEstimates] = useState<EstimateRecord[]>([]);
  const latestEstimates = useRef<EstimateRecord[]>([]);
  // The saved records have been read since setup or the last start over: until then nothing is recorded, or a launch would write over them.
  const [estimatesRead, setEstimatesRead] = useState(false);
  const latestAsks = useRef<Asks>(ASKED_BEFORE);
  const latestFreezeSeen = useRef<string | null>(null);
  // The theme was read and applied as the app opened (lib/appearance), before any style was made.
  const [appearance, setAppearanceState] = useState<AppearanceChoice>(startAppearance);
  const latestAppearance = useRef<AppearanceChoice>(startAppearance);
  // Freeze settlements run one at a time, and never while a recitation is being saved
  // (that save settles freezes itself); one asked for meanwhile runs when the save ends.
  const freezeQueue = useRef<Promise<void>>(Promise.resolve());
  const freezeSyncPending = useRef(false);
  // Bumped by start over; a settlement queued under an older generation does nothing.
  const freezeGeneration = useRef(0);

  /** Starts or clears each surah's solid clock after progress changes. */
  const syncHolds = useCallback(
    async (current: Snapshot, time: number) => {
      // By heart is held as known (never decayed), as the screens show it.
      const next = reconcileHolds(withHeart(current, heartMask(latestAgenda.current.byHeart)), latestHolds.current, time);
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
  const latestSchedule = useRef<ScheduleHistory>([]);
  const [schedule, setSchedule] = useState<ScheduleHistory>([]);
  // Dates skipped by travel (lib/travel): passed over by streaks, freezes and Perfect week.
  const latestTravel = useRef<string[]>([]);
  const [travel, setTravel] = useState<string[]>([]);
  // The pace model; `settings.speed` is always what it gives (`speedOf`).
  const [paceState, setPaceState] = useState<PaceState>(NO_PACE);
  const latestPace = useRef<PaceState>(NO_PACE);
  // What each review showed of how the reciter remembers (lib/memory-model): kept for the model's gate, not read by the plan.
  const latestEvidence = useRef<readonly Evidence[]>([]);
  // True while a recitation is being saved; a second one started meanwhile is ignored.
  const completing = useRef(false);
  // Bumped by restore and Start over: Recite passes the value it opened with (lib/completion, PLAN §7.6).
  const generationRef = useRef(0);
  // Set days whose plan asked nothing (E20): attendance passes over them, in the day's plan and the estimates alike.
  const [emptyDays, setEmptyDays] = useState<string[]>([]);
  const [dataGeneration, setDataGeneration] = useState(0);
  // The khatm (reading), beside the plan: settled each day with it, saved with its own rows.
  const [khatmState, setKhatmState] = useState<KhatmState>(NO_KHATM);
  const latestKhatm = useRef<KhatmState>(NO_KHATM);
  const [feedback, setFeedbackState] = useState<Feedback>(DEFAULT_FEEDBACK);
  // Teacher checks (lib/checks): the automatic switch and this phone's answers.
  const [teacherChecks, setTeacherChecks] = useState<TeacherChecks>(NO_CHECKS);
  const latestChecks = useRef<TeacherChecks>(NO_CHECKS);
  const [marks, setMarks] = useState<Marks>(NO_MARKS);
  const latestMarks = useRef<Marks>(NO_MARKS);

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
        // A look at the clock first (lib/travel): a date the flight took away is excused before it is settled.
        const prev = loadClock();
        const offset = offsetAt(time);
        // A clock set ahead and put right: the real days before the date the phone had reached are passed over too (R7).
        const skipped = [
          ...skippedByTravel(prev, time, offset, (day) => recited.has(day), latestTravel.current),
          ...skippedBySetBack(prev, time, offset, latestLog.current, latestTravel.current),
        ];
        if (skipped.length) {
          const next = withTravel(latestTravel.current, skipped);
          await setSetting(db, TRAVEL_KEY, JSON.stringify(next));
          latestTravel.current = next;
          setTravel(next);
        }
        saveClock(nextSample(prev, time, offset));
        const change = settleFreezes(latestFreezes.current, recited, judgedDays(latestSchedule.current, latestSettings.current.days, latestTravel.current), dayKey(time), pausedDaysOf(latestAgenda.current.pause));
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

  // Every action that changes the plan or the agenda runs here, one at a time, in the order
  // asked; each reads the `latest*` refs inside its job, so none builds on stale state.
  const planQueue = useRef<Queue>(serialQueue());

  /**
   * Loads today's saved plan, or builds and saves one. With `previous`, a rebuild
   * keeps the tasks already completed in it instead of starting them over.
   * Unqueued: call it only from inside a `planQueue` job; elsewhere use `ensurePlan`.
   */
  /**
   * The day's basis (lib/rewind `dayBasis`, PLAN §7.1): progress and agenda as `day` began, every input since kept, for
   * `rebuildDay`. `pending` is a change being committed with this rebuild (not in the database yet): a recitation (its
   * undo; `today`: credited to this day, so it is left out like the day's others) or an edit or check (kept). Null when
   * the day's basis cannot be known (a recitation without its undo): the rebuild falls back to the older rule.
   */
  const basisFor = useCallback(
    async (current: Snapshot, agenda: Agenda, time: number, pending?: { at: number; undo: Undo; today: boolean } | { at: number; edit: KeptEdit }): Promise<DayBasis | null> => {
      const day = dayKey(time);
      const rows = await loadDayLog(db, day).catch(() => null);
      if (!rows) return null;
      const PENDING = Number.MAX_SAFE_INTEGER;
      const today: { seq: number | null; at: number; undo: Undo | null }[] = rows.filter((r) => kindOfLog(r.kind) !== null).map((r) => ({ seq: r.seq, at: r.at, undo: readUndo(r.undo) }));
      if (pending && 'undo' in pending && pending.today) today.push({ seq: PENDING, at: pending.at, undo: pending.undo });
      if (!today.length) return { snapshot: current, agenda };
      if (today.some((e) => typeof e.seq !== 'number')) return null;
      const first = Math.min(...today.map((e) => e.seq as number));
      const later = first === PENDING ? { logs: [], edits: [] } : await loadLater(db, first - 1).catch(() => null);
      if (!later) return null;
      const logs: LaterLog[] = [];
      for (const l of later.logs) {
        const undo = readUndo(l.undo);
        if (undo && typeof l.seq === 'number') logs.push({ id: l.id, seq: l.seq, at: l.at, undo });
      }
      const edits: LaterEdit[] = [];
      for (const e of later.edits) {
        const undo = readKeptEdit(e.data);
        if (undo) edits.push({ seq: e.seq, at: e.at, undo });
      }
      if (pending && 'undo' in pending && !pending.today) logs.push({ id: -1, seq: PENDING, at: pending.at, undo: pending.undo });
      if (pending && 'edit' in pending) edits.push({ seq: PENDING, at: pending.at, undo: pending.edit });
      return dayBasis(current, agenda, today, { logs, edits });
    },
    [db],
  );

  const planNow = useCallback(
    async (current: Snapshot, chosenSettings: PlanSettings, time: number, rebuild = false, previous?: Task[]) => {
      const day = dayKey(time);
      // Today's plan follows the days set today, whatever is waiting for tomorrow (D-G).
      const currentSettings = planSettingsOn(chosenSettings, latestSchedule.current, time);
      // The agenda as it stands today: asides whose time is up (or that must come back early) return, yesterday's skips clear.
      const before = latestAgenda.current;
      const settledDay = settleAgenda(before, current, currentSettings, time);
      let settled = settledDay.agenda;
      let replan = settledDay.replan;
      // Al-Fatihah and the short surahs known before the app are by heart by themselves (lib/heart `autoHeart`).
      const auto = currentSettings.hifz === false ? null : autoHeart(settled.byHeart, current, time);
      if (auto) {
        settled = { ...settled, byHeart: auto.heart };
        if (auto.added.length) replan = true;
      }
      // The share of set days lately recited (lib/attendance, audit M2): the day's plan finds its cycle for
      // the days really recited. Kept in memory only (never in `agendaRows`); today is left out, so it holds all day.
      const recitedDays = new Set(latestLog.current.map((row) => row.day));
      // Days whose plan asked nothing are passed over as rest days are: nothing was missed (E20).
      // A day whose plan asked nothing is passed over as a rest day (E20); a day emptied by skipping everything is not
      // (its skips are in `skipDays`): skipped work is never excused.
      const skippedOn = new Set(Object.values(settled.skipDays).flat());
      const empty = (await loadEmptyPlanDays(db, shiftDay(day, -ATTENDANCE_WINDOW_DAYS - 1)).catch(() => [] as string[])).filter((d) => !skippedOn.has(d) && d !== day);
      setEmptyDays(empty);
      const paused = new Set([...pausedDaysOf(settled.pause), ...empty].filter((d) => !recitedDays.has(d) && d !== day));
      const attendance = attendanceOf(recitedDays, judgedDays(latestSchedule.current, currentSettings.days, latestTravel.current), time, paused).share;
      if (attendance !== (settled.attendance ?? 1)) settled = { ...settled, attendance };
      // Today's reading portion is fixed as the day begins, beside the plan (lib/khatm).
      const khatmBefore = latestKhatm.current;
      const khatm = settleKhatm(khatmBefore, day, readingDays(latestSchedule.current, day, currentSettings.days), readSpeedOf(latestPace.current));
      const text = rebuild ? null : await loadPlan(db, day);
      // Read task by task: a damaged entry is dropped, never thrown on.
      const saved = readPlan(text);
      // A plan saved by the older page engine keeps its completed tasks; the pending ones are rebuilt as passages.
      // So does one saved before something came back today: it is rebuilt with it.
      const readable = Array.isArray(saved) && !isStalePlan(saved) && !replan ? saved : null;
      if (!readable && Array.isArray(saved) && !previous) previous = saved;
      let tasks: Task[];
      if (readable) tasks = readable;
      else if (previous) tasks = rebuildDay(current, currentSettings, time, previous, settled, await basisFor(current, settled, time));
      else {
        // No readable plan for today: it is unreadable, or none is saved although something was recited today (a
        // restore whose backup did not carry today's plan, E36: the clock set back leaves later days' plans the
        // newest). A blank plan would ask again for what was already recited today, so keep what the log says is
        // done and rebuild the rest. Each entry's undo record says which task it was and what it covered (E22).
        // Entries credited ahead while the clock was set back count as the day they were recited on (`workedOn`).
        const rows = await loadLogFrom(db, day).catch(() => latestLog.current.filter((row) => row.day >= day).map((row) => ({ ...row, seq: null, undo: null })));
        const today = workedOn(rows, day).map((row) => ({ ...row, ...recoveryOf(row.undo) }));
        const done = tasksFromLog(today);
        tasks = text || done.length ? rebuildDay(current, currentSettings, time, done, settled, await basisFor(current, settled, time)) : buildPlan(current, currentSettings, time, settled);
      }
      // A reader who does no hifz has no hifz tasks, whatever is marked memorized.
      if (currentSettings.hifz === false && !readable) tasks = tasks.filter((task) => task.done);
      // The plan, the agenda it was built with and the day's reading are saved together, or none is.
      const rows = agendaRows(before, settled);
      if (khatm.changed) rows.push({ key: KHATM_KEY, value: JSON.stringify(khatm.state) });
      await saveDay(db, { plans: readable ? [] : [{ day, json: JSON.stringify(tasks) }], settings: rows });
      latestAgenda.current = settled;
      setAgenda(settled);
      if (khatm.changed && latestKhatm.current === khatmBefore) {
        latestKhatm.current = khatm.state;
        setKhatmState(khatm.state);
      }
      latestPlan.current = tasks;
      planDay.current = day;
      setPlan(tasks);
      // Emblem holds read by heart as held: settled with what became by heart.
      if (auto?.added.length) await syncHolds(current, time);
    },
    [db, syncHolds, basisFor],
  );

  /** `planNow` as its own job on the plan queue, for the launch, the foreground and midnight. */
  const ensurePlan = useCallback(
    (current: Snapshot | null, currentSettings: PlanSettings | null, time: number) =>
      planQueue.current(() => planNow(current ?? latest.current, currentSettings ?? latestSettings.current, time)),
    [planNow],
  );

  /**
   * Reads everything saved and publishes it to the refs and to React, then settles freezes and
   * holds and loads (or builds) today's plan: the launch, and again after a backup is restored.
   * `queued`: already inside a plan queue job, so the plan is built here, not queued behind it.
   * `live` false after the reads: superseded, publish nothing.
   */
  const hydrate = useCallback(
    async (live: () => boolean, queued: boolean) => {
        const [rows, logRows, flag, savedSettings, direction, savedHolds, savedFreezes, savedSeen, savedWalk, savedSkips, savedAside, savedLong, savedPace, savedKhatm, savedHeart, savedGoals, savedPause] = await Promise.all([
          loadProgress(db),
          loadLog(db),
          getSetting(db, 'onboarded'),
          getSetting(db, 'plan_settings'),
          getSetting(db, 'direction'),
          getSetting(db, 'holds'),
          getSetting(db, FREEZES_KEY),
          getSetting(db, FREEZE_SEEN_KEY),
          getSetting(db, WALK_KEY),
          getSetting(db, SKIPS_KEY),
          getSetting(db, ASIDE_KEY),
          getSetting(db, LONG_AYAH_KEY),
          getSetting(db, PACE_KEY),
          getSetting(db, KHATM_KEY),
          getSetting(db, BY_HEART_KEY),
          getSetting(db, GOALS_KEY),
          getSetting(db, PAUSE_KEY),
        ]);
        // The retired link-based friends left `profile` and `friends` settings on older phones (and in their
        // backups); they are no longer read, and stay as harmless rows that travel with the backup like any setting.
        // A class's assignments are a side feature too: unreadable means none.
        const savedAssigned = await getSetting(db, ASSIGNED_KEY).catch(() => null);
        // The memory model's evidence is read from the log's undo data (the retired `memory_log` for older rows): unreadable means none.
        const savedEvidence = await getSetting(db, MEMORY_LOG_KEY).catch(() => null);
        const logUndos = await readLogUndos(db).catch(() => []);
        // The order of new lines (lib/order) is a side feature too: unreadable means the reciter's direction alone.
        const savedOrder = await getSetting(db, ORDER_KEY).catch(() => null);
        // A preference that cannot be read leaves sounds and haptics on.
        const savedFeedback = await getSetting(db, FEEDBACK_KEY).catch(() => null);
        // Teacher checks too: unreadable is off with nothing answered.
        const savedChecks = await getSetting(db, TEACHER_CHECKS_KEY).catch(() => null);
        // The mushaf's marks too: unreadable is none.
        const savedMarks = await getSetting(db, MARKS_KEY).catch(() => null);
        // Which days were set, as they were (lib/schedule): unreadable means none kept yet.
        const savedSchedule = await getSetting(db, SCHEDULE_KEY).catch(() => null);
        // Dates skipped by travel (lib/travel): unreadable means none.
        const savedTravel = await getSetting(db, TRAVEL_KEY).catch(() => null);
        if (!live()) return;
        latestTravel.current = readTravel(savedTravel);
        setTravel(latestTravel.current);
        latestMarks.current = readMarks(savedMarks);
        setMarks(latestMarks.current);
        latestChecks.current = readTeacherChecks(savedChecks);
        setTeacherChecks(latestChecks.current);
        setFeedbackState(readFeedback(savedFeedback));
        const loaded = withRows(emptySnapshot(), rows);
        const saved = readSettings(savedSettings, direction);
        // Before any timed recitation the reciter's existing speeds are the prior, so nothing they had is lost.
        const loadedPace = readPace(savedPace, speedsFrom(saved.speed));
        const loadedSettings: PlanSettings = { ...saved, speed: speedOf(loadedPace) };
        latestPace.current = loadedPace;
        setPaceState(loadedPace);
        latestEvidence.current = evidenceOfLog(logUndos, savedEvidence, loaded.heart);
        latest.current = loaded;
        setSnapshot(loaded);
        latestLog.current = logRows;
        setLog(logRows);
        latestSettings.current = loadedSettings;
        // Kept from today on the first launch that keeps it; earlier days stay unknown (never made up).
        let schedule = readSchedule(savedSchedule);
        if (!schedule.length && flag === '1') {
          schedule = withDays([], loadedSettings.days, dayKey(Date.now()));
          void setSetting(db, SCHEDULE_KEY, JSON.stringify(schedule)).catch(() => {});
        }
        latestSchedule.current = schedule;
        setSchedule(schedule);
        setSettings(loadedSettings);
        const parsedHolds = parseJson<Holds>(savedHolds, {});
        latestHolds.current = typeof parsedHolds === 'object' ? parsedHolds : {};
        setHolds(latestHolds.current);
        latestFreezes.current = readFreezes(savedFreezes);
        setFreezeState(latestFreezes.current);
        latestFreezeSeen.current = savedSeen;
        setFreezeSeen(savedSeen);
        const readable = readAgenda(savedWalk, savedSkips, savedAside, savedLong, savedHeart, savedGoals, savedPause, savedAssigned, savedOrder);
        // A walk position saved but unreadable comes back from the log's newest entry that moved it (E23).
        latestAgenda.current = readable.walk === null && savedWalk !== null && savedWalk.trim() !== 'null' ? { ...readable, walk: walkFromLog(logUndos) } : readable;
        setAgenda(latestAgenda.current);
        // Unreadable reads as no khatm, never a failure to open.
        latestKhatm.current = readKhatm(savedKhatm);
        setKhatmState(latestKhatm.current);
        // Days missed while the app was closed are settled before anything shows the streak.
        // If that save fails the app still opens; the next foreground or midnight tries again.
        if (flag === '1') await syncFreezes(Date.now()).catch(() => {});
        await syncHolds(loaded, Date.now());
        if (flag === '1') await (queued ? planNow(loaded, loadedSettings, Date.now()) : ensurePlan(loaded, loadedSettings, Date.now()));
        // Last, so the screens never show a set-up app before its plan is there.
        setOnboarded(flag === '1');
        setReady(true);
    },
    [db, ensurePlan, planNow, syncHolds, syncFreezes],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await hydrate(() => !cancelled, false);
      } catch (error) {
        if (cancelled) return;
        failed.current = true;
        setFailure(error instanceof Error ? error : new Error(String(error)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrate, attempt]);

  const retry = useCallback(() => {
    if (!failed.current) return;
    failed.current = false;
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  // Coming back to the app refreshes decay and, on a new day, the plan. Only a real return from the
  // background counts (lib/foreground): iOS also says `active` each time a system sheet, alert or the
  // notification shade closes, and refreshing on each of those re-ran every figure on every screen.
  const appStatus = useRef<AppStatus | null>(AppState.currentState as AppStatus | null);
  const clockAt = useRef(now);
  useEffect(() => {
    clockAt.current = now;
  }, [now]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      const back = cameBack(appStatus.current, status as AppStatus);
      appStatus.current = status as AppStatus;
      if (!back) return;
      // The time zone may have changed while away: days are worked out afresh (lib/strength's day cache).
      resetDayCache();
      const time = Date.now();
      if (!clockStale(clockAt.current, time)) return;
      setNow(time);
      if (!onboarded) return;
      syncFreezes(time).catch(() => {});
      // The newest progress and settings, read when the job runs.
      ensurePlan(null, null, time).catch(() => {});
    });
    return () => subscription.remove();
  }, [onboarded, ensurePlan, syncFreezes]);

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
        resetDayCache();
        const time = Date.now();
        setNow(time);
        // Yesterday is over: a freeze may cover it.
        syncFreezes(time).catch(() => {});
        ensurePlan(null, null, time)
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

  /**
   * An edit naming the long ayah in progress ends its attempt (lib/long-ayah `endsAttempt`: marked memorized, or not
   * started to begin it again), so the record goes with it, saved in the edit's transaction. Published by `endedAttempt`.
   */
  const attemptEnd = useCallback((rows: ProgressRow[]) => {
    const before = latestAgenda.current;
    const long = before.longAyah;
    if (!long || !rows.some((r) => r.ayah_id === long.ayah)) return null;
    const next: Agenda = { ...before, longAyah: null };
    return { next, settings: agendaRows(before, next) };
  }, []);
  const endedAttempt = useCallback((ended: { next: Agenda } | null) => {
    if (!ended) return;
    latestAgenda.current = ended.next;
    setAgenda(ended.next);
  }, []);

  const markRanges = useCallback(
    (ranges: AyahRange[], state: AyahStateValue, confidence: Confidence = 'solid') => planQueue.current(async () => {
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
      // Kept with what it replaced, so it can be undone and a later deletion can work it out again.
      const ended = attemptEnd(rows);
      const seq = await saveEdit(db, rows, time, JSON.stringify(editUndo(rows, base)), ended?.settings);
      endedAttempt(ended);
      const next = withRows(base, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      await syncHolds(next, time);
      if (onboarded) await planNow(next, latestSettings.current, time, true, planFor(time));
      return seq;
    }),
    [db, onboarded, planNow, planFor, syncHolds, attemptEnd, endedAttempt],
  );

  const markParts = useCallback(
    (parts: KnownPart[]) => planQueue.current(async () => {
      const time = Date.now();
      const rows = rowsForParts(parts, time);
      const ended = attemptEnd(rows);
      const seq = await saveEdit(db, rows, time, JSON.stringify(editUndo(rows, latest.current)), ended?.settings);
      endedAttempt(ended);
      const next = withRows(latest.current, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      await syncHolds(next, time);
      if (onboarded) await planNow(next, latestSettings.current, time, true, planFor(time));
      return seq;
    }),
    [db, onboarded, planNow, planFor, syncHolds, attemptEnd, endedAttempt],
  );

  const editMemorized = useCallback(
    (rows: ProgressRow[]) => planQueue.current(async () => {
      if (!rows.length) return 0;
      const time = Date.now();
      const ended = attemptEnd(rows);
      const seq = await saveEdit(db, rows, time, JSON.stringify(editUndo(rows, latest.current)), ended?.settings);
      endedAttempt(ended);
      const next = withRows(latest.current, rows);
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      await syncHolds(next, time);
      if (onboarded) await planNow(next, latestSettings.current, time, true, planFor(time));
      return seq;
    }),
    [db, onboarded, planNow, planFor, syncHolds, attemptEnd, endedAttempt],
  );

  /** Later entries and edits that keep an undo, read for a replay (lib/rewind). Inside a plan queue job only. */
  const laterOf = useCallback(
    async (seq: number): Promise<{ logs: LaterLog[]; edits: LaterEdit[] }> => {
      const later = await loadLater(db, seq);
      const logs: LaterLog[] = [];
      for (const l of later.logs) {
        const undo = readUndo(l.undo);
        if (undo && l.seq !== null) logs.push({ id: l.id, seq: l.seq, at: l.at, undo });
      }
      const edits: LaterEdit[] = [];
      for (const e of later.edits) {
        const undo = readKeptEdit(e.data);
        if (undo) edits.push({ seq: e.seq, undo, at: e.at });
      }
      return { logs, edits };
    },
    [db],
  );

  /** The entries before `seq` back to where a long ayah's attempt began (lib/long-ayah `attemptBefore`), read a page at a time. */
  const attemptOf = useCallback(
    (seq: number, ayah: number): Promise<KeptEntry[]> =>
      attemptBefore(
        async (before, limit) =>
          (await loadKeptBefore(db, Math.min(before, Number.MAX_SAFE_INTEGER), limit)).map(
            (r): KeptEntry => (r.edit ? { seq: r.seq, edit: readKeptEdit(r.data) } : { seq: r.seq, id: r.id ?? undefined, undo: readUndo(r.data) }),
          ),
        seq,
        ayah,
      ),
    [db],
  );

  const undoEdit = useCallback(
    (seq: number) => planQueue.current(async () => {
      const row = await loadEdit(db, seq);
      const undo = row ? readEditUndo(row.data) : null;
      if (!undo) return false;
      const time = Date.now();
      // Compute: the edit's ayahs as they were, with anything since worked out again on top.
      const r = rewindProgress(eventOfEdit(seq, undo), await laterOf(seq), latest.current, time);
      // Commit.
      await saveDeletion(db, {
        editSeq: seq,
        upsert: r.upsert,
        clear: r.clear,
        logUndos: r.logUndos.map((u) => ({ id: u.id, undo: JSON.stringify(u.undo) })),
        editUndos: r.editUndos.map((u) => ({ seq: u.seq, undo: JSON.stringify(u.undo) })),
        plans: [],
        settings: [],
      });
      // Publish, then holds and today's plan as after any edit.
      latest.current = r.snapshot;
      setSnapshot(r.snapshot);
      setNow(time);
      await syncHolds(r.snapshot, time);
      if (onboarded) await planNow(r.snapshot, latestSettings.current, time, true, planFor(time));
      return true;
    }),
    [db, laterOf, onboarded, planNow, planFor, syncHolds],
  );

  const finishOnboarding = useCallback(
    (chosen: PlanSettings, parts: KnownPart[] = [], reading: KhatmPace | null = null) => planQueue.current(async () => {
      const time = Date.now();
      const rows = rowsForParts(parts, time);
      const khatm = reading ? startKhatm(latestKhatm.current, reading, dayKey(time), chosen.days) : null;
      const next = withRows(latest.current, rows);
      // What setup left for later (reminders, a profile, by heart) starts unasked from today.
      const fresh = newAsks(dayKey(time));
      const extra = [{ key: ASKS_KEY, value: JSON.stringify(fresh) }, ...(khatm ? [{ key: KHATM_KEY, value: JSON.stringify(khatm) }] : [])];
      // One transaction: if this throws, nothing was saved and setup can simply be retried.
      await saveOnboarding(db, rows, JSON.stringify(chosen), extra);
      latestAsks.current = fresh;
      setAsks(fresh);
      if (khatm) {
        latestKhatm.current = khatm;
        setKhatmState(khatm);
      }
      latest.current = next;
      setSnapshot(next);
      setNow(time);
      latestPace.current = { prior: speedsFrom(chosen.speed), samples: [] };
      setPaceState(latestPace.current);
      // The speeds are the pace model's from the first day, exactly as a relaunch reads them back.
      const settled: PlanSettings = { ...chosen, speed: speedOf(latestPace.current) };
      latestSettings.current = settled;
      setSettings(settled);
      try {
        await syncHolds(next, time);
        await planNow(next, settled, time, true);
      } catch {
        // Setup is already saved. Holds and today's plan are both rebuilt from
        // saved progress the next time the app opens or returns to the foreground.
      }
      setOnboarded(true);
      // The schedule is kept from the day setup finishes (lib/schedule).
      if (!latestSchedule.current.length) {
        const first = withDays([], latestSettings.current.days, dayKey(Date.now()));
        latestSchedule.current = first;
        setSchedule(first);
        void setSetting(db, SCHEDULE_KEY, JSON.stringify(first)).catch(() => {});
      }
    }),
    [db, planNow, syncHolds],
  );

  const noor = useMemo(() => log.reduce((sum, row) => sum + row.noor, 0), [log]);
  const days = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const level = useMemo(() => levelFor(noor), [noor]);
  // Lighter days (lib/pause) with nothing recited are passed over by the streak exactly as frozen days are,
  // at no cost: so `frozenDays`, which every streak figure is given, holds both, and `pausedDays` tells them apart.
  const pausedDays = useMemo<ReadonlySet<string>>(() => new Set([...pausedDaysOf(agenda.pause)].filter((day) => !days.has(day))), [agenda.pause, days]);
  const frozenDays = useMemo<ReadonlySet<string>>(() => new Set([...freezeState.frozen, ...pausedDays]), [freezeState, pausedDays]);
  // The days set on each date (lib/schedule): every streak figure judges a past day by the days set then.
  const daysSet = useMemo<DaysSet>(() => judgedDays(schedule, settings.days, travel), [schedule, settings.days, travel]);
  const streak = useMemo(() => streakFor(days, now, daysSet, frozenDays), [days, now, daysSet, frozenDays]);
  const bestStreak = useMemo(() => longestStreak(days, daysSet, frozenDays), [days, daysSet, frozenDays]);
  const freezeNotice = useMemo(() => unseenFreeze(freezeState, freezeSeen), [freezeState, freezeSeen]);

  /**
   * A recitation in its three stages (compute, commit, publish). Inside a plan queue job only.
   * `logged` is a session recited outside the app (lib/log-session): added to today's plan,
   * completed as any task, and the day's pending tasks rebuilt around it in the same save.
   */
  const recite = useCallback(
    async (
      given: string | Task,
      rating: Confidence,
      startedAt: number,
      seconds: number | null,
      logged: Task | null,
      parts: PartRating[] | null = null,
      upTo: number | null = null,
    ): Promise<TaskResult | Refusal> => {
        // A freeze settlement already under way finishes first, so this one builds on it.
        await freezeQueue.current;
        const time = Date.now();
        // A recitation belongs to the day it began, which may not be the plan in memory's day.
        // A clock set back by hand cannot fill a missed day (lib/travel): credited to the day the phone had reached.
        const floor = floorDay(loadClock(), time, offsetAt(time));
        const { day, inMemory } = resolveRecitationDay({ startedAt, time, planDay: planDay.current, floor });
        const today = dayKey(time);
        let dayPlan: Task[] | null = inMemory ? latestPlan.current : null;
        if (!dayPlan) {
          const saved = readPlan(await loadPlan(db, day));
          dayPlan = Array.isArray(saved) ? saved : null;
          // Credited to the day the phone had reached, which has no plan saved: the plan the reciter worked from.
          if (!dayPlan && floor && day === floor && planDay.current === today) dayPlan = latestPlan.current;
        }
        if (logged && dayPlan) dayPlan = [...dayPlan, logged];
        // The task as Recite showed it (lib/completion, PLAN §7.6); an id alone means the plan's own task of that id.
        const shown = typeof given === 'string' ? (dayPlan?.find((t) => t.id === given) ?? null) : given;
        const refuse = async (refused: Refusal['refused']): Promise<Refusal> => {
          // Nothing to credit. Make sure the screens show today's plan, and write nothing.
          if (planDay.current !== today && onboarded) {
            await planNow(latest.current, latestSettings.current, time).catch(() => {});
          }
          return { refused };
        };
        if (!dayPlan || !shown) return refuse('gone');
        const fp = fingerprintOf(shown, day);
        const resolution = resolveCompletion(shown, fp, dayPlan, latestAgenda.current.longAyah);
        if (resolution.kind === 'already') return refuse('already');
        if (resolution.kind === 'stale') return refuse('stale');
        // Credited under the shown id, or (an extra changed, a task gone or done from elsewhere) as a new extra:
        // never by overwriting another task.
        const asExtra = resolution.kind === 'extra';
        // A new extra's id is free in the credited day's plan and in today's, which may also receive it (floor day).
        const idPool = day !== today && planDay.current === today ? [...dayPlan, ...latestPlan.current] : dayPlan;
        const taskId = asExtra ? nextExtraId(idPool) : shown.id;
        const base: Task = asExtra ? { ...shown, id: taskId, extra: true, done: false } : { ...shown, done: false };
        // Stopped early: the shown task as far as it was recited (lib/stopped), read against progress now.
        const task = upTo !== null ? stoppedTask(base, upTo, latest.current) : base;
        if (!task) return refuse('nothing');
        const snapshot = latest.current;
        const log = latestLog.current;
        const settings = latestSettings.current;
        const agendaBefore = latestAgenda.current;
        const noor = log.reduce((sum, row) => sum + row.noor, 0);

        // A long ayah's last part: the earlier parts' ratings in this attempt, from the kept undo records (PLAN §7.7,
        // lib/long-ayah). A failed read is not passed over: the recitation fails as a failed commit does (nothing written,
        // memory unchanged, the reciter told it was not saved), never memorized at the last part's rating alone.
        const last = task.kind === 'new' && task.part && task.part.of > 1 && task.part.index >= task.part.of ? task.part : null;
        let partRatings: Confidence[] | null = null;
        if (last) partRatings = longAyahRatings(await attemptOf(Infinity, last.ayah), last.ayah, last.index);

        // The settling gap in force before this review (E21: a firm passage's interval as the plan gives it now), kept in
        // the undo so a replay after a deletion reads the same gap.
        const settle = task.kind === 'new' ? null : settleGapsFor(snapshot, planSettingsOn(settings, latestSchedule.current, time), time, agendaBefore, task.ranges);
        // Compute: nothing is written or published yet.
        const recitation = applyRecitation({
          snapshot,
          task,
          rating,
          time,
          startedAt,
          day,
          settings,
          log,
          seconds,
          pace: latestPace.current,
          parts,
          partRatings,
          settle,
        });
        const { rows, entry, after, newEmblems, tunedSettings, pace: nextPace } = recitation;
        const doneTask: Task = { ...recitation.doneTask, fp };
        const donePlan = asExtra ? [...dayPlan, doneTask] : dayPlan.map((t) => (t.id === taskId ? doneTask : t));
        // Reciting the old review moves the walk on to where it stopped; a long ayah's part counts a day.
        let nextAgenda = withRecitation(agendaBefore, { ...recitation, time });
        // A planned task skipped today (by hand or by "Today only") and recited all the same is no longer skipped.
        if (asExtra && agendaBefore.skipped.day === day && agendaBefore.skipped.tasks.some((t) => t.id === shown.id)) nextAgenda = unskip(nextAgenda, shown.kind, time) ?? nextAgenda;
        // What deleting it from History needs to undo it exactly (lib/rewind): cheap, the rows it wrote as they were.
        const undo = recitationUndo({ task, rating, parts: doneTask.parts, rows, before: snapshot, agendaBefore, agendaAfter: nextAgenda, settle: recitation.settle });
        // By heart rated below Solid is back in ordinary review: named for the one-line notice.
        const kept = new Set(nextAgenda.byHeart?.items ?? []);
        const leftByHeart = heartViews({ ...NO_HEART, items: (agendaBefore.byHeart?.items ?? []).filter((i) => !kept.has(i)) }, after).map((v) => v.title);
        // Dated goals this recitation completed: marked met in the same save, named for their moment.
        const unmetBefore = new Set((agendaBefore.goals ?? []).filter((g) => !g.met).map((g) => g.id));
        const goalsMet = (nextAgenda.goals ?? []).filter((g) => g.met && unmetBefore.has(g.id)).map((g) => goalTitle(g.target));
        // The plan in memory afterwards, and every row to save: the credited day's plan,
        // plus today's rebuilt from the new snapshot when that is a different day.
        let nextPlan = donePlan;
        // A logged session's passages leave what is still pending today, as an edit's would; so do a task credited as
        // shown in place of a rebuilt one, and one credited as an extra (the kind closes; the rest is first tomorrow).
        if ((logged || asExtra || resolution.kind === 'replace') && day === today) nextPlan = rebuildDay(after, planSettingsOn(settings, latestSchedule.current, time), time, donePlan, nextAgenda, await basisFor(after, nextAgenda, time, { at: time, undo, today: true }));
        const plans = [{ day, json: JSON.stringify(nextPlan) }];
        if (day !== today) {
          let carried: Task[] = [];
          if (planDay.current === today) carried = latestPlan.current;
          else carried = readPlan(await loadPlan(db, today)) ?? [];
          // Credited ahead of today (the clock set back, lib/travel `floorDay`): the task the reciter worked from is
          // done on today's plan too, so Today never offers again what was just recited.
          if (day > today && Array.isArray(carried)) carried = asExtra ? [...carried, doneTask] : carried.map((t) => (t.id === taskId ? doneTask : t));
          nextPlan = rebuildDay(after, planSettingsOn(settings, latestSchedule.current, time), time, Array.isArray(carried) ? carried : [], nextAgenda, await basisFor(after, nextAgenda, time, { at: time, undo, today: false }));
          plans.push({ day: today, json: JSON.stringify(nextPlan) });
        }
        const nextHolds = reconcileHolds(withHeart(after, heartMask(nextAgenda.byHeart)), latestHolds.current, time);
        const extra: { key: string; value: string }[] = agendaRows(agendaBefore, nextAgenda);
        if (nextHolds) extra.push({ key: 'holds', value: JSON.stringify(nextHolds) });
        if (nextPace) extra.push({ key: PACE_KEY, value: JSON.stringify(nextPace) });
        if (tunedSettings) extra.push({ key: 'plan_settings', value: JSON.stringify(tunedSettings) });
        // Freezes settle with the recitation in it: one earned now, or spent on days missed since the last settlement.
        const nextLog = [...log, entry];
        const recited = new Set(nextLog.map((row) => row.day));
        const freezeChange = settleRecitation(latestFreezes.current, recited, judgedDays(latestSchedule.current, settings.days, latestTravel.current), today, entry.day, pausedDaysOf(latestAgenda.current.pause));
        // The memory model learns from this review's undo data (strengths before, gaps, rating): the same record a deletion reads, never a second.
        let nextEvidence = latestEvidence.current;
        for (const e of evidenceOfUndo(entry.at, undo.p, snapshot.heart)) nextEvidence = addEvidence(nextEvidence, e);

        // The one thing published early: the task counts as done in the plan from here,
        // so an edit arriving during the write cannot rebuild it as pending. Undone on failure.
        const planBefore = { tasks: latestPlan.current, day: planDay.current };
        latestPlan.current = nextPlan;
        planDay.current = day !== today ? today : day;
        let entryId: number | undefined;
        try {
          // Commit: progress, log, plan and settings in one transaction.
          const id = await saveRecitation(db, {
            rows,
            entry,
            plans,
            settings: extra,
            freezes: freezeChange.changed ? freezeChange.state : undefined,
            undo: JSON.stringify(undo),
          });
          nextLog[nextLog.length - 1] = { ...entry, id };
          entryId = id;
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
        if (nextPace) latestPace.current = nextPace;
        latestEvidence.current = nextEvidence;
        if (nextAgenda !== agendaBefore) {
          latestAgenda.current = nextAgenda;
          setAgenda(nextAgenda);
        }
        if (freezeChange.changed) {
          latestFreezes.current = freezeChange.state;
          setFreezeState(freezeChange.state);
        }
        setSnapshot(published);
        if (nextHolds) setHolds(nextHolds);
        setLog(nextLog);
        setPlan(nextPlan);
        if (tunedSettings) setSettings(tunedSettings);
        if (nextPace) setPaceState(nextPace);
        setNow(time);
        // Told after it is saved (pooled ratings listens, when the reciter opted in); nothing it does can change this.
        emitRecited({ task, snapshot, now: time, seconds, rating });

        return {
          earned: entry.noor,
          levelBefore: levelFor(noor),
          levelAfter: levelFor(noor + entry.noor),
          streak: streakFor(recited, time, judgedDays(latestSchedule.current, settings.days, latestTravel.current), new Set([...latestFreezes.current.frozen, ...pausedDaysOf(latestAgenda.current.pause)])),
          streakGrew: !log.some((row) => row.day === entry.day),
          newEmblems,
          freezeEarned: freezeChange.earned.includes(entry.day),
          leftByHeart,
          goalsMet,
          // Read from the two snapshots (cheap, no projection): never from `status`, which is deferred.
          goalSteps: goalSteps(agendaBefore.goals, snapshot, after),
          ...(entryId !== undefined ? { entry: entryId } : {}),
        };
    },
    [db, planNow, onboarded, basisFor, laterOf, attemptOf],
  );

  /** After a recitation's job: a freeze settlement that waited for it runs now. */
  const doneCompleting = useCallback(() => {
    completing.current = false;
    if (freezeSyncPending.current) {
      freezeSyncPending.current = false;
      syncFreezes(Date.now()).catch(() => {});
    }
  }, [syncFreezes]);

  const completeTask = useCallback(
    async (
      task: string | Task,
      rating: Confidence,
      startedAt = 0,
      seconds: number | null = null,
      parts: PartRating[] | null = null,
      upTo: number | null = null,
      generation?: number,
    ): Promise<TaskResult | Refusal> => {
      // A second tap while one is being saved writes nothing, with its reason (C2); anything else waits its turn on the plan queue.
      if (completing.current) return { refused: 'busy' };
      completing.current = true;
      return planQueue.current(async () => {
        try {
          // Restored or started over while Recite was open: the data it was recited against is gone.
          if (generation !== undefined && generation !== generationRef.current) return { refused: 'stale' } as const;
          // The trimming happens inside the job, on the plan and progress as they are by then.
          return await recite(task, rating, startedAt, seconds, null, parts, upTo);
        } finally {
          doneCompleting();
        }
      });
    },
    [recite, doneCompleting],
  );

  /**
   * A teacher's check, applied (lib/checks), in the recitation's three stages: compute (`applyCheck`, which
   * runs `applyRecitation` on the ayahs it may move), commit (progress, today's rebuilt plan, the agenda,
   * holds and the answer in one transaction, with no log row), publish. A failed commit changes nothing.
   */
  const applyCheck = useCallback(
    (check: CheckInput): Promise<CheckApplied> =>
      planQueue.current(async () => {
        if (answerOf(latestChecks.current, check.id) === 'applied') return { status: 'already' } as const;
        const time = Date.now();
        const today = dayKey(time);
        const snapshot = latest.current;
        const settings = latestSettings.current;
        const agendaBefore = latestAgenda.current;
        // Compute.
        const outcome = checkOutcome({ snapshot, check, settings, now: time });
        const nextAgenda = outcome.rows.length ? withRecitation(agendaBefore, { walk: null, longAyah: undefined, after: outcome.after, time, belowSolid: outcome.belowSolid }) : agendaBefore;
        const nextChecks = withAnswer(latestChecks.current, check.id, 'applied', today);
        // Today's pending tasks follow the new strengths, as after any edit; what is done stays as it was.
        const rebuilt = outcome.rows.length && onboarded && planDay.current === today ? rebuildDay(outcome.after, planSettingsOn(settings, latestSchedule.current, time), time, latestPlan.current, nextAgenda, await basisFor(outcome.after, nextAgenda, time, { at: outcome.time, edit: checkUndo(outcome.rows.map((r) => ({ start: r.ayah_id, end: r.ayah_id })), check.rating, outcome.rows, snapshot) })) : null;
        const nextHolds = outcome.rows.length ? reconcileHolds(withHeart(outcome.after, heartMask(nextAgenda.byHeart)), latestHolds.current, time) : null;
        const extra = [...agendaRows(agendaBefore, nextAgenda), { key: TEACHER_CHECKS_KEY, value: JSON.stringify(nextChecks) }];
        if (nextHolds) extra.push({ key: 'holds', value: JSON.stringify(nextHolds) });
        // Commit: one transaction, no log row (a check is not the student's recitation: no noor, streak or History).
        // Kept beside the edits (no log row), so deleting an earlier entry works the check out again on top.
        const checkRanges = outcome.rows.map((r) => ({ start: r.ayah_id, end: r.ayah_id }));
        const undo = outcome.rows.length ? JSON.stringify(checkUndo(checkRanges, check.rating, outcome.rows, snapshot)) : null;
        await saveRecitation(db, { rows: outcome.rows, entry: null, undo, at: outcome.time, plans: rebuilt ? [{ day: today, json: JSON.stringify(rebuilt) }] : [], settings: extra });
        // Publish: an edit that landed meanwhile keeps its rows, with this check on top.
        const published = latest.current === snapshot ? outcome.after : withRows(latest.current, outcome.rows);
        latest.current = published;
        latestChecks.current = nextChecks;
        setTeacherChecks(nextChecks);
        if (outcome.rows.length) {
          setSnapshot(published);
          setNow(time);
        }
        if (nextHolds) {
          latestHolds.current = nextHolds;
          setHolds(nextHolds);
        }
        if (nextAgenda !== agendaBefore) {
          latestAgenda.current = nextAgenda;
          setAgenda(nextAgenda);
        }
        if (rebuilt) {
          latestPlan.current = rebuilt;
          setPlan(rebuilt);
        } else if (outcome.rows.length && onboarded) await planNow(published, settings, time, true, planFor(time));
        return { status: 'applied', applied: outcome.applied, newer: outcome.newer, notMemorized: outcome.notMemorized } as const;
      }),
    [db, onboarded, planNow, planFor, basisFor],
  );

  /** Saves the teacher-check state, then publishes it. */
  const saveChecks = useCallback(
    async (next: TeacherChecks) => {
      await setSetting(db, TEACHER_CHECKS_KEY, JSON.stringify(next));
      latestChecks.current = next;
      setTeacherChecks(next);
    },
    [db],
  );
  const declineCheck = useCallback(
    (id: string) =>
      planQueue.current(async () => {
        if (answerOf(latestChecks.current, id)) return;
        await saveChecks(withAnswer(latestChecks.current, id, 'declined', dayKey(Date.now())));
      }),
    [saveChecks],
  );
  const setAutoChecks = useCallback((on: boolean) => planQueue.current(() => saveChecks({ ...latestChecks.current, auto: on })), [saveChecks]);

  /** Saves changed marks, then publishes them. They never touch the plan; the queue only keeps writes in order. */
  const commitMarks = useCallback(
    (change: (marks: Marks, day: string) => Marks) =>
      planQueue.current(async () => {
        const next = change(latestMarks.current, dayKey(Date.now()));
        await setSetting(db, MARKS_KEY, JSON.stringify(next));
        latestMarks.current = next;
        setMarks(next);
      }),
    [db],
  );
  const toggleBookmark = useCallback((ayah: number) => commitMarks((m, day) => withBookmark(m, ayah, day)), [commitMarks]);
  const setHighlight = useCallback((ayah: number, color: HighlightColor | null) => commitMarks((m, day) => withHighlight(m, ayah, color, day)), [commitMarks]);

  /** Saves a changed khatm, then publishes it. Inside a plan queue job only. */
  const commitKhatm = useCallback(
    async (next: KhatmState) => {
      await setSetting(db, KHATM_KEY, JSON.stringify(next));
      latestKhatm.current = next;
      setKhatmState(next);
      setNow(Date.now());
    },
    [db],
  );

  const startReading = useCallback(
    (pace: KhatmPace) =>
      planQueue.current(() =>
        commitKhatm(startKhatm(latestKhatm.current, pace, dayKey(Date.now()), latestSettings.current.days, readSpeedOf(latestPace.current))),
      ),
    [commitKhatm],
  );

  const setReadingPace = useCallback(
    (pace: KhatmPace) =>
      planQueue.current(async () => {
        if (!latestKhatm.current.current) return;
        await commitKhatm(withPace(latestKhatm.current, pace, dayKey(Date.now()), latestSettings.current.days, readSpeedOf(latestPace.current)));
      }),
    [commitKhatm],
  );

  const stopReading = useCallback(() => planQueue.current(() => commitKhatm(stopKhatm(latestKhatm.current))), [commitKhatm]);

  /**
   * A reading session, in the recitation's three stages: compute (lib/khatm, pure), commit (the
   * log entry, the khatm, the reading pace and the freezes it settles in one transaction), then
   * publish. Progress, the plan and the agenda are not touched: reading is not memorizing.
   * `what`: `to`, the khatm read from where it stands to that ayah (null when there is nothing to read); or a
   * `range` read anywhere, into the khatm when `khatm` (in any order: lib/khatm `readIntoKhatm`), else logged as
   * reading with the khatm left as it is (as it is with no khatm going). Inside a plan queue job only.
   */
  const readNow = useCallback(
    async (what: { to: number } | { range: AyahRange; khatm: boolean }, startedAt: number, seconds: number | null): Promise<ReadResult | null> => {
      await freezeQueue.current;
      const time = Date.now();
      const today = dayKey(time);
      const { day } = resolveRecitationDay({ startedAt, time, planDay: planDay.current, floor: floorDay(loadClock(), time, offsetAt(time)) });
      const settings = latestSettings.current;
      const log = latestLog.current;
      // Compute.
      const before = settleKhatm(latestKhatm.current, today, readingDays(latestSchedule.current, today, settings.days), readSpeedOf(latestPace.current)).state;
      const reading = 'to' in what ? recordReading(before, what.to, today) : what.khatm ? readIntoKhatm(before, what.range, today) : null;
      if ('to' in what && !reading) return null;
      const range = reading ? reading.range : (what as { range: AyahRange }).range;
      const khatmAfter = reading ? reading.state : latestKhatm.current;
      const earned = readNoor(range);
      const entry: LogRow = { day, kind: READ_LOG, title: readTitle(range), rating: READ_RATING, noor: earned, at: time };
      const sample = readSampleOf({ lines: linesOf(range.start, range.end), seconds, at: time });
      const nextPace = sample ? addSample(latestPace.current, sample) : null;
      const nextLog = [...log, entry];
      const recited = new Set(nextLog.map((row) => row.day));
      const freezeChange = settleRecitation(latestFreezes.current, recited, judgedDays(latestSchedule.current, settings.days, latestTravel.current), today, entry.day, pausedDaysOf(latestAgenda.current.pause));
      const extra = reading ? [{ key: KHATM_KEY, value: JSON.stringify(reading.state) }] : [];
      if (nextPace) extra.push({ key: PACE_KEY, value: JSON.stringify(nextPace) });
      // Kept so that deleting it puts the khatm back where it was (lib/rewind); and, for every reading, in a khatm or not,
      // what was read and when (`r`, lib/rewind `ReadRecord`; owner, 2026-12-02), so statistics never guess it.
      const record = readRecord({ ranges: [range], startedAt, at: time, seconds, khatm: !!reading });
      const undo = reading ? { k: readingUndo(before, reading.range.start, reading.state, reading.added) ?? undefined, r: record } : { r: record };
      // Commit: one transaction.
      const id = await saveRecitation(db, { rows: [], entry, plans: [], settings: extra, freezes: freezeChange.changed ? freezeChange.state : undefined, undo: JSON.stringify(undo) });
      nextLog[nextLog.length - 1] = { ...entry, id };
      // Publish.
      const noor = log.reduce((sum, row) => sum + row.noor, 0);
      latestLog.current = nextLog;
      if (reading) latestKhatm.current = reading.state;
      if (nextPace) latestPace.current = nextPace;
      if (freezeChange.changed) {
        latestFreezes.current = freezeChange.state;
        setFreezeState(freezeChange.state);
      }
      setLog(nextLog);
      if (reading) setKhatmState(reading.state);
      if (nextPace) setPaceState(nextPace);
      setNow(time);
      return {
        earned,
        levelBefore: levelFor(noor),
        levelAfter: levelFor(noor + earned),
        streak: streakFor(recited, time, judgedDays(latestSchedule.current, settings.days, latestTravel.current), new Set([...latestFreezes.current.frozen, ...pausedDaysOf(latestAgenda.current.pause)])),
        streakGrew: !log.some((row) => row.day === entry.day),
        freezeEarned: freezeChange.earned.includes(entry.day),
        range,
        finished: reading?.finished ?? false,
        completed: khatmAfter.completed,
        entry: id,
      };
    },
    [db],
  );

  /** One reading job at a time; a freeze settlement that waited for it runs after. */
  const readJob = useCallback(
    async (job: () => Promise<ReadResult | null>): Promise<ReadResult | null> => {
      if (completing.current) return null;
      completing.current = true;
      return planQueue.current(async () => {
        try {
          return await job();
        } finally {
          doneCompleting();
        }
      });
    },
    [doneCompleting],
  );

  const logReading = useCallback(
    (to: number, startedAt = 0, seconds: number | null = null) => readJob(() => readNow({ to }, startedAt, seconds)),
    [readJob, readNow],
  );

  const logRead = useCallback(
    (range: AyahRange, startedAt = 0, seconds: number | null = null, options?: { khatm?: boolean }) =>
      // Into the khatm wherever it is (owner, 2026-12-02: reading out of order counts), unless asked to keep it out.
      readJob(() => readNow({ range, khatm: options?.khatm !== false }, startedAt, seconds)),
    [readJob, readNow],
  );

  const markFreezeSeen = useCallback(async () => {
    const notice = unseenFreeze(latestFreezes.current, latestFreezeSeen.current);
    if (!notice) return;
    await setSetting(db, FREEZE_SEEN_KEY, notice.day);
    latestFreezeSeen.current = notice.day;
    setFreezeSeen(notice.day);
  }, [db]);

  // The motive hints are a convenience: read on their own, and an unreadable or missing value is no dismissal.
  useEffect(() => {
    if (!ready) return;
    getSetting(db, MOTIVE_HINTS_KEY)
      .then((text) => {
        latestHints.current = readHints(text);
        setMotiveHints(latestHints.current);
      })
      .catch(() => {});
  }, [db, ready]);

  // What has been asked outside setup: read on its own. Missing or unreadable is "asked before", so nothing is asked.
  useEffect(() => {
    if (!ready) return;
    getSetting(db, ASKS_KEY)
      .then((text) => {
        // Setup finished in this session has already published its own.
        if (latestAsks.current !== ASKED_BEFORE) return;
        latestAsks.current = readAsks(text);
        setAsks(latestAsks.current);
      })
      .catch(() => {});
  }, [db, ready]);

  const markAsked = useCallback(
    async (kind: Asked): Promise<Asks> => {
      const next = withAsked(latestAsks.current, kind, dayKey(Date.now()));
      latestAsks.current = next;
      setAsks(next);
      // A failed save only means it may be asked once more.
      await setSetting(db, ASKS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    },
    [db],
  );

  /** Publishes and saves Today's hints; a failed save only means the hint may show again. */
  const saveHints = useCallback(
    async (next: MotiveHints) => {
      latestHints.current = next;
      setMotiveHints(next);
      await setSetting(db, MOTIVE_HINTS_KEY, JSON.stringify(next)).catch(() => {});
    },
    [db],
  );

  const markTimerNoted = useCallback(() => saveHints({ ...latestHints.current, timerNoted: dayKey(Date.now()) }), [saveHints]);

  const dismissPaceHint = useCallback(() => saveHints({ ...latestHints.current, paceDismissed: dayKey(Date.now()) }), [saveHints]);

  const dismissGuidance = useCallback((kind: Guidance['kind']) => saveHints(dismissedHints(latestHints.current, kind, Date.now())), [saveHints]);

  const updateSettings = useCallback(
    (given: PlanSettings) => planQueue.current(async () => {
      const time = Date.now();
      // The speeds are the pace model's, whatever a screen passed along.
      let chosen: PlanSettings = { ...given, speed: speedOf(latestPace.current) };
      // A move of the focus dial phases a shorter cycle in from today's (lib/focus); guidance waits a while after it.
      const moved = given.focus !== latestSettings.current.focus;
      if (moved && given.focus) chosen = withFocus(latest.current, { ...chosen, focus: latestSettings.current.focus }, given.focus, time, latestAgenda.current);
      const hints = moved ? focusMoved(latestHints.current, time) : null;
      // A change of print alone changes page references and nothing the plan reads: today's plan is left as it is.
      const printOnly = JSON.stringify({ ...chosen, mushaf: '' }) === JSON.stringify({ ...latestSettings.current, mushaf: '' });
      const k = latestKhatm.current;
      const daysBefore = latestSettings.current.days;
      const daysChanged = chosen.days.some((on, i) => on !== latestSettings.current.days[i]);
      // A change of days takes effect today in the schedule history while nothing is recited today, else tomorrow
      // (lib/schedule `withDays`, owner D1): today is judged tomorrow as it was shown today.
      const recitedToday = latestLog.current.some((row) => row.day === dayKey(time));
      const nextSchedule = daysChanged ? withDays(latestSchedule.current, chosen.days, dayKey(time), recitedToday) : null;
      // Changed reading days re-fix today's reading portion (saved with the settings) only while they apply today:
      // after a recitation today keeps its portion and the next day is settled with the new days (Q-062).
      const khatm = k.current && daysChanged && !recitedToday ? withPace(k, k.current.pace, dayKey(time), chosen.days, readSpeedOf(latestPace.current)) : null;
      await saveDay(db, {
        plans: [],
        settings: [
          { key: 'plan_settings', value: JSON.stringify(chosen) },
          ...(nextSchedule ? [{ key: SCHEDULE_KEY, value: JSON.stringify(nextSchedule) }] : []),
          ...(khatm ? [{ key: KHATM_KEY, value: JSON.stringify(khatm) }] : []),
          ...(hints ? [{ key: MOTIVE_HINTS_KEY, value: JSON.stringify(hints) }] : []),
        ],
      });
      latestSettings.current = chosen;
      setSettings(chosen);
      if (nextSchedule) {
        latestSchedule.current = nextSchedule;
        setSchedule(nextSchedule);
      }
      if (hints) {
        latestHints.current = hints;
        setMotiveHints(hints);
      }
      if (khatm) {
        latestKhatm.current = khatm;
        setKhatmState(khatm);
      }
      // Replan today while none of the plan's own tasks is done (owner D-G, 2026-12-03: an extra, a logged session or a
      // reading done today does not freeze it; every record of them is kept); otherwise it applies tomorrow. Today is
      // planned with the set days in effect today: a change of days made after anything was recited takes effect tomorrow.
      // Rebuilt from today's plan, so an extra asked for on a day with nothing planned stays.
      const todays = daysChanged && recitedToday ? { ...chosen, days: daysBefore } : chosen;
      if (!printOnly && latestPlan.current.every((task) => !task.done || task.extra)) await planNow(latest.current, todays, Date.now(), true, planFor(Date.now()));
    }),
    [db, planNow, planFor],
  );

  const resetPace = useCallback(
    () => planQueue.current(async () => {
      const next = NO_PACE;
      const chosen: PlanSettings = { ...latestSettings.current, speed: speedOf(next) };
      // The model and the speeds it gives are saved together.
      await saveDay(db, {
        plans: [],
        settings: [
          { key: PACE_KEY, value: JSON.stringify(next) },
          { key: 'plan_settings', value: JSON.stringify(chosen) },
        ],
      });
      latestPace.current = next;
      setPaceState(next);
      latestSettings.current = chosen;
      setSettings(chosen);
      // As any settings change: re-costed today only while nothing is recited.
      if (latestPlan.current.every((task) => !task.done)) await planNow(latest.current, chosen, Date.now(), true, planFor(Date.now()));
    }),
    [db, planNow, planFor],
  );

  const startOver = useCallback(() => planQueue.current(async () => {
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
    // A reading in progress would be saved into a khatm that no longer exists (Q-009).
    clearSession();
    // A recitation open across this is of data that no longer exists: refused when it is saved.
    generationRef.current++;
    setDataGeneration(generationRef.current);
    // The theme is a choice about the phone, not progress: it outlives starting over.
    if (latestAppearance.current !== 'system') await setSetting(db, APPEARANCE_KEY, latestAppearance.current).catch(() => {});
    latest.current = emptySnapshot();
    setSnapshot(latest.current);
    latestLog.current = [];
    setLog([]);
    latestHolds.current = {};
    setHolds({});
    latestPlan.current = [];
    planDay.current = null;
    setPlan([]);
    latestAgenda.current = NO_AGENDA;
    setAgenda(NO_AGENDA);
    latestSettings.current = DEFAULT_SETTINGS;
    setSettings(DEFAULT_SETTINGS);
    // The schedule history went with the wipe: setup seeds it again with the days chosen then.
    latestSchedule.current = [];
    setSchedule([]);
    latestTravel.current = [];
    setTravel([]);
    latestPace.current = NO_PACE;
    setPaceState(NO_PACE);
    latestEvidence.current = [];
    latestKhatm.current = NO_KHATM;
    setKhatmState(NO_KHATM);
    // And the streak freezes (their refs were reset inside the queue, with the wipe).
    setFreezeState(NO_FREEZES);
    setFreezeSeen(null);
    setFeedbackState(DEFAULT_FEEDBACK);
    latestHints.current = NO_HINTS;
    setMotiveHints(NO_HINTS);
    latestAsks.current = ASKED_BEFORE;
    setAsks(ASKED_BEFORE);
    latestChecks.current = NO_CHECKS;
    setTeacherChecks(NO_CHECKS);
    latestMarks.current = NO_MARKS;
    setMarks(NO_MARKS);
    latestEstimates.current = [];
    setEstimates([]);
    setEstimatesRead(false);
    setOnboarded(false);
  }), [db]);

  /** Everything saved, read only, for a backup (lib/backup). Queued, so nothing is half written while it reads. */
  const exportData = useCallback(() => planQueue.current(() => exportAll(db)), [db]);

  /**
   * Replaces everything on this phone with a backup (lib/backup), as a start over followed by
   * a launch: one transaction, then everything is read back and published and today's plan
   * loaded or built. If the write fails, nothing was saved and nothing in memory changes. The
   * phone's own settings (the theme) stay.
   */
  const restoreFrom = useCallback(
    (backup: Backup) =>
      planQueue.current(async () => {
        // As a start over: a freeze settlement already writing finishes first, one queued before now is dropped.
        freezeGeneration.current++;
        const written = freezeQueue.current.then(() => importAll(db, dumpOf(backup), isLocalKey));
        freezeQueue.current = written.catch(() => {});
        await written;
        clearSession();
        generationRef.current++;
        setDataGeneration(generationRef.current);
        freezeSyncPending.current = false;
        latestPlan.current = [];
        planDay.current = null;
        try {
          await hydrate(() => true, true);
          const hints = readHints(await getSetting(db, MOTIVE_HINTS_KEY).catch(() => null));
          latestHints.current = hints;
          setMotiveHints(hints);
          // What the backup's reciter was already asked (lib/asks); a backup from before it reads as asked.
          latestAsks.current = readAsks(await getSetting(db, ASKS_KEY).catch(() => null));
          setAsks(latestAsks.current);
          // The backup's own record of what the projection said (lib/selfcheck), not this phone's from before.
          latestEstimates.current = readEstimates(await getSetting(db, ESTIMATES_KEY).catch(() => null));
          setEstimates(latestEstimates.current);
          setNow(Date.now());
        } catch (error) {
          // Saved, but not read back: memory is the old data. Stop here; Retry loads what is saved.
          failed.current = true;
          setFailure(error instanceof Error ? error : new Error(String(error)));
          throw error;
        }
      }),
    [db, hydrate],
  );

  /**
   * Today's plan under a changed agenda (rebuilt unless given; completed tasks stay as
   * they were), saved together with the agenda in one transaction, then published.
   * Nothing in memory changes if the save fails.
   */
  const commitAgenda = useCallback(
    async (next: Agenda, time: number, plan?: Task[]) => {
      const day = dayKey(time);
      const before = latestAgenda.current;
      const built = plan ?? rebuildDay(latest.current, planSettingsOn(latestSettings.current, latestSchedule.current, time), time, planFor(time), next, await basisFor(latest.current, next, time));
      // A reader who does no hifz has no hifz tasks, whatever is marked memorized (as `planNow`).
      const tasks = latestSettings.current.hifz === false ? built.filter((task) => task.done) : built;
      await saveDay(db, { plans: [{ day, json: JSON.stringify(tasks) }], settings: agendaRows(before, next) });
      latestAgenda.current = next;
      setAgenda(next);
      latestPlan.current = tasks;
      planDay.current = day;
      setPlan(tasks);
      setNow(time);
    },
    [db, planFor, basisFor],
  );

  /** Today's plan in memory, loaded (and the agenda settled) first if the one in memory is for another day. Inside a queue job only. */
  const todayPlan = useCallback(
    async (time: number): Promise<Task[]> => {
      if (planDay.current !== dayKey(time)) await planNow(latest.current, latestSettings.current, time);
      return latestPlan.current;
    },
    [planNow],
  );

  const logSession = useCallback(
    async (request: SessionRequest & { rating: Confidence }): Promise<LogSessionResult> => {
      if (completing.current) return { ok: false, message: 'Saving. Try again in a moment.' };
      completing.current = true;
      return planQueue.current(async () => {
        try {
          if (latestSettings.current.hifz === false) return { ok: false, message: LOG_REFUSAL.reader };
          const time = Date.now();
          const current = await todayPlan(time);
          const made = sessionTask(latest.current, current, request, time);
          if (!made.ok) return made;
          // Untimed (never a pace sample); begun now, so it is today's.
          const result = await recite(made.task.id, request.rating, time, null, made.existing ? null : made.task);
          return !isRefusal(result) ? { ok: true, result, title: made.task.title } : { ok: false, message: 'Not saved. Try again.' };
        } finally {
          doneCompleting();
        }
      });
    },
    [recite, doneCompleting, todayPlan],
  );

  const reciteNow = useCallback(
    (request: { kind: SessionRequest['kind']; ranges: AyahRange[] }): Promise<{ ok: true; id: string } | { ok: false; message: string }> =>
      planQueue.current(async () => {
        if (latestSettings.current.hifz === false) return { ok: false, message: LOG_REFUSAL.reader };
        const time = Date.now();
        const current = await todayPlan(time);
        // The task a session of it would be: today's own when it is exactly that, else an extra to recite now.
        const made = sessionTask(latest.current, current, request, time, false);
        if (!made.ok) return made;
        if (made.existing) return { ok: true, id: made.task.id };
        // Today's pending tasks are rebuilt around it, so its passages are not asked for twice.
        const tasks = rebuildDay(latest.current, planSettingsOn(latestSettings.current, latestSchedule.current, time), time, [...current, made.task], latestAgenda.current, await basisFor(latest.current, latestAgenda.current, time));
        await commitAgenda(latestAgenda.current, time, tasks);
        return { ok: true, id: made.task.id };
      }),
    [commitAgenda, todayPlan, basisFor],
  );

  const deletionOf = useCallback(
    (id: number): Promise<DeletionCase | null> =>
      planQueue.current(async () => {
        const row = await loadEntry(db, id);
        if (!row) return null;
        const undo = readUndo(row.undo);
        const later = row.seq !== null && undo ? await laterOf(row.seq) : { logs: [], edits: [] };
        return deletionCase(row, undo, latestKhatm.current, later.logs);
      }),
    [db, laterOf],
  );

  // Read straight from the log (nothing is written); not on the plan's queue, so the screen never waits behind a replan.
  const weekEntries = useCallback((from: string, to: string): Promise<DetailRow[]> => loadLogDetail(db, from, to), [db]);
  const pastEdits = useCallback(async (): Promise<PastEdit[]> => {
    const out: PastEdit[] = [];
    for (const row of await loadEdits(db)) {
      const edit = readEditUndo(row.data);
      if (edit) out.push({ at: row.at, b: edit.b });
    }
    return out;
  }, [db]);

  const deleteEntry = useCallback(
    (id: number): Promise<DeletionCase | null> =>
      planQueue.current(async () => {
        // A freeze settlement already under way finishes first, so this one builds on it.
        await freezeQueue.current;
        const row = await loadEntry(db, id);
        if (!row) return null;
        const time = Date.now();
        const today = dayKey(time);
        // Today's plan in memory (a new day's built first), so a task the entry completed can be reopened.
        if (onboarded && planDay.current !== today) await planNow(latest.current, latestSettings.current, time);
        const undo = readUndo(row.undo);
        // What came after it, worked out again on top (progress), or moved what it moved since (the walk). A long ayah's
        // part: its attempt begins before it (lib/long-ayah), so the entries before it are read too.
        const seq = row.seq;
        const later = seq !== null && undo ? await laterOf(seq) : { logs: [], edits: [] };
        const part = undo?.l?.[1];
        const earlier = seq !== null && part ? await attemptOf(seq, part.ayah) : undefined;
        const agendaBefore = latestAgenda.current;
        const khatmBefore = latestKhatm.current;
        // Compute: nothing is written or published yet.
        const d = deletion({
          entry: row,
          undo,
          later,
          earlier,
          snapshot: latest.current,
          agenda: agendaBefore,
          khatm: khatmBefore,
          pace: latestPace.current,
          settings: latestSettings.current,
          log: latestLog.current,
          freezes: latestFreezes.current,
          plan: latestPlan.current,
          planDay: planDay.current,
          time,
          paused: pausedDaysOf(agendaBefore.pause),
          daysSet: judgedDays(latestSchedule.current, latestSettings.current.days, latestTravel.current),
        });
        const nextHolds = reconcileHolds(withHeart(d.snapshot, heartMask(d.agenda.byHeart)), latestHolds.current, time);
        const settingsRows = agendaRows(agendaBefore, d.agenda);
        if (d.khatm !== khatmBefore) settingsRows.push({ key: KHATM_KEY, value: JSON.stringify(d.khatm) });
        if (d.pace) settingsRows.push({ key: PACE_KEY, value: JSON.stringify(d.pace) });
        if (d.settings) settingsRows.push({ key: 'plan_settings', value: JSON.stringify(d.settings) });
        if (nextHolds) settingsRows.push({ key: 'holds', value: JSON.stringify(nextHolds) });
        // The memory model's evidence from the deleted session goes with it (later sessions' stays: what was recalled then was real).
        const evidenceBefore = latestEvidence.current;
        const nextEvidence = withoutEvidenceAt(evidenceBefore, row.at);
        // Commit: one transaction.
        await saveDeletion(db, {
          logId: id,
          upsert: d.upsert,
          clear: d.clear,
          logUndos: d.logUndos.map((u) => ({ id: u.id, undo: JSON.stringify(u.undo) })),
          editUndos: d.editUndos.map((u) => ({ seq: u.seq, undo: JSON.stringify(u.undo) })),
          plans: d.plan ? [{ day: today, json: JSON.stringify(d.plan) }] : [],
          settings: settingsRows,
          freezes: d.freezes.changed ? d.freezes.state : undefined,
        });
        // Publish.
        latest.current = d.snapshot;
        latestLog.current = d.log;
        latestAgenda.current = d.agenda;
        latestKhatm.current = d.khatm;
        if (d.pace) latestPace.current = d.pace;
        if (d.settings) latestSettings.current = d.settings;
        if (nextHolds) latestHolds.current = nextHolds;
        if (nextEvidence !== evidenceBefore) latestEvidence.current = nextEvidence;
        if (d.freezes.changed) latestFreezes.current = d.freezes.state;
        if (d.plan) {
          latestPlan.current = d.plan;
          planDay.current = today;
        }
        setSnapshot(d.snapshot);
        setLog(d.log);
        setAgenda(d.agenda);
        setKhatmState(d.khatm);
        if (d.pace) setPaceState(d.pace);
        if (d.settings) setSettings(d.settings);
        if (nextHolds) setHolds(nextHolds);
        if (d.freezes.changed) setFreezeState(d.freezes.state);
        if (d.plan) setPlan(d.plan);
        setNow(time);
        // Today rebuilt on the day's basis (PLAN §7.1), read once the deletion is committed: the entry is gone from
        // today's log and later entries carry their replayed undo records, so the basis is the history without it.
        // The plan committed with the deletion (rebuilt from progress now) stands if this cannot be done.
        if (d.plan && onboarded) await planNow(latest.current, latestSettings.current, time, true, latestPlan.current).catch(() => {});
        return d.case;
      }),
    [db, laterOf, attemptOf, onboarded, planNow],
  );

  const skipTask = useCallback(
    (taskId: string): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        const current = await todayPlan(time);
        // An extra not wanted after all simply leaves the plan: it was beyond the day, so it is no skip.
        const extra = current.find((t) => t.id === taskId && t.extra && !t.done);
        if (extra) {
          // The rest of today is rebuilt without it, so what it held out comes back (E6: the walk never steps over it).
          const rest = current.filter((t) => t !== extra);
          const agenda = latestAgenda.current;
          await commitAgenda(agenda, time, rebuildDay(latest.current, planSettingsOn(latestSettings.current, latestSchedule.current, time), time, rest, agenda, await basisFor(latest.current, agenda, time)));
          return true;
        }
        const next = skipPlanTask(latestAgenda.current, current, taskId, time);
        if (!next) return false;
        await commitAgenda(next.agenda, time, next.plan);
        return true;
      }),
    [commitAgenda, todayPlan, basisFor],
  );

  const undoSkip = useCallback(
    (taskId: string): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const agendaNow = latestAgenda.current;
        const skipped = agendaNow.skipped.tasks.find((t) => t.id === taskId);
        // A kind "Today only" keeps out comes back by taking back the whole of "Today only", whether "Today only" skipped
        // it or it was skipped by hand before (E31: unskipping it alone left it neither pending nor skipped, for good).
        const only = agendaNow.only && agendaNow.only.day === dayKey(time) ? agendaNow.only : null;
        const byOnly = !!skipped && !!only && ONLY_DROPS[only.keep].includes(skipped.kind);
        const cleared = byOnly ? clearOnly(agendaNow, time) : null;
        const next = !skipped ? null : cleared ? (cleared.skipped.tasks.some((t) => t.id === taskId) ? (unskip(cleared, skipped.kind, time) ?? cleared) : cleared) : unskip(agendaNow, skipped.kind, time);
        if (!next) return false;
        await commitAgenda(next, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  const setTodayOnly = useCallback(
    (keep: TodayOnly['keep']): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        const current = await todayPlan(time);
        const next = setOnly(latestAgenda.current, current, keep, time);
        if (!next) return false;
        // Rebuilt, so an "only new" day's recent review keeps just the floor's lines.
        await commitAgenda(next.agenda, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  const clearTodayOnly = useCallback(
    (): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = clearOnly(latestAgenda.current, time);
        if (!next) return false;
        await commitAgenda(next, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  const doMore = useCallback(
    (kind: ExtraKind): Promise<string | null> =>
      planQueue.current(async () => {
        // A reader who does no hifz has no hifz tasks (`commitAgenda` would drop the extra): nothing is added.
        if (latestSettings.current.hifz === false) return null;
        const time = Date.now();
        const current = await todayPlan(time);
        const added = addExtra(latest.current, latestSettings.current, time, current, latestAgenda.current, kind);
        if (!added) return null;
        await commitAgenda(latestAgenda.current, time, added.plan);
        return added.task.id;
      }),
    [commitAgenda, todayPlan],
  );

  const setFocus = useCallback((focus: Focus) => updateSettings({ ...latestSettings.current, focus }), [updateSettings]);

  const setAside = useCallback(
    (target: AsideTarget, purpose: AsidePurpose, days: number | null = DEFAULT_ASIDE_DAYS): Promise<AsideResult | false> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const warning = asideWarningOf(latest.current, latestSettings.current, time, target, purpose);
        const next = addAside(latestAgenda.current, target, purpose, days, latest.current, latestSettings.current, time);
        if (!next) return false;
        await commitAgenda(next, time);
        return { ok: true, warning };
      }),
    [commitAgenda, todayPlan],
  );

  const bringBack = useCallback(
    (id: string): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = bringBackAside(latestAgenda.current, id, time);
        if (!next) return false;
        await commitAgenda(next, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  /** By heart changed: saved with today's plan, rebuilt as for a set-aside (completed tasks stay as they were). */
  const commitHeart = useCallback(
    async (byHeart: Agenda['byHeart'], time: number) => {
      await commitAgenda({ ...latestAgenda.current, byHeart }, time);
      // Emblem holds read by heart as held: settle them with it.
      await syncHolds(latest.current, time);
    },
    [commitAgenda, syncHolds],
  );

  /**
   * Dated goals changed: saved, then today replanned only while nothing has been recited (as a
   * settings change is; otherwise it applies from tomorrow). Inside a plan queue job only.
   */
  const commitOrder = useCallback(
    async (next: Agenda, time: number) => {
      const before = latestAgenda.current;
      if (latestPlan.current.every((task) => !task.done)) {
        const tasks = rebuildDay(latest.current, planSettingsOn(latestSettings.current, latestSchedule.current, time), time, planFor(time), next, await basisFor(latest.current, next, time));
        const shown = latestSettings.current.hifz === false ? tasks.filter((task) => task.done) : tasks;
        await commitAgenda(next, time, shown);
        return;
      }
      await saveDay(db, { plans: [], settings: agendaRows(before, next) });
      latestAgenda.current = next;
      setAgenda(next);
      setNow(time);
    },
    [db, commitAgenda, planFor, basisFor],
  );
  const commitGoals = useCallback((goals: Agenda['goals'], time: number) => commitOrder({ ...latestAgenda.current, goals }, time), [commitOrder]);

  /** A class's assignments changed (lib/assigned): saved and replanned as a change of goals is. */
  const setAssigned = useCallback(
    (list: Assigned[]): Promise<boolean> =>
      planQueue.current(async () => {
        // Before setup there is no plan to shape; the social layer hands the list over again once there is.
        if (!onboarded) return false;
        const wanted = latestSettings.current.hifz === false ? [] : cleanAssigned(list);
        if (assignedText(wanted) === assignedText(latestAgenda.current.assigned)) return false;
        const time = Date.now();
        await todayPlan(time);
        const { assigned: _before, ...rest } = latestAgenda.current;
        await commitOrder(wanted.length ? { ...rest, assigned: wanted } : rest, time);
        return true;
      }),
    [commitOrder, todayPlan, onboarded],
  );

  const addGoal = useCallback(
    (wanted: NewGoal, by: string): Promise<{ ok: boolean; message: string | null }> =>
      planQueue.current(async () => {
        // Goals are for memorizing: a reader who does no hifz has the khatm's finish day instead.
        if (latestSettings.current.hifz === false) return { ok: false, message: 'Goals are for memorizing.' };
        const time = Date.now();
        await todayPlan(time);
        const next = withGoal(latestAgenda.current.goals, wanted, by, latest.current, dayKey(time));
        if (!next) return { ok: false, message: goalRefusal(latestAgenda.current.goals, wanted, by, latest.current, dayKey(time)) };
        await commitGoals(next, time);
        return { ok: true, message: null };
      }),
    [commitGoals, todayPlan],
  );

  const updateGoal = useCallback(
    (id: string, by: string): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = moveGoal(latestAgenda.current.goals, id, by, dayKey(time));
        if (!next) return false;
        await commitGoals(next, time);
        return true;
      }),
    [commitGoals, todayPlan],
  );

  const removeGoal = useCallback(
    (id: string): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = withoutGoal(latestAgenda.current.goals, id);
        if (!next) return false;
        await commitGoals(next, time);
        return true;
      }),
    [commitGoals, todayPlan],
  );

  /** The order of new lines changed (lib/order): saved and replanned as a change of goals is. */
  const steer = useCallback(
    (change: (order: LearnOrder | undefined) => LearnOrder | null): Promise<boolean> =>
      planQueue.current(async () => {
        if (latestSettings.current.hifz === false) return false;
        const time = Date.now();
        await todayPlan(time);
        const next = change(latestAgenda.current.order);
        if (!next) return false;
        const { order: _before, ...rest } = latestAgenda.current;
        await commitOrder(next.next.length || next.later.length ? { ...rest, order: next } : rest, time);
        return true;
      }),
    [commitOrder, todayPlan],
  );
  const pinNext = useCallback((surah: number) => steer((o) => withPin(o, surah)), [steer]);
  const pushLater = useCallback((surah: number) => steer((o) => withLater(o, surah)), [steer]);
  const clearOrder = useCallback((surah: number) => steer((o) => withoutPlace(o, surah)), [steer]);
  const movePin = useCallback((surah: number, by: -1 | 1) => steer((o) => withPinMoved(o, surah, by)), [steer]);

  /** Lighter days (lib/pause) from today: today's pending tasks are rebuilt small; what is recited stays. */
  const startPause = useCallback(
    (lengthDays: number | null): Promise<boolean> =>
      planQueue.current(async () => {
        if (latestSettings.current.hifz === false) return false;
        const time = Date.now();
        await todayPlan(time);
        const next = withPause(latestAgenda.current.pause, dayKey(time), lengthDays);
        if (!next) return false;
        // "Today only" is taken back first: "Only new lines" on a day with no new lines would leave it empty.
        const agendaNow = clearOnly(latestAgenda.current, time) ?? latestAgenda.current;
        await commitAgenda({ ...agendaNow, pause: next }, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  /** Ends the pause: today is an ordinary day again, and its pending tasks are rebuilt in full. */
  const endPause = useCallback(
    (): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = withoutPause(latestAgenda.current.pause, dayKey(time));
        if (!next) return false;
        await commitAgenda({ ...latestAgenda.current, pause: next }, time);
        return true;
      }),
    [commitAgenda, todayPlan],
  );

  const markByHeart = useCallback(
    (target: HeartTarget): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = markHeart(latestAgenda.current.byHeart, target, latest.current, time);
        if (!next) return false;
        await commitHeart(next, time);
        return true;
      }),
    [commitHeart, todayPlan],
  );

  const reviewAgain = useCallback(
    (passages: number[]): Promise<boolean> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        const next = unmarkHeart(latestAgenda.current.byHeart, passages);
        if (!next) return false;
        await commitHeart(next, time);
        return true;
      }),
    [commitHeart, todayPlan],
  );

  const answerHeartSuggestion = useCallback(
    (surah: number, byHeart: boolean): Promise<void> =>
      planQueue.current(async () => {
        const time = Date.now();
        await todayPlan(time);
        if (byHeart) {
          const next = markHeart(latestAgenda.current.byHeart, { unit: 'surah', n: surah }, latest.current, time);
          if (next) await commitHeart(next, time);
          return;
        }
        // Declining changes nothing in the plan: saved alone.
        const next = { ...latestAgenda.current, byHeart: declineHeart(latestAgenda.current.byHeart, surah, time) };
        await saveDay(db, { plans: [], settings: agendaRows(latestAgenda.current, next) });
        latestAgenda.current = next;
        setAgenda(next);
      }),
    [commitHeart, db, todayPlan],
  );

  const asideWarning = useCallback(
    (target: AsideTarget, purpose: AsidePurpose = 'review') =>
      asideWarningOf(latest.current, latestSettings.current, Date.now(), target, purpose),
    [],
  );

  const skippedToday = useMemo(() => (agenda.skipped.day === dayKey(now) ? agenda.skipped.tasks : []), [agenda, now]);
  // Reading still to do today keeps the day, so skipping the last hifz task does not miss it. Nor is a lighter day missed.
  const skipMissesDay = useCallback(
    (taskId: string) =>
      missesDay(latestPlan.current, taskId) && !pausedOn(latestAgenda.current.pause, dayKey(Date.now())) && !readingToday(latestKhatm.current, dayKey(Date.now()), readingDays(latestSchedule.current, dayKey(Date.now()), latestSettings.current.days), readSpeedOf(latestPace.current))?.left,
    [],
  );
  // What the screens see: by heart held as known, never decayed (see `Snapshot.heart`).
  const shown = useMemo(() => withHeart(snapshot, heartMask(agenda.byHeart)), [snapshot, agenda.byHeart]);
  const byHeart = useMemo(() => heartViews(agenda.byHeart, snapshot), [agenda.byHeart, snapshot]);
  const heartSuggestion = useMemo(() => suggestionOf(agenda.byHeart, snapshot, now), [agenda.byHeart, snapshot, now]);
  const asides = useMemo(() => asideViews(agenda, snapshot, settings, now), [agenda, snapshot, settings, now]);
  const returned = useMemo(() => returnedViews(agenda), [agenda]);
  // planStatus projects the plan forward, so it is kept apart from the cheap absence check.
  // Not before the launch has read what is saved: the empty progress the store starts with would be projected as a
  // beginner's sixty years, for no one (Gate shows nothing until `ready`), on every launch.
  // The plan's status projects years ahead (about 20 ms on a phone for a learner): worked out from
  // deferred inputs, so a tap's own update is drawn first and the status follows in a second render.
  // The estimates' inputs (lib/attendance): kept as the same object while nothing in them moved, so nothing re-projects.
  // Its figures are rounded (`outlookOf`), so the text is the same until one of them really moves.
  const outlookText = useMemo(
    () => JSON.stringify(outlookOf(attendanceOf(days, daysSet, now, new Set([...pausedDays, ...emptyDays.filter((d) => !days.has(d) && d !== dayKey(now))])), paceSpread(paceState), biasOf(estimates))),
    [days, daysSet, now, pausedDays, emptyDays, paceState, estimates],
  );
  const outlook = useMemo<Outlook>(() => (ready ? (JSON.parse(outlookText) as Outlook) : NO_OUTLOOK), [ready, outlookText]);
  // Not before the estimates are read either (just after the launch): their bias moves the outlook, so projecting
  // before would project the launch twice. A reciter not set up has none to read.
  const statusReady = ready && (estimatesRead || !onboarded);
  const statusInputs = useDeferredValue(useMemo(() => ({ snapshot, settings, now, agenda, outlook }), [snapshot, settings, now, agenda, outlook]));
  // Worked out once per (day, snapshot, settings, agenda, outlook): see `cachedStatus`.
  const planState = useMemo(
    () => (statusReady ? cachedStatus(statusInputs.snapshot, statusInputs.settings, statusInputs.now, statusInputs.agenda, statusInputs.outlook) : NOT_READY),
    [statusReady, statusInputs],
  );

  // The self-check (lib/selfcheck): read once set up, then a record at most weekly of what the projection says,
  // on the plan queue with the other settings writes. A failed save only means this week is not compared.
  useEffect(() => {
    if (!ready || !onboarded) return;
    let live = true;
    getSetting(db, ESTIMATES_KEY)
      .then((text) => {
        if (!live) return;
        latestEstimates.current = readEstimates(text);
        setEstimates(latestEstimates.current);
        setEstimatesRead(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [db, ready, onboarded]);
  useEffect(() => {
    if (!ready || !onboarded || !estimatesRead || settings.hifz === false || settings.goal === 'keep') return;
    if (!recordDue(latestEstimates.current, dayKey(now))) return;
    void planQueue.current(async () => {
      const time = Date.now();
      if (!recordDue(latestEstimates.current, dayKey(time))) return;
      const snap = latest.current;
      const pace = outlook.point;
      const curve = projectCurve(snap, latestSettings.current, time, latestAgenda.current, pace);
      // Nothing left to learn: no estimate to check.
      if (curve.pages.length < 2) return;
      const seen = overview(snap, time);
      const next = withRecord(latestEstimates.current, recordOf(time, seen.sections, seen.pages, curve.pages, curve.finishAt, pace.rate));
      await setSetting(db, ESTIMATES_KEY, JSON.stringify(next)).catch(() => {});
      latestEstimates.current = next;
      setEstimates(next);
    });
  }, [db, ready, onboarded, estimatesRead, now, settings.hifz, settings.goal, estimates, outlook]);
  const away = useMemo(() => awayOf(days, now, daysSet, plan, pausedDays), [days, now, daysSet, plan, pausedDays]);
  const pause = useMemo(() => (settings.hifz === false ? null : pauseView(agenda.pause, dayKey(now))), [agenda.pause, now, settings.hifz]);
  const lighterMinutes = pauseMinutes(settings.minutes);
  const status = useMemo<StoreStatus>(() => ({ ...planState, away }), [planState, away]);
  const goals = settings.hifz === false ? NO_GOALS : planState.goals;
  const order = agenda.order ?? NO_ORDER;
  const upNext = useMemo(() => (settings.hifz === false ? NO_UP_NEXT : upNextOf(snapshot, settings, now, agenda)), [snapshot, settings, now, agenda]);
  const offered = useMemo(() => focusOffered(snapshot, settings, now, agenda), [snapshot, settings, now, agenda]);
  const guidance = useMemo(
    () => guidanceOf({ snapshot, settings, log, now, hints: motiveHints, offered, newGoing: planState.slowed !== 'paused' && !planState.relearning, heart: agenda.byHeart?.items }),
    [snapshot, settings, log, now, motiveHints, offered, planState.slowed, planState.relearning, agenda.byHeart],
  );
  // One survey once the day is done (and nothing while it is not): what "Do more" can add.
  const extras = useMemo(() => extraChoices(snapshot, settings, now, plan, agenda), [snapshot, settings, now, plan, agenda]);
  const todayOnly = useMemo(() => (agenda.only && agenda.only.day === dayKey(now) ? agenda.only : null), [agenda, now]);
  const onlyOffered = useMemo(() => settings.hifz !== false && todayOnlyOffered(agenda, plan, now), [settings.hifz, agenda, plan, now]);
  const pace = useMemo(() => paceView(paceState), [paceState]);
  const readSpeed = useMemo(() => readSpeedOf(paceState), [paceState]);
  const reading = useMemo(() => readingToday(khatmState, dayKey(now), readingDays(schedule, dayKey(now), settings.days), readSpeed), [khatmState, now, schedule, settings.days, readSpeed]);

  const setAppearance = useCallback(
    async (choice: AppearanceChoice) => {
      // Saved first: a fixed theme takes effect by reopening the app, which reads it back.
      await setSetting(db, APPEARANCE_KEY, choice);
      latestAppearance.current = choice;
      setAppearanceState(choice);
      switchAppearance(choice);
    },
    [db],
  );

  /** Saves the Sounds, Haptics and timer switches. Not on the plan queue: they never touch the plan. */
  const setFeedback = useCallback(
    async (next: Feedback) => {
      await setSetting(db, FEEDBACK_KEY, JSON.stringify(next));
      setFeedbackState(next);
    },
    [db],
  );

  // Everything that is saved shows up in one of these; a change to any gives a new token for the backup layer to watch.
  const saved = useMemo<object>(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapshot, settings, plan, agenda, log, holds, freezeState, freezeSeen, motiveHints, paceState, khatmState, feedback, onboarded, marks, teacherChecks, asks, estimates],
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      failure,
      retry,
      onboarded,
      snapshot: shown,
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
      motiveHints,
      dismissPaceHint,
      asks,
      markAsked,
      focusOffered: offered,
      guidance,
      dismissGuidance,
      setFocus,
      extras,
      doMore,
      todayOnly,
      todayOnlyOffered: onlyOffered,
      setTodayOnly,
      clearTodayOnly,
      markRanges,
      markParts,
      editMemorized,
      undoEdit,
      deleteEntry,
      deletionOf,
      weekEntries,
      pastEdits,
      reciteNow,
      logRead,
      finishOnboarding,
      completeTask,
      dataGeneration,
      markTimerNoted,
      teacherChecks,
      applyCheck,
      declineCheck,
      setAutoChecks,
      marks,
      toggleBookmark,
      setHighlight,
      logSession,
      pace,
      resetPace,
      updateSettings,
      startOver,
      agenda,
      skipTask,
      undoSkip,
      skippedToday,
      skipMissesDay,
      setAside,
      bringBack,
      asides,
      returned,
      markByHeart,
      reviewAgain,
      byHeart,
      heartSuggestion,
      answerHeartSuggestion,
      goals,
      pause,
      pausedDays,
      schedule,
      daysSet,
      travel,
      lighterMinutes,
      startPause,
      endPause,
      addGoal,
      updateGoal,
      removeGoal,
      order,
      upNext,
      pinNext,
      pushLater,
      clearOrder,
      movePin,
      setAssigned,
      asideWarning,
      status,
      appearance,
      setAppearance,
      khatm: khatmState,
      reading,
      readSpeed,
      startReading,
      setReadingPace,
      stopReading,
      logReading,
      feedback,
      setFeedback,
      exportData,
      restoreFrom,
      saved,
      outlook,
      estimates,
    }),
    [
      ready,
      failure,
      retry,
      onboarded,
      shown,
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
      motiveHints,
      dismissPaceHint,
      asks,
      markAsked,
      offered,
      guidance,
      dismissGuidance,
      setFocus,
      extras,
      doMore,
      todayOnly,
      onlyOffered,
      setTodayOnly,
      clearTodayOnly,
      markRanges,
      markParts,
      editMemorized,
      undoEdit,
      deleteEntry,
      deletionOf,
      weekEntries,
      pastEdits,
      reciteNow,
      logRead,
      finishOnboarding,
      completeTask,
      dataGeneration,
      markTimerNoted,
      teacherChecks,
      applyCheck,
      declineCheck,
      setAutoChecks,
      marks,
      toggleBookmark,
      setHighlight,
      logSession,
      pace,
      resetPace,
      updateSettings,
      startOver,
      agenda,
      skipTask,
      undoSkip,
      skippedToday,
      skipMissesDay,
      setAside,
      bringBack,
      asides,
      returned,
      markByHeart,
      reviewAgain,
      byHeart,
      heartSuggestion,
      answerHeartSuggestion,
      goals,
      pause,
      pausedDays,
      schedule,
      daysSet,
      travel,
      lighterMinutes,
      startPause,
      endPause,
      addGoal,
      updateGoal,
      removeGoal,
      order,
      upNext,
      pinNext,
      pushLater,
      clearOrder,
      movePin,
      setAssigned,
      asideWarning,
      status,
      appearance,
      setAppearance,
      khatmState,
      reading,
      readSpeed,
      startReading,
      setReadingPace,
      stopReading,
      logReading,
      feedback,
      setFeedback,
      exportData,
      restoreFrom,
      saved,
      outlook,
      estimates,
    ],
  );

  return (
    <StoreContext value={value}>
      <StoreSlices value={value}>{children}</StoreSlices>
    </StoreContext>
  );
}

/**
 * Development only: the screens under it read this store instead of the real one. For the
 * review benches under /dev (Today in every state), which pass fixtures and writers that
 * touch nothing saved. Outside development it is the real store, whatever it is given.
 */
export function StoreFixture({ value, children }: { value: Store; children: React.ReactNode }) {
  const real = use(StoreContext);
  const shown = __DEV__ || !real ? value : real;
  return (
    <StoreContext value={shown}>
      <StoreSlices value={shown}>{children}</StoreSlices>
    </StoreContext>
  );
}

export function useStore(): Store {
  const value = use(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreProvider');
  return value;
}

export { useProgress, useSettings, useStoreActions, useToday } from '@/state/store-slices';
export type { ProgressSlice, SettingsSlice, StoreActions, TodaySlice } from '@/state/store-slices';
