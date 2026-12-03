import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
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
 * one that cannot be met, and an amount. "Clear" removes every goal (the empty state). The links
 * open each way in: the add flow, a juz prefilled, the You row, the Quran tab's mark, the juz path.
 * `?dark=1` is only a reminder to switch the appearance.
 *
 * Unlike the other benches this one writes the real store (Q-028): the screens it opens are the
 * real ones, outside any fixture. So it is confined: Set up and Clear run only when the bench was
 * opened on a phone not yet set up (a fresh simulator), or with `?real=1` said on purpose. On a
 * phone already set up they are off and say why, and `?auto=` does nothing.
 */
export default function GoalsBench() {
  const router = useRouter();
  const { go, auto, many, real } = useLocalSearchParams<{ go?: string; auto?: string; many?: string; real?: string }>();
  const { onboarded, finishOnboarding, addGoal, removeGoal, goals, now } = useStore();
  const [busy, setBusy] = useState(false);
  // Whether this bench may write: it found the phone not set up, or was told to with ?real=1.
  const [fresh] = useState(() => !onboarded);
  const writes = fresh || real === '1';
  const today = dayKey(now);
  const setUp = async () => {
    if (!writes) return;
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
  // No goals at all: the screen's empty state, and the You row's "Set one".
  const clear = async () => {
    if (!writes) return;
    setBusy(true);
    try {
      for (const g of goals) await removeGoal(g.goal.id);
    } finally {
      setBusy(false);
    }
  };
  // `?auto=1` sets up at once (for a look without tapping); `?auto=clear` clears instead.
  const ran = useRef(false);
  useEffect(() => {
    if (!__DEV__ || !auto || !writes || ran.current) return;
    ran.current = true;
    // `?auto=clear`: every goal removed, then the (empty) Goals screen.
    setTimeout(() => void (auto === 'clear' ? clear().then(() => router.replace('/goals')) : setUp()), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt variant="title">Goals bench</Txt>
        <Txt variant="body" tone="muted">
          {onboarded ? `Set up. ${goals.length} goals.` : 'Not set up yet.'}
        </Txt>
        {!writes ? (
          <Txt variant="body" tone="muted">
            Set up and Clear write this phone’s real data, so they run only on a phone not set up yet, or with ?real=1.
          </Txt>
        ) : null}
        <Button label="Set up" busy={busy} disabled={!writes} onPress={() => void setUp()} />
        <Button kind="outline" label="Clear goals" busy={busy} disabled={!writes} onPress={() => void clear()} />
        <Button kind="outline" label="Goals" onPress={() => router.push('/goals')} />
        <Button kind="outline" label="Add flow" onPress={() => router.push({ pathname: '/goals', params: { add: '1' } })} />
        <Button kind="outline" label="Juz 29 prefilled" onPress={() => router.push({ pathname: '/goals', params: { add: '1', unit: 'juz', n: '29' } })} />
        <Button kind="outline" label="Juz 30 path" onPress={() => router.push({ pathname: '/juz/[juz]', params: { juz: '30' } })} />
        <Button kind="outline" label="You" onPress={() => router.replace('/you')} />
        <Button kind="outline" label="Quran" onPress={() => router.replace('/journey')} />
        <Button kind="outline" label="Your plan" onPress={() => router.push('/plan')} />
        <Button kind="outline" label="Today" onPress={() => router.replace('/')} />
        <Button kind="outline" label="The met moment" onPress={() => router.push({ pathname: '/dev/moments', params: { show: 'goal' } })} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flexGrow: 1, justifyContent: 'center', gap: space.m, paddingHorizontal: margin.screen, paddingVertical: space.xl },
});
