import { type ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { feel, IconButton, Lipped } from '@/ui/core';
import { color, hue, margin, outline, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type SheetProps = {
  visible: boolean;
  title: string;
  message?: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A sheet that rises over the dimmed screen: a title, a line, the choices, and
 * an "×" to close. Tapping the dimmed screen closes it too.
 */
export function Sheet({ visible, title, message, onClose, children }: SheetProps) {
  const insets = useSafeAreaInsets();
  const rise = useAnimatedValue(0);
  // Stay mounted while sliding away, so closing animates instead of vanishing.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    Animated.timing(rise, {
      toValue: visible ? 1 : 0,
      duration: visible ? 320 : 220,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, mounted, rise]);

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: rise }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          { paddingBottom: Math.max(insets.bottom, space.l) + space.s },
          { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [520, 0] }) }] },
        ]}>
        <View style={styles.grabber} />
        <View style={styles.head}>
          <View style={styles.headText}>
            <Txt variant="title" accessibilityRole="header" style={styles.title}>
              {title}
            </Txt>
            {message ? (
              <Txt variant="body" tone="muted">
                {message}
              </Txt>
            ) : null}
          </View>
          <IconButton symbol="xmark" label="Close" onPress={onClose} />
        </View>
        <View style={styles.choices}>{children}</View>
      </Animated.View>
    </Modal>
  );
}

type ChoiceProps = {
  label: string;
  onPress: () => void;
  /** The current answer: drawn white, as a chosen answer is everywhere. */
  selected?: boolean;
  /** Removes something: outlined in coral. */
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
};

/** One answer in a sheet or a question screen: a full-width outlined pill that turns white when chosen. */
export function Choice({ label, onPress, selected, danger, disabled, hint }: ChoiceProps) {
  return (
    <Lipped
      accessibilityRole="button"
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityState={{ selected: !!selected, disabled }}
      disabled={disabled}
      onPress={() => {
        feel.select();
        onPress();
      }}
      face={selected ? hue.emerald.wash : color.raised}
      edge={selected ? hue.emerald.base : color.hairline}
      depth={3}
      round={radius.tile}
      style={disabled && styles.off}
      faceStyle={[styles.choice, selected && styles.chosen]}>
      <Txt variant="label" tone={selected ? 'emerald' : danger ? 'coral' : 'text'} style={styles.choiceLabel}>
        {label}
      </Txt>
      {hint ? (
        <Txt variant="caption" tone={selected ? 'emerald' : 'muted'}>
          {hint}
        </Txt>
      ) : null}
    </Lipped>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(20,16,28,0.42)' },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#DCDAE0', marginTop: -space.m },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.canvas,
    borderTopLeftRadius: radius.panel,
    borderTopRightRadius: radius.panel,
    borderCurve: 'continuous',
    paddingTop: space.xl,
    paddingHorizontal: margin.screen,
    gap: space.xl,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  headText: { flex: 1, gap: space.xs, paddingTop: space.s },
  title: { fontSize: 22, lineHeight: 28 },
  choices: { gap: space.s },
  choice: {
    minHeight: 52,
    borderWidth: outline,
    borderColor: color.hairline,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.l,
  },
  chosen: { borderColor: hue.emerald.base },
  off: { opacity: 0.35 },
  choiceLabel: { fontSize: 16, fontFamily: 'HankenGrotesk_700Bold' },
});
