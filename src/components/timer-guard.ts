import { usePreventRemove } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { activeMs, type Clock, holdsTime, leaveTimerWords } from '@/lib/clock';

/**
 * Leaving a timed recitation or reading asks first, as Lock in does (UX_JOURNEY_AUDIT recommendation 2):
 * Close, Android back or any other exit while the timer holds time asks once ("Stop and lose 3 min?" /
 * Keep going). A timer never started, or started a moment ago with nothing on it, leaves without asking.
 * `armed` is false once the work is saved, so the screen's own exits after it never ask. The returned
 * `release` is for a deliberate exit already confirmed elsewhere (Not today).
 */
export function useTimerGuard(clock: Clock, armed: boolean, message: string): () => void {
  const [released, setReleased] = useState(false);
  const disable = usePreventRemove(armed && !released && clock.started > 0, ({ repeat }) => {
    const leave = () => {
      setReleased(true);
      repeat();
    };
    const now = Date.now();
    if (!holdsTime(clock, now)) return leave();
    const words = leaveTimerWords(activeMs(clock, now));
    Alert.alert(words.title, message, [
      { text: words.keep, style: 'cancel' },
      { text: words.leave, style: 'destructive', onPress: leave },
    ]);
  });
  return () => {
    setReleased(true);
    disable();
  };
}
