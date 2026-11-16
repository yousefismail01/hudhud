import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useStore } from '@/state/store';
import { Button, PressCard } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * "Today only", below Today's carousel: one quiet line. Offered while new work
 * and review are both pending; it opens a sheet with "Only new lines" and
 * "Only review". Once set it reads what today is, with Undo. It lasts the day
 * (lib/agenda, `setTodayOnly`); the floor's recent lines stay on a new-only day.
 */
export function TodayOnlyLine() {
  const { todayOnly, todayOnlyOffered, setTodayOnly, clearTodayOnly } = useStore();
  const [open, setOpen] = useState(false);
  if (todayOnly) {
    const text = todayOnly.keep === 'new' ? 'Only new today' : 'Only review today';
    return (
      <View style={styles.line} accessible={false}>
        <SymbolView accessible={false} name="calendar.day.timeline.left" size={17} weight="semibold" tintColor={color.muted} />
        <Txt variant="label" numberOfLines={1} style={styles.text}>
          {text}
        </Txt>
        <Button kind="outline" small label="Undo" accessibilityHint="Brings back what was left out today" onPress={() => void clearTodayOnly()} />
      </View>
    );
  }
  if (!todayOnlyOffered) return null;
  const pick = (keep: 'new' | 'review') => {
    setOpen(false);
    void setTodayOnly(keep);
  };
  return (
    <>
      <PressCard label="Today only" hint="Only new lines, or only review, today" onPress={() => setOpen(true)} faceStyle={styles.face}>
        <View style={styles.row}>
          <SymbolView accessible={false} name="calendar.day.timeline.left" size={17} weight="semibold" tintColor={color.muted} />
          <Txt variant="label" numberOfLines={1} style={styles.text}>
            Today only
          </Txt>
          <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
        </View>
      </PressCard>
      <Sheet visible={open} title="Just for today" message="Back to normal tomorrow." onClose={() => setOpen(false)}>
        <Choice label="Only new lines" hint="Yesterday’s lines still come" onPress={() => pick('new')} />
        <Choice label="Only review" hint="No new lines today" onPress={() => pick('review')} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  face: { paddingVertical: space.m, paddingHorizontal: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.l, minHeight: 44 },
  text: { flex: 1, fontFamily: 'HankenGrotesk_700Bold', color: color.muted },
});
