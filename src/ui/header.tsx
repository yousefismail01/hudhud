import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { feel } from '@/ui/core';
import { useGuardedPress } from '@/ui/press-guard';
import { color, control, icon, margin, opacity, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The round glyph of a modal's close or back: a pale face, no outline (reciters, About this surah, Tafsir). */
const ROUND = 40;

/**
 * The head of a modal screen (reciters, About this surah, Tafsir): its title centred between two slots of one width,
 * so it never moves whatever they hold; Close (or Back) at the right, or at the left for `back`; an optional action
 * in the other slot; an optional grey line under the title.
 */
export function ModalHeader({
  title,
  subtitle,
  onClose,
  closeKind = 'close',
  closeLabel,
  left,
  right,
  slot = 72,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** close: an ✕ at the right. back: a chevron at the left. */
  closeKind?: 'close' | 'back';
  /** Spoken label of the close button; "Close" or "Back" by default. */
  closeLabel?: string;
  /** An action in the left slot (with `close`): Edit, say. */
  left?: ReactNode;
  /** An action in the right slot (with `back`). */
  right?: ReactNode;
  /** Width of each end slot, so the title stays centred. */
  slot?: number;
}) {
  const back = closeKind === 'back';
  const guarded = useGuardedPress(() => {
    feel.select();
    onClose();
  });
  const close = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={closeLabel ?? (back ? 'Back' : 'Close')}
      onPress={guarded}
      style={({ pressed }) => [styles.slot, { width: slot }, !back && styles.slotEnd, pressed && { opacity: opacity.pressedFace }]}>
      <View style={styles.round}>
        <SymbolView accessible={false} name={back ? 'chevron.left' : 'xmark'} size={icon.s} weight="semibold" tintColor={color.text} />
      </View>
    </Pressable>
  );
  const other = (node: ReactNode, end: boolean) => <View style={[styles.slot, { width: slot }, end && styles.slotEnd]}>{node}</View>;
  return (
    <View style={styles.head}>
      {back ? close : other(left, false)}
      <View style={styles.words}>
        <Txt variant="label" center numberOfLines={2} accessibilityRole="header" style={styles.title}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" center numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {back ? other(right, true) : close}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.s, gap: space.s },
  words: { flex: 1, alignItems: 'center' },
  // A bar's title as UIKit's (17 semibold), the same as NavBar's.
  title: { fontSize: 17, lineHeight: 22 },
  slot: { minHeight: control.minTouch, justifyContent: 'center', alignItems: 'flex-start' },
  slotEnd: { alignItems: 'flex-end' },
  round: { width: ROUND, height: ROUND, borderRadius: radius.round, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
});
