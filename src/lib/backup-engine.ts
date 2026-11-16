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
 */
import {
  type Backup,
  bytesOf,
  decide,
  type Facts,
  hashOf,
  type Head,
  type Lineage,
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
  /** A question put off with "Not now": not raised again by itself for the same backup. */
  deferred: { user: string; rev: number; kind: Prompt['kind'] } | null;
};

export type Storage = { read: () => Kept; write: (kept: Kept) => void };

/** This phone's data as a backup, with the facts that describe it. Null while the app is not ready to be read. */
export type LocalRead = { backup: Backup; facts: Facts };

export type Prompt = {
  /** `restore`: nothing recited on this phone, offer the account's. `conflict`: both hold something. */
  kind: 'restore' | 'conflict';
  /** `asked`: the reciter opened it themselves (`restore()`). */
  why: 'different' | 'newer' | 'asked';
  local: Facts;
  remote: Facts;
  /** When the account's backup was saved (ms). */
  remoteAt: number;
  rev: number;
};

export type Status = 'idle' | 'saving' | 'saved' | 'waiting' | 'error';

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

export type Answer = 'phone' | 'account' | 'later';

export const BACKUP_MESSAGES = {
  offline: 'No connection. Will retry.',
  failed: 'Couldn’t back up.',
  tooBig: 'Too much to back up.',
  newer: 'Update Hudhud to restore this.',
  unreadable: 'This backup can’t be read.',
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
  let state: EngineState = {
    status: mine() ? 'saved' : 'idle',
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
    return { status: lineage ? 'saved' : 'idle', lastBackupAt: lineage?.at ?? null, error: null, prompt: null, open: false };
  };
  const follow = (head: Head) => {
    storage.write({ ...storage.read(), lineage: { user, rev: head.rev, hash: head.hash, at: deps.now() }, deferred: null });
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
  function ask(kind: Prompt['kind'], why: Prompt['why'], local: Facts, head: Head) {
    const deferred = storage.read().deferred;
    const putOff = !!deferred && deferred.user === user && deferred.rev === head.rev && deferred.kind === kind;
    const same = state.prompt && state.prompt.rev === head.rev && state.prompt.kind === kind;
    set({
      status: 'waiting',
      error: null,
      prompt: { kind, why, local, remote: head.facts, remoteAt: head.at, rev: head.rev },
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
      case 'restore': {
        // By itself: there is nothing on this phone to lose. A failure leaves the phone as it was and says so.
        set({ status: 'saving', error: null });
        const restored = await takeAccount();
        if (restored.ok) return 'done';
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

  async function takeAccount(): Promise<Result<true>> {
    const got = await getBackup(client);
    if (!got.ok) return fail(got.offline ? BACKUP_MESSAGES.offline : BACKUP_MESSAGES.restoreFailed);
    if (!got.value) return fail(BACKUP_MESSAGES.none);
    const read = readBackup(got.value.doc);
    if (!read.ok) return fail(read.reason === 'newer' ? BACKUP_MESSAGES.newer : BACKUP_MESSAGES.unreadable);
    if (!standingOf(read.backup).onboarded) return fail(BACKUP_MESSAGES.empty);
    try {
      await deps.restore(read.backup);
    } catch {
      return fail(BACKUP_MESSAGES.restoreFailed);
    }
    // This phone now descends from that backup. What it holds is hashed afresh on the next run.
    follow(got.value.head);
    set({ ...settled(), checked: true });
    return { ok: true, value: true };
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
        set({ busy: true });
        const result = answer === 'phone' ? await keepPhone(prompt) : await takeAccount();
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
    stop: () => {
      stopped = true;
      uploader.stop();
    },
    get state() {
      return state;
    },
  };
}
