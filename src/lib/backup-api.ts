/**
 * The backup's three server calls (supabase/migrations/…_backup.sql), typed.
 * Each resolves a `Result` and never throws; what comes back is validated
 * here, never trusted. The client is passed in, so tests give it a fake.
 */
import { MESSAGES } from '@/lib/account';
import { type Backup, type Facts, type Head, readFacts, wireOf } from '@/lib/backup';
import { failure, type Result } from '@/lib/social/api';

export type BackupClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

export type PutAnswer =
  | { status: 'ok'; head: Head }
  /** Someone wrote since the revision this phone named: nothing was saved, `head` is what is there. */
  | { status: 'stale'; head: Head }
  | { status: 'too_big' }
  | { status: 'bad' };

const BROKEN = { ok: false, offline: false, message: MESSAGES.generic } as const;

/** A head as the server gives it, or null when it is not one. */
export function readHead(data: unknown): Head | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const v = data as Record<string, unknown>;
  const rev = typeof v.rev === 'number' ? v.rev : Number(v.rev);
  if (!Number.isInteger(rev) || rev < 1 || typeof v.device !== 'string' || typeof v.hash !== 'string') return null;
  const at = typeof v.at === 'number' ? v.at : Number(v.at);
  return { rev, device: v.device, hash: v.hash, at: Number.isFinite(at) ? at : 0, facts: readFacts(v.facts) };
}

async function call<T>(client: BackupClient, fn: string, args: Record<string, unknown> | undefined, read: (data: unknown) => T | undefined): Promise<Result<T>> {
  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) return failure(error);
    const value = read(data);
    return value === undefined ? BROKEN : { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** What the account's backup is, without its document; null when there is none. */
export function getHead(client: BackupClient): Promise<Result<Head | null>> {
  return call(client, 'backup_head', undefined, (data) => (data === null || data === undefined ? null : (readHead(data) ?? undefined)));
}

/** The account's backup with its document (unread: give `doc` to `readBackup`); null when there is none. */
export function getBackup(client: BackupClient): Promise<Result<{ head: Head; doc: unknown } | null>> {
  return call(client, 'get_backup', undefined, (data) => {
    if (data === null || data === undefined) return null;
    const head = readHead(data);
    return head ? { head, doc: (data as Record<string, unknown>).doc } : undefined;
  });
}

/** Saves a backup over revision `seen` (0: none yet). */
export function putBackup(client: BackupClient, write: { backup: Backup; hash: string; seen: number; facts: Facts }): Promise<Result<PutAnswer>> {
  return call<PutAnswer>(
    client,
    'put_backup',
    {
      p_doc: wireOf(write.backup),
      p_hash: write.hash,
      p_device: write.backup.device,
      p_seen: write.seen,
      p_sections: write.facts.sections,
      p_streak: write.facts.streak,
      p_last_day: write.facts.lastDay,
    },
    (data) => {
      const v = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      if (v.status === 'too_big' || v.status === 'bad') return { status: v.status };
      if (v.status !== 'ok' && v.status !== 'stale') return undefined;
      const head = readHead(v.head);
      return head ? { status: v.status, head } : undefined;
    },
  );
}
