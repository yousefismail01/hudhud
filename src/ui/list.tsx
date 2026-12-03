import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, type ScrollViewProps, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';

import { feel } from '@/ui/core';
import { useGuardedPress } from '@/ui/press-guard';
import { color, control, hue, type HueName, icon, margin, opacity, radius, space, stroke, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { spokenText } from '@/lib/labels';

/**
 * A grouped list (UI_AUDIT §5): rows on one raised surface with a hairline edge, hairlines between them inset from the
 * leading edge, an optional title above and a grey line below. A row is an icon, a label, a grey value and a chevron
 * only when the row goes somewhere. Every list of settings is built from these (Settings, Your plan, Account, About:
 * Q-050 retired the flat ui/rows list), on a `ListScroll`.
 */
export function GroupedList({ title, footer, led: ledRows, quiet, children }: { title?: string; footer?: string; /** A quieter group (what is finished or set aside): the quiet fill, no outline. */ quiet?: boolean; /** The rows have a `leading` piece (said here when they are wrapped in their own component, so their props cannot be read). */ led?: boolean; children: ReactNode }) {
  const lines = useLines();
  const rows = Children.toArray(children).filter(isValidElement);
  // As iOS's inset grouped lists: the rule between rows starts where the words do, past the icon when rows have one
  // (and past a row's own leading piece, a tinted icon tile, when rows have that).
  const iconed = rows.some((row) => !!(row.props as { symbol?: unknown }).symbol);
  const led = ledRows ?? rows.some((row) => !!(row.props as { leading?: unknown }).leading);
  return (
    <View style={styles.group}>
      {title ? (
        <Txt variant="micro" tone="muted" accessibilityRole="header" style={styles.title}>
          {title}
        </Txt>
      ) : null}
      <View style={[styles.surface, { borderColor: lines.hairline }, quiet && styles.surfaceQuiet]}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={[styles.separator, iconed && styles.separatorIconed, led && styles.separatorLed, { backgroundColor: lines.hairline }]} /> : null}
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
  /** The symbol's colour, when it carries meaning (a done check in emerald). */
  symbolTone?: HueName;
  /** In place of the symbol: the row's own leading piece, `LEADING` wide (a tinted icon tile). */
  leading?: ReactNode;
  /** The title in the label weight: a row that names a thing (a task) rather than a setting. */
  strong?: boolean;
  /** Quieter words: a row of something finished. */
  quiet?: boolean;
  /** The row opens and closes what follows it: a chevron down or up, and `expanded` to VoiceOver. */
  expanded?: boolean;
  /** The current answer, grey at the trailing edge. */
  detail?: string;
  /** In place of (or after) the detail: a Switch, a count, an avatar. */
  trailing?: ReactNode;
  /** Under the row's words, full width: a SegmentedControl, say. */
  below?: ReactNode;
  /** Without it the row only states something: no chevron, not a button. */
  onPress?: () => void;
  /** The row acts at once (sets something aside, removes it) rather than opening anything: a button with no chevron. */
  acts?: boolean;
  /** Leaves the app (a web page, mail): an arrow out instead of a chevron, and a link to VoiceOver. */
  external?: boolean;
  /** Chosen in a list of choices: a tick, and `selected` to VoiceOver (no chevron). */
  selected?: boolean;
  /** Removes something: coral words. Implies `acts`: it confirms or acts, never opens anything, so no chevron (Q-042). */
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  /** What VoiceOver says, when the words drawn are not how they are said ("11 min" is "11 minutes"). A row that only states something and has a `trailing` piece that is not a control (a pill) is one stop when this is given. */
  spoken?: string;
};

/** One row of a GroupedList: at least 48 pt, a button only when it has somewhere to go. */
export function ListRow({ title, subtitle, symbol, symbolTone, leading, strong, quiet, expanded, detail, trailing, below, onPress, acts, external, selected, destructive, disabled, busy, accessibilityHint, spoken: said }: ListRowProps) {
  const guarded = useGuardedPress(
    onPress
      ? () => {
          feel.select();
          onPress();
        }
      : null,
  );
  const ink = destructive ? hue.coral.text : symbolTone ? hue[symbolTone].text : color.text;
  const choice = selected !== undefined;
  const folds = expanded !== undefined;
  // At large text the value goes under the title instead of both squeezing onto one line.
  const stacked = useWindowDimensions().fontScale > STACK_SCALE;
  const body = (
    <>
      <View style={styles.line}>
        {leading ?? (symbol ? <SymbolView accessible={false} name={symbol} size={icon.l} weight="regular" tintColor={ink} style={styles.icon} /> : null)}
        <View style={styles.words}>
          <Txt variant={strong ? 'label' : 'body'} tone={destructive ? 'coral' : quiet ? 'muted' : 'text'} numberOfLines={2}>
            {title}
          </Txt>
          {subtitle ? <Txt variant="caption">{subtitle}</Txt> : null}
          {detail && stacked ? (
            <Txt variant="body" tone="muted">
              {detail}
            </Txt>
          ) : null}
        </View>
        {detail && !stacked ? (
          // Wraps between words rather than cutting one ("39 sectio…" on the SE, Q-050); a long value keeps to its share.
          <Txt variant="body" tone="muted" style={styles.detail}>
            {detail}
          </Txt>
        ) : null}
        {trailing}
        {busy ? (
          <ActivityIndicator color={color.muted} />
        ) : selected ? (
          <SymbolView accessible={false} name="checkmark" size={icon.m} weight="semibold" tintColor={hue.emerald.text} />
        ) : folds ? (
          <SymbolView accessible={false} name={expanded ? 'chevron.up' : 'chevron.down'} size={icon.xs} weight="semibold" tintColor={color.faint} />
        ) : onPress && !choice && !acts && !destructive ? (
          <SymbolView accessible={false} name={external ? 'arrow.up.right' : 'chevron.right'} size={icon.xs} weight="semibold" tintColor={color.faint} />
        ) : null}
      </View>
      {below}
    </>
  );
  const spoken = spokenText(said ?? [title, subtitle, detail].filter(Boolean).join(', '));
  if (!onPress) {
    return (
      <View accessible={!below && (!trailing || said !== undefined)} accessibilityLabel={spoken} accessibilityState={{ disabled: !!disabled }} style={[styles.row, disabled && styles.off]}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityLabel={spoken}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected: choice ? !!selected : undefined, expanded: folds ? !!expanded : undefined, disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy}
      onPress={guarded}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, disabled && styles.off]}>
      {body}
    </Pressable>
  );
}

/** Above this text size a row's value goes under its title (as Today's and History's `STACK_SCALE`). */
const STACK_SCALE = 1.3;

/**
 * A row that is its own answer: the label and a switch. An optional grey line under the label says what it does;
 * disabled, the row dims and the switch cannot be moved. In a GroupedList, or alone in a sheet.
 */
export function SwitchRow({ label, symbol, value, onChange, hint, disabled }: { label: string; symbol?: SFSymbol; value: boolean; onChange: (on: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <ListRow
      title={label}
      subtitle={hint}
      symbol={symbol}
      disabled={disabled}
      // The switch speaks the label; the words beside it are for the eye (a row with a trailing control is not one stop).
      trailing={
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
          // React Native's iOS Switch sets alignSelf: 'flex-start'; centre it with the label.
          style={styles.switch}
        />
      }
    />
  );
}

/** The scrolling body of a page of grouped lists (Settings, Your plan, Account, About), under its NavBar. */
export function ListScroll({ children, ...rest }: ScrollViewProps & { children: ReactNode }) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} {...rest} contentContainerStyle={[styles.page, rest.contentContainerStyle]}>
      {children}
    </ScrollView>
  );
}

/** A small grey line between or under groups, not under one group (that is GroupedList's `footer`): the version, a credit. */
export function ListNote({ children, selectable }: { children: ReactNode; selectable?: boolean }) {
  return (
    <Txt variant="micro" tone="muted" selectable={selectable} style={styles.footer}>
      {children}
    </Txt>
  );
}

/** The row's side inset, and where the separator starts when rows have no icon (past the icon when they do: `separatorIconed`). */
const INSET = space.l;
/** The width of a row's `leading` piece: a tinted icon tile. */
export const LEADING = 40;

/** A row's leading piece for something with no kind (Your plan, Goals, History): its symbol on a neutral tile. */
export function PlainTile({ symbol }: { symbol: SFSymbol }) {
  return (
    <View style={[styles.tile, styles.tilePlain]}>
      <SymbolView accessible={false} name={symbol} size={icon.m} weight="semibold" tintColor={color.text} />
    </View>
  );
}

/** A row's leading piece: a kind of work's symbol on a tile of its colour's wash (Today's rows, Weekly insights). The label beside it names the kind. */
export function KindTile({ tone, symbol, quiet }: { tone: HueName; symbol: SFSymbol; quiet?: boolean }) {
  return (
    <View style={[styles.tile, { backgroundColor: hue[tone].wash }, quiet && styles.tileQuiet]}>
      <SymbolView accessible={false} name={symbol} size={icon.m} weight="semibold" tintColor={hue[tone].text} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.s },
  title: { paddingHorizontal: margin.screen },
  surface: { backgroundColor: color.raised, borderRadius: radius.soft, borderWidth: stroke.hair, overflow: 'hidden', borderCurve: 'continuous' },
  // Recessed in both themes (the quiet fill is the brightest neutral on a dark page, so it would stand forward there).
  surfaceQuiet: { backgroundColor: color.mist },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: INSET },
  separatorIconed: { marginLeft: INSET + icon.xl + space.m },
  tile: { width: LEADING, height: LEADING, borderRadius: radius.control, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  tilePlain: { backgroundColor: color.badge },
  tileQuiet: { opacity: 0.6 },
  separatorLed: { marginLeft: INSET + LEADING + space.m },
  footer: { paddingHorizontal: margin.screen, fontFamily: face.regular },
  row: { minHeight: control.field, paddingHorizontal: INSET, paddingVertical: space.m, justifyContent: 'center', gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  pressed: { backgroundColor: color.surface },
  off: { opacity: opacity.disabled },
  icon: { width: icon.xl, height: icon.xl },
  words: { flex: 1, gap: space.xxs },
  detail: { flexShrink: 1, maxWidth: '55%', textAlign: 'right' },
  switch: { alignSelf: 'center' },
  page: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.xxxl, gap: space.xl },
});
