import { useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { type AyahRange, pageOfAyah, pageRange, surahOfAyah, surahs } from '@/data/quran';
import { Button, feel } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { color, hue, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Surahs longer than this many pages can be opened to pick pages within them. */
export const LONG_SURAH_PAGES = 2;

/** The mushaf pages a stretch touches, first to last. A page shared with its neighbour counts for both. */
export function pagesOfRange({ start, end }: AyahRange): number[] {
  const first = pageOfAyah(start);
  const last = pageOfAyah(end);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

type Group = { surah: (typeof surahs)[number]; pages: { page: number; shared?: string }[] };

/** Pages grouped under the surah each begins in (within the stretch), noting those shared with the next. */
function group(within: AyahRange, pages: number[]): Group[] {
  const out: Group[] = [];
  for (const page of pages) {
    const { start, end } = pageRange(page);
    const lo = Math.max(start, within.start);
    const hi = Math.min(end, within.end);
    const first = surahOfAyah(lo);
    const last = surahOfAyah(hi);
    const shared = last.n !== first.n ? last.en : undefined;
    const current = out[out.length - 1];
    if (current && current.surah.n === first.n) current.pages.push({ page, shared });
    else out.push({ surah: first, pages: [{ page, shared }] });
  }
  return out;
}

type Props = {
  visible: boolean;
  title: string;
  /** The stretch of the mushaf being opened: a juz or a surah. */
  within: AyahRange;
  /** Its pages, in order. */
  pages: number[];
  selected: ReadonlySet<number>;
  onChange: (next: Set<number>) => void;
  onClose: () => void;
};

/** A juz or a long surah opened into page discs, grouped under surah names, with All and None. */
export function PagePickerSheet({ visible, title, within, pages, selected, onChange, onClose }: Props) {
  const { height, width } = useWindowDimensions();
  const groups = useMemo(() => group(within, pages), [within, pages]);
  const count = pages.filter((page) => selected.has(page)).length;
  const all = count === pages.length;
  const toggle = (page: number) => {
    const next = new Set(selected);
    if (!next.delete(page)) next.add(page);
    onChange(next);
  };
  const columns = width >= 400 ? 6 : 5;

  return (
    <Sheet visible={visible} title={title} message={`${count} of ${pages.length} pages`} onClose={onClose}>
      <View style={styles.shortcuts}>
        <Shortcut label="All" on={all} onPress={() => onChange(new Set(pages))} />
        <Shortcut label="None" on={count === 0} onPress={() => onChange(new Set())} />
      </View>
      <ScrollView style={{ maxHeight: height * 0.42 }} contentContainerStyle={styles.groups} showsVerticalScrollIndicator={false}>
        {groups.map((g) => (
          <View key={g.surah.n} style={styles.group}>
            <Txt variant="micro" accessibilityRole="header">
              {g.surah.n}. {g.surah.en}
            </Txt>
            <View style={styles.grid}>
              {g.pages.map(({ page, shared }) => {
                const on = selected.has(page);
                return (
                  <View key={page} style={{ width: `${100 / columns}%`, alignItems: 'center' }}>
                    <PressScale
                      accessibilityRole="checkbox"
                      accessibilityLabel={`Page ${page}, ${g.surah.en}${shared ? ` and ${shared}` : ''}`}
                      accessibilityState={{ checked: on }}
                      onPress={() => {
                        feel.select();
                        toggle(page);
                      }}
                      style={[styles.disc, on && { backgroundColor: hue.emerald.base, borderColor: hue.emerald.base }]}>
                      <Txt variant="label" style={[styles.page, on && { color: hue.emerald.ink }]}>
                        {page}
                      </Txt>
                    </PressScale>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
      <Button label="Done" onPress={onClose} />
    </Sheet>
  );
}

function Shortcut({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${label} pages`}
      accessibilityState={{ selected: on }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={[styles.shortcut, on && { backgroundColor: color.action, borderColor: color.action }]}>
      <Txt variant="label" tone={on ? 'onAction' : 'text'}>
        {label}
      </Txt>
    </PressScale>
  );
}

/** A circle filled from the bottom by the share picked, for a juz that is partly known. */
export function PartialFill({ share, size, tone }: { share: number; size: number; tone: keyof typeof hue }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, { borderRadius: size / 2 }]}>
      <View style={{ height: size * Math.min(1, Math.max(0.12, share)), backgroundColor: hue[tone].deep }} />
    </View>
  );
}

const styles = StyleSheet.create({
  shortcuts: { flexDirection: 'row', gap: space.s },
  shortcut: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.faint,
  },
  groups: { gap: space.l },
  group: { gap: space.s },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.s },
  disc: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  page: { fontSize: 15, lineHeight: 20 },
  clip: { overflow: 'hidden', justifyContent: 'flex-end' },
});
