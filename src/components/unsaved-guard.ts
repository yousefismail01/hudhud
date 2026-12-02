import { usePreventRemove } from 'expo-router';
import { useState } from 'react';

import { type Ask } from '@/lib/menu';
import { confirm } from '@/ui/confirm';

/**
 * Leaving a screen that holds unsaved choices asks first, however it is left: Close, the edge swipe, Android
 * back (beside `useTimerGuard`, which does the same for a running timer). `dirty` false leaves at once. The
 * returned `release` is for the screen's own exit after a save, so that one never asks.
 */
export function useUnsavedGuard(dirty: boolean, ask: Ask): () => void {
  const [released, setReleased] = useState(false);
  const disable = usePreventRemove(dirty && !released, ({ repeat }) => {
    void confirm(ask).then((yes) => {
      if (!yes) return;
      setReleased(true);
      repeat();
    });
  });
  return () => {
    setReleased(true);
    disable();
  };
}
