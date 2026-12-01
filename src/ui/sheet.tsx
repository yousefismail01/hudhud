import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { type ReactNode, use, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Animated, Easing, Keyboard, Modal, PanResponder, Platform, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sheetGate, sheetId } from '@/lib/sheet-gate';
import { feel, IconButton, Lipped } from '@/ui/core';
import { color, hue, margin, outline, radius, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type SheetProps = {
  visible: boolean;
  title: string;
  message?: string;
  onClose: () => void;
  /** The sheet holds a text field: it rides up with the keyboard. */
  keyboard?: boolean;
  /**
   * The sheet can be dragged by its top (the grabber and title): up to grow (`onExpand(true)`), down to shrink and,
   * once small, to close. Without it the top does not drag (most sheets are short).
   */
  onExpand?: (expand: boolean) => void;
  expanded?: boolean;
  children: ReactNode;
};

/**
 * A sheet that rises over the dimmed screen: a title, a line, the choices, and
 * an "×" to close. Tapping the dimmed screen closes it too.
 */
export function Sheet({ visible: asked, title, message, onClose, keyboard, onExpand, expanded, children }: SheetProps) {
  // A sheet is a native modal over the whole window, not part of its screen: left open while another
  // screen is pushed (a link, a notification's tap, a row that navigates), it stayed over the new screen,
  // and outlived its own screen once that was removed. So it is shown only while its screen is focused;
  // it closes as the screen is covered and rises again on return. Outside a navigator (the root's
  // sheets) there is no focus to follow.
  const focused = use(IsFocusedContext) ?? true;
  const visible = asked && focused;
  const insets = useSafeAreaInsets();
  const rise = useAnimatedValue(0);
  const [id] = useState(sheetId);
  // Another sheet still closing holds the gate (lib/sheet-gate): iOS would refuse this one's modal, so it waits.
  const busy = useSyncExternalStore(sheetGate.subscribe, sheetGate.busy);
  // Stay mounted while sliding away, so closing animates instead of vanishing.
  const [mounted, setMounted] = useState(visible && !sheetGate.busy());
  // Opened after the commit, not during render: a sheet closing in the same render marks the gate in its effect.
  useEffect(() => {
    if (!visible || mounted || busy) return;
    const open = setTimeout(() => {
      if (!sheetGate.busy()) setMounted(true);
    }, 0);
    return () => clearTimeout(open);
  }, [visible, mounted, busy]);

  // Closing holds the gate until the modal is gone: dismissed (iOS says when), reopened, or unmounted.
  useEffect(() => {
    if (mounted && !visible) sheetGate.closing(id);
    else if (visible) sheetGate.closed(id);
  }, [id, mounted, visible]);
  useEffect(() => {
    if (mounted) return;
    if (Platform.OS !== 'ios') {
      sheetGate.closed(id);
      return;
    }
    // `onDismiss` frees it; this only guards a dismissal iOS never reports.
    const fallback = setTimeout(() => sheetGate.closed(id), 600);
    return () => clearTimeout(fallback);
  }, [id, mounted]);
  useEffect(() => () => sheetGate.closed(id), [id]);

  // How far the keyboard pushes the sheet up (it covers the sheet's own bottom inset first).
  const lift = useAnimatedValue(0);
  useEffect(() => {
    if (!keyboard || !mounted) return;
    const ios = Platform.OS === 'ios';
    const to = (height: number, duration: number) =>
      Animated.timing(lift, { toValue: -Math.max(0, height - insets.bottom), duration: duration || 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => to(e.endCoordinates.height, e.duration));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', (e) => to(0, e.duration));
    return () => {
      show.remove();
      hide.remove();
      lift.setValue(0);
    };
  }, [keyboard, mounted, lift, insets.bottom]);

  useEffect(() => {
    if (!mounted) return;
    Animated.timing(rise, {
      toValue: visible ? 1 : 0,
      // Quick (owner: a drawer should open at once): long enough to read as rising, never a wait.
      duration: visible ? 200 : 150,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
  }, [visible, mounted, rise]);

  const drag = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => !!onExpand && Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderRelease: (_e, g) => {
          if (!onExpand) return;
          if (g.dy < -30) onExpand(true);
          else if (g.dy > 30) {
            if (expanded) onExpand(false);
            else onClose();
          }
        },
      }),
    [expanded, onExpand, onClose],
  );

  // Dragging the top: a short flick decides (no tracking under the finger, so nothing jumps).
  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose} onDismiss={() => sheetGate.closed(id)}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: rise }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          { paddingBottom: Math.max(insets.bottom, space.l) + space.s },
          { transform: [{ translateY: Animated.add(rise.interpolate({ inputRange: [0, 1], outputRange: [520, 0] }), lift) }] },
        ]}>
        <View {...(onExpand ? drag.panHandlers : {})}>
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
  const lines = useLines();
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
      faceStyle={[styles.choice, { borderColor: selected ? lines.hue.emerald.base : lines.hairline }]}>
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
  dim: { backgroundColor: color.scrim },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.grabber, marginTop: -space.m },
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.l,
  },
  off: { opacity: 0.35 },
  choiceLabel: { fontSize: 16, fontFamily: 'HankenGrotesk_700Bold' },
});
