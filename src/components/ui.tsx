import {
  ActivityIndicator,
  StyleSheet,
  Text,
  type TextProps,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

import { Serif, Spacing, type ThemeColor } from '@/constants/theme';
import { PressScale } from '@/components/motion';
import { useTheme } from '@/hooks/use-theme';

type TProps = TextProps & {
  /** largeTitle 34 · title 22 · headline 17 semibold · body 15 · caption 13 */
  type?: 'largeTitle' | 'title' | 'headline' | 'body' | 'caption';
  color?: ThemeColor;
  bold?: boolean;
};

/** Text at the app's five sizes. The two title sizes are set in the serif face. */
export function T({ type = 'body', color, bold, style, ...rest }: TProps) {
  const theme = useTheme();
  const fallback: ThemeColor = type === 'caption' ? 'textSecondary' : 'text';
  return (
    <Text
      style={[styles[type], { color: theme[color ?? fallback] }, bold && styles.bold, style]}
      {...rest}
    />
  );
}

export function Card({ style, ...rest }: ViewProps) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.card }, style]} {...rest} />;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'tinted' | 'plain';
  small?: boolean;
  disabled?: boolean;
  busy?: boolean;
  style?: ViewStyle;
};

export function Button({ label, onPress, variant = 'filled', small, disabled, busy, style }: ButtonProps) {
  return (
    <View style={style}>
      <ButtonFace label={label} onPress={onPress} variant={variant} small={small} disabled={disabled} busy={busy} />
    </View>
  );
}

function ButtonFace({ label, onPress, variant = 'filled', small, disabled, busy }: ButtonProps) {
  const theme = useTheme();
  const background =
    variant === 'filled' ? theme.pill : variant === 'tinted' ? theme.fill : 'transparent';
  const color = variant === 'filled' ? theme.onPill : theme.text;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={[small ? styles.buttonSmall : styles.button, { backgroundColor: background, opacity: disabled ? 0.4 : 1 }]}>
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Text style={[small ? styles.buttonSmallLabel : styles.buttonLabel, { color }]}>{label}</Text>
      )}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  largeTitle: { fontFamily: Serif, fontSize: 32, lineHeight: 38, fontWeight: '500', letterSpacing: -0.4 },
  title: { fontFamily: Serif, fontSize: 23, lineHeight: 29, fontWeight: '500', letterSpacing: -0.2 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 20 },
  caption: { fontSize: 13, lineHeight: 18 },
  bold: { fontWeight: '600' },
  card: { borderRadius: 26, padding: Spacing.four },
  button: {
    minHeight: 54,
    borderRadius: 27,
    paddingHorizontal: Spacing.five,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
  buttonSmall: {
    minHeight: 44,
    borderRadius: 22,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSmallLabel: { fontSize: 15, fontWeight: '600' },
});
