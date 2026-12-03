import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { surahs } from '@/data/quran';
import { ASIDE_LENGTHS } from '@/lib/agenda';
import type { UpNextItem, UpNextWhy } from '@/lib/plan';
import { router } from '@/lib/router';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { actionMenu } from '@/ui/action-menu';
import { tell } from '@/ui/confirm';
import { Button, feel, NavBar } from '@/ui/core';
import { GroupedList, ListNote, ListRow, ListScroll } from '@/ui/list';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/tokens';

/** A word for why a stretch is where it is: the row's grey value. */
const WHY: Record<UpNextWhy, string> = { goal: 'Goal', assigned: 'Class', pin: 'Next', begun: 'Begun', order: '', later: 'Later' };
const BREAK: Record<string, string> = { '7': '1 week', '14': '2 weeks', '30': '1 month', null: 'Until I bring it back' };

/**
 * Learning order (Your plan → Learning order): the next stretches new work will learn, in the
 * plan's own order (lib/plan `upNext`, read from `learningOrder`), each with a
 * native menu: Memorize next, Later, Set aside (its lengths a second menu),
 * Already know it. Pins can be moved; what was pushed later is listed under its
 * own rule. Review is never in it.
 */
export default function UpNextScreen() {
  const { upNext, order, pinNext, pushLater, clearOrder, movePin, setAside, log, now } = useStore();
  const [busy, setBusy] = useState(false);
  const recitedToday = log.some((r) => r.day === dayKey(now));
  const when = recitedToday ? 'Applies from tomorrow.' : undefined;

  const act = async (change: () => Promise<unknown>) => {
    setBusy(true);
    try {
      const done = await change();
      if (done === false) {
        feel.error();
        void tell('Not saved', 'Try again.');
      } else feel.commit();
    } catch {
      feel.error();
      void tell('Not saved', 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const openItem = async (item: UpNextItem) => {
    if (busy) return;
    const pinAt = order.next.indexOf(item.surah);
    const steerable = item.why !== 'goal' && item.why !== 'assigned';
    const choice = await actionMenu(
      [
        steerable && pinAt < 0 && { key: 'pin' as const, label: 'Memorize next' },
        pinAt > 0 && { key: 'up' as const, label: 'Move up' },
        pinAt >= 0 && pinAt < order.next.length - 1 && { key: 'down' as const, label: 'Move down' },
        pinAt >= 0 && { key: 'order' as const, label: 'Back in order' },
        steerable && { key: 'later' as const, label: 'Later' },
        { key: 'break' as const, label: 'Set aside' },
        { key: 'know' as const, label: 'Already know it' },
      ],
      { title: item.title, message: when },
    );
    if (choice === 'pin') void act(() => pinNext(item.surah));
    else if (choice === 'up') void act(() => movePin(item.surah, -1));
    else if (choice === 'down') void act(() => movePin(item.surah, 1));
    else if (choice === 'order') void act(() => clearOrder(item.surah));
    else if (choice === 'later') void act(() => pushLater(item.surah));
    else if (choice === 'know') router.push({ pathname: '/memorized', params: { surah: String(item.surah) } });
    else if (choice === 'break') {
      // The lengths as a second native menu: a menu never opens a sheet.
      const length = await actionMenu(
        ASIDE_LENGTHS.map((days) => ({ key: String(days), label: BREAK[String(days)] })),
        { title: `Break from ${surahs[item.surah - 1].en}`, message: 'Not memorized until then.' },
      );
      const days = ASIDE_LENGTHS.find((d) => String(d) === length);
      if (length !== null && days !== undefined) void act(() => setAside({ unit: 'surah', n: item.surah }, 'memorize', days));
    }
  };

  const openLater = async (surah: number) => {
    if (busy) return;
    const choice = await actionMenu(
      [
        { key: 'order' as const, label: 'Back in order' },
        { key: 'pin' as const, label: 'Memorize next' },
      ],
      { title: surahs[surah - 1].en, message: when },
    );
    if (choice === 'order') void act(() => clearOrder(surah));
    else if (choice === 'pin') void act(() => pinNext(surah));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Learning order" onBack={() => router.back()} />
      <ListScroll>
        {upNext.relearning ? <ListNote>Relearning comes first.</ListNote> : null}
        {upNext.items.length ? (
          <GroupedList>
            {upNext.items.map((it, i) => (
              <ListRow key={`${it.surah}-${i}`} symbol={i === 0 ? 'play.circle' : 'circle'} title={it.title} detail={WHY[it.why] || undefined} onPress={() => void openItem(it)} />
            ))}
          </GroupedList>
        ) : (
          // A next step rather than a dead end (UI_AUDIT P3): what is counted as known is where to look.
          <EmptyState compact symbol="checkmark.circle" title="Nothing to learn" action={<Button kind="outline" symbol="checklist" label="What you’ve memorized" onPress={() => router.push('/memorized')} />} />
        )}
        {order.later.length ? (
          <GroupedList title="Later">
            {order.later.map((n) => (
              <ListRow key={n} symbol="clock" title={surahs[n - 1].en} detail="Later" onPress={() => void openLater(n)} />
            ))}
          </GroupedList>
        ) : null}
      </ListScroll>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
});
