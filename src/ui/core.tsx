import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useId } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  type PressableProps,
  StyleSheet,
  useAnimatedValue,
  View,
  type ColorValue,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { color, hue, type HueName, lip, outline, radius, resolve, space, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The app's touch vocabulary. Each never throws: a device without haptics just stays quiet. */
export const feel = {
  select: () => void Haptics.selectionAsync().catch(() => {}),
  press: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  commit: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

/** A soft gradient that fills its parent, which clips it to its corners. */
export function Wash({
  from,
  to,
  angle = 'down',
  round = 0,
  style,
}: {
  from: ColorValue;
  to: ColorValue;
  /** down: top to bottom. diagonal: top-left to bottom-right. across: left to right. */
  angle?: 'down' | 'diagonal' | 'up' | 'across';
  /** Corner radius drawn into the gradient itself, for parents whose clip misses an SVG child. */
  round?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const id = `wash${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // SVG stops are drawn once, so they take the theme's plain strings and redraw when it changes.
  const scheme = useScheme();
  const [x2, y1, y2] = angle === 'diagonal' ? ['1', '0', '1'] : angle === 'up' ? ['0', '1', '0'] : angle === 'across' ? ['1', '0', '0'] : ['0', '0', '1'];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={y1} x2={x2} y2={y2}>
            <Stop offset="0" stopColor={resolve(from, scheme)} />
            <Stop offset="1" stopColor={resolve(to, scheme)} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" rx={round} ry={round} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

type LippedProps = Omit<PressableProps, 'style' | 'children'> & {
  face: ColorValue;
  /** The colour of the lip under the face. */
  edge: ColorValue;
  /** How far the face stands above its lip. */
  depth?: number;
  round?: number;
  /** Extra styles for the face: padding, border, layout of its children. */
  faceStyle?: StyleProp<ViewStyle>;
  /** Placement among siblings: margin, flex, width. */
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * The chunky control: a face standing on a darker lip of the same shape. Under
 * the finger the face presses down onto the lip; it springs back on release.
 */
export function Lipped({ face, edge, depth = lip, round = radius.full, faceStyle, style, children, disabled, onPressIn, onPressOut, ...rest }: LippedProps) {
  const press = useAnimatedValue(0);
  const to = (toValue: number) => Animated.spring(press, { toValue, friction: 7, tension: 320, useNativeDriver: true }).start();
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      style={[{ paddingBottom: depth }, style]}
      onPressIn={(event) => {
        to(1);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        to(0);
        onPressOut?.(event);
      }}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { top: depth, borderRadius: round, backgroundColor: edge }]} />
      <Animated.View
        style={[
          { borderRadius: round, backgroundColor: face, overflow: 'hidden' },
          faceStyle,
          { transform: [{ translateY: press.interpolate({ inputRange: [0, 1], outputRange: [0, depth] }) }] },
        ]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  /**
   * primary: the near-black action. go: the action in the subject's colour.
   * outline: its quieter white partner. text: a way out, with no body.
   */
  kind?: 'primary' | 'go' | 'outline' | 'text';
  /** The colour of a go button; emerald unless the subject says otherwise. */
  tone?: HueName;
  /** On a night screen: primary turns white. */
  night?: boolean;
  symbol?: SFSymbol;
  small?: boolean;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, kind = 'primary', tone = 'emerald', night, symbol, small, disabled, busy, accessibilityHint, style }: ButtonProps) {
  const off = disabled || busy;
  const height = small ? 40 : 48;
  if (kind === 'text') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        hitSlop={8}
        onPress={() => {
          feel.select();
          onPress();
        }}
        style={({ pressed }) => [styles.textButton, { opacity: pressed ? 0.5 : off ? 0.4 : 1 }, style]}>
        <Txt variant="label" tone={night ? 'nightText' : 'text'} style={styles.buttonLabel}>
          {label}
        </Txt>
      </Pressable>
    );
  }
  const ramp = hue[tone];
  const [face, edge, ink] = off
    ? [night ? color.nightSurface : color.disabled, night ? color.nightSurface : color.disabled, night ? color.nightMuted : color.onDisabled]
    : kind === 'go'
      ? [ramp.solid, ramp.deep, ramp.ink]
      : kind === 'outline'
        ? night
          ? [color.night, color.nightLine, color.nightText]
          : [color.raised, color.hairline, color.text]
        : night
          ? [color.nightAction, color.nightActionLip, color.nightOnAction]
          : [color.action, color.actionLip, color.onAction];
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={() => {
        feel.press();
        onPress();
      }}
      face={face}
      edge={edge}
      depth={off ? 0 : lip}
      // A button that cannot be pressed yet sits where a pressed one would: flat, with no lip.
      style={[off && { paddingTop: lip }, style]}
      faceStyle={[
        styles.button,
        { minHeight: height },
        kind === 'outline' && !off && { borderWidth: outline, borderColor: night ? color.nightLine : color.hairline },
      ]}>
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <View style={styles.buttonRow}>
          {symbol ? <SymbolView accessible={false} name={symbol} size={17} weight="semibold" tintColor={ink} /> : null}
          <Txt variant="label" style={[styles.buttonLabel, { color: ink }, small && { fontSize: 15 }]}>
            {label}
          </Txt>
        </View>
      )}
    </Lipped>
  );
}

/**
 * The top of a pushed screen: a back chevron (or a close X) at the left and the
 * title centred in bold, like the reference's settings pages.
 */
export function NavBar({ title, onBack, close, right }: { title?: string; onBack: () => void; close?: boolean; right?: ReactNode }) {
  return (
    <View style={styles.navBar}>
      <View style={styles.navSide}>
        <IconButton symbol={close ? 'xmark' : 'chevron.left'} label={close ? 'Close' : 'Back'} onPress={onBack} />
      </View>
      {title ? (
        <Txt variant="label" style={styles.navTitle} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Txt>
      ) : (
        <View style={styles.flexOne} />
      )}
      <View style={[styles.navSide, styles.navRight]}>{right}</View>
    </View>
  );
}

/** A 44-point glyph for the corners of a screen: close, back, settings. No body, like the reference's X. */
export function IconButton({
  symbol,
  label,
  onPress,
  night,
  ring,
}: {
  symbol: SFSymbol;
  label: string;
  onPress: () => void;
  night?: boolean;
  /** Draw it as an outlined white circle, for a control that floats over content. */
  ring?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.icon, ring && styles.iconRing, { opacity: pressed ? 0.45 : 1 }]}>
      <SymbolView accessible={false} name={symbol} size={ring ? 18 : 20} weight="semibold" tintColor={night ? color.nightText : color.text} />
    </Pressable>
  );
}

type CardProps = ViewProps & {
  /** A wash of the subject's colour, for a card that belongs to one kind of work. */
  tint?: HueName;
  /** On a night screen. */
  night?: boolean;
  children: ReactNode;
};

/** A white card with a 2-pt outline and a slightly heavier bottom edge. */
export function Card({ tint, night, style, children, ...rest }: CardProps) {
  return (
    <View
      {...rest}
      style={[
        styles.card,
        tint && { backgroundColor: hue[tint].wash, borderColor: hue[tint].bright },
        night && { backgroundColor: color.nightSurface, borderColor: color.nightLine },
        style,
      ]}>
      {children}
    </View>
  );
}

/** A large white sheet of content that nearly fills the width. */
export function Panel({ style, children, ...rest }: ViewProps & { children: ReactNode }) {
  return (
    <View {...rest} style={[styles.panel, style]}>
      {children}
    </View>
  );
}

/** A pressable card that presses down onto its own bottom edge. */
export function PressCard({
  onPress,
  label,
  hint,
  tint,
  selected,
  style,
  faceStyle,
  children,
}: {
  onPress: () => void;
  label: string;
  hint?: string;
  tint?: HueName;
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
  faceStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const ramp = tint ? hue[tint] : null;
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={ramp && selected ? ramp.wash : color.raised}
      edge={ramp && selected ? ramp.base : color.hairline}
      round={radius.card}
      style={style}
      faceStyle={[styles.pressCard, { borderColor: ramp && selected ? ramp.base : color.hairline }, faceStyle]}>
      {children}
    </Lipped>
  );
}

/**
 * An option tile: borderless pale grey, taking a soft gradient of its colour
 * when chosen. The reference's onboarding grid and rating choices.
 */
export function Tile({
  onPress,
  label,
  hint,
  selected,
  tone = 'emerald',
  role = 'radio',
  style,
  children,
}: {
  onPress: () => void;
  label: string;
  hint?: string;
  selected?: boolean;
  tone?: HueName;
  role?: 'radio' | 'checkbox' | 'button';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const ramp = hue[tone];
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={role === 'button' ? undefined : { selected: !!selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.surface}
      edge={selected ? ramp.bright : color.tileLip}
      depth={2}
      round={radius.tile}
      style={style}
      faceStyle={styles.tile}>
      {selected ? <Wash from={color.tileChosen} to={ramp.chosen} angle="diagonal" /> : <Wash from={color.tileFrom} to={color.tileTo} />}
      {children}
    </Lipped>
  );
}

/**
 * A chunky key-cap chip: white, outlined, standing on a grey lip, its label in
 * the hue's colour. The reference's program blocks; here, passages and pages that open their juz.
 */
export function KeyChip({ label, onPress, hint, tone = 'blue' }: { label: string; onPress: () => void; hint?: string; tone?: HueName }) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      round={10}
      faceStyle={styles.keyChip}>
      <Txt variant="label" style={[styles.keyLabel, { color: hue[tone].text }]}>
        {label}
      </Txt>
    </Lipped>
  );
}

/** A big figure beside a small label, in an outlined pill: "4 / day streak". */
export function StatChip({
  value,
  label,
  tone,
  onPress,
  accessibilityLabel,
}: {
  value: string;
  label: string;
  tone?: HueName;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const body = (
    <>
      <Txt variant="title" tone={tone} style={styles.statValue}>
        {value}
      </Txt>
      <Txt variant="micro" tone="muted" style={styles.statLabel}>
        {label}
      </Txt>
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? `${value} ${label}`} style={[styles.stat, styles.statFace]}>
        {body}
      </View>
    );
  }
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${value} ${label}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={color.raised}
      edge={color.hairline}
      depth={3}
      faceStyle={[styles.stat, styles.statFace]}>
      {body}
    </Lipped>
  );
}

const styles = StyleSheet.create({
  navBar: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.s },
  navSide: { width: 52, alignItems: 'flex-start' },
  navRight: { alignItems: 'flex-end' },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontFamily: 'HankenGrotesk_700Bold' },
  flexOne: { flex: 1 },
  button: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  buttonLabel: { fontSize: 17, fontFamily: 'HankenGrotesk_700Bold' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  iconRing: { backgroundColor: color.raised, borderWidth: outline, borderColor: color.hairline },
  card: {
    borderRadius: radius.card,
    padding: space.l,
    backgroundColor: color.raised,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
    borderColor: color.hairline,
  },
  panel: {
    borderRadius: radius.panel,
    padding: space.xl,
    backgroundColor: color.raised,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
    borderColor: color.hairline,
  },
  pressCard: { borderWidth: outline, padding: space.l },
  tile: { minHeight: 96, padding: space.l, alignItems: 'center', justifyContent: 'center' },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingLeft: space.l, paddingRight: space.xl, borderRadius: radius.full },
  statFace: { backgroundColor: color.raised, borderWidth: outline, borderColor: color.hairline },
  keyChip: { minHeight: 40, paddingHorizontal: space.m, justifyContent: 'center', borderWidth: outline, borderColor: color.hairline },
  keyLabel: { fontFamily: 'HankenGrotesk_700Bold' },
  statValue: { fontSize: 24, lineHeight: 28 },
  statLabel: { maxWidth: 84 },
});
