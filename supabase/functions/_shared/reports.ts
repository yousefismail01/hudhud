/**
 * Report alerts: one plain-text email to the owner for the reports not yet
 * told about, with what is needed to act and the SQL to paste.
 *
 * Pure but for what it is handed (`AlertDeps`), so it runs under Deno in the
 * Edge Function and under Jest in the app's tests
 * (src/lib/server-functions.test.ts). No imports.
 *
 * The email holds only what the report's row holds, plus the reporter's
 * handle. It is text and nothing else: no HTML, no links (anything that looks
 * like one in what a member wrote is broken up), so a strict mail filter has
 * nothing to refuse. The rows are claimed and confirmed in the database
 * (supabase/migrations/20261116220000_report_alerts.sql), which is also what
 * keeps a burst of reports to one email every five minutes.
 *
 * Resend, as documented (resend.com/docs/api-reference/emails/send-email):
 *   POST https://api.resend.com/emails, Authorization: Bearer <key>,
 *   JSON { from, to, subject, text }; optional Idempotency-Key header (at most
 *   256 characters, remembered 24 hours); answers { id }.
 */

export const RESEND_URL = 'https://api.resend.com/emails';
export const ALERT_TO = 'support@hudhudhifz.com';
export const ALERT_FROM = 'Hudhud <noreply@hudhudhifz.com>';
export const ALERT_SECRET_HEADER = 'x-alert-secret';
export const RESEND_TIMEOUT_MS = 10000;

export type ReportRow = {
  id: string;
  createdAt: string;
  reason: string;
  note: string | null;
  targetUser: string | null;
  targetGroup: string | null;
  targetName: string | null;
  announcementId: string | null;
  announcementText: string | null;
  reporter: string | null;
  reporterHandle: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null);

/** What `claim_report_alerts()` answered, checked field by field. A row without a valid id is dropped. */
export function readClaim(json: unknown): { rows: ReportRow[]; waiting: number } {
  const doc = (json ?? {}) as { rows?: unknown; waiting?: unknown };
  const rows: ReportRow[] = [];
  for (const raw of Array.isArray(doc.rows) ? doc.rows : []) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const id = uuid(r.id);
    if (!id) continue;
    rows.push({
      id,
      createdAt: typeof r.created_at === 'string' ? r.created_at : '',
      reason: typeof r.reason === 'string' && /^[a-z_]{1,30}$/.test(r.reason) ? r.reason : 'other',
      note: text(r.note, 500),
      targetUser: uuid(r.target_user),
      targetGroup: uuid(r.target_group),
      targetName: text(r.target_name, 200),
      announcementId: uuid(r.announcement_id),
      announcementText: text(r.announcement_text, 500),
      reporter: uuid(r.reporter),
      reporterHandle: typeof r.reporter_handle === 'string' && /^[a-z0-9_]{1,30}$/.test(r.reporter_handle) ? r.reporter_handle : null,
    });
  }
  const waiting = typeof doc.waiting === 'number' && doc.waiting > 0 ? Math.floor(doc.waiting) : 0;
  return { rows, waiting };
}

/**
 * What a member wrote, made safe to sit in the email: on one line, no control
 * characters, and nothing a mail program would turn into a link.
 */
export function plain(value: string): string {
  return value
    .replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, ' ')
    .replace(/:\/\//g, ' : // ')
    .replace(/\bwww\./gi, 'www .')
    .replace(/@(?=[^\s@]+\.[^\s@])/g, ' (at) ')
    .replace(/(\S)\.(?=(?:com|net|org|io|co|me|app|info|xyz|ly|gg|tv|uk|de|fr|ru|cn|sa|ae|eg|pk|in|id|my|tr)\b)/gi, '$1 . ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "2026-11-16 14:03 UTC", or the value as it came when it is not a time. */
export function when(iso: string): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return iso ? plain(iso) : 'unknown';
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

const REASONS: Record<string, string> = {
  name: 'Name',
  photo: 'Photo',
  harassment: 'Harassment',
  spam: 'Spam',
  impersonation: 'Impersonation',
  child_safety: 'CHILD SAFETY',
  other: 'Other',
};

/** What the report is about, in a word. */
export function kindOf(row: ReportRow): 'announcement' | 'person' | 'group' | 'gone' {
  if (row.announcementId) return 'announcement';
  if (row.targetUser) return 'person';
  if (row.targetGroup) return 'group';
  return 'gone';
}

/**
 * The SQL the owner can paste, each with what it does. Built from ids only
 * (checked to be UUIDs), never from anything a member typed.
 */
export function actionsFor(row: ReportRow): { label: string; sql: string }[] {
  const out: { label: string; sql: string }[] = [];
  const kind = kindOf(row);
  // By id, so it still finds them after a change of handle.
  const clearPhoto = (id: string) => `select public.admin_clear_photo((select handle from public.profiles where id = '${id}'));`;
  // The photo's file first (the account's rows cascade; the stored file does not).
  const removeAccount = (id: string) => `${clearPhoto(id)} delete from auth.users where id = '${id}';`;
  if (kind === 'announcement') {
    out.push({ label: 'Delete the announcement', sql: `delete from public.group_announcements where id = '${row.announcementId}';` });
    if (row.targetGroup) out.push({ label: 'Remove the group', sql: `delete from public.groups where id = '${row.targetGroup}';` });
    if (row.targetUser) out.push({ label: "Remove the poster's account", sql: removeAccount(row.targetUser) });
  } else if (kind === 'person' && row.targetUser) {
    out.push({ label: 'Clear their name', sql: `update public.profiles set display_name = '' where id = '${row.targetUser}';` });
    out.push({ label: 'Clear their photo', sql: clearPhoto(row.targetUser) });
    out.push({ label: 'Remove the account', sql: removeAccount(row.targetUser) });
  } else if (kind === 'group') {
    out.push({ label: 'Rename the group', sql: `update public.groups set name = 'Group', description = null where id = '${row.targetGroup}';` });
    out.push({ label: 'Take it out of the public list', sql: `update public.groups set visibility = 'private' where id = '${row.targetGroup}';` });
    out.push({ label: 'Remove the group', sql: `delete from public.groups where id = '${row.targetGroup}';` });
  }
  return out;
}

function section(row: ReportRow, index: number, total: number): string[] {
  const kind = kindOf(row);
  const lines = [`--- Report ${index + 1} of ${total} ---`, `When: ${when(row.createdAt)}`, `Reason: ${REASONS[row.reason] ?? plain(row.reason)}`];
  const name = row.targetName ? `"${plain(row.targetName)}"` : '(no name kept)';
  if (kind === 'announcement') {
    lines.push(`About: an announcement in the group ${name}`);
    lines.push(`Announcement said: ${row.announcementText ? `"${plain(row.announcementText)}"` : '(text not kept)'}`);
    lines.push(`Announcement id: ${row.announcementId}`);
    lines.push(`Group id: ${row.targetGroup ?? 'gone (the group was deleted)'}`);
    lines.push(`Poster id: ${row.targetUser ?? 'gone (the account was deleted)'}`);
  } else if (kind === 'person') {
    lines.push(`About: the person ${name}`);
    lines.push(`Person id: ${row.targetUser}`);
  } else if (kind === 'group') {
    lines.push(`About: the group ${name}`);
    lines.push(`Group id: ${row.targetGroup}`);
  } else {
    lines.push(`About: ${name}, since deleted (the person or group is gone)`);
  }
  lines.push(`Note: ${row.note ? `"${plain(row.note)}"` : '(none)'}`);
  lines.push(`Reporter: ${row.reporterHandle ? `handle ${row.reporterHandle}` : 'gone (the account was deleted)'}${row.reporter ? `, id ${row.reporter}` : ''}`);
  lines.push(`Report id: ${row.id}`);
  const actions = actionsFor(row);
  if (actions.length) {
    lines.push('', 'To act, paste in the SQL editor:');
    for (const action of actions) lines.push(`  ${action.label}:`, `    ${action.sql}`);
  }
  return lines;
}

export type AlertEmail = { subject: string; text: string };

/** The whole email for these reports; `waiting` more are left for the next one. */
export function emailFor(rows: ReportRow[], waiting = 0): AlertEmail {
  const n = rows.length;
  const urgent = rows.some((r) => r.reason === 'child_safety');
  const subject = `${urgent ? 'URGENT child safety: ' : ''}Hudhud: ${n} new report${n === 1 ? '' : 's'}`;
  const lines = [`${n} new report${n === 1 ? '' : 's'} in Hudhud.`];
  if (waiting > 0) lines.push(`${waiting} more ${waiting === 1 ? 'is' : 'are'} waiting and will follow in the next email.`);
  rows.forEach((row, i) => lines.push('', ...section(row, i, n)));
  lines.push('', 'Sent by the report-alert function. Reports are in the table public.reports.');
  return { subject, text: lines.join('\n') };
}

export type JsonRequest = { url: string; method: 'POST'; headers: Record<string, string>; body: string };

/** One batch, one key: sent twice within a day (a retry after a lost confirm), Resend delivers it once. */
export function idempotencyKey(rows: ReportRow[]): string {
  return `report-alert/${rows[0]?.id ?? 'none'}/${rows[rows.length - 1]?.id ?? 'none'}/${rows.length}`;
}

export function sendRequest(apiKey: string, email: AlertEmail, key: string, to = ALERT_TO, from = ALERT_FROM): JsonRequest {
  return {
    url: RESEND_URL,
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key.slice(0, 256) },
    body: JSON.stringify({ from, to: [to], subject: email.subject, text: email.text }),
  };
}

/** Compared in full whatever differs, so the time taken says nothing about the secret. */
export function sameSecret(given: string | null | undefined, expected: string | null | undefined): boolean {
  if (!given || !expected) return false;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (i < given.length ? given.charCodeAt(i) : 0);
  return diff === 0;
}

export type AlertDeps = {
  /** REPORT_ALERT_SECRET, and what the caller sent in `x-alert-secret`. */
  secret: string | undefined;
  given: string | null;
  /** RESEND_API_KEY. */
  resendKey: string | undefined;
  to?: string;
  from?: string;
  http: (request: JsonRequest, timeoutMs: number) => Promise<{ ok: boolean; status: number }>;
  db: {
    claim: () => Promise<unknown>;
    confirm: (ids: string[]) => Promise<void>;
    release: (ids: string[]) => Promise<void>;
  };
  log: (message: string) => void;
};

export type AlertAnswer = { status: number; body: { sent: number; waiting?: number; reason?: string } };

/**
 * One call of the function. Nothing in the request is trusted or used but the
 * secret: the rows are read from the database. Without the secret set the
 * function is shut; without the Resend key nothing is claimed, so the reports
 * are still waiting when it is set.
 */
export async function alertReports(deps: AlertDeps): Promise<AlertAnswer> {
  if (!deps.secret) return { status: 503, body: { sent: 0, reason: 'not_configured' } };
  if (!sameSecret(deps.given, deps.secret)) return { status: 401, body: { sent: 0, reason: 'unauthorized' } };
  if (!deps.resendKey) {
    deps.log('report alert: RESEND_API_KEY is not set; reports are waiting');
    return { status: 200, body: { sent: 0, reason: 'no_mail_key' } };
  }
  let claim: { rows: ReportRow[]; waiting: number };
  try {
    claim = readClaim(await deps.db.claim());
  } catch {
    deps.log('report alert: the reports could not be claimed');
    return { status: 500, body: { sent: 0, reason: 'claim_failed' } };
  }
  if (claim.rows.length === 0) return { status: 200, body: { sent: 0, waiting: claim.waiting } };
  const ids = claim.rows.map((r) => r.id);
  let sent = false;
  let status = 0;
  try {
    const answer = await deps.http(sendRequest(deps.resendKey, emailFor(claim.rows, claim.waiting), idempotencyKey(claim.rows), deps.to, deps.from), RESEND_TIMEOUT_MS);
    sent = answer.ok;
    status = answer.status;
  } catch {
    sent = false;
  }
  if (!sent) {
    deps.log(`report alert: the email was not sent (${status || 'no answer'}); ${ids.length} handed back`);
    await deps.db.release(ids).catch(() => deps.log('report alert: could not hand the reports back; they come round after the gap'));
    return { status: 502, body: { sent: 0, waiting: ids.length + claim.waiting, reason: 'mail_failed' } };
  }
  // Not confirmed means sent again after the gap: told twice rather than never.
  await deps.db.confirm(ids).catch(() => deps.log('report alert: sent, but not marked; the same reports will be sent again'));
  return { status: 200, body: { sent: ids.length, waiting: claim.waiting } };
}
