/**
 * A screen's or a section's states beside its content (DESIGN_STANDARDS §12): nothing here yet (`EmptyState`),
 * a read that failed with a way to try again (`ErrorState`), and one line about what just happened (`Notice`,
 * `announce`). One look for all of them, so social, sheets and screens say these things the same way.
 *
 * - `EmptyState`: a symbol, a title, one line saying why, and the way to change that.
 * - `ErrorState`: says whether it was the connection or something else, and offers Try again, busy while the retry
 *   runs (a retry that returns a promise keeps the button busy until it settles).
 * - `Notice`: a tinted line drawn near the action it reports on (coral when it did not go through, emerald when it
 *   did). It is also spoken: VoiceOver reads a result as it appears, not only when focus happens to reach it.
 * - `announce(text)`: the spoken half alone, for a result shown somewhere VoiceOver will not land on its own.
 */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, type DimensionValue, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useReducedMotion } from '@/components/motion';

import { Button } from '@/ui/core';
import { color, hue, icon, motion, radius, space, status } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/**
 * Reads `text` aloud whenever it becomes something new: for a result a screen shows without moving focus (a note,
 * "Not saved", a running summary). iOS has no live regions and its alert role says nothing, so a line that
 * only carries `accessibilityLiveRegion` is silent there; this is the same on both platforms.
 */
export function useAnnounce(text: string | null | undefined) {
  const said = useRef<string | null>(null);
  useEffect(() => {
    const next = text || null;
    if (next && next !== said.current) announce(next);
    said.current = next;
  }, [text]);
}

/** Read a result aloud to VoiceOver (and TalkBack). Safe to call with nothing running. */
export function announce(text: string) {
  if (!text) return;
  try {
    AccessibilityInfo.announceForAccessibility(text);
  } catch {
    // An announcement is a courtesy: never let it break the action it reports on.
  }
}

/**
 * Nothing here: a symbol (or the owner's art, `art`), a title, one line, and the way to change that. The one empty
 * state (Q-041); `compact` for one inside a list or under a search field, where the full height would push it away.
 */
export function EmptyState({
  symbol,
  art,
  title,
  line,
  action,
  compact,
  style,
}: {
  symbol?: SFSymbol;
  /** Decorative art in place of the symbol (History's empty scene). */
  art?: ReactNode;
  title: string;
  line?: string;
  action?: ReactNode;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.state, compact && styles.stateCompact, style]}>
      {art ?? (symbol ? <SymbolView accessible={false} name={symbol} size={icon.xl + space.s + space.xxs} weight="semibold" tintColor={color.faint} /> : null)}
      <Txt variant="title" center accessibilityRole="header">
        {title}
      </Txt>
      {line ? (
        <Txt variant="body" tone="muted" center>
          {line}
        </Txt>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

/**
 * A read that failed with nothing to show. `offline` says it was the connection; `message` otherwise says what
 * happened. Try again stays busy while a retry that returns a promise runs.
 */
export function ErrorState({
  offline,
  message,
  title,
  onRetry,
  style,
}: {
  offline?: boolean;
  message?: string;
  /** Overrides the title ("No connection" / "Couldn’t load this"). */
  title?: string;
  onRetry?: () => unknown;
  style?: StyleProp<ViewStyle>;
}) {
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const retry = () => {
    if (!onRetry || busy) return;
    const result = onRetry();
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      setBusy(true);
      (result as Promise<unknown>)
        .catch(() => undefined)
        .finally(() => {
          if (live.current) setBusy(false);
        });
    }
  };
  return (
    <View style={[styles.state, style]}>
      <SymbolView accessible={false} name={offline ? 'wifi.slash' : 'exclamationmark.triangle'} size={icon.xl + space.s + space.xxs} weight="semibold" tintColor={color.faint} />
      <Txt variant="title" center accessibilityRole="header">
        {title ?? (offline ? 'No connection' : 'Couldn’t load this')}
      </Txt>
      <Txt variant="body" tone="muted" center>
        {/* The catch-all message would only repeat the title: say the way on instead. */}
        {offline ? 'Check your connection and try again.' : message && !/^Something went wrong/.test(message) ? message : 'Try again in a moment.'}
      </Txt>
      {onRetry ? <Button kind="outline" label="Try again" onPress={retry} busy={busy} style={styles.action} /> : null}
    </View>
  );
}

export type NoticeTone = 'coral' | 'emerald';

/** The one action a result line may carry: Undo after a change. */
export type NoticeAction = { label: string; onPress: () => void };

/**
 * One line about what just happened, drawn where it is put (near the action) and spoken once as it appears.
 * `tone` coral (error) when it did not go through, emerald (success) when it did. `action` (Undo) sits at its
 * trailing end; it is never taken away on a timer: the next result replaces it.
 */
export function Notice({
  text,
  tone = status.error,
  quiet,
  action,
  style,
}: {
  text: string | null;
  tone?: NoticeTone;
  /** Already announced by whoever set it (social `useAct`). */
  quiet?: boolean;
  action?: NoticeAction;
  style?: StyleProp<ViewStyle>;
}) {
  const label = action?.label;
  useEffect(() => {
    if (text && !quiet) announce(label ? `${text}. ${label} is beside it.` : text);
  }, [text, quiet, label]);
  if (!text) return null;
  return (
    <View style={[styles.notice, action && styles.noticeRow, { backgroundColor: hue[tone].wash }, style]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Txt variant="caption" tone={tone} style={[styles.noticeText, action && styles.noticeGrow]}>
        {text}
      </Txt>
      {action ? <Button kind="text" small label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: { gap: space.s + 2, paddingVertical: space.s },
  bone: { height: 14, borderRadius: radius.control, backgroundColor: color.track },
  boneHeading: { height: 22, width: '48%', marginBottom: space.xs },
  block: { width: '100%', borderRadius: radius.soft },
  state: { alignItems: 'center', gap: space.s, paddingVertical: space.xxxl, paddingHorizontal: space.xl },
  stateCompact: { paddingVertical: space.xl },
  action: { alignSelf: 'stretch', marginTop: space.m },
  notice: { borderRadius: radius.tile, paddingVertical: space.m, paddingHorizontal: space.l },
  noticeText: { fontFamily: face.semibold },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingVertical: space.xs },
  noticeGrow: { flex: 1 },
});

/**
 * The shape of what is loading, drawn while it loads (DESIGN_STANDARDS §12: skeletons where the structure is known):
 * a heading bar and some lines of text, or blocks of a given height (a card, a row). It breathes gently, and stands
 * still under Reduce Motion. VoiceOver hears one "Loading".
 */
export function Skeleton({
  lines = 3,
  heading = true,
  blocks,
  style,
}: {
  /** Lines of text under the heading; the last one is shorter. */
  lines?: number;
  heading?: boolean;
  /** Instead of text: blocks of these heights (a card, a row). */
  blocks?: number[];
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) {
      fade.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(fade, { toValue: 0.55, duration: motion.breathe / 5, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: motion.breathe / 5, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, fade]);
  const widths: DimensionValue[] = Array.from({ length: lines }, (_, i) => (i === lines - 1 && lines > 1 ? '62%' : '100%'));
  return (
    <Animated.View style={[styles.skeleton, { opacity: fade }, style]} accessible accessibilityRole="progressbar" accessibilityLabel="Loading">
      {blocks ? (
        blocks.map((h, i) => <View key={i} style={[styles.bone, styles.block, { height: h }]} />)
      ) : (
        <>
          {heading ? <View style={[styles.bone, styles.boneHeading]} /> : null}
          {widths.map((w, i) => (
            <View key={i} style={[styles.bone, { width: w }]} />
          ))}
        </>
      )}
    </Animated.View>
  );
}
