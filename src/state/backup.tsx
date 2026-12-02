/**
 * Backup for the screens: `BackupProvider` / `useBackup()`. Inside both
 * `StoreProvider` and `AccountProvider`.
 *
 * While someone is signed in, everything saved on this phone is backed up to
 * their own account, private to them: a few seconds after anything changes
 * (so after each recitation), on return to the foreground, one upload at a
 * time, retried when offline, and only when the content changed. Signed out,
 * nothing leaves the phone and the app is exactly as it was.
 *
 * The rules are lib/backup's `decide`, run by lib/backup-engine; this only
 * gives the engine the store to read, the store's `restoreFrom` to write
 * through, and a place on the phone for what it remembers. The store stays the
 * only writer of local data. The question a reciter may be asked (restore, or
 * which side to keep) is `prompt`; `BackupPrompts` (components/backup-sheets)
 * shows it over whatever screen is up.
 */
import 'expo-sqlite/localStorage/install';
import * as Crypto from 'expo-crypto';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCameBack } from '@/components/came-back';

import { snapshotOf } from '@/lib/backup';
import type { BackupClient } from '@/lib/backup-api';
import { type Answer, BACKUP_MESSAGES, createEngine, type Engine, type EngineState, type Kept, type Prompt, type Status } from '@/lib/backup-engine';
import { overview } from '@/lib/overview';
import { parseJson } from '@/lib/json';
import type { Result } from '@/lib/social/api';
import { supabase } from '@/lib/supabase';
import { useAccount } from '@/state/account';
import { useProgress, useStoreActions } from '@/state/store';

export type BackupStatus = 'off' | Status;

export type BackupValue = {
  /**
   * off: signed out (or accounts not set up). idle: signed in, nothing to back up yet.
   * saving, saved (see `lastBackupAt`), error (see `error`; it retries by itself, `backUpNow` retries now).
   * waiting: a question is open (`prompt`) and nothing is uploaded until it is answered.
   * held: this phone holds part of the account's damaged backup; nothing goes up until `replace`.
   */
  status: BackupStatus;
  /** When this phone and the account last held the same backup (ms), or null. */
  lastBackupAt: number | null;
  error: string | null;
  /** The question for the reciter, or null. */
  prompt: Prompt | null;
  /** The prompt should be on screen now (false once put off with "Not now"). */
  open: boolean;
  /** An answer is being carried out. */
  busy: boolean;
  /** Signed in, and the account has been looked at once (true when signed out: nothing to wait for). */
  checked: boolean;
  /** Looks at the account and backs up now. */
  backUpNow: () => void;
  /** Asks to restore from the account: raises the prompt when the account holds something else. */
  restore: () => Promise<Result<'asked' | 'none' | 'same'>>;
  /** Answers the prompt: keep this phone's, use the account's, or not now. */
  answer: (answer: Answer) => Promise<Result<true>>;
  /** Shows a prompt that was put off. */
  review: () => void;
  /** Replaces the account's damaged backup with this phone's (only ever on the reciter's word). */
  replace: () => Promise<Result<true>>;
  /** A screen is showing the prompt itself (onboarding's sign-in): `BackupPrompts` stays down while held. */
  held: boolean;
  hold: (on: boolean) => void;
};

const signedOut = async () => ({ ok: false, offline: false, message: BACKUP_MESSAGES.failed }) as const;

const OFF: BackupValue = {
  status: 'off',
  lastBackupAt: null,
  error: null,
  prompt: null,
  open: false,
  busy: false,
  checked: true,
  backUpNow: () => {},
  restore: signedOut,
  answer: signedOut,
  review: () => {},
  replace: signedOut,
  held: false,
  hold: () => {},
};

const BackupContext = createContext<BackupValue>(OFF);

export function useBackup(): BackupValue {
  return use(BackupContext);
}

/** Where the install's id and its lineage live: the key-value store beside the progress database, which a start over or a restore never touches. */
const KEPT_KEY = 'hudhud.backup';

function newDevice(): string {
  return Array.from(Crypto.getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** What the phone remembers, read tolerantly: anything unreadable is a phone that has never backed up. */
function readKept(): Kept {
  let text: string | null = null;
  try {
    text = globalThis.localStorage?.getItem(KEPT_KEY) ?? null;
  } catch {
    // Unreadable storage: as a first run.
  }
  const v = parseJson<Partial<Kept> | null>(text, null);
  const device = v && typeof v.device === 'string' && /^[0-9a-f]{32}$/.test(v.device) ? v.device : null;
  const l = v?.lineage;
  // `partial` read as it was written (true) or not at all: a damaged mark errs on holding, never on uploading.
  const lineage =
    l && typeof l.user === 'string' && Number.isInteger(l.rev) && typeof l.hash === 'string' && typeof l.at === 'number'
      ? { user: l.user, rev: l.rev, hash: l.hash, at: l.at, ...(l.partial !== undefined ? { partial: true as const } : {}) }
      : null;
  const d = v?.deferred;
  const deferred =
    d && typeof d.user === 'string' && Number.isInteger(d.rev) && (d.kind === 'restore' || d.kind === 'conflict' || d.kind === 'partial') ? { user: d.user, rev: d.rev, kind: d.kind } : null;
  if (device) return { device, lineage, deferred };
  const made: Kept = { device: newDevice(), lineage: null, deferred: null };
  writeKept(made);
  return made;
}

function writeKept(kept: Kept) {
  try {
    globalThis.localStorage?.setItem(KEPT_KEY, JSON.stringify(kept));
  } catch {
    // Not remembered: the next launch asks rather than assumes, which is the safe side.
  }
}

export function BackupProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  const userId = account.user?.id ?? null;
  // The children keep their place in the tree whoever is signed in: the signed-in half is a sibling that publishes
  // its value up. (It used to wrap them, so signing in or out remounted every screen: a recitation reopened, a
  // sheet closed, and the app looked as if it had restarted.)
  const [published, setPublished] = useState<{ userId: string; value: BackupValue } | null>(null);
  const on = !!supabase && !!userId;
  const value = on && published && published.userId === userId ? published.value : OFF;
  return (
    <BackupContext value={value}>
      {on ? <SignedIn key={userId} userId={userId} publish={setPublished} /> : null}
      {children}
    </BackupContext>
  );
}

function SignedIn({ userId, publish }: { userId: string; publish: (v: { userId: string; value: BackupValue }) => void }) {
  const client = supabase as unknown as BackupClient;
  const [state, setState] = useState<EngineState | null>(null);
  const [held, setHeld] = useState(false);
  const engine = useRef<Engine | null>(null);

  // What a backup is read from, as it stands when an upload runs (not on every render).
  const { exportData, restoreFrom } = useStoreActions();
  const { ready, snapshot, now, streak, log, saved } = useProgress();
  const input = useRef({ ready, exportData, restoreFrom, snapshot, now, streak, log });
  useEffect(() => {
    input.current = { ready, exportData, restoreFrom, snapshot, now, streak, log };
  }, [ready, exportData, restoreFrom, snapshot, now, streak, log]);

  // Made once per sign-in, in an effect, so nothing reads the refs while rendering.
  useEffect(() => {
    // One copy in memory, written through: the engine reads it often.
    let kept = readKept();
    const made = createEngine({
      user: userId,
      client,
      storage: {
        read: () => kept,
        write: (next) => {
          kept = next;
          writeKept(next);
        },
      },
      local: async () => {
        if (!input.current.ready) return null;
        const dump = await input.current.exportData();
        const s = input.current;
        let lastDay: string | null = null;
        for (const row of s.log) if (!lastDay || row.day > lastDay) lastDay = row.day;
        return {
          backup: snapshotOf(dump, { at: Date.now(), device: kept.device }),
          facts: { sections: overview(s.snapshot, s.now).sections, streak: s.streak, lastDay },
        };
      },
      restore: (backup) => input.current.restoreFrom(backup),
      now: () => Date.now(),
      onState: setState,
    });
    engine.current = made;
    setState(made.state);
    return () => {
      made.stop();
      engine.current = null;
    };
  }, [client, userId]);

  // The store is ready: look at the account now. After that, anything saved that changes is backed up a little later.
  const looked = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (!looked.current) {
      looked.current = true;
      engine.current?.flush();
    } else engine.current?.poke();
  }, [ready, saved]);

  // Back in front from the background: another phone may have written meanwhile.
  useCameBack(() => engine.current?.flush());

  const backUpNow = useCallback(() => engine.current?.flush(), []);
  const restore = useCallback(() => engine.current?.restore() ?? signedOut(), []);
  const answer = useCallback((given: Answer) => engine.current?.answer(given) ?? signedOut(), []);
  const review = useCallback(() => engine.current?.review(), []);
  const replace = useCallback(() => engine.current?.replace() ?? signedOut(), []);

  const value = useMemo<BackupValue>(
    () => ({
      status: state?.status ?? 'idle',
      lastBackupAt: state?.lastBackupAt ?? null,
      error: state?.error ?? null,
      prompt: state?.prompt ?? null,
      open: state?.open ?? false,
      busy: state?.busy ?? false,
      checked: state?.checked ?? false,
      backUpNow,
      restore,
      answer,
      review,
      replace,
      held,
      hold: setHeld,
    }),
    [state, backUpNow, restore, answer, review, replace, held],
  );
  useEffect(() => {
    publish({ userId, value });
  }, [publish, userId, value]);
  return null;
}
