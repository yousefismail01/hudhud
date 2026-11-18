import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { surahs } from '@/data/quran';
import { ASIDE_LENGTHS } from '@/lib/agenda';
import type { UpNextItem, UpNextWhy } from '@/lib/plan';
import { router } from '@/lib/router';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { feel, NavBar } from '@/ui/core';
import { Footnote, Row, RowList, Rule } from '@/ui/rows';
import { Choice, Sheet } from '@/ui/sheet';
import { color } from '@/ui/tokens';

/** A word for why a stretch is where it is: the row's grey value. */
const WHY: Record<UpNextWhy, string> = { goal: 'Goal', assigned: 'Class', pin: 'Next', begun: 'Begun', order: '', later: 'Later' };
const BREAK: Record<string, string> = { '7': '1 week', '14': '2 weeks', '30': '1 month', null: 'Until I bring it back' };

type Open = { kind: 'item'; item: UpNextItem } | { kind: 'break'; item: UpNextItem } | { kind: 'later'; surah: number } | null;

/**
 * Up next (Your plan → Up next): the next stretches new work will learn, in the
 * plan's own order (lib/plan `upNext`, read from `learningOrder`), each a sheet:
 * Memorize next, Later, Take a break, Already know it. Pins can be moved; what was
 * pushed later is listed under its own rule. Review is never in it.
 */
export default function UpNextScreen() {
  const { upNext, order, pinNext, pushLater, clearOrder, movePin, setAside, log, now } = useStore();
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recitedToday = log.some((r) => r.day === dayKey(now));
  const close = () => {
    if (busy) return;
    setOpen(null);
    setProblem(null);
  };
  const act = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      const done = await change();
      if (done === false) setProblem('Not saved. Try again.');
      else {
        feel.commit();
        setOpen(null);
      }
    } catch {
      feel.error();
      setProblem('Not saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const item = open && open.kind !== 'later' ? open.item : null;
  const pinAt = item ? order.next.indexOf(item.surah) : -1;
  const steerable = item ? item.why !== 'goal' && item.why !== 'assigned' : false;
  const when = recitedToday ? 'Applies from tomorrow.' : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Up next" onBack={() => router.back()} />
      <RowList>
        {upNext.relearning ? <Footnote>Relearning comes first.</Footnote> : null}
        {upNext.items.map((it, i) => (
          <Row key={`${it.surah}-${i}`} symbol={i === 0 ? 'play.circle' : 'circle'} label={it.title} value={WHY[it.why] || undefined} onPress={() => setOpen({ kind: 'item', item: it })} />
        ))}
        {!upNext.items.length ? <Row label="Nothing to learn" /> : null}
        {order.later.length ? (
          <>
            <Rule />
            {order.later.map((n) => (
              <Row key={n} symbol="clock" label={surahs[n - 1].en} value="Later" onPress={() => setOpen({ kind: 'later', surah: n })} />
            ))}
          </>
        ) : null}
      </RowList>

      <Sheet visible={open?.kind === 'item'} title={item?.title ?? ''} message={problem ?? when} onClose={close}>
        {item && steerable && pinAt < 0 ? <Choice label="Memorize next" disabled={busy} onPress={() => void act(() => pinNext(item.surah))} /> : null}
        {item && pinAt > 0 ? <Choice label="Move up" disabled={busy} onPress={() => void act(() => movePin(item.surah, -1))} /> : null}
        {item && pinAt >= 0 && pinAt < order.next.length - 1 ? <Choice label="Move down" disabled={busy} onPress={() => void act(() => movePin(item.surah, 1))} /> : null}
        {item && pinAt >= 0 ? <Choice label="Back in order" disabled={busy} onPress={() => void act(() => clearOrder(item.surah))} /> : null}
        {item && steerable ? <Choice label="Later" disabled={busy} onPress={() => void act(() => pushLater(item.surah))} /> : null}
        {item ? <Choice label="Take a break" disabled={busy} onPress={() => setOpen({ kind: 'break', item })} /> : null}
        {item ? (
          <Choice
            label="Already know it"
            disabled={busy}
            onPress={() => {
              setOpen(null);
              router.push({ pathname: '/memorized', params: { surah: String(item.surah) } });
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={open?.kind === 'break'} title={`Break from ${item ? surahs[item.surah - 1].en : ''}`} message={problem ?? 'Not memorized until then.'} onClose={close}>
        {ASIDE_LENGTHS.map((days) => (
          <Choice key={String(days)} label={BREAK[String(days)]} disabled={busy} onPress={() => item && void act(() => setAside({ unit: 'surah', n: item.surah }, 'memorize', days))} />
        ))}
      </Sheet>

      <Sheet visible={open?.kind === 'later'} title={open?.kind === 'later' ? surahs[open.surah - 1].en : ''} message={problem ?? when} onClose={close}>
        {open?.kind === 'later' ? <Choice label="Back in order" disabled={busy} onPress={() => void act(() => clearOrder(open.surah))} /> : null}
        {open?.kind === 'later' ? <Choice label="Memorize next" disabled={busy} onPress={() => void act(() => pinNext(open.surah))} /> : null}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
});
