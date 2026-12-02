import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { feel } from '@/ui/core';
import { useGuardedPress } from '@/ui/press-guard';
import { color, control, hue, icon, margin, opacity, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * A grouped list (UI_AUDIT §5): rows on one raised surface with a hairline edge, hairlines between them inset from the
 * leading edge, an optional title above and a grey line below. Rows read as rows.tsx's (icon, label, grey value,
 * chevron only when the row goes somewhere); rows.tsx stays the plain list of the settings pages.
 */
export function GroupedList({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const lines = useLines();
  const rows = Children.toArray(children).filter(isValidElement);
  // As iOS's inset grouped lists: the rule between rows starts where the words do, past the icon when rows have one.
  const iconed = rows.some((row) => !!(row.props as { symbol?: unknown }).symbol);
  return (
    <View style={styles.group}>
      {title ? (
        <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.title}>
          {title}
        </Txt>
      ) : null}
      <View style={[styles.surface, { borderColor: lines.hairline }]}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={[styles.separator, iconed && styles.separatorIconed, { backgroundColor: lines.hairline }]} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {footer ? (
        <Txt variant="micro" tone="muted" style={styles.footer}>
          {footer}
        </Txt>
      ) : null}
    </View>
  );
}

export type ListRowProps = {
  title: string;
  /** A grey line under the title. */
  subtitle?: string;
  /** An SF Symbol at the leading edge. */
  symbol?: SFSymbol;
  /** The current answer, grey at the trailing edge. */
  detail?: string;
  /** In place of (or after) the detail: a Switch, a count, an avatar. */
  trailing?: ReactNode;
  /** Under the row's words, full width: a SegmentedControl, say. */
  below?: ReactNode;
  /** Without it the row only states something: no chevron, not a button. */
  onPress?: () => void;
  /** Chosen in a list of choices: a tick, and `selected` to VoiceOver (no chevron). */
  selected?: boolean;
  /** Removes something: coral words. */
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
};

/** One row of a GroupedList: at least 48 pt, a button only when it has somewhere to go. */
export function ListRow({ title, subtitle, symbol, detail, trailing, below, onPress, selected, destructive, disabled, busy, accessibilityHint }: ListRowProps) {
  const guarded = useGuardedPress(
    onPress
      ? () => {
          feel.select();
          onPress();
        }
      : null,
  );
  const ink = destructive ? hue.coral.text : color.text;
  const choice = selected !== undefined;
  const body = (
    <>
      <View style={styles.line}>
        {symbol ? <SymbolView accessible={false} name={symbol} size={icon.l} weight="regular" tintColor={ink} style={styles.icon} /> : null}
        <View style={styles.words}>
          <Txt variant="body" tone={destructive ? 'coral' : 'text'} numberOfLines={2}>
            {title}
          </Txt>
          {subtitle ? <Txt variant="caption">{subtitle}</Txt> : null}
        </View>
        {detail ? (
          <Txt variant="body" tone="muted" numberOfLines={1} style={styles.detail}>
            {detail}
          </Txt>
        ) : null}
        {trailing}
        {busy ? (
          <ActivityIndicator color={color.muted} />
        ) : selected ? (
          <SymbolView accessible={false} name="checkmark" size={icon.m} weight="semibold" tintColor={hue.emerald.text} />
        ) : onPress && !choice ? (
          <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.faint} />
        ) : null}
      </View>
      {below}
    </>
  );
  const spoken = [title, subtitle, detail].filter(Boolean).join(', ');
  if (!onPress) {
    return (
      <View accessible={!below && !trailing} accessibilityLabel={spoken} accessibilityState={{ disabled: !!disabled }} style={[styles.row, disabled && styles.off]}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: choice ? !!selected : undefined, disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy}
      onPress={guarded}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]}>
      {body}
    </Pressable>
  );
}

/** The row's side inset, and where the separator starts when rows have no icon (past the icon when they do: `separatorIconed`). */
const INSET = space.l;

const styles = StyleSheet.create({
  group: { gap: space.s },
  title: { paddingHorizontal: margin.screen },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderWidth: stroke.hair, overflow: 'hidden', borderCurve: 'continuous' },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: INSET },
  separatorIconed: { marginLeft: INSET + icon.xl + space.m },
  footer: { paddingHorizontal: margin.screen, fontFamily: face.regular },
  row: { minHeight: control.field, paddingHorizontal: INSET, paddingVertical: space.m, justifyContent: 'center', gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  pressed: { backgroundColor: color.surface },
  off: { opacity: opacity.disabled },
  icon: { width: icon.xl, height: icon.xl },
  words: { flex: 1, gap: space.xxs },
  detail: { flexShrink: 1, textAlign: 'right' },
});
