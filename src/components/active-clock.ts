import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { activeMs, type Clock, clockState, IDLE_CLOCK, pauseClock, startClock } from '@/lib/clock';

/**
 * A recitation timer in a screen's state (see lib/clock): active time only.
 * It pauses itself when the app leaves the foreground, so time away never
 * counts; the reciter resumes it on return. Re-renders twice a second while
 * running so the clock can be shown.
 */
export function useActiveClock(initial: Clock = IDLE_CLOCK) {
  const [clock, setClock] = useState<Clock>(initial);
  const [now, setNow] = useState(() => Date.now());
  const state = clockState(clock);

  useEffect(() => {
    if (state !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [state]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active') setClock((c) => pauseClock(c, Date.now()));
    });
    return () => subscription.remove();
  }, []);

  const start = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setClock((c) => startClock(c, t));
  }, []);
  const pause = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setClock((c) => pauseClock(c, t));
  }, []);
  /** Active milliseconds right now, read at the moment it is asked (not as of the last render). */
  const read = useCallback(() => activeMs(clock, Date.now()), [clock]);

  return { clock, state, elapsed: activeMs(clock, Math.max(now, clock.runFrom ?? 0)), start, pause, read };
}
