import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { type AyahRange, juzOfAyah } from '@/data/quran';
import { titleOf } from '@/lib/labels';
import { countSimilarAyahs, type Resemblance, watchFor } from '@/lib/similar';
import type { Snapshot } from '@/lib/snapshot';
import { feel } from '@/ui/core';
import { color, hue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Opens the juz holding a verse. `before` runs first, e.g. to close a sheet the route would open beneath. */
function openJuzOf(range: AyahRange, before?: () => void) {
  feel.select();
  const juz = String(juzOfAyah(range.start));
  if (!before) return router.push({ pathname: '/juz/[juz]', params: { juz } });
  before();
  // Let the sheet slide away before the next screen arrives.
  setTimeout(() => router.push({ pathname: '/juz/[juz]', params: { juz } }), 240);
}

/**
 * "Al-Baqara 2:35 resembles Al-A'raaf 7:19", with a mark when the reciter
 * already knows the other verse. Tapping opens the other verse's juz.
 */
export function ResemblanceRow({ item, onLeave }: { item: Resemblance; onLeave?: () => void }) {
  const juz = juzOfAyah(item.like.start);
  // By name and ayah ("Al-Muzzammil 8"), never bare numbers.
  const verse = titleOf(item.verse);
  const like = titleOf(item.like);
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${verse} resembles ${like}${item.known ? ', which you have memorized' : ', not memorized yet'}. Opens juz ${juz}`}
      onPress={() => openJuzOf(item.like, onLeave)}
      style={styles.row}>
      <View style={[styles.mark, item.known ? styles.markKnown : styles.markOpen]}>
        {item.known ? <SymbolView accessible={false} name="checkmark" size={11} weight="bold" tintColor={hue.emerald.ink} /> : null}
      </View>
      <View style={styles.rowText}>
        <Txt variant="label">
          {verse} resembles {like}
        </Txt>
        <Txt variant="caption">{item.known ? 'You have memorized this one' : 'Not memorized yet'}</Txt>
      </View>
      <SymbolView accessible={false} name="chevron.right" size={12} tintColor={color.muted} />
    </PressScale>
  );
}

/**
 * For a page sheet: one line saying how many verses on the page resemble
 * verses elsewhere, which opens the list of them. Renders nothing when there
 * are none.
 */
export function SimilarOnPage({ range, snapshot, onLeave }: { range: AyahRange; snapshot: Snapshot; onLeave: () => void }) {
  const [open, setOpen] = useState(false);
  const { count, rows } = useMemo(() => {
    // A page is short enough to list everything; ones the reciter knows lead.
    const watch = watchFor([range], snapshot, Infinity);
    return { count: countSimilarAyahs([range]), rows: [...watch.known, ...watch.unknown] };
  }, [range, snapshot]);
  if (count === 0) return null;
  const line = `${count} ${count === 1 ? 'verse here resembles' : 'verses here resemble'} verses elsewhere`;
  return (
    <View style={styles.block}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`${line}. ${open ? 'Hide the list' : 'Show the list'}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          feel.select();
          setOpen(!open);
        }}
        style={styles.toggle}>
        <SymbolView accessible={false} name="square.on.square" size={15} tintColor={hue.sand.base} />
        <Txt variant="label" style={styles.rowText}>
          {line}
        </Txt>
        <SymbolView accessible={false} name={open ? 'chevron.up' : 'chevron.down'} size={12} tintColor={color.muted} />
      </PressScale>
      {open ? (
        <ScrollView style={styles.list} nestedScrollEnabled>
          {rows.map((item) => (
            <ResemblanceRow key={`${item.verse.start}-${item.verse.end}>${item.like.start}-${item.like.end}`} item={item} onLeave={onLeave} />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    paddingVertical: space.s,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.hairline,
  },
  rowText: { flex: 1, gap: 2 },
  mark: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  markKnown: { backgroundColor: hue.emerald.base },
  markOpen: { borderWidth: 1, borderColor: color.muted },
  block: { gap: space.xs },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44 },
  list: { maxHeight: 280 },
});
