/**
 * Push notifications, the pure part of the phone's side: when this device may
 * register for them, which screen a tapped push opens, what a push makes worth
 * reading again, and the four switches. The native side is `state/push.tsx`;
 * who is told and what a push says is the server's
 * (supabase/migrations/20261116250000_push.sql).
 *
 * Local reminders (lib/reminders) are a separate thing and never come through here.
 */

export type PushKind = 'announcement' | 'friend_request' | 'friend' | 'assignment' | 'check' | 'khatm_juz';

const KINDS: PushKind[] = ['announcement', 'friend_request', 'friend', 'assignment', 'check', 'khatm_juz'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null);

export type PushPayload = { kind: PushKind; group: string | null; in: 'group' | 'class' | null; user: string | null };

/**
 * The data of a notification, if it is one of the server's pushes (it carries
 * `push`, the server's id for it, and a kind we know). Anything else (a local
 * reminder, a push from a newer server) is null and is left alone.
 */
export function readPush(data: unknown): PushPayload | null {
  const d = (data ?? {}) as Record<string, unknown>;
  if (typeof d !== 'object' || typeof d.push !== 'string' || !d.push) return null;
  const kind = KINDS.find((k) => k === d.kind);
  if (!kind) return null;
  return { kind, group: uuid(d.group), in: d.in === 'class' ? 'class' : d.in === 'group' ? 'group' : null, user: uuid(d.user) };
}

/** Where friends, requests and groups all are. */
export const COMMUNITY_ROUTE = '/community';

/**
 * The screen a tapped push opens. Built only from ids checked to be UUIDs,
 * never from a path the push carried; with an id missing it is the Community
 * tab, which shows whatever it was about.
 */
export function routeOfPush(push: PushPayload): string {
  switch (push.kind) {
    case 'announcement':
      return push.group ? `/announcements?id=${push.group}` : COMMUNITY_ROUTE;
    case 'assignment':
    case 'check':
      return push.group ? `/class?id=${push.group}` : COMMUNITY_ROUTE;
    case 'khatm_juz':
      return push.group ? `/${push.in === 'class' ? 'class' : 'group'}?id=${push.group}` : COMMUNITY_ROUTE;
    case 'friend':
      return push.user ? `/friend?id=${push.user}` : COMMUNITY_ROUTE;
    case 'friend_request':
      return COMMUNITY_ROUTE;
  }
}

/** A recitation, Lock in or a reading session is never interrupted by a tap's navigation. */
export function mayOpenOver(pathname: string): boolean {
  return !['/recite', '/focus', '/read'].some((busy) => pathname === busy || pathname.startsWith(`${busy}/`) || pathname.startsWith(`${busy}?`));
}

/** What a push that arrives while the app is open makes stale. */
export function refreshOf(push: PushPayload): { groups: boolean; friends: boolean; group: string | null } {
  const friends = push.kind === 'friend' || push.kind === 'friend_request';
  return { groups: !friends, friends, group: friends ? null : push.group };
}

export type RegisterFacts = {
  /** The notification permission as it stands. This never asks for it: the reminder primer and switch are the only ask. */
  permission: 'granted' | 'denied' | 'undetermined' | null;
  /** Signed in (a user id), or not. */
  userId: string | null;
  /** The EAS project id the Expo push token belongs to; none until the owner runs `eas init`. */
  projectId: string | null | undefined;
  /** A real phone: a simulator has no push token worth registering. */
  physical: boolean;
  /** Expo Go cannot receive our pushes. */
  expoGo: boolean;
  platform: string;
};

/** Register this device's push token now? Only with permission already given. */
export function shouldRegister(f: RegisterFacts): boolean {
  return f.permission === 'granted' && !!f.userId && !!f.projectId && f.physical && !f.expoGo && (f.platform === 'ios' || f.platform === 'android');
}

export function tokenLooksRight(token: unknown): token is string {
  return typeof token === 'string' && /^Expo(nent)?PushToken\[[A-Za-z0-9_:-]{10,200}\]$/.test(token);
}

export type PushSettings = { announcements: boolean; friends: boolean; classWork: boolean; khatm: boolean };
export const PUSH_DEFAULTS: PushSettings = { announcements: true, friends: true, classWork: true, khatm: true };

/** The rows of Settings → Reminders → "From your groups", in order. */
export const PUSH_SWITCHES: { key: keyof PushSettings; label: string; hint: string; param: string }[] = [
  { key: 'announcements', label: 'Announcements', hint: 'From your groups and classes', param: 'p_announcements' },
  { key: 'friends', label: 'Friends', hint: 'Requests and new friends', param: 'p_friends' },
  { key: 'classWork', label: 'Class work', hint: 'Assignments and checks', param: 'p_class_work' },
  { key: 'khatm', label: 'Group khatm', hint: 'A juz given to you', param: 'p_khatm' },
];

/** What `my_push_settings()` answered; anything missing or odd is on (the server's default). */
export function readPushSettings(json: unknown): PushSettings {
  const d = (json ?? {}) as Record<string, unknown>;
  const on = (v: unknown) => v !== false;
  return { announcements: on(d.announcements), friends: on(d.friends), classWork: on(d.class_work), khatm: on(d.khatm) };
}
