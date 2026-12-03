import { useEffect, useRef } from 'react';

import { router } from '@/lib/router';

/**
 * What another screen hands Today as it goes back there: a task skipped from Recite (Today shows its Undo, Q-037)
 * or one of today's tasks to open in its sheet (Week ahead, Q-036). A module-level slot, taken once: Today is a
 * mounted tab, so it hears the hand-off at once; a hand-off made before it mounts waits in the slot.
 */
export type TodayHandoff = { skipped: string; extra: boolean } | { open: string };

let waiting: TodayHandoff | null = null;
const listeners = new Set<() => void>();

/** Hands Today the task and goes back to it. */
export function backToToday(handoff: TodayHandoff): void {
  waiting = handoff;
  for (const listener of listeners) listener();
  router.dismissTo('/');
}

/** Today's side: `take` is called once with each hand-off. */
export function useTodayHandoff(take: (handoff: TodayHandoff) => void): void {
  const latest = useRef(take);
  useEffect(() => {
    latest.current = take;
  });
  useEffect(() => {
    const listener = () => {
      const handoff = waiting;
      waiting = null;
      if (handoff) latest.current(handoff);
    };
    listener();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
}
