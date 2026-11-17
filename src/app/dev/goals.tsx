import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DEFAULT_SETTINGS } from '@/lib/plan';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Development only: a reciter with dated goals to look at, `/dev/goals`. "Set up" finishes
 * onboarding with Juz 30 known (when not yet set up) and adds three goals: one near its day,
 * one that cannot be met, and an amount. `?dark=1` is only a reminder to switch the appearance.
 */
export default function GoalsBench() {
  const router = useRouter();
  const { go, auto, many } = useLocalSearchParams<{ go?: string; auto?: string; many?: string }>();
  const { onboarded, finishOnboarding, addGoal, goals, now } = useStore();
  const [busy, setBusy] = useState(false);
  const today = dayKey(now);
  const setUp = async () => {
    setBusy(true);
    try {
      if (!onboarded) await finishOnboarding({ ...DEFAULT_SETTINGS, minutes: 30 }, [{ juz: [30], confidence: 'solid', reviewedAt: now - 2 * 86400000 }]);
      await addGoal({ unit: 'surah', n: 67 }, shiftDay(today, 5));
      await addGoal({ unit: 'surah', n: 18 }, shiftDay(today, 21));
      await addGoal({ unit: 'amount', of: 'juz', count: 2 }, shiftDay(today, 365));
      // `?many=1`: up to the cap, to see the list at ten.
      if (many) for (const [i, n] of [36, 55, 56, 78, 2, 29, 28].entries()) await addGoal(n < 31 && i > 4 ? { unit: 'juz', n } : { unit: 'surah', n }, shiftDay(today, 30 + i * 20));
    } finally {
      setBusy(false);
    }
    router.replace(go === 'today' ? '/' : go === 'plan' ? '/plan' : '/goals');
  };
  // `?auto=1` sets up at once (for a look without tapping).
  const ran = useRef(false);
  useEffect(() => {
    if (!__DEV__ || !auto || ran.current) return;
    ran.current = true;
    void setUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>
        <Txt variant="title">Goals bench</Txt>
        <Txt variant="body" tone="muted">
          {onboarded ? `Set up. ${goals.length} goals.` : 'Not set up yet.'}
        </Txt>
        <Button label="Set up" busy={busy} onPress={() => void setUp()} />
        <Button kind="outline" label="Goals" onPress={() => router.push('/goals')} />
        <Button kind="outline" label="Your plan" onPress={() => router.push('/plan')} />
        <Button kind="outline" label="Today" onPress={() => router.replace('/')} />
        <Button kind="outline" label="The met moment" onPress={() => router.push({ pathname: '/dev/moments', params: { show: 'goal' } })} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flex: 1, justifyContent: 'center', gap: space.m, paddingHorizontal: margin.screen },
});
