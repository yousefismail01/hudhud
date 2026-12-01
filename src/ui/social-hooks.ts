/**
 * How the social screens talk to the server: one read per screen that knows
 * loading, failed and refreshing (`useLoad`), and actions that say why they
 * did not go through (`useAct`). Both speak the api's `Result`.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Failure, Result } from '@/lib/social/api';
import type { Assignment, AssignmentDone, Check } from '@/lib/social/assignments';
import type { Card, GroupView, SharedSummary, TeacherDetail } from '@/lib/social/decode';
import { type Place, placesOf } from '@/lib/social/places';
import type { SocialValue } from '@/state/social';
import { feel } from '@/ui/core';
import { announce } from '@/ui/states';

export type Found = {
  profile: Card;
  summary: SharedSummary | null;
  /** Friends since this day; null when seen through a group. */
  since: string | null;
  friend: boolean;
  /** Seen through a class the viewer teaches: the student's record. */
  teacher: TeacherDetail | null;
};

/**
 * One person as the viewer may see them: a friend (from the friends view), or
 * with `group` a member of that group or class. The value is null when they
 * are not there (removed, left, blocked).
 */
export function usePerson(social: Pick<SocialValue, 'friendsView' | 'groupView'>, id: string, group: string | null): Load<Found | null> {
  const { friendsView, groupView } = social;
  const read = useCallback(
    async (fresh: boolean): Promise<Result<Found | null>> => {
      if (group) {
        const result = await groupView(group, fresh);
        if (!result.ok) return result;
        const member = result.value?.members.find((m) => m.profile.id === id);
        return { ok: true, value: member ? { profile: member.profile, summary: member.summary, since: null, friend: false, teacher: member.teacher ?? null } : null };
      }
      const result = await friendsView('noor_week', fresh);
      if (!result.ok) return result;
      const friend = result.value.friends.find((f) => f.profile.id === id);
      return { ok: true, value: friend ? { profile: friend.profile, summary: friend.summary, since: friend.since, friend: true, teacher: null } : null };
    },
    [friendsView, groupView, id, group],
  );
  return useLoad(read);
}

export type Load<T> = {
  /** The last good answer; kept while refreshing and when a refresh fails. */
  value: T | null;
  /** Why the last read failed; with a value still shown, a line above it. */
  failure: Failure | null;
  /** A read has answered: `value` is what it said (which may itself be null). */
  ready: boolean;
  /** A pull to refresh is under way. */
  refreshing: boolean;
  /** Pull to refresh: skips any cache. */
  refresh: () => void;
  /** Read again quietly (after an action changed something). */
  reload: () => void;
};

/**
 * Reads when the screen comes into focus and again on `refresh`. `read` must
 * be stable (useCallback): a new one reads again. `enabled` false reads nothing.
 */
export function useLoad<T>(read: (fresh: boolean) => Promise<Result<T>>, enabled = true): Load<T> {
  const [value, setValue] = useState<T | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const run = useCallback(
    async (fresh: boolean) => {
      const mine = ++turn.current;
      const result = await read(fresh);
      // A newer read was started, or the screen is gone: this answer is stale.
      if (!live.current || mine !== turn.current) return;
      if (result.ok) {
        setValue(result.value);
        setFailure(null);
        setReady(true);
      } else setFailure(result);
      setRefreshing(false);
    },
    [read],
  );

  useFocusEffect(
    useCallback(() => {
      if (enabled) void run(false);
    }, [enabled, run]),
  );

  const refresh = useCallback(() => {
    if (!enabled) return;
    setRefreshing(true);
    void run(true);
  }, [enabled, run]);
  const reload = useCallback(() => {
    if (enabled) void run(true);
  }, [enabled, run]);

  return { value, failure, ready, refreshing, refresh, reload };
}

export type Notice = { text: string; tone: 'coral' | 'emerald' };

export type Act = {
  /** The key of the action under way, or null. */
  busy: string | null;
  notice: Notice | null;
  say: (notice: Notice | null) => void;
  /**
   * Runs one action at a time. A failed call, or an answer `refuse` has words
   * for, becomes a coral notice; otherwise `then` runs with the answer.
   * Resolves the answer when it went through, else null.
   */
  run: <T>(key: string, call: () => Promise<Result<T>>, options?: { refuse?: (value: T) => string | null; then?: (value: T) => void; said?: string }) => Promise<T | null>;
};

export function useAct(): Act {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const running = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const run = useCallback<Act['run']>(async (key, call, options) => {
    if (running.current) return null;
    running.current = true;
    setBusy(key);
    setNotice(null);
    const result = await call();
    running.current = false;
    if (!live.current) return null;
    setBusy(null);
    if (!result.ok) {
      feel.error();
      setNotice({ text: result.message, tone: 'coral' });
      announce(result.message);
      return null;
    }
    const refusal = options?.refuse?.(result.value) ?? null;
    if (refusal) {
      feel.error();
      setNotice({ text: refusal, tone: 'coral' });
      announce(refusal);
      return null;
    }
    // Spoken as well as shown: a result that closes the screen (`then` going back) is still heard.
    if (options?.said) {
      setNotice({ text: options.said, tone: 'emerald' });
      announce(options.said);
    }
    options?.then?.(result.value);
    return result.value;
  }, []);

  const say = useCallback((next: Notice | null) => {
    setNotice(next);
    if (next) announce(next.text);
  }, []);

  return { busy, notice, say, run };
}

export type ClassData = {
  /** Null when the viewer is not in it. */
  view: GroupView | null;
  assignments: Assignment[];
  done: AssignmentDone[];
  checks: Check[];
  /**
   * With `partial` (the class page): a section whose read failed, shown as its own error while the rest is shown.
   * Assignments covers both assignment reads (the list and who has done them). Absent without `partial`.
   */
  missing?: { assignments: Failure | null; checks: Failure | null };
};

/** A class with its assignments, who has done them, and its checks, as the viewer may see them (a student only their own). */
export function useClass(social: Pick<SocialValue, 'groupView' | 'ops'>, id: string, partial = false): Load<ClassData> {
  const { groupView, ops } = social;
  const read = useCallback(
    async (fresh: boolean): Promise<Result<ClassData>> => {
      const [view, assignments, done, checks] = await Promise.all([groupView(id, fresh), ops.assignments(id), ops.assignmentsDone(id), ops.checks(id)]);
      if (!view.ok) return view;
      if (partial) {
        // The class itself must load; its assignments and checks may each fail on their own (the page says which).
        const lists = assignments.ok && done.ok;
        return {
          ok: true,
          value: {
            view: view.value,
            assignments: lists ? assignments.value : [],
            done: lists ? done.value : [],
            checks: checks.ok ? checks.value : [],
            missing: { assignments: !assignments.ok ? assignments : !done.ok ? done : null, checks: checks.ok ? null : checks },
          },
        };
      }
      if (!assignments.ok) return assignments;
      if (!done.ok) return done;
      if (!checks.ok) return checks;
      return { ok: true, value: { view: view.value, assignments: assignments.value, done: done.value, checks: checks.value } };
    },
    [groupView, ops, id, partial],
  );
  return useLoad(read);
}

const NO_PLACES: Place[] = [];

/**
 * Where friends are, for the reciter's own Quran tab and juz path. Quiet: it
 * reads only when signed in with sharing on, reuses the provider's short
 * cache, and gives nothing (never an error) when it cannot.
 */
export function useFriendPlaces(social: Pick<SocialValue, 'available' | 'sharing' | 'friendsView'>): Place[] {
  const { friendsView } = social;
  const on = social.available && social.sharing?.on === true;
  const [places, setPlaces] = useState<Place[]>(NO_PLACES);
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      let live = true;
      void friendsView('noor_week').then((result) => {
        if (live && result.ok) setPlaces(placesOf(result.value.friends));
      });
      return () => {
        live = false;
      };
    }, [on, friendsView]),
  );
  return on ? places : NO_PLACES;
}
