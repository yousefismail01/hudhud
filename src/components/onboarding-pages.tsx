import { useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PillRow } from '@/components/onboarding-parts';
import { type AyahRange, passageOfAyah, passageRange, quarterOfAyah } from '@/data/quran';
import { mushafOf } from '@/data/mushafs';
import { pageRefOf, quarterName, titleOf } from '@/lib/labels';
import { Button } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Surahs with more passages than this can be opened to pick passages within them. */
export const LONG_SURAH_SECTIONS = 1;

/** The passages (ruku') a stretch touches, first to last. */
export function passagesOf({ start, end }: AyahRange): number[] {
  const first = passageOfAyah(start);
  const last = passageOfAyah(end);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** The part of a passage that lies inside the stretch. */
function clipped(passage: number, within: AyahRange): AyahRange {
  const r = passageRange(passage);
  return { start: Math.max(r.start, within.start), end: Math.min(r.end, within.end) };
}

type Group = { quarter: number; passages: number[] };

/** Passages grouped under the hizb quarter each begins in (within the stretch). */
function group(within: AyahRange, passages: number[]): Group[] {
  const out: Group[] = [];
  for (const p of passages) {
    const quarter = quarterOfAyah(clipped(p, within).start);
    const current = out[out.length - 1];
    if (current && current.quarter === quarter) current.passages.push(p);
    else out.push({ quarter, passages: [p] });
  }
  return out;
}

type Props = {
  visible: boolean;
  title: string;
  /** The stretch being opened: a juz or a surah. */
  within: AyahRange;
  /** Its passages, in order. */
  passages: number[];
  selected: ReadonlySet<number>;
  onChange: (next: Set<number>) => void;
  onClose: () => void;
  /** The print page references come from; none shows no page numbers. */
  mushaf: string;
};

/**
 * A juz or a long surah opened into its sections: each hizb quarter as a
 * heading row that takes all its passages, and under it the passages as pill
 * rows named by surah and ayahs, a page reference small at the right.
 */
export function SectionPickerSheet({ visible, title, within, passages, selected, onChange, onClose, mushaf }: Props) {
  const { height } = useWindowDimensions();
  const groups = useMemo(() => group(within, passages), [within, passages]);
  const print = mushafOf(mushaf);
  const count = passages.filter((p) => selected.has(p)).length;
  const set = (list: number[], on: boolean) => {
    const next = new Set(selected);
    for (const p of list) {
      if (on) next.add(p);
      else next.delete(p);
    }
    onChange(next);
  };

  return (
    <Sheet visible={visible} title={title} message={`${count} of ${passages.length} sections`} onClose={onClose}>
      <View style={styles.shortcuts}>
        <View style={styles.grow}>
          <PillRow label="All" selected={count === passages.length} onPress={() => set(passages, true)} />
        </View>
        <View style={styles.grow}>
          <PillRow label="None" selected={count === 0} onPress={() => set(passages, false)} />
        </View>
      </View>
      <ScrollView style={{ maxHeight: height * 0.46 }} contentContainerStyle={styles.groups} showsVerticalScrollIndicator={false}>
        {groups.map((g) => {
          const all = g.passages.every((p) => selected.has(p));
          return (
            <View key={g.quarter} style={styles.group}>
              <View style={styles.groupHead}>
                <Txt variant="micro" accessibilityRole="header" style={styles.grow}>
                  {quarterName(g.quarter)}
                </Txt>
                <Button kind="text" small label={all ? 'Clear quarter' : 'Whole quarter'} onPress={() => set(g.passages, !all)} />
              </View>
              {g.passages.map((p) => {
                const range = clipped(p, within);
                return (
                  <PillRow
                    key={p}
                    role="checkbox"
                    label={titleOf(range)}
                    hint={pageRefOf([range], print) ?? undefined}
                    selected={selected.has(p)}
                    onPress={() => set([p], !selected.has(p))}
                  />
                );
              })}
            </View>
          );
        })}
      </ScrollView>
      <Button label="Done" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shortcuts: { flexDirection: 'row', gap: space.s },
  groups: { gap: space.l, paddingBottom: space.s },
  group: { gap: space.s },
  groupHead: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});
