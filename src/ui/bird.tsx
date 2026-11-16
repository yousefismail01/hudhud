import { createContext, type ReactNode, use, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Animated, Easing, type StyleProp, useAnimatedValue, View, type ViewStyle } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { Hudhud, type HudhudMood } from '@/ui/hudhud';

/**
 * Hudhud lives in exactly one place on a screen. Each screen wraps its content
 * in a BirdStage; every Bird inside asks the stage for the one slot. Only the
 * highest-priority request is drawn (the latest wins a tie), so a sheet that
 * needs him takes him from the page behind it, and a second bird can never be
 * drawn by accident. The others keep their space empty.
 */
type Stage = {
  owner: string | null;
  claim: (id: string, priority: number) => void;
  release: (id: string) => void;
};
const StageContext = createContext<Stage | null>(null);

export function BirdStage({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState<{ id: string; priority: number; at: number }[]>([]);
  const claim = useCallback((id: string, priority: number) => {
    setClaims((list) => [...list.filter((c) => c.id !== id), { id, priority, at: Date.now() + list.length / 1000 }]);
  }, []);
  const release = useCallback((id: string) => setClaims((list) => list.filter((c) => c.id !== id)), []);
  const owner = useMemo(() => {
    if (claims.length === 0) return null;
    return [...claims].sort((a, b) => b.priority - a.priority || b.at - a.at)[0].id;
  }, [claims]);
  if (__DEV__ && claims.length > 1) {
    // Not an error: the stage hides all but one. A hint for whoever adds the next bird.
    console.debug(`BirdStage: ${claims.length} birds asked for the slot; only one is drawn.`);
  }
  const value = useMemo(() => ({ owner, claim, release }), [owner, claim, release]);
  return <StageContext value={value}>{children}</StageContext>;
}

/**
 * Hudhud, placed: with `arrive` he flies in on his wing beat before settling
 * into his mood. With Reduce Motion on he simply appears in the mood (the kit
 * also stills its own bobbing). Decorative unless given a label.
 */
export function Bird({
  mood,
  size,
  arrive = false,
  from = 'above',
  priority = 0,
  style,
  label,
}: {
  mood: HudhudMood;
  size: number;
  arrive?: boolean;
  /** Where the flight starts. */
  from?: 'above' | 'left' | 'right';
  /** A sheet or overlay asks with a higher priority, taking him from the page. */
  priority?: number;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  const stage = use(StageContext);
  const id = useId();
  const reduced = useReducedMotion();
  const [flying, setFlying] = useState(arrive);
  const flight = useAnimatedValue(arrive && !reduced ? 0 : 1);

  const claim = stage?.claim;
  const release = stage?.release;
  useEffect(() => {
    claim?.(id, priority);
    return () => release?.(id);
  }, [claim, release, id, priority]);

  useEffect(() => {
    if (!arrive || reduced) {
      flight.setValue(1);
      return;
    }
    Animated.timing(flight, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => setFlying(false));
  }, [arrive, reduced, flight]);

  if (__DEV__ && !stage) console.warn('Bird rendered outside a BirdStage: wrap the screen so Hudhud stays in one place.');
  // Another bird holds the slot: keep the space, draw nothing.
  if (stage && stage.owner !== id) return <View style={[{ width: size, height: size }, style]} />;

  const [dx, dy] = from === 'left' ? [-size * 2, -size * 0.6] : from === 'right' ? [size * 2, -size * 0.6] : [size * 0.4, -size * 1.6];
  return (
    <Animated.View
      style={[
        {
          transform: [
            { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
            { translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
          ],
          opacity: flight.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
        },
        style,
      ]}>
      <Hudhud mood={flying && !reduced ? 'fly' : mood} size={size} accessibilityLabel={label ?? null} />
    </Animated.View>
  );
}
