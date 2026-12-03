import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, type ScrollViewProps, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';

import { useGuardedPress } from '@/ui/press-guard';
import { feel } from '@/ui/core';
import { color, hue, margin, opacity, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { spokenText } from '@/lib/labels';

/**
 * The plain list of the reference's settings pages (#116, #117): a line icon,
 * a label, a grey value at the right, a chevron; hairlines between groups;
 * quiet grey rows at the foot. No cards, no lips: these pages are for finding
 * a thing and leaving.
 */

type RowProps = {
  label: string;
  /** A line icon at the left (#116). Account's key-value rows have none (#117). */
  symbol?: SFSymbol;
  /** The current answer, grey at the right. */
  value?: string;
  /** In place of a text value: an avatar, say. */
  right?: ReactNode;
  /** Without it the row only states something: no chevron, not a button. */
  onPress?: () => void;
  /** Leaves the app (a web page, mail): an arrow out instead of a chevron. */
  external?: boolean;
  /** quiet: the grey rows at the foot. danger: removes something. */
  tone?: 'text' | 'quiet' | 'danger';
  /** A quiet row with nowhere to go on to (Log out): no chevron. */
  bare?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
};

/** Above this text size a row's label wraps and its value goes under it (as Today's and History's `STACK_SCALE`). */
const STACK_SCALE = 1.3;

export function Row({ label, symbol, value, right, onPress, external, tone = 'text', bare, busy, accessibilityHint }: RowProps) {
  // One press per tap (lib/press-gap): a quick double tap on a row opens its sheet or page once.
  const guarded = useGuardedPress(
    onPress
      ? () => {
          feel.select();
          onPress();
        }
      : null,
  );
  const ink = tone === 'danger' ? hue.coral.text : tone === 'quiet' ? color.muted : color.text;
  // At large text the label wraps and the value goes under it, instead of both being cut to one line.
  const stacked = useWindowDimensions().fontScale > STACK_SCALE;
  const labelText = (
    <Txt variant="body" tone={tone === 'danger' ? 'coral' : tone === 'quiet' ? 'muted' : 'text'} numberOfLines={stacked ? undefined : 1} style={stacked ? styles.labelText : styles.label}>
      {label}
    </Txt>
  );
  const body = (
    <>
      {symbol ? <SymbolView accessible={false} name={symbol} size={22} weight="regular" tintColor={ink} style={styles.icon} /> : null}
      {stacked ? (
        <View style={styles.stack}>
          {labelText}
          {value ? (
            <Txt variant="body" tone="muted">
              {value}
            </Txt>
          ) : null}
        </View>
      ) : (
        <>
          {labelText}
          {value ? (
            <Txt variant="body" tone="muted" numberOfLines={1} style={styles.value}>
              {value}
            </Txt>
          ) : null}
        </>
      )}
      {right}
      {busy ? (
        <ActivityIndicator color={color.muted} />
      ) : onPress && !bare ? (
        <SymbolView accessible={false} name={external ? 'arrow.up.right' : 'chevron.right'} size={13} weight="semibold" tintColor={color.faint} />
      ) : null}
    </>
  );
  const spoken = spokenText(value ? `${label}, ${value}` : label);
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={spoken} style={styles.row}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityLabel={spoken}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy}
      onPress={guarded}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/**
 * A row that is its own answer: the label and a switch (#116's Sounds and Haptics). An optional grey line under the
 * label says what it does; disabled, the row dims and the switch cannot be moved.
 */
export function SwitchRow({
  label,
  symbol,
  value,
  onChange,
  hint,
  disabled,
}: {
  label: string;
  symbol?: SFSymbol;
  value: boolean;
  onChange: (on: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const stacked = useWindowDimensions().fontScale > STACK_SCALE;
  return (
    <View style={[styles.row, disabled && styles.off]}>
      {/* The switch speaks the label; the icon and words beside it are for the eye. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.words}>
        {symbol ? <SymbolView accessible={false} name={symbol} size={22} weight="regular" tintColor={color.text} style={styles.icon} /> : null}
        {hint ? (
          <View style={styles.stack}>
            <Txt variant="body" numberOfLines={stacked ? undefined : 1} style={styles.labelText}>
              {label}
            </Txt>
            <Txt variant="caption">{hint}</Txt>
          </View>
        ) : (
          <Txt variant="body" numberOfLines={stacked ? undefined : 1} style={stacked ? [styles.labelText, styles.labelWrap] : styles.label}>
            {label}
          </Txt>
        )}
      </View>
      <Switch
        accessibilityLabel={spokenText(label)}
        accessibilityHint={hint}
        disabled={disabled}
        value={value}
        onValueChange={(on) => {
          onChange(on);
          feel.toggle();
        }}
        trackColor={{ true: hue.emerald.base, false: color.hairline }}
        // React Native's iOS Switch sets alignSelf: 'flex-start', which pins it to the row's top; centre it with the label.
        style={styles.switch} />
    </View>
  );
}

/** The hairline between groups of rows. */
export function Rule() {
  return <View style={styles.rule} />;
}

/** A small grey line under the rows: the version, a credit. */
export function Footnote({ children, selectable }: { children: ReactNode; selectable?: boolean }) {
  return (
    <Txt variant="caption" selectable={selectable} style={styles.footnote}>
      {children}
    </Txt>
  );
}

/** The scrolling body of a settings page, under its NavBar and the hairline that closes it. */
export function RowList({ children, ...rest }: ScrollViewProps & { children: ReactNode }) {
  return (
    <>
      <View style={styles.top} />
      <ScrollView showsVerticalScrollIndicator={false} {...rest} contentContainerStyle={[styles.list, rest.contentContainerStyle]}>
        {children}
      </ScrollView>
    </>
  );
}

/** The side margin of a settings page: rows sit a little further in than cards do (#116). */
export const ROW_MARGIN = margin.screen + space.xs;

const styles = StyleSheet.create({
  top: { height: StyleSheet.hairlineWidth, backgroundColor: color.ledge },
  list: { paddingTop: space.s, paddingBottom: space.xxxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 54, paddingHorizontal: ROW_MARGIN },
  pressed: { backgroundColor: color.surface },
  words: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m },
  icon: { width: 24, height: 24 },
  label: { flexGrow: 1, flexShrink: 0, fontSize: 17 },
  labelWrap: { flex: 1, paddingVertical: space.s },
  switch: { alignSelf: 'center' },
  off: { opacity: opacity.disabled },
  stack: { flex: 1, paddingVertical: space.s, gap: space.xxs },
  labelText: { fontSize: 17 },
  value: { flexShrink: 1, textAlign: 'right', fontSize: 17 },
  rule: { height: 1, backgroundColor: color.hairline, marginHorizontal: ROW_MARGIN, marginVertical: space.m },
  footnote: { paddingHorizontal: ROW_MARGIN, paddingTop: space.m },
});
