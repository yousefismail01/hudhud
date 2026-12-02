import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { type ReactNode, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Easing, Keyboard, Modal, PanResponder, Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, useAnimatedValue, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { spokenText } from '@/lib/labels';
import { sheetGate, sheetId } from '@/lib/sheet-gate';
import { feel, Lipped } from '@/ui/core';
import { CloseButton } from '@/ui/header';
import { color, hue, type HueName, margin, motion, outline, radius, space, useLines, opacity } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

type SheetProps = {
  visible: boolean;
  title: string;
  message?: string;
  onClose: () => void;
  /** The sheet holds a text field: it rides up with the keyboard. */
  keyboard?: boolean;
  /** The sheet can grow: pulled up it grows (`onExpand(true)`); pulled down it shrinks and, once small, closes. */
  onExpand?: (expand: boolean) => void;
  expanded?: boolean;
  /**
   * A small label over the title in a kind's colour (a task's sheet: "Old review" over "Al-Mulk"). With it the title
   * is the sheet's subject, drawn larger, and the line under it reads as part of the subject.
   */
  kicker?: { label: string; tone: HueName };
  /** The content may be taller than the screen: it scrolls under the fixed header, the sheet held below the status bar. */
  scroll?: boolean;
  children: ReactNode;
};

/**
 * A sheet that rises over the dimmed screen: a title, a line, the choices, and
 * an "×" to close. Tapping the dimmed screen closes it too, and so does pulling
 * it down: it follows the finger and settles with a spring, as iOS's sheets do
 * (docs/IOS_NATIVE_STANDARDS.md).
 */
export function Sheet({ visible: asked, title, message, onClose, keyboard, onExpand, expanded, kicker, scroll, children }: SheetProps) {
  // A sheet is a native modal over the whole window, not part of its screen: left open while another
  // screen is pushed (a link, a notification's tap, a row that navigates), it stayed over the new screen,
  // and outlived its own screen once that was removed. So it is shown only while its screen is focused;
  // it closes as the screen is covered and rises again on return. Outside a navigator (the root's
  // sheets) there is no focus to follow.
  const focused = use(IsFocusedContext) ?? true;
  const visible = asked && focused;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const scroller = useRef<ScrollViewInstance | null>(null);
  // Measured sizes, kept aside (not state: scrolling redraws nothing); each opening may flash the indicator again.
  const sizes = useRef({ box: 0, content: 0, flashed: false });
  useEffect(() => {
    if (!visible) sizes.current.flashed = false;
  }, [visible]);
  const overflow = (next: { box?: number; content?: number }) => {
    const now = Object.assign(sizes.current, next);
    if (!now.flashed && now.box > 0 && now.content > now.box + 1) {
      now.flashed = true;
      scroller.current?.flashScrollIndicators();
    }
  };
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

  // Where the sheet is: 0 open, its own height closed (measured, so a short sheet does not start far below the
  // screen and a tall one is never partly on it). Under Reduce Motion it does not slide: it fades (`fade`).
  const reduced = useReducedMotion();
  const [height, setHeight] = useState(0);
  const y = useAnimatedValue(OFFSCREEN);
  const fade = useAnimatedValue(reduced ? 0 : 1);
  const placed = useRef(false);
  // Slides (or fades) the sheet away from wherever it is, then lets go of the modal. Also what a drag hands back to
  // when the sheet was closed under the finger: a close interrupted by a touch must still finish, or the modal would
  // stay up, unseen, holding the sheet gate.
  const leave = () => {
    const gone = ({ finished }: { finished: boolean }) => {
      if (finished) setMounted(false);
    };
    if (reduced) Animated.timing(fade, { toValue: 0, duration: motion.sheetOut, useNativeDriver: true }).start(gone);
    else Animated.timing(y, { toValue: height || OFFSCREEN, duration: motion.sheetOut, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(gone);
  };
  const latest = useRef({ visible, height, expanded, reduced, onExpand, onClose, leave });
  useEffect(() => {
    latest.current = { visible, height, expanded, reduced, onExpand, onClose, leave };
  });
  useEffect(() => {
    if (!mounted) placed.current = false;
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      // Opening waits for the measure; once placed, a change of height (content that steps) moves nothing.
      if (!height) return;
      if (reduced) {
        y.setValue(0);
        if (!placed.current) fade.setValue(0);
        Animated.timing(fade, { toValue: 1, duration: motion.sheetOut, useNativeDriver: true }).start();
        placed.current = true;
        return;
      }
      fade.setValue(1);
      if (!placed.current) y.setValue(height);
      placed.current = true;
      // A spring, as iOS's own sheets: quick, no overshoot, and it starts from wherever the sheet is (reopened mid-close, or let go mid-drag).
      Animated.spring(y, { toValue: 0, ...SHEET_SPRING, useNativeDriver: true }).start();
      return;
    }
    latest.current.leave();
    // `leave` reads the same height and setting this effect runs on.
  }, [visible, mounted, height, reduced, y, fade]);

  // The sheet follows the finger by its top (the grabber, title and line): pulled down past a third of itself, or
  // flicked, it closes (an expanded one shrinks first); let go sooner, it springs back. Pulled up it does not move, but
  // a sheet that can grow (`onExpand`) grows. Only the top drags: many sheets hold a list that scrolls, and a drag
  // taken over the list would fight its scrolling.
  const drag = useMemo(() => {
    // Where the sheet was when the finger took it.
    const grab = { from: 0, ready: false };
    // Back in place; or, closed meanwhile (by the screen, or by losing focus), on its way out as it was. Reduce Motion: no spring.
    const settle = () => {
      const now = latest.current;
      if (!now.visible) return now.leave();
      if (now.reduced) return y.setValue(0);
      Animated.spring(y, { toValue: 0, ...SHEET_SPRING, useNativeDriver: true }).start();
    };
    // `latest` is read only inside the gesture's callbacks, never while rendering: the responder is made once, so a
    // re-render mid-drag cannot replace it under the finger.
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      // Not once it is closing: a sheet on its way out is not picked up again.
      onMoveShouldSetPanResponder: (_e, g) => latest.current.visible && Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderGrant: () => {
        // Where it is comes back a moment later (the value lives on the native side): until then it does not move,
        // so a sheet caught mid-flight never jumps.
        grab.ready = false;
        y.stopAnimation((at) => {
          grab.from = at;
          grab.ready = true;
        });
      },
      onPanResponderMove: (_e, g) => {
        if (grab.ready) y.setValue(Math.max(0, grab.from + g.dy));
      },
      onPanResponderRelease: (_e, g) => {
        const now = latest.current;
        if (!now.visible) return settle();
        const far = grab.from + g.dy > (now.height || OFFSCREEN) / 3 || g.vy > 0.8;
        if (now.onExpand && g.dy < -30) now.onExpand(true);
        if (!far) return settle();
        if (now.onExpand && now.expanded) {
          now.onExpand(false);
          return settle();
        }
        now.onClose();
        // A screen that keeps it open (nothing closed it) gets it back in place.
        requestAnimationFrame(() => {
          if (latest.current.visible) settle();
        });
      },
      onPanResponderTerminate: settle,
    });
  }, [y]);

  const dim = Animated.multiply(fade, y.interpolate({ inputRange: [0, height || OFFSCREEN], outputRange: [1, 0], extrapolate: 'clamp' }));
  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose} onDismiss={() => sheetGate.closed(id)}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: dim }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}
        style={[
          styles.sheet,
          kicker && styles.sheetSubject,
          { paddingBottom: Math.max(insets.bottom, space.l) + space.s },
          scroll && { maxHeight: windowHeight - insets.top - space.l },
          { opacity: fade, transform: [{ translateY: Animated.add(y, lift) }] },
        ]}>
        <View {...drag.panHandlers} style={styles.top}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <View style={[styles.headText, kicker && styles.headSubject]}>
              {kicker ? (
                // Said once, inside the heading's label: hidden here so VoiceOver does not say the kind twice.
                <Txt variant="micro" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.kicker, { color: hue[kicker.tone].text }]}>
                  {kicker.label}
                </Txt>
              ) : null}
              <Txt variant={kicker ? 'heading' : 'title'} accessibilityRole="header" accessibilityLabel={kicker ? `${kicker.label}, ${spokenText(title)}` : undefined} style={kicker ? undefined : styles.title}>
                {title}
              </Txt>
              {message ? (
                <Txt variant="body" tone="muted">
                  {message}
                </Txt>
              ) : null}
            </View>
            <CloseButton onClose={onClose} />
          </View>
        </View>
        {scroll ? (
          // More below the fold is shown as iOS shows it: the indicator, flashed once when the content first overflows.
          <ScrollView
            ref={scroller}
            style={styles.scroller}
            contentContainerStyle={[styles.choices, styles.scrolled]}
            bounces={false}
            scrollsToTop={false}
            onLayout={(e) => overflow({ box: e.nativeEvent.layout.height })}
            onContentSizeChange={(_, h) => overflow({ content: h })}>
            {children}
          </ScrollView>
        ) : (
          <View style={styles.choices}>{children}</View>
        )}
      </Animated.View>
    </Modal>
  );
}

/** Before the sheet is measured: far enough below that nothing shows. */
const OFFSCREEN = 2000;
/** Critically damped, about a quarter of a second: quick (the owner's wish) with no bounce. */
const SHEET_SPRING = { stiffness: 520, damping: 46, mass: 1, overshootClamping: true, restDisplacementThreshold: 0.5, restSpeedThreshold: 0.5 } as const;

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
  // The part that drags: it reaches up to the sheet's top edge and out to its sides, so the pull has a generous hold.
  top: { marginTop: -space.xl, paddingTop: space.xl, marginHorizontal: -margin.screen, paddingHorizontal: margin.screen },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  headText: { flex: 1, gap: space.xs, paddingTop: space.s },
  // A subject (with a kicker): the label sits close over its title, the line under it close too.
  headSubject: { gap: space.xxs, paddingTop: space.xs },
  kicker: { fontFamily: face.semibold },
  // A subject's sheet keeps its parts closer: the header and the content read as one.
  sheetSubject: { gap: space.m },
  // Out to the sheet's edges, so a raised button's lip and a list's outline are never clipped by the scroller.
  scroller: { flexGrow: 0, flexShrink: 1, marginHorizontal: -margin.screen },
  scrolled: { paddingHorizontal: margin.screen, paddingBottom: space.xxs },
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
  off: { opacity: opacity.disabled },
  choiceLabel: { fontSize: 16, fontFamily: 'HankenGrotesk_700Bold' },
});
