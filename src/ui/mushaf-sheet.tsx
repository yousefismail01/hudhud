import { StyleSheet, View } from 'react-native';

import { type Mushaf, MUSHAFS, mushafOf, type ScriptStyle } from '@/data/mushafs';
import { useStore } from '@/state/store';
import { feel, Lipped } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { color, hue, outline, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Lines drawn in the glyph: a page of 15 would be hairlines at this size, so one for every two. */
const drawn = (lines: number) => Math.round(lines / 2);

/**
 * A small drawn page for one print: its lines (more for a print with more to
 * the page), level for a naskh print, each stepping down to the left for a
 * nastaliq one, as that script slopes. A blank page for no page numbers.
 * Abstract marks only: no cover, no text.
 */
export function MushafGlyph({ lines, script, selected }: { lines: number; script: ScriptStyle | null; selected?: boolean }) {
  const ink = selected ? styles.inkOn : styles.ink;
  return (
    <View accessible={false} style={[styles.page, selected && styles.pageOn]}>
      {script
        ? Array.from({ length: drawn(lines) }, (_, i) =>
            script === 'naskh' ? (
              <View key={i} style={[styles.line, ink]} />
            ) : (
              <View key={i} style={styles.sloped}>
                <View style={[styles.step, ink, styles.low]} />
                <View style={[styles.step, ink]} />
              </View>
            ),
          )
        : null}
    </View>
  );
}

function PrintChoice({ mushaf, selected, onPress }: { mushaf: Mushaf; selected: boolean; onPress: () => void }) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={`${mushaf.name}. ${mushaf.description}`}
      accessibilityState={{ selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={selected ? hue.emerald.wash : color.raised}
      edge={selected ? hue.emerald.base : color.hairline}
      depth={3}
      round={radius.tile}
      faceStyle={[styles.choice, selected && styles.chosen]}>
      <MushafGlyph lines={mushaf.layout?.lines ?? 0} script={mushaf.script} selected={selected} />
      <View style={styles.words}>
        <Txt variant="label" tone={selected ? 'emerald' : 'text'} style={styles.name}>
          {mushaf.name}
        </Txt>
        <Txt variant="caption" tone={selected ? 'emerald' : 'muted'}>
          {mushaf.description}
        </Txt>
      </View>
    </Lipped>
  );
}

/**
 * "Which mushaf do you use?": the prints page numbers can come from, each
 * recognisable by its page count and lines, and none. The choice changes the
 * page references and nothing else. One sheet for Your plan and for the link
 * under a page reference.
 */
export function MushafSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { settings, updateSettings } = useStore();
  const current = mushafOf(settings.mushaf).id;
  return (
    <Sheet visible={visible} title="Which mushaf do you use?" message="Check the last page number of your mushaf." onClose={onClose}>
      {MUSHAFS.map((m) => (
        <PrintChoice
          key={m.id}
          mushaf={m}
          selected={current === m.id}
          onPress={() => {
            if (settings.mushaf !== m.id) void updateSettings({ ...settings, mushaf: m.id });
            onClose();
          }}
        />
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  choice: {
    minHeight: 60,
    borderWidth: outline,
    borderColor: color.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
  },
  chosen: { borderColor: hue.emerald.base },
  words: { flex: 1, gap: 1 },
  name: { fontSize: 16, fontFamily: 'HankenGrotesk_700Bold' },
  page: {
    width: 30,
    height: 42,
    borderRadius: 5,
    borderCurve: 'continuous',
    borderWidth: outline,
    borderColor: color.faint,
    backgroundColor: color.canvas,
    paddingHorizontal: 5,
    paddingVertical: 5,
    justifyContent: 'space-between',
  },
  pageOn: { borderColor: hue.emerald.base },
  line: { height: 1.5, borderRadius: 1 },
  sloped: { flexDirection: 'row', height: 3, gap: 1 },
  step: { flex: 1, height: 1.5, borderRadius: 1 },
  low: { marginTop: 1.5 },
  ink: { backgroundColor: color.faint },
  inkOn: { backgroundColor: hue.emerald.base },
});
