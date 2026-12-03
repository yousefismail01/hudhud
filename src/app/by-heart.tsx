import { router } from '@/lib/router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDueOn } from '@/lib/plan';
import { BY_HEART_HOW } from '@/lib/shown';
import { useStore } from '@/state/store';
import { Button, feel, NavBar } from '@/ui/core';
import { GroupedList, ListRow } from '@/ui/list';
import { EmptyState } from '@/ui/states';
import { shortDate } from '@/lib/khatm';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * What the reciter knows by heart (lib/heart), reached from Settings: each
 * stretch with its next yearly check, and a way back to ordinary review.
 */
export default function ByHeartScreen() {
  const { byHeart, reviewAgain, now } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const back = async (passages: number[], key: string) => {
    setBusy(key);
    setFailed(false);
    try {
      if (await reviewAgain(passages)) feel.commit();
      else setFailed(true);
    } catch {
      feel.error();
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close title="By heart" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Txt variant="body" tone="muted">
          {failed ? 'Not saved. Try again.' : 'No review. One check a year.'}
        </Txt>
        {byHeart.length === 0 ? (
          // Never a dead end: how to mark something, and the way there (lib/shown BY_HEART_HOW).
          <EmptyState
            compact
            symbol="heart"
            title="Nothing by heart yet"
            line={BY_HEART_HOW}
            action={<Button kind="outline" symbol="book" label="Open Quran" onPress={() => router.navigate('/journey')} />}
          />
        ) : null}
        {byHeart.length > 0 ? (
          <GroupedList>
            {byHeart.map((item) => {
              const key = item.passages.join('-');
              return (
                <ListRow
                  key={key}
                  title={item.title}
                  subtitle={isDueOn(item.checkDay, now) ? 'Check due' : `Check around ${shortDate(item.checkDay)}`}
                  trailing={<Button kind="outline" small label="Review again" busy={busy === key} disabled={busy !== null} onPress={() => void back(item.passages, key)} />}
                />
              );
            })}
          </GroupedList>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.m },
});
