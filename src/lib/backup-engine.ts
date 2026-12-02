/**
 * When a backup goes up, and what happens when the account's backup is not
 * this phone's: one engine per sign-in, with no React and no device code, so
 * the whole of it (two phones, an offline spell, a stale write, a refusal) is
 * tested against a fake server.
 *
 * It decides nothing itself: `decide` (lib/backup) is the rule. This runs it
 * at the right times (a little after a change, at once on return to the
 * foreground, one at a time, retried when offline), holds the question for the
 * reciter when there is one (`prompt`), and carries out the answer. Until a
 * question is answered nothing is uploaded.
 *
 * A damaged backup (lib/backup `readBackup`, `damaged`) is never restored in
 * part by itself, even on a phone with nothing to lose: the reciter is told
 * what cannot be read (`Prompt.losses`) and restores the rest only by saying
 * so (`answer('partial')`), for that very revision. The phone then holds part
 * of the account's backup (`Lineage.partial`), and `decide` holds every upload
 * (`status: 'held'`) so the damaged original stays on the account until the
 * reciter chooses to replace it (`replace`). Restoring is the store's one
 * transaction: nothing on the phone changes unless all of it is written.
 */
import {
  type Backup,
  bytesOf,
  decide,
  type Facts,
  hashOf,
  type Head,
  type Lineage,
  type Losses,
  MAX_BACKUP_BYTES,
  readBackup,
  standingOf,
  type Standing,
} from '@/lib/backup';
import { type BackupClient, getBackup, getHead, putBackup } from '@/lib/backup-api';
import { serialQueue } from '@/lib/queue';
import type { Failure, Result } from '@/lib/social/api';
import { createUploader, type Outcome, type Timers } from '@/lib/social/uploader';

/** What this install remembers between launches. Kept on the phone, never in a backup. */
export type Kept = {
  /** A random id for this install. */
  device: string;
  /** The backup this phone last wrote, took or matched, and for whom. */
  lineage: Lineage | null;
  /**
   * A question put off with "Not now": not raised again by itself for the same backup. A partial restore put off
   * puts off every question about that revision (each would lead back to it).
   */
  deferred: { user: string; rev: number; kind: Prompt['kind'] } | null;
};

export type Storage = { read: () => Kept; write: (kept: Kept) => void };

/** This phone's data as a backup, with the facts that describe it. Null while the app is not ready to be read. */
export type LocalRead = { backup: Backup; facts: Facts };

export type Prompt = {
  /**
   * `restore`: nothing recited on this phone, offer the account's. `conflict`: both hold something. `partial`: the
   * account's backup is damaged; restore what can be read, leaving out `losses`?
   */
  kind: 'restore' | 'conflict' | 'partial';
  /** `asked`: the reciter opened it themselves (`restore()`). */
  why: 'different' | 'newer' | 'asked';
  local: Facts;
  remote: Facts;
  /** When the account's backup was saved (ms). */
  remoteAt: number;
  rev: number;
  /** What a partial restore leaves out (`partial` only). */
  losses?: Losses;
};

/** `held`: this phone holds part of the account's damaged backup; nothing goes up until the reciter replaces it. */
export type Status = 'idle' | 'saving' | 'saved' | 'waiting' | 'held' | 'error';

export type EngineState = {
  /** `waiting`: a question is open and nothing is uploaded until it is answered. */
  status: Status;
  /** When this phone and the account last held the same backup (ms), or null. */
  lastBackupAt: number | null;
  error: string | null;
  prompt: Prompt | null;
  /** The prompt should be on screen now (false once put off with "Not now"). */
  open: boolean;
  /** An answer is being carried out. */
  busy: boolean;
  /** The account has been looked at once since signing in. */
  checked: boolean;
};

/** `partial`: restore what a damaged backup can give (a `partial` prompt only). */
export type Answer = 'phone' | 'account' | 'partial' | 'later';

export const BACKUP_MESSAGES = {
  offline: 'No connection. Will retry.',
  failed: 'Couldn’t back up.',
  tooBig: 'Too much to back up.',
  newer: 'Update Hudhud to restore this.',
  unreadable: 'This backup can’t be read.',
  damaged: 'This backup is damaged and can’t be restored. Nothing changed.',
  partial: 'Part of this backup is damaged.',
  empty: 'Nothing to restore.',
  restoreFailed: 'Couldn’t restore. Nothing changed.',
  none: 'No backup yet.',
  same: 'Already up to date.',
  changed: 'The backup changed. Choose again.',
} as const;

export type Engine = {
  /** Something saved changed: back up a little later. */
  poke: () => void;
  /** Look at the account and back up now (the app came to the front, or "Back up now"). */
  flush: () => void;
  /** Carries out the answer to the open prompt. */
  answer: (answer: Answer) => Promise<Result<true>>;
  /** The reciter asks to restore from the account: raises the prompt if the account holds something else. */
  restore: () => Promise<Result<'asked' | 'none' | 'same'>>;
  /** Shows a prompt that was put off. */
  review: () => void;
  /** The reciter chooses to replace the account's damaged backup with this phone's (after a partial restore). */
  replace: () => Promise<Result<true>>;
  stop: () => void;
  readonly state: EngineState;
};

const fail = (message: string): Failure => ({ ok: false, offline: false, message });

export function createEngine(deps: {
  user: string;
  client: BackupClient;
  storage: Storage;
  local: () => Promise<LocalRead | null>;
  /** Replaces this phone's data (the store's `restoreFrom`). Rejects with nothing changed. */
  restore: (backup: Backup) => Promise<void>;
  now: () => number;
  onState: (state: EngineState) => void;
  timers?: Timers;
  delayMs?: number;
  retryMs?: readonly number[];
}): Engine {
  const { user, client, storage } = deps;
  const queue = serialQueue();
  const mine = (): Lineage | null => {
    const lineage = storage.read().lineage;
    return lineage && lineage.user === user ? lineage : null;
  };
  const settledStatus = (lineage: Lineage | null): Status => (lineage ? (lineage.partial ? 'held' : 'saved') : 'idle');
  let state: EngineState = {
    status: settledStatus(mine()),
    lastBackupAt: mine()?.at ?? null,
    error: null,
    prompt: null,
    open: false,
    busy: false,
    checked: false,
  };
  let stopped = false;
  // The next run looks at the account even if nothing changed here.
  let look = true;

  const set = (patch: Partial<EngineState>) => {
    if (stopped) return;
    state = { ...state, ...patch };
    deps.onState(state);
  };
  const settled = (): Partial<EngineState> => {
    const lineage = mine();
    return { status: settledStatus(lineage), lastBackupAt: lineage?.at ?? null, error: null, prompt: null, open: false };
  };
  const follow = (head: Head, partial = false) => {
    storage.write({ ...storage.read(), lineage: { user, rev: head.rev, hash: head.hash, at: deps.now(), ...(partial ? { partial: true as const } : {}) }, deferred: null });
  };
  const problem = (failure: Failure): Outcome => {
    set({ status: 'error', error: failure.offline ? BACKUP_MESSAGES.offline : BACKUP_MESSAGES.failed, checked: true });
    return failure.offline ? 'retry' : 'stop';
  };

  async function read(): Promise<(LocalRead & { standing: Standing }) | null> {
    const local = await deps.local();
    if (!local) return null;
    return { ...local, standing: { ...standingOf(local.backup), hash: hashOf(local.backup) } };
  }

  /** Raises the question, or leaves it down if this very one was put off. */
  function ask(kind: Prompt['kind'], why: Prompt['why'], local: Facts, head: Head, losses?: Losses) {
    const deferred = storage.read().deferred;
    const putOff = !!deferred && deferred.user === user && deferred.rev === head.rev && (deferred.kind === kind || deferred.kind === 'partial');
    const same = state.prompt && state.prompt.rev === head.rev && state.prompt.kind === kind;
    set({
      status: 'waiting',
      error: null,
      prompt: { kind, why, local, remote: head.facts, remoteAt: head.at, rev: head.rev, ...(losses ? { losses } : {}) },
      open: same ? state.open : !putOff,
      checked: true,
    });
  }

  async function upload(local: LocalRead & { standing: Standing }, seen: number, tries: number): Promise<Outcome> {
    if (bytesOf(local.backup) > MAX_BACKUP_BYTES) {
      set({ status: 'error', error: BACKUP_MESSAGES.tooBig, checked: true });
      return 'stop';
    }
    set({ status: 'saving', error: null });
    const put = await putBackup(client, { backup: local.backup, hash: local.standing.hash, seen, facts: local.facts });
    if (!put.ok) return problem(put);
    if (put.value.status === 'ok') {
      follow(put.value.head);
      set({ ...settled(), checked: true });
      return 'done';
    }
    if (put.value.status === 'stale') {
      // Another phone wrote between the look and the write: decide again against what is there now.
      if (tries > 0) return act(local, put.value.head, tries - 1);
      look = true;
      set({ status: 'error', error: BACKUP_MESSAGES.failed, checked: true });
      return 'retry';
    }
    set({ status: 'error', error: put.value.status === 'too_big' ? BACKUP_MESSAGES.tooBig : BACKUP_MESSAGES.failed, checked: true });
    return 'stop';
  }

  async function act(local: LocalRead & { standing: Standing }, head: Head | null, tries: number): Promise<Outcome> {
    const verdict = decide({ user, device: storage.read().device, local: local.standing, head, lineage: storage.read().lineage });
    switch (verdict.do) {
      case 'nothing':
        set({ ...settled(), checked: true });
        return 'done';
      case 'adopt':
        follow(head!);
        set({ ...settled(), checked: true });
        return 'done';
      case 'hold':
        set({ ...settled(), checked: true });
        return 'done';
      case 'restore': {
        // The question about this damaged backup is already up (or put off): ask it again, without fetching it again.
        const held = state.prompt;
        if (held?.kind === 'partial' && held.rev === head!.rev) {
          ask('partial', held.why, local.facts, head!, held.losses);
          return 'done';
        }
        // By itself: there is nothing on this phone to lose. A failure leaves the phone as it was and says so.
        set({ status: 'saving', error: null });
        const restored = await takeAccount({ why: 'different', local: local.facts });
        if (restored.ok) return 'done';
        // Damaged: the question is up instead, and nothing was restored.
        if (state.prompt?.kind === 'partial') return 'done';
        look = true;
        set({ status: 'error', error: restored.message, checked: true });
        return restored.message === BACKUP_MESSAGES.offline ? 'retry' : 'stop';
      }
      case 'ask':
        ask('conflict', verdict.why, local.facts, head!);
        return 'done';
      case 'upload':
        return upload(local, verdict.seen, tries);
    }
  }

  async function run(): Promise<Outcome> {
    if (stopped) return 'stop';
    // The reciter is looking at a choice they asked for: leave everything as it is until they answer.
    if (state.prompt?.why === 'asked') return 'done';
    const local = await read();
    if (!local) return 'done';
    const lineage = mine();
    const looking = look;
    // Nothing changed here since this phone's last backup, and no reason to look at the account.
    if (!looking && !state.prompt && state.status !== 'error' && lineage && lineage.hash === local.standing.hash) return 'done';
    const head = await getHead(client);
    if (!head.ok) return problem(head);
    look = false;
    return act(local, head.value, 1);
  }

  const uploader = createUploader(() => queue(run), { timers: deps.timers, delayMs: deps.delayMs, retryMs: deps.retryMs });

  async function keepPhone(prompt: Prompt): Promise<Result<true>> {
    const local = await read();
    if (!local || !local.standing.onboarded) return fail(BACKUP_MESSAGES.failed);
    // "I have seen that backup": this phone's replaces it. If yet another write landed meanwhile, the question is asked again.
    set({ prompt: null, open: false });
    await upload(local, prompt.rev, 1);
    if (state.status === 'saved') return { ok: true, value: true };
    // The account's backup changed again while they were choosing: the new question is already up.
    if (state.prompt) return fail(BACKUP_MESSAGES.changed);
    const message = state.error ?? BACKUP_MESSAGES.failed;
    // Not sent: the question stands.
    set({ status: 'waiting', prompt, open: true });
    return fail(message);
  }

  /**
   * Takes the account's backup. Whole when it reads whole. Damaged with something left: only with `approved`, the
   * reciter's yes to restoring part of that very revision; otherwise the question is raised (with what is left out)
   * and nothing is restored.
   */
  async function takeAccount(ctx: { why: Prompt['why']; local: Facts; approved?: Prompt }): Promise<Result<true>> {
    const got = await getBackup(client);
    if (!got.ok) return fail(got.offline ? BACKUP_MESSAGES.offline : BACKUP_MESSAGES.restoreFailed);
    if (!got.value) return fail(BACKUP_MESSAGES.none);
    const head = got.value.head;
    if (ctx.approved && ctx.approved.rev !== head.rev) {
      // Another write landed while they were choosing: what they agreed to is not what is there now. Start again.
      set(settled());
      look = true;
      uploader.poke();
      return fail(BACKUP_MESSAGES.changed);
    }
    const read = readBackup(got.value.doc);
    let backup: Backup;
    let partial = false;
    if (read.ok) backup = read.backup;
    else if (read.reason === 'damaged' && read.partial) {
      if (!ctx.approved) {
        ask('partial', ctx.why, ctx.local, head, read.losses);
        return fail(BACKUP_MESSAGES.partial);
      }
      backup = read.partial;
      partial = true;
    } else return fail(read.reason === 'newer' ? BACKUP_MESSAGES.newer : read.reason === 'damaged' ? BACKUP_MESSAGES.damaged : BACKUP_MESSAGES.unreadable);
    if (!standingOf(backup).onboarded) return fail(BACKUP_MESSAGES.empty);
    try {
      await deps.restore(backup);
    } catch {
      return fail(BACKUP_MESSAGES.restoreFailed);
    }
    // This phone now descends from that backup (in part: then nothing goes up over it until the reciter says so).
    // What it holds is hashed afresh on the next run.
    follow(head, partial);
    set({ ...settled(), checked: true });
    return { ok: true, value: true };
  }

  /** Clears the partial mark (the reciter chose to replace the account's backup) and backs up now. */
  async function replaceAccount(): Promise<Result<true>> {
    const local = await read();
    if (!local || !local.standing.onboarded) return fail(BACKUP_MESSAGES.failed);
    // Chosen: the mark goes now, so a failure below is retried like any other backup.
    const lineage = mine();
    if (lineage?.partial) {
      const { partial: _partial, ...rest } = lineage;
      storage.write({ ...storage.read(), lineage: rest });
    }
    const head = await getHead(client);
    if (!head.ok) return problem(head) === 'retry' ? fail(BACKUP_MESSAGES.offline) : fail(BACKUP_MESSAGES.failed);
    look = false;
    const h = head.value;
    // What can be read of the damaged backup may be all this phone holds (the same fingerprint): replace it anyway, as asked.
    if (h && lineage && lineage.rev === h.rev && h.hash === local.standing.hash) await upload(local, h.rev, 1);
    else await act(local, h, 1);
    if (state.status === 'saved') return { ok: true, value: true };
    if (state.prompt) return fail(BACKUP_MESSAGES.changed);
    return fail(state.error ?? BACKUP_MESSAGES.failed);
  }

  return {
    poke: () => uploader.poke(),
    flush: () => {
      look = true;
      uploader.flush();
    },
    answer: (answer) =>
      queue(async (): Promise<Result<true>> => {
        const prompt = state.prompt;
        if (stopped || !prompt) return fail(BACKUP_MESSAGES.failed);
        if (answer === 'later') {
          // A partial restore put off is never raised again by itself for that backup, whichever way it came.
          if (prompt.kind === 'partial') storage.write({ ...storage.read(), deferred: { user, rev: prompt.rev, kind: 'partial' } });
          if (prompt.why === 'asked') {
            // They only looked: back to how things were.
            set(settled());
            look = true;
            uploader.poke();
          } else {
            storage.write({ ...storage.read(), deferred: { user, rev: prompt.rev, kind: prompt.kind } });
            set({ open: false });
          }
          return { ok: true, value: true };
        }
        // Only 'partial' restores part of a backup, and only from its own question.
        if ((answer === 'partial') !== (prompt.kind === 'partial')) return fail(BACKUP_MESSAGES.failed);
        set({ busy: true });
        const ctx = { why: prompt.why, local: prompt.local };
        const result =
          answer === 'phone' ? await keepPhone(prompt) : answer === 'partial' ? await takeAccount({ ...ctx, approved: prompt }) : await takeAccount(ctx);
        set({ busy: false });
        return result;
      }),
    restore: () =>
      queue(async (): Promise<Result<'asked' | 'none' | 'same'>> => {
        if (stopped) return fail(BACKUP_MESSAGES.failed);
        if (state.prompt) {
          set({ open: true });
          return { ok: true, value: 'asked' };
        }
        const head = await getHead(client);
        if (!head.ok) return fail(head.offline ? BACKUP_MESSAGES.offline : BACKUP_MESSAGES.failed);
        if (!head.value) return { ok: true, value: 'none' };
        const local = await read();
        if (!local) return fail(BACKUP_MESSAGES.failed);
        if (local.standing.onboarded && local.standing.hash === head.value.hash) return { ok: true, value: 'same' };
        const kind = local.standing.onboarded && local.standing.recited ? 'conflict' : 'restore';
        set({ status: 'waiting', error: null, prompt: { kind, why: 'asked', local: local.facts, remote: head.value.facts, remoteAt: head.value.at, rev: head.value.rev }, open: true });
        return { ok: true, value: 'asked' };
      }),
    review: () => {
      if (state.prompt) set({ open: true });
    },
    replace: () =>
      queue(async (): Promise<Result<true>> => {
        if (stopped) return fail(BACKUP_MESSAGES.failed);
        set({ busy: true });
        const result = await replaceAccount();
        set({ busy: false });
        return result;
      }),
    stop: () => {
      stopped = true;
      uploader.stop();
    },
    get state() {
      return state;
    },
  };
}
