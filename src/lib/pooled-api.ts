/**
 * Pooled ratings' three server calls (supabase/migrations/…_pooled_ratings.sql),
 * typed. Each resolves a `Result` and never throws; what comes back is checked.
 *
 * The client is always a signed-out one (`anonClient` in src/state/pooled.tsx:
 * the publishable key and no session), so no request carries an account. The
 * server enforces it too: only the signed-out role may write.
 */
import { MESSAGES } from '@/lib/account';
import { isRecord, type PooledAggregate, type PooledRecord, readAggregate } from '@/lib/pooled';
import { failure, type Result } from '@/lib/social/api';

export type PooledClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

/** ok: kept. limit: this phone's day is used up. busy: everyone's is. bad: refused as malformed. empty: nothing sent. */
export type PutPooledAnswer = 'ok' | 'limit' | 'busy' | 'bad' | 'empty';
const ANSWERS: readonly PutPooledAnswer[] = ['ok', 'limit', 'busy', 'bad', 'empty'];

const BROKEN = { ok: false, offline: false, message: MESSAGES.generic } as const;

async function call<T>(client: PooledClient, fn: string, args: Record<string, unknown> | undefined, read: (data: unknown) => T | undefined): Promise<Result<T>> {
  try {
    const { data, error } = await client.rpc(fn, args);
    if (error) return failure(error);
    const value = read(data);
    return value === undefined ? BROKEN : { ok: true, value };
  } catch (error) {
    return failure(error);
  }
}

/** Sends one batch under one install key. Records not in shape are left out first, so one bad record cannot spoil the rest. */
export function putPooled(client: PooledClient, install: string, records: PooledRecord[]): Promise<Result<PutPooledAnswer>> {
  return call(client, 'put_pooled_ratings', { p_install: install, p_records: records.filter(isRecord) }, (data) =>
    ANSWERS.includes(data as PutPooledAnswer) ? (data as PutPooledAnswer) : undefined,
  );
}

/** Deletes every row these keys sent; resolves how many went. */
export function deletePooled(client: PooledClient, installs: string[]): Promise<Result<number>> {
  return call(client, 'delete_pooled_ratings', { p_installs: installs }, (data) => (typeof data === 'number' && Number.isInteger(data) && data >= 0 ? data : undefined));
}

/** The pooled aggregate (only cells enough phones made). */
export function fetchPooled(client: PooledClient): Promise<Result<PooledAggregate>> {
  return call(client, 'pooled_priors', undefined, (data) => readAggregate(data) ?? undefined);
}
