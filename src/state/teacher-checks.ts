/**
 * Teacher checks for the social layer (lib/checks): reads the student's checks from the server,
 * says which to ask about, applies them through the store (the only writer of progress) when the
 * student says so or has turned on "Apply teacher checks automatically", and only then tells the
 * server (`mark_check_applied`). A failed mark is sent again on the next read. Used by
 * `SignedIn` in state/social.tsx; signed out there is nothing to ask.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useCameBack } from '@/components/came-back';
import { checksToAsk, checksToMark } from '@/lib/checks';
import * as api from '@/lib/social/api';
import { type Check, checkAsRecitation } from '@/lib/social/assignments';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';

export type TeacherChecksValue = {
  /** New checks to ask about, oldest first: empty unless a student of a class, doing hifz. */
  newChecks: Check[];
  /** Apply a check to the plan (true) or "Not now" (false). Resolves false when the store refused or failed. */
  answerCheck: (check: Check, apply: boolean) => Promise<boolean>;
};

export function useTeacherChecks(client: api.SocialClient, userId: string, classIds: readonly string[], groupsKnown: boolean): TeacherChecksValue {
  const store = useStore();
  const { ready, onboarded, teacherChecks, applyCheck, declineCheck } = store;
  const hifz = store.settings.hifz !== false;
  const [checks, setChecks] = useState<Check[]>([]);
  const classKey = classIds.join('|');
  const classes = useMemo(() => new Set(classKey ? classKey.split('|') : []), [classKey]);
  const running = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(() => {
    running.current = running.current
      .then(async () => {
        if (!ready || !onboarded || !groupsKnown) return;
        if (!classes.size) {
          setChecks([]);
          return;
        }
        const result = await api.checks(client);
        if (result.ok) setChecks(result.value.filter((c) => c.studentId === userId && classes.has(c.classId)));
      })
      .catch(() => {});
    return running.current;
  }, [client, userId, classes, ready, onboarded, groupsKnown]);
  useEffect(() => {
    void load();
  }, [load]);
  useCameBack(() => void load());

  const markedLocally = useCallback((id: string) => {
    const today = dayKey(Date.now());
    setChecks((list) => list.map((c) => (c.id === id ? { ...c, appliedOn: today } : c)));
  }, []);

  const answerCheck = useCallback(
    async (check: Check, apply: boolean): Promise<boolean> => {
      try {
        if (!apply) {
          await declineCheck(check.id);
          return true;
        }
        await applyCheck({ id: check.id, ...checkAsRecitation(check) });
        // Only after the commit: the server hears it was applied. A failure is sent again on the next read.
        const told = await api.markCheckApplied(client, check.id);
        if (told.ok) markedLocally(check.id);
        return true;
      } catch {
        return false;
      }
    },
    [client, applyCheck, declineCheck, markedLocally],
  );

  // What the server has not heard yet, told again.
  useEffect(() => {
    for (const c of checksToMark(checks, userId, teacherChecks)) {
      void api.markCheckApplied(client, c.id).then((r) => r.ok && markedLocally(c.id));
    }
  }, [checks, userId, teacherChecks, client, markedLocally]);

  const asked = useMemo(() => (hifz ? checksToAsk(checks, userId, classes, teacherChecks) : []), [hifz, checks, userId, classes, teacherChecks]);

  // "Apply teacher checks automatically": each new one is applied as it arrives, one at a time.
  const auto = teacherChecks.auto && hifz;
  const applying = useRef(new Set<string>());
  useEffect(() => {
    if (!auto) return;
    for (const c of asked) {
      if (applying.current.has(c.id)) continue;
      applying.current.add(c.id);
      void answerCheck(c, true).finally(() => applying.current.delete(c.id));
    }
  }, [auto, asked, answerCheck]);

  // One empty list for good: a new `[]` each render would make the social value new each render, and its publish
  // effect would re-render the provider forever.
  return { newChecks: auto ? NONE : asked, answerCheck };
}

const NONE: Check[] = [];
