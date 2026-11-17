import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { type AppStatus, cameBack } from '@/lib/foreground';

/**
 * Calls `fn` when the app really returns from the background (lib/foreground `cameBack`), never when
 * a system sheet, alert or the notification shade closes. The newest `fn` is called; it is not a
 * dependency, so passing a fresh function each render does not resubscribe.
 */
export function useCameBack(fn: () => void): void {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    let previous = AppState.currentState as AppStatus | null;
    const subscription = AppState.addEventListener('change', (next) => {
      const back = cameBack(previous, next as AppStatus);
      previous = next as AppStatus;
      if (back) latest.current();
    });
    return () => subscription.remove();
  }, []);
}
