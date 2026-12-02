import { type ReactNode, useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  useAnimatedValue,
  type ViewStyle,
} from 'react-native';

let reduceMotionNow = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((on) => (reduceMotionNow = on))
  .catch(() => {});

/** Whether the reciter has asked iOS to Reduce Motion. Entrances and loops are skipped when it is on. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(reduceMotionNow);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        reduceMotionNow = on;
        if (live) setReduced(on);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
      reduceMotionNow = on;
      setReduced(on);
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/** Content that fades and rises into place when it first appears. Stagger with `delay`. */
export function Rise({ delay = 0, distance = 18, style, children }: { delay?: number; distance?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const value = useAnimatedValue(reduceMotionNow ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    Animated.timing(value, { toValue: 1, duration: 520, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [value, delay, reduced]);
  return (
    <Animated.View
      style={[
        style,
        { opacity: value, transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] },
      ]}>
      {children}
    </Animated.View>
  );
}

/** Content that springs up from nothing, for the one large shape on a screen. */
export function Pop({ delay = 0, style, children }: { delay?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const value = useAnimatedValue(reduceMotionNow ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      value.setValue(1);
      return;
    }
    Animated.spring(value, { toValue: 1, delay, friction: 6, tension: 60, useNativeDriver: true }).start();
  }, [value, delay, reduced]);
  return (
    <Animated.View
      style={[style, { opacity: value.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scale: value }] }]}>
      {children}
    </Animated.View>
  );
}

type PressScaleProps = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; children: ReactNode };

/** Style keys that place the control among its siblings, so they belong on the outer Pressable. */
const PLACEMENT = [
  'flexBasis', 'alignSelf', 'position', 'top', 'right', 'bottom', 'left', 'start', 'end', 'zIndex',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginHorizontal', 'marginVertical', 'marginStart', 'marginEnd',
] as const;

/**
 * Splits a style between the Pressable, which is what the parent lays out, and
 * the scaling view inside it. Without this, `flex: 1` or a percentage width
 * given to a PressScale lands on the inner view and has nothing to fill.
 */
function splitStyle(style: StyleProp<ViewStyle>): [ViewStyle, ViewStyle] {
  const inner: Record<string, unknown> = { ...(StyleSheet.flatten(style) ?? {}) };
  const outer: Record<string, unknown> = {};
  for (const key of PLACEMENT) {
    if (inner[key] !== undefined) {
      outer[key] = inner[key];
      delete inner[key];
    }
  }
  // The Pressable takes the share of the row or column. The inner view grows to
  // fill it but keeps its content size as a basis (flex: 1 alone would give it a
  // zero basis and collapse it whenever the Pressable is sized by its content).
  for (const key of ['flex', 'flexGrow', 'flexShrink'] as const) {
    if (inner[key] !== undefined) outer[key] = inner[key];
  }
  if (typeof inner.flex === 'number') {
    if (inner.flex > 0 && inner.flexGrow === undefined) inner.flexGrow = inner.flex;
    delete inner.flex;
  }
  // A percentage is of the parent, so it sizes the Pressable and the inner view fills it.
  for (const key of ['width', 'height'] as const) {
    if (typeof inner[key] === 'string') {
      outer[key] = inner[key];
      inner[key] = '100%';
    }
  }
  return [outer as ViewStyle, inner as ViewStyle];
}

/** A pressable that gives under the finger and springs back. */
export function PressScale({ style, children, onPressIn, onPressOut, ...rest }: PressScaleProps) {
  const scale = useAnimatedValue(1);
  const [outer, inner] = splitStyle(style);
  const to = (toValue: number) => Animated.spring(scale, { toValue, friction: 5, tension: 220, useNativeDriver: true }).start();
  return (
    <Pressable
      {...rest}
      style={outer}
      onPressIn={(event) => {
        to(0.95);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        to(1);
        onPressOut?.(event);
      }}>
      <Animated.View style={[inner, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export type Hue = 'emerald' | 'gold' | 'blue' | 'amber';

export const HUES: Record<Hue, { light: string; mid: string; deep: string }> = {
  emerald: { light: '#A6F7DA', mid: '#34D3A6', deep: '#0A7D5E' },
  gold: { light: '#FFF0B8', mid: '#F2C94C', deep: '#C27C1C' },
  blue: { light: '#B9D2FF', mid: '#6C8CFF', deep: '#3B3FD0' },
  amber: { light: '#FFD0A8', mid: '#FF8A4C', deep: '#D7392B' },
};

/** The share of a Blob's box that its disc fills; the rest is halo. */
export const ORB_DISC = 0.64;
