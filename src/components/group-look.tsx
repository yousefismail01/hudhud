import { SymbolView } from 'expo-symbols';
import { StyleSheet, View } from 'react-native';

import { feel, Lipped } from '@/ui/core';
import { GROUP_HUES, GROUP_SYMBOLS, GroupMark, groupHue } from '@/ui/social';
import { color, hue, outline, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const HUE_WORD = ['Teal', 'Gold', 'Blue', 'Coral', 'Sand', 'Violet'];
const SYMBOL_WORD = ['Book', 'Cap', 'Moon', 'Sunrise', 'Star', 'Leaf', 'Flame', 'Mountain', 'Drop', 'Sparkles', 'Heart', 'Home'];

/** A group's look: one of twelve symbols on one of six colours, with the mark as it will be shown. */
export function GroupLook({ emblem, colour, onChange }: { emblem: number; colour: number; onChange: (look: { emblem: number; colour: number }) => void }) {
  const lines = useLines();
  const tone = groupHue(colour);
  return (
    <View style={styles.wrap}>
      <View style={styles.preview}>
        <GroupMark emblem={emblem} colour={colour} size={72} />
      </View>
      <Txt variant="micro" tone="muted">
        Colour
      </Txt>
      <View style={styles.row}>
        {GROUP_HUES.map((name, i) => {
          const on = i === colour % GROUP_HUES.length;
          return (
            <Lipped
              key={name}
              accessibilityRole="button"
              accessibilityLabel={HUE_WORD[i]}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                onChange({ emblem, colour: i });
              }}
              face={hue[name].solid}
              edge={hue[name].deep}
              depth={3}
              faceStyle={[styles.swatch, on && [styles.swatchOn, { borderColor: lines.text }]]}>
              {on ? <SymbolView accessible={false} name="checkmark" size={16} weight="bold" tintColor={hue[name].ink} /> : null}
            </Lipped>
          );
        })}
      </View>
      <Txt variant="micro" tone="muted">
        Symbol
      </Txt>
      <View style={styles.row}>
        {GROUP_SYMBOLS.map((symbol, i) => {
          const on = i === emblem % GROUP_SYMBOLS.length;
          return (
            <Lipped
              key={symbol}
              accessibilityRole="button"
              accessibilityLabel={SYMBOL_WORD[i]}
              accessibilityState={{ selected: on }}
              onPress={() => {
                feel.select();
                onChange({ emblem: i, colour });
              }}
              face={on ? hue[tone].wash : color.raised}
              edge={on ? hue[tone].base : color.hairline}
              depth={3}
              round={14}
              faceStyle={[styles.symbol, { borderColor: on ? lines.hue[tone].base : lines.hairline }]}>
              <SymbolView accessible={false} name={symbol} size={20} weight="semibold" tintColor={on ? hue[tone].text : color.muted} />
            </Lipped>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  preview: { alignItems: 'center', paddingVertical: space.s },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  swatch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: outline, borderColor: 'transparent' },
  swatchOn: { },
  symbol: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: outline },
});
