import { SymbolView } from 'expo-symbols';
import { type ReactNode, type RefObject, useState } from 'react';
import { type HostInstance, Pressable, StyleSheet, type StyleProp, TextInput, type TextInputInstance, type TextInputProps, View, type ViewStyle } from 'react-native';

import { feel } from '@/ui/core';
import { color, control, hue, icon, outline, radius, space, stroke, useLines, usePalette } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * The app's inputs: one search field, one labelled text field, one checkbox. Grey quiet fills, no outline unless the
 * screen asks for one (borders from `useLines()`, so they follow the app's own theme). A checkbox is a button with a
 * selected state, never the checkbox role (iOS reads none, CLAUDE.md); partly chosen is said as its value.
 */

/** A rounded grey search field with a magnifying glass, a clear button while typing, and the search key. */
export function SearchField({
  value,
  onChange,
  placeholder = 'Search',
  label = 'Search',
  outlined,
  style,
  ...rest
}: Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText' | 'style'> & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Placement among siblings: margin, flex. */
  style?: StyleProp<ViewStyle>;
  /** What VoiceOver calls the field. */
  label?: string;
  /** Draw a hairline round it, for a field on a grey page. */
  outlined?: boolean;
}) {
  const lines = useLines();
  return (
    <View style={[styles.search, outlined && { borderWidth: stroke.hair, borderColor: lines.hairline }, style]}>
      <SymbolView accessible={false} name="magnifyingglass" size={15} tintColor={color.muted} />
      <TextInput
        // As every Txt: the typed words grow with the phone's text size up to 1.6×, so the field never overflows its row.
        maxFontSizeMultiplier={1.6}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
        enablesReturnKeyAutomatically
        selectionColor={hue.emerald.base}
        {...rest}
        style={styles.searchInput}
      />
    </View>
  );
}

/** A small label over a grey input: numbers in a range, a name, a code. */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  outlined,
  ...rest
}: Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText' | 'style'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  outlined?: boolean;
}) {
  const lines = useLines();
  return (
    <View style={styles.field}>
      <Txt variant="caption">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.faint}
        {...rest}
        style={[styles.input, outlined && { borderWidth: stroke.hair, borderColor: lines.hairline }]}
      />
    </View>
  );
}

/**
 * The form field (account, sign-in, social forms): a white box with a hairline outline that turns thick and dark while
 * focused (reference #21). Optional `label` over it (small caps) and `hint` under it, a `prefix` inside ("@"), and a
 * `trailing` control (the password's eye). `boxRef` / `onFocusBox` hand the box to a screen that scrolls it into view.
 */
export function OutlinedField({
  ref,
  boxRef,
  label,
  hint,
  prefix,
  trailing,
  weight = 'regular',
  onFocusBox,
  onFocus,
  onBlur,
  style,
  ...rest
}: TextInputProps & {
  ref?: RefObject<TextInputInstance | null>;
  boxRef?: RefObject<HostInstance | null>;
  /** Small caps over the field; also what VoiceOver calls it unless `accessibilityLabel` says otherwise. */
  label?: string;
  hint?: string;
  prefix?: string;
  trailing?: ReactNode;
  weight?: 'regular' | 'semibold';
  onFocusBox?: () => void;
}) {
  const [focused, setFocused] = useState(false);
  // Borders from the app's own theme (tokens `useLines`), not the phone's.
  const lines = useLines();
  const box = (
    <View ref={boxRef} style={[styles.outlined, { borderColor: focused ? lines.text : lines.hairline }]}>
      {prefix ? (
        <Txt variant="body" tone="muted" style={styles.prefix}>
          {prefix}
        </Txt>
      ) : null}
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={color.muted}
        selectionColor={color.text}
        {...rest}
        onFocus={(event) => {
          setFocused(true);
          onFocusBox?.();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.outlinedInput, weight === 'semibold' && styles.semibold, style]}
      />
      {trailing}
    </View>
  );
  if (!label && !hint) return box;
  return (
    <View style={styles.outlinedWrap}>
      {label ? (
        <Txt variant="micro" tone="muted" style={styles.outlinedLabel}>
          {label}
        </Txt>
      ) : null}
      {box}
      {hint ? <Txt variant="caption">{hint}</Txt> : null}
    </View>
  );
}

export type CheckState = 'on' | 'partial' | 'off';

/**
 * A square box: on (a check), partly (a dash) or off, so the state never rests on colour alone. Given `onPress` and
 * `label` it is its own button (44-pt target); without them it is drawn inside a row that is the button.
 */
export function Checkbox({ state, onPress, label }: { state: CheckState; onPress?: () => void; label?: string }) {
  // Borders as plain strings in the app's theme (tokens `useLines`); muted is the empty box's edge (faint is under 3:1).
  const { color: c, hue: h } = usePalette();
  const lit = state !== 'off';
  const box = (
    <View style={[styles.box, { borderColor: lit ? h.emerald.bright : c.muted }, lit && styles.boxOn]}>
      {lit ? <SymbolView accessible={false} name={state === 'on' ? 'checkmark' : 'minus'} size={icon.xs} weight="bold" tintColor={color.onArt} /> : null}
    </View>
  );
  if (!onPress) return box;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: state === 'on' }}
      accessibilityValue={state === 'partial' ? { text: 'partly chosen' } : undefined}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.boxTarget}>
      {box}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: control.minTouch, paddingHorizontal: space.m, borderRadius: radius.control, backgroundColor: color.surface },
  searchInput: { flex: 1, minHeight: control.minTouch, color: color.text, fontSize: 16, fontFamily: face.medium },
  field: { flex: 1 },
  input: { marginTop: space.xs, minHeight: control.minTouch, borderRadius: 10, paddingHorizontal: space.m, backgroundColor: color.pillOn, color: color.text, fontSize: 17, fontFamily: face.semibold },
  outlinedWrap: { gap: space.s },
  outlinedLabel: { marginLeft: space.xs },
  outlined: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderRadius: radius.control,
    borderCurve: 'continuous',
    borderWidth: outline,
    backgroundColor: color.raised,
    paddingHorizontal: space.l - outline,
  },
  prefix: { fontSize: 17, marginRight: 2 },
  outlinedInput: { flex: 1, fontSize: 17, color: color.text, paddingVertical: space.m, fontFamily: face.regular },
  semibold: { fontFamily: face.semibold },
  box: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', borderWidth: stroke.chosen },
  boxOn: { backgroundColor: hue.emerald.bright },
  boxTarget: { minWidth: control.minTouch, minHeight: control.minTouch, alignItems: 'center', justifyContent: 'center' },
});
