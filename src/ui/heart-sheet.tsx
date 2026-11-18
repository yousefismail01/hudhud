import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native';

import { PillRow } from '@/components/onboarding-parts';
import { passageOfAyah, surahRange, surahs } from '@/data/quran';
import { heartNudge } from '@/lib/asks';
import { heartKnownBefore, heartPassages, HEART_PRESELECT, inHeartOrder } from '@/lib/heart';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/tokens';

/**
 * The short surahs this reciter knew before the app (marked in setup, wholly
 * memorized, not by heart yet), and whether Today should offer it: once, quietly, in the first
 * week after setup (lib/asks `heartNudge`). Setup no longer asks.
 */
export function useHeartOffer(): { choices: number[]; nudge: boolean } {
  const { snapshot, agenda, asks, now, settings } = useStore();
  const choices = useMemo(() => {
    const held = heartPassages(agenda.byHeart);
    // A short surah is one passage.
    // Listed Al-Fatiha first, then from An-Naas backwards (`heartRank`).
    return inHeartOrder(heartKnownBefore(snapshot).filter((n) => !held.has(passageOfAyah(surahRange(n).start))));
  }, [snapshot, agenda.byHeart]);
  return { choices, nudge: settings.hifz !== false && heartNudge(asks, dayKey(now), choices.length) };
}

/**
 * "Recite any of these by heart?": the short surahs they know, Al-Fatiha and
 * the last three (recited in every prayer) chosen to begin with. Marking puts
 * them out of review, with one check a year (lib/heart), and puts the offer away.
 */
export function HeartSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const { markByHeart, markAsked } = useStore();
  const { choices } = useHeartOffer();
  const [picked, setPicked] = useState<ReadonlySet<number> | null>(null);
  const [busy, setBusy] = useState(false);
  const on = useMemo(() => new Set([...(picked ?? HEART_PRESELECT)].filter((n) => choices.includes(n))), [picked, choices]);
  const all = choices.length > 0 && on.size === choices.length;
  const toggle = (n: number) => {
    const next = new Set(on);
    if (!next.delete(n)) next.add(n);
    setPicked(next);
  };
  const mark = async () => {
    setBusy(true);
    try {
      for (const n of on) await markByHeart({ unit: 'surah', n });
      await markAsked('heart');
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} title="Recite these by heart?" message="No review needed. One check a year." onClose={onClose}>
      <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.rows} showsVerticalScrollIndicator={false}>
        {choices.length > 1 ? <PillRow role="checkbox" label="Select all" selected={all} onPress={() => setPicked(all ? new Set() : new Set(choices))} /> : null}
        {choices.map((n) => (
          <PillRow key={n} role="checkbox" label={surahs[n - 1].en} selected={on.has(n)} onPress={() => toggle(n)} />
        ))}
      </ScrollView>
      <Button label="Mark by heart" kind="go" tone="gold" disabled={on.size === 0} busy={busy} onPress={mark} />
    </Sheet>
  );
}

const styles = StyleSheet.create({ rows: { gap: space.s, paddingBottom: space.s } });
