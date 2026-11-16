import { useEffect, useLayoutEffect, useRef } from 'react';

import type { BirdEvent } from '@/lib/bird-director';
import { useBird } from '@/ui/bird';

/**
 * Plays a director event once each time `event` becomes a new value (null plays
 * nothing). The stage's handle changes whenever he reacts, so it is read
 * through a ref: depending on it would replay the event in a loop.
 */
export function useBirdEvent(event: BirdEvent | null) {
  const bird = useBird();
  const latest = useRef(bird);
  useLayoutEffect(() => {
    latest.current = bird;
  });
  useEffect(() => {
    if (event) latest.current.react(event);
  }, [event]);
}

/** Keeps him still while `on` (a recitation in progress); reactions sent meanwhile wait. */
export function useBirdQuiet(on: boolean) {
  const bird = useBird();
  const latest = useRef(bird);
  useLayoutEffect(() => {
    latest.current = bird;
  });
  useEffect(() => {
    latest.current.setQuiet(on);
  }, [on]);
}
