import { useCallback, useRef } from 'react';

import { pressGoes } from '@/lib/press-gap';

/**
 * `onPress` that runs at most once per tap (lib/press-gap): a second press of the same control within
 * PRESS_GAP_MS is dropped. With `repeat` (steppers) every press goes. Undefined stays undefined.
 */
export function useGuardedPress<A extends unknown[]>(onPress: ((...args: A) => void) | undefined | null, repeat = false): ((...args: A) => void) | undefined {
  const last = useRef(0);
  const guarded = useCallback(
    (...args: A) => {
      if (!onPress) return;
      if (!repeat) {
        const now = Date.now();
        if (!pressGoes(last.current, now)) return;
        last.current = now;
      }
      onPress(...args);
    },
    [onPress, repeat],
  );
  return onPress ? guarded : undefined;
}
