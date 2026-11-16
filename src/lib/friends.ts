/**
 * Friends by link. There is no server: a reciter sends a friend an update link
 * through the share sheet, and the link itself carries a small snapshot of their
 * progress. Everything decoded here comes from a link anyone could have edited,
 * so it is validated field by field and never trusted.
 */
import type { LogRow } from '@/lib/db';
import { REFERENCE } from '@/data/mushafs';

/** Pages in an update are reference (Madinah) pages, so friends reciting from different prints compare. */
const TOTAL_PAGES = REFERENCE.totalPages;

export type Share = 'summary' | 'full';
export type TodayItem = { kind: string; title: string; rating: string };

export type FriendUpdate = {
  v: 1;
  id: string;
  name: string;
  at: number;
  streak: number;
  /** Pages kept, in reference (Madinah) pages: `overview(snapshot, now).pages` with the default layout. */
  pages: number;
  level: number;
  share: Share;
  today?: TodayItem[];
};

export type Friend = FriendUpdate & { addedAt: number; receivedAt: number };

export const MAX_NAME = 40;
export const MAX_FRIENDS = 50;
const MAX_TODAY = 4;
const MAX_TEXT = 80;
/** Generous: a full update is a few hundred characters. Anything far longer is not ours. */
const MAX_ENCODED = 4000;
const MAX_COUNT = 1_000_000;

// UTF-8 + base64url, written out so it behaves the same in Hermes and in tests.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return bytes;
}

function fromUtf8(bytes: number[]): string | null {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let code: number;
    let extra: number;
    if (b < 0x80) [code, extra] = [b, 0];
    else if (b >= 0xc2 && b < 0xe0) [code, extra] = [b & 31, 1];
    else if (b >= 0xe0 && b < 0xf0) [code, extra] = [b & 15, 2];
    else if (b >= 0xf0 && b < 0xf5) [code, extra] = [b & 7, 3];
    else return null;
    for (let k = 1; k <= extra; k++) {
      const next = bytes[i + k];
      if (next === undefined || (next & 0xc0) !== 0x80) return null;
      code = (code << 6) | (next & 63);
    }
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null;
    out += String.fromCodePoint(code);
    i += extra + 1;
  }
  return out;
}

function toBase64Url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += ALPHABET[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += ALPHABET[n & 63];
  }
  return out;
}

function fromBase64Url(text: string): number[] | null {
  if (text.length % 4 === 1) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  return bytes;
}

export function encodeUpdate(update: FriendUpdate): string {
  return toBase64Url(utf8(JSON.stringify(update)));
}

const isCount = (value: unknown, max = MAX_COUNT): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

/** A short display string: trimmed, control characters removed, within `max`, never empty. */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max * 4) return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!text || [...text].length > max) return null;
  return text;
}

/** Reads an update from a link. Anything malformed, oversized or out of range gives null. */
export function decodeUpdate(text: unknown): FriendUpdate | null {
  try {
    if (typeof text !== 'string' || text.length === 0 || text.length > MAX_ENCODED) return null;
    const bytes = fromBase64Url(text);
    if (!bytes) return null;
    const json = fromUtf8(bytes);
    if (json === null) return null;
    const raw: unknown = JSON.parse(json);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    if (r.v !== 1) return null;
    if (typeof r.id !== 'string' || !/^[0-9a-f]{8,32}$/.test(r.id)) return null;
    const name = cleanText(r.name, MAX_NAME);
    if (!name) return null;
    if (!isCount(r.at, 8.64e15) || r.at === 0) return null;
    if (!isCount(r.streak) || !isCount(r.level) || !isCount(r.pages, TOTAL_PAGES)) return null;
    if (r.share !== 'summary' && r.share !== 'full') return null;
    const update: FriendUpdate = {
      v: 1,
      id: r.id,
      name,
      at: Math.floor(r.at),
      streak: Math.floor(r.streak),
      pages: Math.round(r.pages * 10) / 10,
      level: Math.floor(r.level),
      share: r.share,
    };
    if (r.today !== undefined) {
      if (!Array.isArray(r.today) || r.today.length > MAX_TODAY) return null;
      const today: TodayItem[] = [];
      for (const item of r.today) {
        if (!item || typeof item !== 'object') return null;
        const it = item as Record<string, unknown>;
        const kind = cleanText(it.kind, MAX_TEXT);
        const title = cleanText(it.title, MAX_TEXT);
        const rating = cleanText(it.rating, MAX_TEXT);
        if (!kind || !title || !rating) return null;
        today.push({ kind, title, rating });
      }
      // What was recited is only ever part of an "everything" update.
      if (update.share === 'full') update.today = today;
    }
    return update;
  } catch {
    return null;
  }
}

/**
 * Adds a friend, or refreshes one already known when the update is newer.
 * An older or repeated update changes nothing. The newest 50 are kept.
 */
export function mergeFriend(friends: Friend[], update: FriendUpdate, now: number): Friend[] {
  const existing = friends.find((f) => f.id === update.id);
  if (existing && existing.at >= update.at) return friends;
  const friend: Friend = { ...update, addedAt: existing?.addedAt ?? now, receivedAt: now };
  const next = existing ? friends.map((f) => (f.id === update.id ? friend : f)) : [friend, ...friends];
  if (next.length <= MAX_FRIENDS) return next;
  return [...next].sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_FRIENDS);
}

export function removeFriend(friends: Friend[], id: string): Friend[] {
  return friends.filter((f) => f.id !== id);
}

/** The reciter's own update, ready to encode. Today's recitations go in only when sharing everything. */
export function makeUpdate(input: {
  id: string;
  name: string;
  share: Share;
  streak: number;
  pages: number;
  level: number;
  todayRows: Pick<LogRow, 'kind' | 'title' | 'rating'>[];
  now: number;
}): FriendUpdate {
  const clip = (text: string) => [...text.trim()].slice(0, MAX_TEXT).join('') || '-';
  const update: FriendUpdate = {
    v: 1,
    id: input.id,
    name: [...input.name.trim()].slice(0, MAX_NAME).join(''),
    at: input.now,
    streak: Math.max(0, Math.floor(input.streak)),
    pages: Math.min(TOTAL_PAGES, Math.max(0, Math.round(input.pages * 10) / 10)),
    level: Math.max(0, Math.floor(input.level)),
    share: input.share,
  };
  if (input.share === 'full') {
    update.today = input.todayRows.slice(-MAX_TODAY).map((row) => ({ kind: clip(row.kind), title: clip(row.title), rating: clip(row.rating) }));
  }
  return update;
}

/** Validates a saved list read back from settings, dropping anything that does not hold up. */
export function readFriends(value: unknown): Friend[] {
  if (!Array.isArray(value)) return [];
  const out: Friend[] = [];
  for (const item of value.slice(0, MAX_FRIENDS)) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const update = decodeUpdate(encodeUpdate(f as unknown as FriendUpdate));
    if (!update || !isCount(f.addedAt, 8.64e15) || !isCount(f.receivedAt, 8.64e15)) continue;
    out.push({ ...update, addedAt: f.addedAt, receivedAt: f.receivedAt });
  }
  return out;
}

/** A fresh identifier for this reciter: 16 hex characters. Not a secret. */
export function newProfileId(random: () => number = Math.random, now: number = Date.now()): string {
  let out = (now % 0x100000000).toString(16).padStart(8, '0');
  while (out.length < 16) out += Math.floor(random() * 16).toString(16);
  return out.slice(0, 16);
}

/** Which of the five hues a friend is shown in, the same every time. */
export function hueIndex(id: string, count: number): number {
  let h = 0;
  for (const char of id) h = (h * 31 + char.charCodeAt(0)) >>> 0;
  return h % count;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago": how old an update is. */
export function ago(at: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - at) / 60000);
  if (minutes < 1) return 'just now';
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (minutes < 60) return say(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return say(hours, 'hour');
  return say(Math.floor(hours / 24), 'day');
}

/** A friend who has not sent anything for a day or more can be nudged. */
export const isQuiet = (friend: Pick<Friend, 'at'>, now: number) => now - friend.at >= 24 * 60 * 60 * 1000;
