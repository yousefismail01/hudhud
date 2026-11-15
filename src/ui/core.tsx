import * as Haptics from 'expo-haptics';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { PressScale } from '@/components/motion';
import { color, hue, type HueName, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The app's touch vocabulary. Each never throws: a device without haptics just stays quiet. */
export const feel = {
  select: () => void Haptics.selectionAsync().catch(() => {}),
  press: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  commit: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

type ButtonProps = {
  label: string;
  onPress: () => void;
  /** primary: the one white action. outline: its quieter partner. text: a way out. */
  kind?: 'primary' | 'outline' | 'text';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, kind = 'primary', disabled, busy, style }: ButtonProps) {
  const off = disabled || busy;
  return (
    <View style={style}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={() => {
          feel.press();
          onPress();
        }}
        style={[
          styles.button,
          kind === 'primary' && { backgroundColor: color.action },
          kind === 'outline' && { borderWidth: 1, borderColor: color.faint },
          kind === 'text' && styles.buttonText,
          disabled && { opacity: 0.35 },
        ]}>
        {busy ? (
          <ActivityIndicator color={kind === 'primary' ? color.onAction : color.text} />
        ) : (
          <Txt variant="label" tone={kind === 'primary' ? 'onAction' : 'text'} style={styles.buttonLabel}>
            {label}
          </Txt>
        )}
      </PressScale>
    </View>
  );
}

/** A round 44-point control for the corners of a screen: close, back, settings. */
export function IconButton({ symbol, label, onPress }: { symbol: SFSymbol; label: string; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.icon}>
      <SymbolView name={symbol} size={17} weight="medium" tintColor={color.text} />
    </PressScale>
  );
}

type CardProps = ViewProps & {
  /** A faint wash of the subject's colour, as if its light fell on the card. */
  tint?: HueName;
  children: ReactNode;
};

export function Card({ tint, style, children, ...rest }: CardProps) {
  return (
    <View {...rest} style={[styles.card, { backgroundColor: tint ? hue[tint].wash : color.surface }, style]}>
      {children}
    </View>
  );
}

/** A large sheet of content that nearly fills the width. */
export function Panel({ style, children, ...rest }: ViewProps & { children: ReactNode }) {
  return (
    <View {...rest} style={[styles.panel, style]}>
      {children}
    </View>
  );
}

/** A big serif figure beside a small two-line label: "4 / day streak". */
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
      <Txt variant="micro" style={styles.statLabel}>
        {label}
      </Txt>
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? `${value} ${label}`} style={styles.stat}>
        {body}
      </View>
    );
  }
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${value} ${label}`}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.stat}>
      {body}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 56, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl },
  buttonText: { minHeight: 44 },
  buttonLabel: { fontSize: 16 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.hairline,
  },
  card: { borderRadius: radius.card, padding: space.l },
  panel: { borderRadius: radius.panel, padding: space.xl, backgroundColor: color.surface },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 56,
    paddingLeft: space.l,
    paddingRight: space.xl,
    borderRadius: radius.full,
    backgroundColor: color.surface,
  },
  statValue: { fontSize: 28, lineHeight: 32 },
  statLabel: { maxWidth: 72 },
});
