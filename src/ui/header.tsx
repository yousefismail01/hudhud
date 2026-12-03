import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { router } from '@/lib/router';
import { feel, IconButton } from '@/ui/core';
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
  // Close is the shared round close (also every sheet's); back keeps its own chevron in the same face.
  const close = back ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={closeLabel ?? 'Back'}
      onPress={guarded}
      style={({ pressed }) => [styles.slot, { width: slot }, pressed && { opacity: opacity.pressedFace }]}>
      <View style={styles.round}>
        <SymbolView accessible={false} name="chevron.left" size={icon.s} weight="semibold" tintColor={color.text} />
      </View>
    </Pressable>
  ) : (
    <View style={[styles.slot, { width: slot }, styles.slotEnd]}>
      <CloseButton onClose={onClose} label={closeLabel} />
    </View>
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

/**
 * The round close every modal header and sheet draws (40 pt face, 44 pt target): one look for "close" everywhere.
 */
export function CloseButton({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) {
  const guarded = useGuardedPress(() => {
    feel.select();
    onClose();
  });
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={guarded} hitSlop={space.xxs} style={({ pressed }) => [styles.slot, pressed && { opacity: opacity.pressedFace }]}>
      <View style={styles.round}>
        <SymbolView accessible={false} name="xmark" size={icon.s} weight="semibold" tintColor={color.text} />
      </View>
    </Pressable>
  );
}

/** The row of a tab's large title: the height of Today's bar row, where its streak and Settings sit. */
export const TAB_TITLE_ROW = 52;

/**
 * The head of a tab root (Quran, Community, You; Q-051): the large title at Today's size, and the tab's actions at
 * its trailing side as Today's bar draws them (bodiless glyphs, `IconButton`), Settings last when `settings`. Today
 * keeps its own pinned bar with the small title that fades in, at the same size and with the same Settings.
 */
export function TabHeader({ title, actions, settings }: { title: string; /** Bodiless glyph buttons (`IconButton`) before Settings. */ actions?: ReactNode; settings?: boolean }) {
  return (
    <View style={styles.tabHead}>
      <Txt variant="display" accessibilityRole="header" style={styles.tabTitle}>
        {title}
      </Txt>
      {actions}
      {settings ? <IconButton symbol="gearshape" label="Settings" onPress={() => router.push('/settings')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The trailing glyph sits where Today's pinned Settings does (its bar is inset `space.xs`, not the page margin).
  tabHead: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: TAB_TITLE_ROW, marginRight: space.xs - margin.screen },
  tabTitle: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.s, gap: space.s },
  words: { flex: 1, alignItems: 'center' },
  // A bar's title as UIKit's (17 semibold), the same as NavBar's.
  title: { fontSize: 17, lineHeight: 22 },
  slot: { minHeight: control.minTouch, justifyContent: 'center', alignItems: 'flex-start' },
  slotEnd: { alignItems: 'flex-end' },
  round: { width: ROUND, height: ROUND, borderRadius: radius.round, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
});
