import type { SFSymbol } from 'expo-symbols';
import { useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import type { Task } from '@/lib/plan';
import { router } from '@/lib/router';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { Button } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { Notice } from '@/ui/states';
import { lookOf } from '@/ui/task-look';
import { space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** "Al-Mulk 1–10 · 12 min": what the lines are and how long. */
export const linesLine = (task: Pick<Task, 'title' | 'minutes'>) => `${task.title} · ${Math.max(1, Math.round(task.minutes ?? 0))} min`;

/**
 * "Memorize now" (lib/extra): new lines whenever the reciter wants them, whatever the day says.
 * A small sheet says what the lines are and how long; Start opens them. While today's own new
 * lines wait, those are what it opens (`extras.pendingNew`); otherwise Start adds the next lines
 * as an extra (`doMore('new')`, no daily count) and opens it. Nothing at all when nothing is left
 * to learn, or for a reciter who does no hifz.
 */
export function MemorizeNow({ kind = 'text', style, startOpen, maxScale, symbol }: { kind?: 'text' | 'outline' | 'primary'; style?: StyleProp<ViewStyle>; startOpen?: boolean; maxScale?: number; /** A symbol before the words (a text button with one is drawn in the accent). */ symbol?: SFSymbol }) {
  const { extras, doMore, settings } = useStore();
  const [open, setOpen] = useState(!!startOpen);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const task = extras.pendingNew ?? extras.new;
  if (settings.hifz === false || !task) return null;
  const look = lookOf(task);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const id = extras.pendingNew ? extras.pendingNew.id : await doMore('new');
      setOpen(false);
      if (id) router.push({ pathname: '/recite', params: { task: id } });
    } catch {
      setFailed('Couldn’t start it. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button kind={kind} label="Memorize now" accessibilityHint={linesLine(task)} onPress={() => setOpen(true)} maxScale={maxScale} symbol={symbol} style={style} />
      <Sheet visible={open} title="Memorize now" message={extras.pendingNew ? 'Today’s new lines.' : 'The next lines.'} onClose={() => setOpen(false)}>
        <View style={styles.what}>
          <Art name={look.art} size={72} />
          <View style={styles.words}>
            <Txt variant="micro" tone={look.tone}>
              {look.label}
            </Txt>
            <Txt variant="label" style={styles.title} numberOfLines={2}>
              {linesLine(task)}
            </Txt>
          </View>
        </View>
        <Notice text={failed} />
        <Button kind="go" tone={look.tone} label="Start" busy={busy} onPress={() => void start()} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  what: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  words: { flex: 1, gap: space.xxs },
  title: { fontFamily: face.bold, fontSize: 17 },
});
