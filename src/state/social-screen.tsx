/**
 * What every social screen starts from: where the reciter stands (no accounts,
 * signed out, sharing off, ready), who they are to others, and the social
 * layer to call. In development `?preview=<state>` swaps in made-up people
 * (lib/social/fixtures) so each state can be seen without a server:
 *
 *   off · out · consent · loading · offline · error · empty · member · finished · full
 *
 * and, for an invite link (/join/CODE, /add/CODE): gone (no such code) · closed.
 *
 * A preview never reaches the network and never exists in a release build.
 */
import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useCallback, useMemo, useState } from 'react';

import { MESSAGES } from '@/lib/account';
import type { Failure, Result } from '@/lib/social/api';
import type { Card } from '@/lib/social/decode';
import {
  PREVIEW_FOUND,
  PREVIEW_FRIEND_CODE,
  PREVIEW_GROUP_CODE,
  PREVIEW_IDS,
  PREVIEW_ME,
  previewFriends,
  previewGroups,
  previewPartners,
  previewFeed,
  previewAnnouncements,
  previewBans,
  previewDirectory,
  previewExtraBriefs,
  previewExtras,
  previewGroupView,
  previewWeek,
  previewKhatm,
  previewWork,
} from '@/lib/social/fixtures';
import { DEFAULT_SHOW, type Visibility } from '@/lib/social/types';
import { dayKey } from '@/lib/strength';
import { useAccount } from '@/state/account';
import { type SocialOps, type SocialValue, useSocial } from '@/state/social';
import { useProgress } from '@/state/store';

export type Stage =
  /** No Supabase keys: accounts are not set up. */
  | 'off'
  /** Not signed in (or signed in with no profile yet). */
  | 'out'
  /** The session or the sharing state is still being read. */
  | 'loading'
  /** The sharing state could not be read. */
  | 'failed'
  /** Signed in, sharing off. */
  | 'consent'
  | 'ready';

export type SocialScreen = {
  stage: Stage;
  social: SocialValue;
  /** The reciter as others see them; null until signed in. */
  me: Card | null;
  failure: Failure | null;
  retry: () => void;
  now: number;
  today: string;
  /** The preview state being shown, in development; null otherwise. */
  preview: string | null;
  /** Opens a screen, carrying the preview along so a previewed flow stays in its fixtures. */
  open: (pathname: SocialRoute, params?: Record<string, string>) => void;
  replace: (pathname: SocialRoute, params?: Record<string, string>) => void;
};

export type SocialRoute =
  | '/community'
  | '/sharing'
  | '/friend'
  | '/friends'
  | '/leaderboard'
  | '/partner'
  | '/activity'
  | '/friend-add'
  | '/friend-juz'
  | '/group'
  | '/group-new'
  | '/group-settings'
  | '/class'
  | '/student'
  | '/assign'
  | '/check'
  | '/group-find'
  | '/class-report'
  | '/announcements'
  | '/announce'
  | '/account';

const wait = <T,>(value: T, ms = 350) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
const never = <T,>() => new Promise<T>(() => {});
const OFFLINE: Failure = { ok: false, offline: true, message: MESSAGES.offline };
const BROKEN: Failure = { ok: false, offline: false, message: MESSAGES.generic };

/** The made-up social layer for a preview state. */
function usePreview(state: string | null, today: string): SocialValue | null {
  const [on, setOn] = useState(state !== 'consent');
  const [show, setShow] = useState<Visibility>({ ...DEFAULT_SHOW });
  // The checks answered in this preview (nothing is applied: the store is never touched).
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  return useMemo(() => {
    if (!state) return null;
    const fail = state === 'offline' ? OFFLINE : state === 'error' ? BROKEN : null;
    const empty = state === 'empty';
    const answer = <T,>(value: T): Promise<Result<T>> => (state === 'loading' ? never() : wait(fail ?? { ok: true, value }));
    const work = previewWork(today);
    const said = <T,>(value: T) => () => answer(value);
    const ops: SocialOps = {
      findProfile: said({ status: 'ok', profile: PREVIEW_FOUND, relation: 'none' }),
      sendFriendRequest: said('sent'),
      respondFriendRequest: (_from, accept) => answer(accept ? 'accepted' : 'declined'),
      cancelFriendRequest: said('ok'),
      removeFriend: said('ok'),
      blockUser: said('ok'),
      unblockUser: said('ok'),
      myFriendCode: said(PREVIEW_FRIEND_CODE),
      redeemFriendCode: said(state === 'gone' ? { status: 'not_found', profile: null } : { status: 'sent', profile: PREVIEW_FOUND }),
      createGroup: (group) => answer({ status: 'ok', id: group.kind === 'class' ? PREVIEW_IDS.teaching : PREVIEW_IDS.group, code: PREVIEW_GROUP_CODE }),
      joinGroup: said(
        state === 'gone'
          ? { status: 'not_found' }
          : state === 'closed'
            ? { status: 'closed' }
            : state === 'member'
              ? { status: 'member', id: PREVIEW_IDS.group }
              : { status: 'joined', id: PREVIEW_IDS.group, kind: 'group', name: 'Fajr circle' },
      ),
      groupCode: said(PREVIEW_GROUP_CODE),
      updateGroup: said('ok'),
      setGroupGoal: said('ok'),
      leaveGroup: said('ok'),
      deleteGroup: said('ok'),
      removeMember: said('ok'),
      unbanMember: said('ok'),
      groupBans: () => answer(empty ? [] : previewBans()),
      publicGroups: (query) => answer({ status: 'ok', directory: empty ? { groups: [], more: false } : previewDirectory(query) }),
      joinPublicGroup: said({ status: 'joined', id: PREVIEW_IDS.group, kind: 'group', name: 'Fajr circle' }),
      setGroupVisibility: said('ok'),
      reportPublicGroup: said('ok'),
      groupExtras: (id) => answer(empty ? { public: false, canPost: true, unread: 0, latest: [] } : previewExtras(id, today, state === 'member')),
      myGroupExtras: () => answer(empty ? [] : previewExtraBriefs()),
      postAnnouncement: said({ status: 'ok', id: PREVIEW_IDS.group }),
      deleteAnnouncement: said('ok'),
      announcements: (id) => answer(empty ? { items: [], more: false, canPost: true, unread: 0 } : previewAnnouncements(id, today, state === 'member')),
      markAnnouncementsRead: said('ok'),
      reportAnnouncement: said('ok'),
      startGroupKhatm: said({ status: 'ok', id: PREVIEW_IDS.group }),
      endGroupKhatm: said('ok'),
      claimKhatmJuz: said('ok'),
      releaseKhatmJuz: said('ok'),
      assignKhatmJuz: said('ok'),
      shareOutKhatm: said('ok'),
      setKhatmJuzDone: said('ok'),
      setMemberRole: said('ok'),
      transferOwnership: said('ok'),
      createAssignment: said({ status: 'ok', id: PREVIEW_IDS.group }),
      deleteAssignment: said('ok'),
      setAssignmentDone: said('ok'),
      recordCheck: said({ status: 'ok', id: PREVIEW_IDS.group }),
      deleteCheck: said('ok'),
      markCheckApplied: said('ok'),
      assignments: (classId) => answer(empty ? [] : work.assignments.filter((a) => !classId || a.classId === classId)),
      assignmentsDone: () => answer(empty ? [] : work.done),
      checks: (classId) => answer(empty ? [] : work.checks.filter((c) => !classId || c.classId === classId)),
      classWeek: (id) => answer(id === PREVIEW_IDS.teaching ? (empty ? { today, students: new Map() } : previewWeek(today)) : null),
      report: said('ok'),
      partnersView: () => answer(state === 'unsupported' ? null : previewPartners(today, empty)),
      invitePartner: said('sent'),
      respondPartnerInvite: (_from, accept) => answer(accept ? 'accepted' : 'declined'),
      cancelPartnerInvite: said('ok'),
      endPartnership: said('ok'),
      setPartnerAim: said('ok'),
      cheerPartner: said('ok'),
      activityFeed: () => answer(state === 'unsupported' ? null : previewFeed(today, empty)),
      reactMilestone: said('ok'),
      setFeed: said('ok'),
    };
    const value: SocialValue = {
      available: state !== 'off' && state !== 'out',
      sharing: { on, show, since: on ? `${today}T08:00:00Z` : null },
      sharingFailure: null,
      refreshSharing: async () => {},
      startSharing: async (next = {}) => {
        const result = await answer<true>(true);
        if (result.ok) {
          setShow((s) => ({ ...s, ...next }));
          setOn(true);
        }
        return result;
      },
      setVisibility: async (next) => {
        const result = await answer<true>(true);
        if (result.ok) setShow((s) => ({ ...s, ...next }));
        return result;
      },
      stopSharing: async () => {
        const result = await answer<true>(true);
        if (result.ok) setOn(false);
        return result;
      },
      groups: previewGroups(empty || state === 'loading' || !!fail),
      friendsView: (board = 'noor_week') => answer(previewFriends(today, board, empty)),
      groupView: (id) => answer(previewGroupView(id, today, state === 'member')),
      groupKhatm: (id) => answer(empty ? { count: 0, staff: true, open: null, last: null } : previewKhatm(id, today, { asMember: state === 'member', finished: state === 'finished' })),
      refreshGroups: () => answer(previewGroups(empty)),
      syncNow: () => {},
      ops,
      newChecks: empty || fail ? [] : work.checks.filter((c) => c.studentId === PREVIEW_ME.id && !c.appliedOn && !answered.has(c.id)),
      answerCheck: async (check) => {
        await wait({ ok: true, value: true });
        setAnswered((s) => new Set([...s, check.id]));
        return true;
      },
    };
    return value;
  }, [state, today, on, show, answered]);
}

export function useSocialScreen(): SocialScreen {
  const params = useLocalSearchParams<{ preview?: string }>();
  const preview = __DEV__ && typeof params.preview === 'string' && params.preview ? params.preview : null;
  const account = useAccount();
  const real = useSocial();
  const { now } = useProgress();
  const today = dayKey(now);
  const fake = usePreview(preview, today);

  const go = useCallback(
    (how: 'push' | 'replace', pathname: SocialRoute, extra: Record<string, string> = {}) => {
      const next = { pathname, params: preview ? { ...extra, preview } : extra };
      if (how === 'push') router.push(next);
      else router.replace(next);
    },
    [preview],
  );
  const open = useCallback((pathname: SocialRoute, extra?: Record<string, string>) => go('push', pathname, extra), [go]);
  const replace = useCallback((pathname: SocialRoute, extra?: Record<string, string>) => go('replace', pathname, extra), [go]);

  const base = { now, today, preview, open, replace };
  if (fake && preview) {
    const stage: Stage = preview === 'off' ? 'off' : preview === 'out' ? 'out' : fake.sharing?.on ? 'ready' : 'consent';
    return { ...base, stage, social: fake, me: stage === 'off' || stage === 'out' ? null : PREVIEW_ME, failure: null, retry: () => {} };
  }

  const profile = account.profile;
  const me: Card | null = profile ? { id: profile.id, displayName: profile.displayName, handle: profile.handle, avatar: profile.avatar } : null;
  const stage: Stage = !account.configured
    ? 'off'
    : !account.ready
      ? 'loading'
      : !account.user || !me || !real.available
        ? 'out'
        : real.sharing
          ? real.sharing.on
            ? 'ready'
            : 'consent'
          : real.sharingFailure
            ? 'failed'
            : 'loading';
  return { ...base, stage, social: real, me, failure: real.sharingFailure, retry: () => void real.refreshSharing() };
}
