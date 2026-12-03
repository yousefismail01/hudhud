/**
 * Friends, groups and classes for the screens: `SocialProvider` / `useSocial()`.
 * Inside both `StoreProvider` and `AccountProvider`; it reads the store's
 * public values only and never writes progress.
 *
 * Nothing about progress leaves the phone unless the reciter is signed in and
 * has turned sharing on (the server's `share_settings` row). While it is on,
 * the summary and the day's activity go up a few seconds after they change,
 * on return to the foreground, and are retried quietly when offline.
 *
 * Reads of other people are fetched when a screen asks (on focus) and cached
 * for a short while; any change made here clears the cache.
 *
 * A student's open assignments shape their own plan (lib/assigned). This layer
 * only reads them from the server and hands the plain list to the store's
 * `setAssigned`; the store saves it and replans. Signed out, not sharing or in
 * no class as a student, the list handed over is empty. While that is not yet
 * known (no answer from the server), what the phone holds is left as it is.
 */
import * as Crypto from 'expo-crypto';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCameBack } from '@/components/came-back';

import { MESSAGES } from '@/lib/account';
import { type Assigned, assignedOf } from '@/lib/assigned';
import { EARLIEST_DAY, newSectionsByDay, untouchedAt } from '@/lib/new-sections';
import { AyahState, dayKey } from '@/lib/strength';
import * as api from '@/lib/social/api';
import { assignedWork } from '@/lib/social/assignments';
import type { FriendsView, GroupBrief, GroupKhatmView, GroupView } from '@/lib/social/decode';
import { forgetAcks, type Ledger, LEDGER_KEY, oldestDay, readLedger } from '@/lib/social/ledger';
import type { SummaryInput } from '@/lib/social/summary';
import { NOTHING_SENT, type Sent, syncOnce } from '@/lib/social/sync';
import type { Board, Visibility } from '@/lib/social/types';
import { createUploader, type Uploader } from '@/lib/social/uploader';
import { supabase } from '@/lib/supabase';
import { useAccount } from '@/state/account';
import { useProgress, useSettings, useStoreActions, useToday } from '@/state/store';
import { type TeacherChecksValue, useTeacherChecks } from '@/state/teacher-checks';

/** How long a fetched view is reused before a screen's focus fetches it again. */
export const VIEW_CACHE_MS = 30_000;

/** A random id for this phone's daily figures on the server (lib/social/ledger): nothing else is in it. */
function newDeviceId(): string {
  return Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** This phone's ledger of its daily figures, for this account. localStorage: phone-only, never in a backup. */
function loadLedger(userId: string): Ledger {
  let text: string | null = null;
  try {
    text = globalThis.localStorage?.getItem(LEDGER_KEY) ?? null;
  } catch {
    text = null;
  }
  return readLedger(text, userId, newDeviceId);
}

function saveLedger(ledger: Ledger) {
  try {
    globalThis.localStorage?.setItem(LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // Not kept: the days are worked out again and sent on the next run (the server answers a repeat as already held).
  }
}

/** Every operation, bound to the app's client: same arguments as in lib/social/api, without the client. */
const OPS = {
  findProfile: api.findProfile,
  sendFriendRequest: api.sendFriendRequest,
  respondFriendRequest: api.respondFriendRequest,
  cancelFriendRequest: api.cancelFriendRequest,
  removeFriend: api.removeFriend,
  blockUser: api.blockUser,
  unblockUser: api.unblockUser,
  myFriendCode: api.myFriendCode,
  redeemFriendCode: api.redeemFriendCode,
  createGroup: api.createGroup,
  joinGroup: api.joinGroup,
  groupCode: api.groupCode,
  updateGroup: api.updateGroup,
  setGroupGoal: api.setGroupGoal,
  leaveGroup: api.leaveGroup,
  deleteGroup: api.deleteGroup,
  removeMember: api.removeMember,
  unbanMember: api.unbanMember,
  groupBans: api.groupBans,
  publicGroups: api.publicGroups,
  joinPublicGroup: api.joinPublicGroup,
  setGroupVisibility: api.setGroupVisibility,
  reportPublicGroup: api.reportPublicGroup,
  groupExtras: api.groupExtras,
  myGroupExtras: api.myGroupExtras,
  postAnnouncement: api.postAnnouncement,
  deleteAnnouncement: api.deleteAnnouncement,
  announcements: api.announcements,
  markAnnouncementsRead: api.markAnnouncementsRead,
  reportAnnouncement: api.reportAnnouncement,
  startGroupKhatm: api.startGroupKhatm,
  endGroupKhatm: api.endGroupKhatm,
  claimKhatmJuz: api.claimKhatmJuz,
  releaseKhatmJuz: api.releaseKhatmJuz,
  assignKhatmJuz: api.assignKhatmJuz,
  shareOutKhatm: api.shareOutKhatm,
  setKhatmJuzDone: api.setKhatmJuzDone,
  setMemberRole: api.setMemberRole,
  transferOwnership: api.transferOwnership,
  createAssignment: api.createAssignment,
  deleteAssignment: api.deleteAssignment,
  setAssignmentDone: api.setAssignmentDone,
  recordCheck: api.recordCheck,
  deleteCheck: api.deleteCheck,
  markCheckApplied: api.markCheckApplied,
  assignments: api.assignments,
  assignmentsDone: api.assignmentsDone,
  checks: api.checks,
  classWeek: api.classWeek,
  report: api.report,
  partnersView: api.partnersView,
  invitePartner: api.invitePartner,
  respondPartnerInvite: api.respondPartnerInvite,
  cancelPartnerInvite: api.cancelPartnerInvite,
  endPartnership: api.endPartnership,
  setPartnerAim: api.setPartnerAim,
  cheerPartner: api.cheerPartner,
  activityFeed: api.activityFeed,
  reactMilestone: api.reactMilestone,
  setFeed: api.setFeed,
};

type Bound<F> = F extends (client: api.SocialClient, ...args: infer A) => infer R ? (...args: A) => R : never;
export type SocialOps = { [K in keyof typeof OPS]: Bound<(typeof OPS)[K]> };

/** Reads and writes that change what a view shows clear the cache; plain reads do not. */
const READS = new Set<keyof typeof OPS>(['findProfile', 'myFriendCode', 'groupCode', 'groupBans', 'publicGroups', 'groupExtras', 'myGroupExtras', 'announcements', 'markAnnouncementsRead', 'reportAnnouncement', 'reportPublicGroup', 'assignments', 'assignmentsDone', 'checks', 'classWeek', 'partnersView', 'activityFeed']);

type SocialValue = {
  /** Signed in with Supabase set up: the social features can be offered. */
  available: boolean;
  /** The server's sharing state, or null before it is known (or signed out). */
  sharing: api.Sharing | null;
  /** Why the sharing state could not be read (offline, say), while it is still unknown; null otherwise. */
  sharingFailure: api.Failure | null;
  /** Reads the sharing state again (a screen's Retry). */
  refreshSharing: () => Promise<void>;
  /** Turns sharing on (with optional visibility); the first upload follows. */
  startSharing: (show?: Partial<Visibility>) => Promise<api.Result<true>>;
  /** Changes what friends, groups or classmates see. */
  setVisibility: (show: Partial<Visibility>) => Promise<api.Result<true>>;
  /** Turns sharing off; the server deletes the summary, teacher detail and activity. */
  stopSharing: () => Promise<api.Result<true>>;
  /** The caller's groups and classes, kept current after joins and leaves. */
  groups: GroupBrief[];
  /** Fetches (or reuses within VIEW_CACHE_MS) the friends view with a board. `fresh` skips the cache. */
  friendsView: (board?: Board, fresh?: boolean) => Promise<api.Result<FriendsView>>;
  groupView: (id: string, fresh?: boolean) => Promise<api.Result<GroupView | null>>;
  /** A group's khatm board, cached like the views; any write clears it. */
  groupKhatm: (id: string, fresh?: boolean) => Promise<api.Result<GroupKhatmView | null>>;
  /** Reads the list again; resolves it (or why not), so a screen can show loading and failure. */
  refreshGroups: () => Promise<api.Result<GroupBrief[]>>;
  /** Uploads now if sharing is on (after a recitation, say). Never blocks. */
  syncNow: () => void;
  ops: SocialOps;
} & TeacherChecksValue;

const offline = async () => ({ ok: false, offline: false, message: MESSAGES.signedOut }) as api.Failure;

const UNAVAILABLE_OPS = Object.fromEntries(Object.keys(OPS).map((k) => [k, offline])) as unknown as SocialOps;

const UNAVAILABLE: SocialValue = {
  available: false,
  sharing: null,
  sharingFailure: null,
  refreshSharing: async () => {},
  startSharing: offline,
  setVisibility: offline,
  stopSharing: offline,
  groups: [],
  friendsView: offline,
  groupView: offline,
  groupKhatm: offline,
  refreshGroups: offline,
  syncNow: () => {},
  ops: UNAVAILABLE_OPS,
  newChecks: [],
  answerCheck: async () => false,
};

const SocialContext = createContext<SocialValue>(UNAVAILABLE);

export type { SocialValue };

export function useSocial(): SocialValue {
  return use(SocialContext);
}

export function SocialProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  const userId = account.user?.id ?? null;
  // The children keep their place in the tree whoever is signed in: the signed-in half is a sibling that publishes
  // its value up. (It used to wrap them, so signing in or out remounted every screen: a recitation reopened, a
  // sheet closed, and the app looked as if it had restarted.)
  const [published, setPublished] = useState<{ userId: string; value: SocialValue } | null>(null);
  const on = !!supabase && !!userId;
  // Signed out (and known to be, not still reading the session): no class sets this phone anything.
  const { ready, onboarded } = useToday();
  const { setAssigned } = useStoreActions();
  const out = account.ready && !on;
  useEffect(() => {
    if (out && ready && onboarded) void setAssigned([]).catch(() => {});
  }, [out, ready, onboarded, setAssigned]);
  const value = on && published && published.userId === userId ? published.value : UNAVAILABLE;
  return (
    <SocialContext value={value}>
      {on ? <SignedIn key={userId} userId={userId} publish={setPublished} /> : null}
      {children}
    </SocialContext>
  );
}

function SignedIn({ userId, publish }: { userId: string; publish: (v: { userId: string; value: SocialValue }) => void }) {
  const client = supabase as unknown as api.SocialClient;
  const [sharing, setSharingState] = useState<api.Sharing | null>(null);
  const [sharingFailure, setSharingFailure] = useState<api.Failure | null>(null);
  const [groups, setGroups] = useState<GroupBrief[]>([]);
  // Read at least once: "in no class" is known, not assumed.
  const [groupsKnown, setGroupsKnown] = useState(false);
  const cache = useRef(new Map<string, { at: number; value: unknown }>());
  const sent = useRef<Sent>(NOTHING_SENT);
  // Read when an upload runs (an effect below loads it for this account).
  const ledger = useRef<Ledger | null>(null);
  const sharingOn = useRef(false);

  // What the summary is built from, read when an upload runs (not on every render).
  const isStudent = groups.some((g) => g.kind === 'class' && g.role === 'member');
  const input = useRef<SummaryInput | null>(null);
  const { ready, onboarded, plan, reading, agenda, skippedToday } = useToday();
  const { snapshot, now, log, streak, bestStreak, noor, khatm, pausedDays, schedule } = useProgress();
  const { settings } = useSettings();
  // The reciter's lighter days: a student's teachers are told the period (lib/social/summary buildPause), nobody else.
  const pause = agenda.pause;
  const paused = pausedDays.has(dayKey(now));
  useEffect(() => {
    input.current =
      ready && onboarded
        ? { snapshot, now, settings, plan, log, streak, bestStreak, noor, khatm, reading, forTeacher: isStudent, paused, pause, schedule, skipped: skippedToday }
        : null;
  }, [ready, onboarded, snapshot, now, settings, plan, log, streak, bestStreak, noor, khatm, reading, isStudent, paused, pause, schedule, skippedToday]);

  const applySharing = useCallback((result: api.Result<api.Sharing>) => {
    setSharingFailure(result.ok ? null : result);
    if (!result.ok) return;
    // Turned on (here or on another device, where turning it off deleted the rows): send everything again.
    if (result.value.on !== sharingOn.current) {
      sent.current = NOTHING_SENT;
      if (ledger.current) ledger.current = forgetAcks(ledger.current);
    }
    sharingOn.current = result.value.on;
    setSharingState(result.value);
  }, []);
  const loadSharing = useCallback(() => api.getSharing(client).then(applySharing), [client, applySharing]);

  // The read of what a class has set (below), as it stands now.
  const syncAssigned = useRef<() => Promise<void>>(async () => {});
  const refreshGroups = useCallback(async () => {
    const result = await api.myGroups(client);
    if (result.ok) {
      setGroups(result.value);
      setGroupsKnown(true);
      // A push about a class, the Community tab and a join or leave all come through here: read what is set again.
      void syncAssigned.current();
    }
    return result;
  }, [client]);

  // A student's open assignments, handed to the store for the plan (lib/assigned). The store is the
  // writer; this only reads the server. Nothing is handed over until sharing and the groups are known,
  // and a read that fails (offline) leaves what the phone holds.
  const hifz = settings.hifz !== false;
  const held = useRef<Assigned[] | undefined>(agenda.assigned);
  useEffect(() => {
    held.current = agenda.assigned;
  }, [agenda.assigned]);
  const { setAssigned, weekEntries, pastEdits } = useStoreActions();
  // The log with its undo records, and the edits, read when an upload runs: what lib/new-sections counts.
  const entries = useRef(weekEntries);
  const editsOf = useRef(pastEdits);
  useEffect(() => {
    entries.current = weekEntries;
    editsOf.current = pastEdits;
  }, [weekEntries, pastEdits]);
  const sharingKnown = sharing !== null;
  const shares = sharing?.on === true;
  const classes = useMemo(() => groups.filter((g) => g.kind === 'class' && g.role === 'member').map((g) => [g.id, g.name] as const), [groups]);
  const classKey = classes.map(([id, name]) => `${id}:${name}`).join('|');
  useEffect(() => {
    let live = true;
    let running: Promise<void> = Promise.resolve();
    const once = async () => {
      if (!live || !ready || !onboarded || !sharingKnown || !groupsKnown) return;
      if (!shares || !hifz || classes.length === 0) {
        await setAssigned([]);
        return;
      }
      const [list, done] = await Promise.all([api.assignments(client), api.assignmentsDone(client)]);
      if (!live || !list.ok || !done.ok) return;
      const names = new Map(classes);
      const today = dayKey(Date.now());
      // Only what is set to them as a student: a teacher also sees the assignments of the classes they teach.
      const work = assignedWork(list.value.filter((a) => names.has(a.classId)), done.value, userId, today);
      await setAssigned(assignedOf(work.open, today, names, held.current ?? []));
    };
    // One at a time, in the order asked, so an older answer never lands after a newer one.
    syncAssigned.current = () => (running = running.then(once).catch(() => {}));
    void syncAssigned.current();
    return () => {
      live = false;
    };
    // `classKey` stands for `classes`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, userId, ready, onboarded, sharingKnown, shares, hifz, groupsKnown, classKey, setAssigned]);

  // Made once per sign-in, in an effect, so nothing reads the refs while rendering.
  const uploader = useRef<Uploader | null>(null);
  useEffect(() => {
    let live = true;
    // Once a session every day is confirmed: the server's rows may have gone meanwhile (sharing turned off and on elsewhere).
    ledger.current ??= forgetAcks(loadLedger(userId));
    const up = createUploader(async () => {
      const current = input.current;
      const book = ledger.current;
      if (!sharingOn.current || !current || !book) return 'done';
      // Sections newly memorized on each day of the window, from the whole log ("first time" needs what came before),
      // so a retry sends the same figure. An ayah no row ever wrote (setup, an edit) is as it stood at each session:
      // an edit afterwards never changes a past day (D3).
      const today = dayKey(current.now);
      let sectionsNew: ReadonlyMap<string, number>;
      try {
        const [rows, edits] = await Promise.all([entries.current(EARLIEST_DAY, today), editsOf.current()]);
        const { state } = current.snapshot;
        sectionsNew = newSectionsByDay(rows, oldestDay(today), today, untouchedAt(edits, (id) => state[id] === AyahState.Memorized));
      } catch {
        return 'retry';
      }
      const { outcome, sent: next, ledger: kept } = await syncOnce(client, { ...current, sectionsNew }, sent.current, book);
      sent.current = next;
      // Sharing was turned off or on while this ran: its answer is not this ledger's.
      if (live && ledger.current === book && kept !== book) {
        ledger.current = kept;
        saveLedger(kept);
      }
      // The server refused (sharing turned off on another device, say): find out for sure.
      if (outcome === 'stop') void api.getSharing(client).then((r) => live && applySharing(r));
      return outcome;
    });
    uploader.current = up;
    api.getSharing(client).then((r) => {
      if (!live) return;
      applySharing(r);
      if (sharingOn.current) up.flush();
    });
    api.myGroups(client).then((r) => {
      if (!live || !r.ok) return;
      setGroups(r.value);
      setGroupsKnown(true);
    });
    return () => {
      live = false;
      up.stop();
      uploader.current = null;
    };
  }, [client, applySharing, userId]);

  // Something the summary is made of changed: upload a little later. (After the effect above that records it.)
  const on = sharing?.on === true;
  useEffect(() => {
    if (on) uploader.current?.poke();
  }, [on, snapshot, now, plan, log, streak, bestStreak, noor, khatm, reading, settings, isStudent, pause]);

  // Back in front from the background: check sharing (it may have changed elsewhere) and upload now.
  useCameBack(() => {
    void loadSharing().then(() => {
      if (sharingOn.current) uploader.current?.flush();
    });
    // A teacher may have set or withdrawn something meanwhile.
    void syncAssigned.current();
  });

  const changed = useCallback(() => cache.current.clear(), []);

  const startSharing = useCallback(
    async (show: Partial<Visibility> = {}) => {
      const result = await api.setSharing(client, show);
      if (result.ok) {
        // Remembered on the account, so every phone knows it was a choice (see the default below).
        void supabase?.auth.updateUser({ data: { sharing_off: false } }).catch(() => {});
        sent.current = NOTHING_SENT;
        uploader.current?.start();
        await loadSharing();
        changed();
        uploader.current?.flush();
      }
      return result;
    },
    [client, loadSharing, changed],
  );

  const setVisibility = useCallback(
    async (show: Partial<Visibility>) => {
      const result = await api.setSharing(client, show);
      if (result.ok) {
        await loadSharing();
        changed();
      }
      return result;
    },
    [client, loadSharing, changed],
  );

  const stopSharing = useCallback(async () => {
    const result = await api.stopSharing(client);
    if (result.ok) {
      // Turning it off is a choice the default must never undo, on this phone or another.
      void supabase?.auth.updateUser({ data: { sharing_off: true } }).catch(() => {});
      uploader.current?.stop();
      sharingOn.current = false;
      sent.current = NOTHING_SENT;
      if (ledger.current) ledger.current = forgetAcks(ledger.current);
      setSharingState((s) => (s ? { ...s, on: false } : s));
      changed();
    }
    return result;
  }, [client, changed]);

  // Community is on by default (the owner's choice): a signed-in reciter who has never turned sharing off has it
  // turned on for them, with the default visibility; Settings → Sharing changes or stops it. "Off" on the server
  // is the same row missing as "never chosen", so the choice itself is kept in the account's metadata.
  const defaulted = useRef(false);
  useEffect(() => {
    if (defaulted.current || !ready || !onboarded || !sharing || sharing.on) return;
    defaulted.current = true;
    void supabase?.auth
      .getSession()
      .then(({ data }) => {
        if (data.session?.user.user_metadata?.sharing_off === true) return;
        return startSharing();
      })
      .catch(() => {});
  }, [ready, onboarded, sharing, startSharing]);

  const cached = useCallback(
    async <T,>(key: string, fresh: boolean, fetch: () => Promise<api.Result<T>>): Promise<api.Result<T>> => {
      const hit = cache.current.get(key);
      if (!fresh && hit && Date.now() - hit.at < VIEW_CACHE_MS) return { ok: true, value: hit.value as T };
      const result = await fetch();
      if (result.ok) cache.current.set(key, { at: Date.now(), value: result.value });
      return result;
    },
    [],
  );

  const friendsView = useCallback(
    (board: Board = 'noor_week', fresh = false) => {
      // The board counts the viewer's own week and month: a new day is a new view (a month or week may have turned).
      const today = dayKey(Date.now());
      return cached(`friends:${board}:${today}`, fresh, () => api.friendsView(client, board, today));
    },
    [cached, client],
  );
  const groupView = useCallback(
    (id: string, fresh = false) => {
      const today = dayKey(Date.now());
      return cached(`group:${id}:${today}`, fresh, () => api.groupView(client, id, today));
    },
    [cached, client],
  );

  const groupKhatm = useCallback((id: string, fresh = false) => cached(`khatm:${id}`, fresh, () => api.groupKhatmView(client, id)), [cached, client]);

  const ops = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [name, fn] of Object.entries(OPS) as [keyof typeof OPS, (c: api.SocialClient, ...a: unknown[]) => Promise<api.Result<unknown>>][]) {
      out[name] = async (...args: unknown[]) => {
        const result = await fn(client, ...args);
        if (result.ok && !READS.has(name)) {
          changed();
          // Joining, leaving or a role change alters what the summary carries (teacher detail) and the group list.
          if (['joinGroup', 'joinPublicGroup', 'createGroup', 'leaveGroup', 'deleteGroup', 'removeMember', 'setMemberRole', 'transferOwnership'].includes(name)) {
            void refreshGroups();
          }
          // Marked done (or not): it leaves (or rejoins) what the plan is shaped by.
          if (name === 'setAssignmentDone') void syncAssigned.current();
        }
        return result;
      };
    }
    return out as SocialOps;
  }, [client, changed, refreshGroups]);

  // A teacher's checks, applied to the student's own plan with their consent (lib/checks).
  const classIds = useMemo(() => classes.map(([id]) => id), [classes]);
  const { newChecks, answerCheck } = useTeacherChecks(client, userId, classIds, groupsKnown);
  const value = useMemo<SocialValue>(
    () => ({
      available: true,
      sharing,
      sharingFailure: sharing ? null : sharingFailure,
      refreshSharing: loadSharing,
      startSharing,
      setVisibility,
      stopSharing,
      groups,
      friendsView,
      groupView,
      groupKhatm,
      refreshGroups,
      syncNow: () => {
        if (sharingOn.current) uploader.current?.flush();
      },
      ops,
      newChecks,
      answerCheck,
    }),
    [sharing, sharingFailure, loadSharing, startSharing, setVisibility, stopSharing, groups, friendsView, groupView, groupKhatm, refreshGroups, ops, newChecks, answerCheck],
  );
  useEffect(() => {
    publish({ userId, value });
  }, [publish, userId, value]);
  return null;
}
