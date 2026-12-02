/**
 * Where the reader stopped: a juz at a time, its natural stops (quarter ends
 * and passage ends) as rows, then a step of one ayah either way if they stopped
 * between them. For the reading flow's "I stopped earlier" and "I read further".
 */
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { ayahRef, juzOfAyah, juzRange, quarterOfAyah } from '@/data/quran';
import { stopsBetween } from '@/lib/khatm';
import { quarterName } from '@/lib/labels';
import { feel, Button, IconButton } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { hue, opacity, radius, readHue, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const ref = (id: number) => {
  const a = ayahRef(id);
  return `${a.surah.en} ${a.ayah}`;
};

export function StopPicker({
  visible,
  title,
  min,
  max,
  initial,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  /** The first ayah that may be chosen (the stop is the last ayah read). */
  min: number;
  max: number;
  initial: number;
  onPick: (ayah: number) => void;
  onClose: () => void;
}) {
  const lines = useLines();
  const [picked, setPicked] = useState(initial);
  const [juz, setJuz] = useState(() => juzOfAyah(initial));
  // Opened again with another start: begin from it.
  const [opened, setOpened] = useState(visible);
  if (visible !== opened) {
    setOpened(visible);
    if (visible) {
      setPicked(initial);
      setJuz(juzOfAyah(initial));
    }
  }
  const firstJuz = juzOfAyah(min);
  const lastJuz = juzOfAyah(max);
  const range = juzRange(juz);
  const stops = stopsBetween(Math.max(min, range.start), Math.min(max, range.end));
  const tone = hue[readHue];
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <View style={styles.stepper}>
        {juz > firstJuz ? <IconButton symbol="chevron.left" label="Juz before" onPress={() => setJuz(juz - 1)} repeat /> : <View style={styles.space} />}
        <Txt variant="label" style={styles.bold} accessibilityRole="header">
          Juz {juz}
        </Txt>
        {juz < lastJuz ? <IconButton symbol="chevron.right" label="Juz after" onPress={() => setJuz(juz + 1)} repeat /> : <View style={styles.space} />}
      </View>
      <ScrollView scrollsToTop={false} style={styles.list} contentContainerStyle={styles.listBody} showsVerticalScrollIndicator={false}>
        {stops.length === 0 ? (
          <Txt variant="caption" center>
            No stop here
          </Txt>
        ) : (
          stops.map((stop) => {
            const on = stop.ayah === picked;
            const label = ref(stop.ayah);
            const detail = stop.quarter ? `End of ${quarterName(quarterOfAyah(stop.ayah))}` : 'End of a section';
            return (
              <Pressable
                key={stop.ayah}
                accessibilityRole="button"
                accessibilityLabel={`${label}. ${detail}`}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  feel.select();
                  setPicked(stop.ayah);
                }}
                style={({ pressed }) => [[styles.row, { borderColor: lines.hairline }], on && { backgroundColor: tone.wash, borderColor: lines.hue[readHue].base }, pressed && { opacity: opacity.pressedFace }]}>
                <View style={styles.grow}>
                  <Txt variant="label" style={[styles.bold, on && { color: tone.text }]}>
                    {label}
                  </Txt>
                  <Txt variant="caption">{detail}</Txt>
                </View>
                {on ? <SymbolView accessible={false} name="checkmark.circle.fill" size={22} tintColor={tone.base} /> : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>
      <View style={styles.exact}>
        {picked > min ? <IconButton symbol="minus" label={`One ayah back, now ${ref(picked)}`} onPress={() => setPicked(picked - 1)} /> : <View style={styles.space} />}
        <View style={styles.grow}>
          <Txt variant="label" center style={styles.bold}>
            {ref(picked)}
          </Txt>
          <Txt variant="caption" center>
            Exact ayah
          </Txt>
        </View>
        {picked < max ? <IconButton symbol="plus" label={`One ayah on, now ${ref(picked)}`} onPress={() => setPicked(picked + 1)} /> : <View style={styles.space} />}
      </View>
      <Button
        label="Done"
        onPress={() => {
          onPick(picked);
          onClose();
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  grow: { flex: 1, gap: 2 },
  list: { maxHeight: 300 },
  listBody: { gap: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    paddingHorizontal: space.m,
    borderRadius: radius.tile,
    borderWidth: 2,
  },
  exact: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  space: { width: 44, height: 44 },
});
