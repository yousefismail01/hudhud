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

import { useGuardedPress } from '@/ui/press-guard';
import { playSound, setSoundsOn, type SoundName } from '@/ui/sound';
import { color, control, hue, type HueName, icon, lip, opacity, outline, radius, resolve, space, useScheme, useLines } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

let hapticsOn = true;
/** The Haptics and Sounds settings, from the store. */
export function setFeel(prefs: { haptics: boolean; sounds: boolean }) {
  hapticsOn = prefs.haptics;
  setSoundsOn(prefs.sounds);
}
const buzz = (run: () => Promise<void>) => {
  if (hapticsOn) run().catch(() => {});
};
const light = () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
const medium = () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
const tick = () => buzz(() => Haptics.selectionAsync());
const cheer = () => buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
const soft = () => buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
const pair = (haptic: () => void, sound: SoundName) => () => {
  haptic();
  playSound(sound);
};

/**
 * The app's touch vocabulary: each asks for one piece of feedback and gets the haptic and the
 * sound (ui/sound) that belong together. Each never throws: a device without haptics or sound
 * just stays quiet. Nothing here plays by itself: on the recite and Lock in screens only the
 * reciter's own taps sound while the timer runs, and the rating and rewards come after Done.
 */
export const feel = {
  // Moving around the app is felt, not heard (the owner's choice): tabs, rows, choices, switches and
  // ordinary presses are the haptic alone. Sounds are kept for the recitation and its rewards.
  select: tick,
  press: light,
  commit: medium,
  toggle: tick,
  /** A press whose sound follows on its own (Check, whose rating sound comes once it is saved): the haptic only. */
  hush: light,
  /** A carousel settling on a new page: the tick only, since a page can also move by itself. */
  swipe: tick,
  success: pair(cheer, 'solid'),
  error: pair(() => buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)), 'error'),
  start: pair(light, 'start'),
  pause: pair(tick, 'pause'),
  done: pair(medium, 'done'),
  /** Lock in's count reaching its target, mid-recitation: the haptic says so, the sound stays a tick. */
  reached: pair(cheer, 'select'),
  /** How a recitation went, once it is saved: warm, neutral, or soft and low. Never a buzzer. */
  rated: (rating: 'solid' | 'shaky' | 'weak') =>
    rating === 'solid' ? pair(cheer, 'solid')() : rating === 'shaky' ? pair(medium, 'shaky')() : pair(soft, 'forgot')(),
  task: pair(cheer, 'task'),
  day: pair(cheer, 'day'),
  streak: pair(cheer, 'streak'),
  freeze: pair(cheer, 'freeze'),
  level: pair(cheer, 'level'),
  khatm: pair(cheer, 'khatm'),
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
  /** A stepper: every press goes (others ignore a second press within a moment, lib/press-gap). */
  repeat?: boolean;
};

/**
 * The chunky control: a face standing on a darker lip of the same shape. Under
 * the finger the face presses down onto the lip; it springs back on release.
 */
export function Lipped({ face, edge, depth = lip, round = radius.full, faceStyle, style, children, disabled, onPressIn, onPressOut, onPress, repeat, ...rest }: LippedProps) {
  const press = useAnimatedValue(0);
  // One press per tap (lib/press-gap), unless the control is a stepper.
  const guarded = useGuardedPress(onPress, repeat);
  const to = (toValue: number) => Animated.spring(press, { toValue, friction: 7, tension: 320, useNativeDriver: true }).start();
  return (
    <Pressable
      {...rest}
      onPress={guarded}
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
  /** The text kind only: how far its label grows with the phone’s text size, kept to one line, where the layout cannot grow (Today’s quiet row). */
  maxScale?: number;
  onPress: () => void;
  /**
   * primary: the near-black action. go: the action in the subject's colour.
   * outline: its quieter white partner. text: a way out, with no body.
   * accent: a flat light-teal face with dark words (the memorization picker's Apply and Continue).
   * reading: the same in lavender, reading's colour (khatm's Start and Continue reading).
   * destructive: the go button in coral, for an action that removes something (confirm or undo it).
   */
  kind?: 'primary' | 'go' | 'outline' | 'text' | 'accent' | 'reading' | 'destructive';
  /** The colour of a go button; emerald unless the subject says otherwise. */
  tone?: HueName;
  /** On a night screen: primary turns white. */
  night?: boolean;
  symbol?: SFSymbol;
  small?: boolean;
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
  /** The feedback the press gives, when it is not the usual tap (a timer's start, Done): one of `feel`. */
  feedback?: () => void;
  /** A stepper: every press goes (others ignore a second press within a moment, lib/press-gap). */
  repeat?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, kind = 'primary', tone = 'emerald', night, symbol, small, disabled, busy, accessibilityHint, feedback, repeat, maxScale, style }: ButtonProps) {
  const lines = useLines();
  const off = disabled || busy;
  // The text kind is its own Pressable: guarded here, as Lipped guards the rest.
  const textPress = useGuardedPress(() => {
    (feedback ?? feel.select)();
    onPress();
  }, repeat);
  // The flat kinds commit, as the lavender and teal actions they replace did.
  const flatPress = useGuardedPress(() => {
    (feedback ?? feel.commit)();
    onPress();
  }, repeat);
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
        onPress={textPress}
        style={({ pressed }) => [styles.textButton, { opacity: pressed ? 0.5 : off ? 0.4 : 1 }, style]}>
        <Txt variant="label" tone={night ? 'nightText' : 'text'} style={styles.buttonLabel} maxFontSizeMultiplier={maxScale} numberOfLines={maxScale ? 1 : undefined} adjustsFontSizeToFit={!!maxScale}>
          {label}
        </Txt>
      </Pressable>
    );
  }
  if (kind === 'accent' || kind === 'reading') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={flatPress}
        style={({ pressed }) => [
          styles.flatButton,
          { minHeight: small ? control.small : control.button, backgroundColor: off ? color.disabled : kind === 'reading' ? hue.violet.bright : hue.emerald.bright },
          pressed && { opacity: opacity.pressedFace },
          style,
        ]}>
        {busy ? (
          <ActivityIndicator color={off ? color.onDisabled : color.onArt} />
        ) : (
          <View style={styles.buttonRow}>
            {symbol ? <SymbolView accessible={false} name={symbol} size={icon.s} weight="semibold" tintColor={off ? color.onDisabled : color.onArt} /> : null}
            <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.buttonLabel, { color: off ? color.onDisabled : color.onArt }, small && { fontSize: 15 }]}>
              {label}
            </Txt>
          </View>
        )}
      </Pressable>
    );
  }
  const ramp = hue[kind === 'destructive' ? 'coral' : tone];
  const [face, edge, ink] = off
    ? [night ? color.nightSurface : color.disabled, night ? color.nightSurface : color.disabled, night ? color.nightMuted : color.onDisabled]
    : kind === 'go' || kind === 'destructive'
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
      repeat={repeat}
      onPress={() => {
        (feedback ?? feel.press)();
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
        kind === 'outline' && !off && { borderWidth: outline, borderColor: night ? lines.nightLine : lines.hairline },
      ]}>
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <View style={styles.buttonRow}>
          {symbol ? <SymbolView accessible={false} name={symbol} size={17} weight="semibold" tintColor={ink} /> : null}
          {/* A button's words never wrap (copy: 1–3 words); where room is short they shrink a little instead. */}
          <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.buttonLabel, { color: ink }, small && { fontSize: 15 }]}>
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
  repeat,
}: {
  symbol: SFSymbol;
  label: string;
  onPress: () => void;
  /** A stepper: every press goes (others ignore a second press within a moment, lib/press-gap). */
  repeat?: boolean;
  night?: boolean;
  /** Draw it as an outlined white circle, for a control that floats over content. */
  ring?: boolean;
}) {
  const lines = useLines();
  const guarded = useGuardedPress(() => {
    feel.select();
    onPress();
  }, repeat);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={guarded}
      style={({ pressed }) => [styles.icon, ring && [styles.iconRing, { borderColor: lines.hairline }], ring && { borderColor: lines.hairline }, { opacity: pressed ? 0.45 : 1 }]}>
      <SymbolView accessible={false} name={symbol} size={ring ? 18 : 20} weight="semibold" tintColor={night ? color.nightText : color.text} />
    </Pressable>
  );
}

/**
 * A round 40-pt header button on a raised face with a hairline (back, close, ⋯ over a page's own header), its touch
 * area 52 pt with the slop. IconButton is the bodiless glyph; this is the one with a body.
 */
export function HeaderButton({ symbol, label, onPress, size = 17 }: { symbol: SFSymbol; label: string; onPress: () => void; /** The glyph's size. */ size?: number }) {
  const lines = useLines();
  const guarded = useGuardedPress(() => {
    feel.select();
    onPress();
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={guarded}
      style={({ pressed }) => [styles.headerButton, { borderColor: lines.hairline }, pressed && { opacity: opacity.pressedFace }]}>
      <SymbolView accessible={false} name={symbol} size={size} weight="semibold" tintColor={color.text} />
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
  const lines = useLines();
  return (
    <View
      {...rest}
      style={[
        [styles.card, { borderColor: lines.hairline }],
        { borderColor: lines.hairline },
        tint && { backgroundColor: hue[tint].wash, borderColor: lines.hue[tint].bright },
        night && { backgroundColor: color.nightSurface, borderColor: lines.nightLine },
        style,
      ]}>
      {children}
    </View>
  );
}

/** A large white sheet of content that nearly fills the width. */
export function Panel({ style, children, ...rest }: ViewProps & { children: ReactNode }) {
  const lines = useLines();
  return (
    <View {...rest} style={[[styles.panel, { borderColor: lines.hairline }], { borderColor: lines.hairline }, style]}>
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
  const lines = useLines();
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
      faceStyle={[styles.pressCard, { borderColor: ramp && selected ? lines.hue[tint ?? 'emerald'].base : lines.hairline }, faceStyle]}>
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
  role = 'choice',
  compact,
  style,
  children,
}: {
  onPress: () => void;
  label: string;
  hint?: string;
  selected?: boolean;
  tone?: HueName;
  /** choice: a tile picked among others, read with its selected state; button: a plain action. */
  role?: 'choice' | 'button';
  /** Less height and padding: tiles that share a row on a screen with more to fit. */
  compact?: boolean;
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
      faceStyle={[styles.tile, compact && styles.tileCompact]}>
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
  const lines = useLines();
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
      faceStyle={[[styles.keyChip, { borderColor: lines.hairline }], { borderColor: lines.hairline }]}>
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
  const lines = useLines();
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
      <View accessible accessibilityLabel={accessibilityLabel ?? `${value} ${label}`} style={[styles.stat, [styles.statFace, { borderColor: lines.hairline }], { borderColor: lines.hairline }]}>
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
      faceStyle={[styles.stat, [styles.statFace, { borderColor: lines.hairline }], { borderColor: lines.hairline }]}>
      {body}
    </Lipped>
  );
}

const styles = StyleSheet.create({
  navBar: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.s },
  navSide: { width: 52, alignItems: 'flex-start' },
  navRight: { alignItems: 'flex-end' },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontFamily: face.bold },
  flexOne: { flex: 1 },
  button: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 },
  flatButton: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, borderRadius: radius.soft, borderCurve: 'continuous' },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  buttonLabel: { fontSize: 17, fontFamily: face.bold },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised, borderWidth: StyleSheet.hairlineWidth },
  iconRing: { backgroundColor: color.raised, borderWidth: outline },
  card: {
    borderRadius: radius.card,
    padding: space.l,
    backgroundColor: color.raised,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
  },
  panel: {
    borderRadius: radius.panel,
    padding: space.xl,
    backgroundColor: color.raised,
    borderWidth: outline,
    borderBottomWidth: outline + 2,
  },
  pressCard: { borderWidth: outline, padding: space.l },
  tile: { minHeight: 96, padding: space.l, alignItems: 'center', justifyContent: 'center' },
  tileCompact: { minHeight: 72, paddingVertical: space.s, paddingHorizontal: space.s },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingLeft: space.l, paddingRight: space.xl, borderRadius: radius.full },
  statFace: { backgroundColor: color.raised, borderWidth: outline },
  keyChip: { minHeight: 40, paddingHorizontal: space.m, justifyContent: 'center', borderWidth: outline },
  keyLabel: { fontFamily: face.bold },
  statValue: { fontSize: 24, lineHeight: 28 },
  statLabel: { maxWidth: 84 },
});
