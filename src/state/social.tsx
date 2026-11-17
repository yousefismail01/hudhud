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
 */
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { MESSAGES } from '@/lib/account';
import { dayKey } from '@/lib/strength';
import * as api from '@/lib/social/api';
import type { FriendsView, GroupBrief, GroupKhatmView, GroupView } from '@/lib/social/decode';
import type { SummaryInput } from '@/lib/social/summary';
import { NOTHING_SENT, type Sent, syncOnce } from '@/lib/social/sync';
import type { Board, Visibility } from '@/lib/social/types';
import { createUploader, type Uploader } from '@/lib/social/uploader';
import { supabase } from '@/lib/supabase';
import { useAccount } from '@/state/account';
import { useStore } from '@/state/store';

/** How long a fetched view is reused before a screen's focus fetches it again. */
export const VIEW_CACHE_MS = 30_000;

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
};

type Bound<F> = F extends (client: api.SocialClient, ...args: infer A) => infer R ? (...args: A) => R : never;
export type SocialOps = { [K in keyof typeof OPS]: Bound<(typeof OPS)[K]> };

/** Reads and writes that change what a view shows clear the cache; plain reads do not. */
const READS = new Set<keyof typeof OPS>(['findProfile', 'myFriendCode', 'groupCode', 'groupBans', 'publicGroups', 'groupExtras', 'myGroupExtras', 'announcements', 'markAnnouncementsRead', 'reportAnnouncement', 'reportPublicGroup', 'assignments', 'assignmentsDone', 'checks', 'classWeek']);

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
};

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
  const store = useStore();
  const [sharing, setSharingState] = useState<api.Sharing | null>(null);
  const [sharingFailure, setSharingFailure] = useState<api.Failure | null>(null);
  const [groups, setGroups] = useState<GroupBrief[]>([]);
  const cache = useRef(new Map<string, { at: number; value: unknown }>());
  const sent = useRef<Sent>(NOTHING_SENT);
  const sharingOn = useRef(false);

  // What the summary is built from, read when an upload runs (not on every render).
  const isStudent = groups.some((g) => g.kind === 'class' && g.role === 'member');
  const input = useRef<SummaryInput | null>(null);
  const { ready, onboarded, snapshot, now, settings, plan, log, streak, bestStreak, noor, khatm, reading, pausedDays, agenda } = store;
  // The reciter's lighter days: a student's teachers are told the period (lib/social/summary buildPause), nobody else.
  const pause = agenda.pause;
  const paused = pausedDays.has(dayKey(now));
  useEffect(() => {
    input.current =
      ready && onboarded
        ? { snapshot, now, settings, plan, log, streak, bestStreak, noor, khatm, reading, forTeacher: isStudent, paused, pause }
        : null;
  }, [ready, onboarded, snapshot, now, settings, plan, log, streak, bestStreak, noor, khatm, reading, isStudent, paused, pause]);

  const applySharing = useCallback((result: api.Result<api.Sharing>) => {
    setSharingFailure(result.ok ? null : result);
    if (!result.ok) return;
    // Turned on (here or on another device, where turning it off deleted the rows): send everything again.
    if (result.value.on !== sharingOn.current) sent.current = NOTHING_SENT;
    sharingOn.current = result.value.on;
    setSharingState(result.value);
  }, []);
  const loadSharing = useCallback(() => api.getSharing(client).then(applySharing), [client, applySharing]);

  const refreshGroups = useCallback(async () => {
    const result = await api.myGroups(client);
    if (result.ok) setGroups(result.value);
    return result;
  }, [client]);

  // Made once per sign-in, in an effect, so nothing reads the refs while rendering.
  const uploader = useRef<Uploader | null>(null);
  useEffect(() => {
    let live = true;
    const up = createUploader(async () => {
      const current = input.current;
      if (!sharingOn.current || !current) return 'done';
      const { outcome, sent: next } = await syncOnce(client, current, sent.current);
      sent.current = next;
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
      if (live && r.ok) setGroups(r.value);
    });
    return () => {
      live = false;
      up.stop();
      uploader.current = null;
    };
  }, [client, applySharing]);

  // Something the summary is made of changed: upload a little later. (After the effect above that records it.)
  const on = sharing?.on === true;
  useEffect(() => {
    if (on) uploader.current?.poke();
  }, [on, snapshot, now, plan, log, streak, bestStreak, noor, khatm, reading, settings, isStudent, pause]);

  // Back in front: check sharing (it may have changed elsewhere) and upload now.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void loadSharing().then(() => {
        if (sharingOn.current) uploader.current?.flush();
      });
    });
    return () => subscription.remove();
  }, [loadSharing]);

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
    (board: Board = 'noor_week', fresh = false) => cached(`friends:${board}`, fresh, () => api.friendsView(client, board)),
    [cached, client],
  );
  const groupView = useCallback((id: string, fresh = false) => cached(`group:${id}`, fresh, () => api.groupView(client, id)), [cached, client]);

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
        }
        return result;
      };
    }
    return out as SocialOps;
  }, [client, changed, refreshGroups]);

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
    }),
    [sharing, sharingFailure, loadSharing, startSharing, setVisibility, stopSharing, groups, friendsView, groupView, groupKhatm, refreshGroups, ops],
  );
  useEffect(() => {
    publish({ userId, value });
  }, [publish, userId, value]);
  return null;
}
