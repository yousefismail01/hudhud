/**
 * Push notifications, server side: send what the database queued through
 * Expo's push service, and tell the database what became of it.
 *
 * Pure but for what it is handed (`PushDeps`), so it runs under Deno in the
 * Edge Function and under Jest in the app's tests
 * (src/lib/server-functions.test.ts). No imports.
 *
 * Who is told, what it says, the hourly cap and "at most once" are the
 * database's (supabase/migrations/20261116250000_push.sql): this only carries
 * claimed messages to the provider.
 *
 * Expo's push service, as documented (docs.expo.dev/push-notifications/sending-notifications):
 *   POST https://exp.host/--/api/v2/push/send, JSON array of at most 100 messages
 *     { to, title, body, data, sound, ttl, priority }; optional
 *     `Authorization: Bearer <access token>` (required once "enhanced push security" is on).
 *     -> 200 { data: [ticket, …] } in the order sent; a ticket is { status: "ok", id }
 *        or { status: "error", message, details: { error } }. A whole request that fails
 *        is 4xx/5xx with { errors }. Retry 429 and 5xx; never a 400.
 *   POST https://exp.host/--/api/v2/push/getReceipts { ids } (at most 1000)
 *     -> { data: { <id>: { status, details? } } }; ready about 15 minutes after sending,
 *        kept a day; ids with no receipt yet are left out.
 *   `DeviceNotRegistered` (ticket or receipt): stop sending to that token.
 */

export const EXPO_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
/** Expo takes at most this many messages in one request. */
export const EXPO_BATCH = 100;
export const EXPO_RECEIPT_BATCH = 1000;
export const EXPO_TIMEOUT_MS = 15000;
/** Old news is not delivered: the provider keeps a message for a phone that is off this long (seconds). */
export const PUSH_TTL_SECONDS = 3600;
/** Claims in one call of the function. */
export const MAX_ROUNDS = 5;
export const PUSH_SECRET_HEADER = 'x-alert-secret';

export type PushMessage = { id: string; token: string; title: string; body: string; data: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_:-]{10,200}\]$/;

/** What `claim_push()` answered, checked field by field; anything malformed is left out. */
export function readMessages(json: unknown): PushMessage[] {
  const list = (json as { messages?: unknown } | null)?.messages;
  const out: PushMessage[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const m = (raw ?? {}) as Record<string, unknown>;
    if (typeof m.id !== 'string' || !UUID.test(m.id)) continue;
    if (typeof m.token !== 'string' || !TOKEN.test(m.token)) continue;
    if (typeof m.title !== 'string' || typeof m.body !== 'string' || !m.body) continue;
    const data = m.data && typeof m.data === 'object' && !Array.isArray(m.data) ? (m.data as Record<string, unknown>) : {};
    out.push({ id: m.id, token: m.token, title: m.title.slice(0, 60), body: m.body.slice(0, 120), data });
  }
  return out;
}

export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export type JsonRequest = { url: string; method: 'POST'; headers: Record<string, string>; body: string };

function post(url: string, body: unknown, accessToken?: string): JsonRequest {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  return { url, method: 'POST', headers, body: JSON.stringify(body) };
}

/** One request for up to `EXPO_BATCH` messages. `data.push` marks it as ours for the app's tap handler. */
export function sendRequest(batch: PushMessage[], accessToken?: string): JsonRequest {
  return post(
    EXPO_SEND_URL,
    batch.map((m) => ({
      to: m.token,
      title: m.title,
      body: m.body,
      data: { ...m.data, push: m.id },
      sound: 'default',
      ttl: PUSH_TTL_SECONDS,
      priority: 'high',
    })),
    accessToken,
  );
}

export function receiptsRequest(ids: string[], accessToken?: string): JsonRequest {
  return post(EXPO_RECEIPTS_URL, { ids }, accessToken);
}

export type Ticket = { id: string; token: string };
export type BatchResult = {
  /** Outbox ids the provider answered for (accepted, or refused for that device alone): not to be sent again. */
  done: string[];
  /** Tokens it says no longer exist. */
  dead: string[];
  /** Receipts to read later. */
  tickets: Ticket[];
  /** Per-message refusals other than a dead token, as short codes for the log. */
  errors: string[];
};

const code = (v: unknown): string => (typeof v === 'string' && /^[A-Za-z_]{1,40}$/.test(v) ? v : 'unknown');

/** The tickets of one accepted request, matched to its messages by position. */
export function readTickets(json: unknown, batch: PushMessage[]): BatchResult {
  const data = (json as { data?: unknown } | null)?.data;
  const tickets = Array.isArray(data) ? data : [];
  const result: BatchResult = { done: [], dead: [], tickets: [], errors: [] };
  const done = new Set<string>();
  batch.forEach((message, i) => {
    // Answered or not, the request was accepted: this push is not sent again.
    done.add(message.id);
    const t = (tickets[i] ?? {}) as { status?: unknown; id?: unknown; details?: { error?: unknown } };
    if (t.status === 'ok' && typeof t.id === 'string' && t.id) result.tickets.push({ id: t.id.slice(0, 100), token: message.token });
    else if (t.details?.error === 'DeviceNotRegistered') result.dead.push(message.token);
    else result.errors.push(code(t.details?.error));
  });
  result.done = [...done];
  return result;
}

/** Receipts for these tickets: which were answered, and which tokens are dead. */
export function readReceipts(json: unknown, tickets: Ticket[]): { checked: string[]; dead: string[]; errors: string[] } {
  const data = ((json as { data?: unknown } | null)?.data ?? {}) as Record<string, { status?: unknown; details?: { error?: unknown } } | undefined>;
  const out = { checked: [] as string[], dead: [] as string[], errors: [] as string[] };
  if (typeof data !== 'object' || Array.isArray(data)) return out;
  for (const ticket of tickets) {
    const receipt = data[ticket.id];
    if (!receipt || typeof receipt !== 'object') continue;
    out.checked.push(ticket.id);
    if (receipt.status === 'ok') continue;
    if (receipt.details?.error === 'DeviceNotRegistered') out.dead.push(ticket.token);
    else out.errors.push(code(receipt.details?.error));
  }
  return out;
}

export function readTicketList(json: unknown): Ticket[] {
  const out: Ticket[] = [];
  for (const raw of Array.isArray(json) ? json : []) {
    const t = (raw ?? {}) as Record<string, unknown>;
    if (typeof t.id === 'string' && t.id && typeof t.token === 'string' && t.token) out.push({ id: t.id, token: t.token });
  }
  return out;
}

/** Compared in full whatever differs, so the time taken says nothing about the secret. */
export function sameSecret(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (i < given.length ? given.charCodeAt(i) : 0);
  return diff === 0;
}

export type PushDeps = {
  /** The shared secret (PUSH_SEND_SECRET, else REPORT_ALERT_SECRET), and what the caller sent. */
  secret: string | undefined;
  given: string | null;
  /** EXPO_ACCESS_TOKEN, when enhanced push security is on. */
  accessToken?: string;
  http: (request: JsonRequest, timeoutMs: number) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  db: {
    claim: () => Promise<unknown>;
    finish: (sent: string[], retry: string[], dead: string[], tickets: Ticket[]) => Promise<void>;
    claimReceipts: () => Promise<unknown>;
    finishReceipts: (checked: string[], dead: string[]) => Promise<void>;
  };
  log: (message: string) => void;
};

export type PushAnswer = { status: number; body: { sent: number; retry?: number; dead?: number; receipts?: number; reason?: string } };

const unique = (list: string[]) => [...new Set(list)];

/**
 * One call of the function. Nothing in the request is used but the secret.
 *
 * A push is sent at most once: a batch the provider answered is done whatever
 * its tickets say; a batch it refused outright (429, 5xx: it took nothing) goes
 * back in line; a batch with no answer at all (a timeout: it may or may not
 * have gone) is left claimed, and the database drops it rather than risk a
 * second copy.
 */
export async function sendPushes(deps: PushDeps): Promise<PushAnswer> {
  if (!deps.secret) return { status: 503, body: { sent: 0, reason: 'not_configured' } };
  if (!sameSecret(deps.given, deps.secret)) return { status: 401, body: { sent: 0, reason: 'unauthorized' } };

  let sent = 0;
  let retried = 0;
  let dead = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let messages: PushMessage[];
    try {
      messages = readMessages(await deps.db.claim());
    } catch {
      deps.log('push: the queue could not be claimed');
      return { status: 500, body: { sent, reason: 'claim_failed' } };
    }
    if (messages.length === 0) break;
    const done: string[] = [];
    const refused: string[] = [];
    const gone: string[] = [];
    const tickets: Ticket[] = [];
    let stop = false;
    for (const batch of chunks(messages, EXPO_BATCH)) {
      const ids = unique(batch.map((m) => m.id));
      try {
        const answer = await deps.http(sendRequest(batch, deps.accessToken), EXPO_TIMEOUT_MS);
        if (!answer.ok) {
          deps.log(`push: the provider refused a batch of ${batch.length} (${answer.status})`);
          // 429 and 5xx took nothing: try again later. A 4xx would be refused again: let it drop.
          if (answer.status === 429 || answer.status >= 500) refused.push(...ids);
          stop = true;
          continue;
        }
        const result = readTickets(await answer.json().catch(() => null), batch);
        done.push(...result.done);
        gone.push(...result.dead);
        tickets.push(...result.tickets);
        if (result.errors.length) deps.log(`push: ${result.errors.length} not accepted (${unique(result.errors).join(', ')})`);
      } catch {
        deps.log(`push: no answer for a batch of ${batch.length}; not sent again`);
        stop = true;
      }
    }
    // A push with two devices in two batches: done if either was answered.
    const finished = unique(done);
    const again = unique(refused).filter((id) => !finished.includes(id));
    try {
      await deps.db.finish(finished, again, unique(gone), tickets);
    } catch {
      deps.log('push: sent, but not marked; the database will drop the claim');
      return { status: 500, body: { sent: sent + finished.length, reason: 'finish_failed' } };
    }
    sent += finished.length;
    retried += again.length;
    dead += unique(gone).length;
    if (stop) break;
  }

  // Receipts of earlier sends: the one place a dead device is learned of after the fact.
  let receipts = 0;
  try {
    const due = readTicketList(await deps.db.claimReceipts());
    for (const batch of chunks(due, EXPO_RECEIPT_BATCH)) {
      const answer = await deps.http(receiptsRequest(batch.map((t) => t.id), deps.accessToken), EXPO_TIMEOUT_MS);
      if (!answer.ok) {
        deps.log(`push: receipts not read (${answer.status})`);
        break;
      }
      const read = readReceipts(await answer.json().catch(() => null), batch);
      if (read.errors.length) deps.log(`push: ${read.errors.length} not delivered (${unique(read.errors).join(', ')})`);
      if (read.checked.length) await deps.db.finishReceipts(read.checked, unique(read.dead));
      receipts += read.checked.length;
      dead += unique(read.dead).length;
    }
  } catch {
    deps.log('push: receipts not read');
  }
  return { status: 200, body: { sent, retry: retried, dead, receipts } };
}
