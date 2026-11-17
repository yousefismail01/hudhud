import { router } from '@/lib/router';
import { SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { ayahRef } from '@/data/quran';
import { amountWord, finishIn, type KhatmPace, khatmOutlook, paceWord, READ_SECONDS_PER_LINE, shortDate } from '@/lib/khatm';
import { placeOf } from '@/lib/labels';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Art } from '@/ui/art';
import { Button, feel, NavBar } from '@/ui/core';
import { Progress } from '@/ui/data';
import { PacePicker } from '@/ui/khatm-pace';
import { Sheet } from '@/ui/sheet';
import { READING } from '@/ui/task-look';
import { color, hue, margin, outline, radius, readHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const ref = (id: number) => {
  const a = ayahRef(id);
  return `${a.surah.en} ${a.ayah}`;
};

/**
 * Reading: the khatm going (how far, when it finishes, its pace), or starting
 * one. Reached from Today, You and Settings.
 */
export default function KhatmScreen() {
  const { khatm, reading, settings, now, readSpeed, startReading, setReadingPace, stopReading } = useStore();
  const today = dayKey(now);
  const k = khatm.current;
  const outlook = useMemo(() => khatmOutlook(khatm, today, settings.days, readSpeed), [khatm, today, settings.days, readSpeed]);
  const [choosing, setChoosing] = useState<KhatmPace | null>(null);
  const [pacing, setPacing] = useState(false);
  const tone = hue[readHue];
  const done = khatm.completed;

  const confirmStop = () =>
    Alert.alert('Stop this khatm?', 'Where you are is forgotten. Khatms done stay.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => void stopReading() },
    ]);

  if (!k || !outlook) {
    const pace = choosing ?? { by: 'date' as const, finish: finishIn(today, 30) };
    return (
      <SafeAreaView style={styles.screen}>
        <NavBar close title="Reading" onBack={() => router.back()} />
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Rise style={styles.hero}>
            <Art name={READING.art} size={150} />
            <Txt variant="title" center accessibilityRole="header">
              Read the whole Quran
            </Txt>
            <Txt variant="body" tone="muted" center>
              {done ? `${done} ${done === 1 ? 'khatm' : 'khatms'} done` : 'Al-Fatiha to An-Nas'}
            </Txt>
          </Rise>
          <PacePicker value={pace} onChange={setChoosing} today={today} />
        </ScrollView>
        <View style={styles.footer}>
          <Button kind="go" tone={readHue} label="Start a khatm" onPress={() => void startReading(pace)} />
        </View>
      </SafeAreaView>
    );
  }

  const percent = Math.floor(outlook.share * 100);
  const perDayMinutes = Math.max(1, Math.round((outlook.perDay * READ_SECONDS_PER_LINE * readSpeed) / 60));
  const late = outlook.late && k.pace.by === 'date';

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close title="Reading" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Rise style={[styles.card, { borderColor: tone.wash }]}>
          <View style={styles.cardHead}>
            <View style={styles.flex}>
              <Txt variant="micro" tone={readHue}>
                Khatm{done ? ` ${done + 1}` : ''}
              </Txt>
              <Txt variant="display" accessibilityRole="header">
                {percent}%
              </Txt>
              <Txt variant="caption">
                Juz {outlook.juz} of 30{done ? ` · ${done} done before` : ''}
              </Txt>
            </View>
            <Art name={READING.art} size={96} />
          </View>
          <Progress value={outlook.share} tone={readHue} />
          <View style={styles.facts}>
            <Fact label="Next" value={ref(k.position)} detail={placeOf(k.position)} />
            <Fact
              label="Finish"
              value={late ? `Late for ${shortDate(k.pace.by === 'date' ? k.pace.finish : today, today)}` : outlook.finish ? shortDate(outlook.finish, today) : 'Not yet known'}
              detail={late ? 'More than 3 juz a day' : `About ${amountWord(outlook.perDay)} a day · ${perDayMinutes} min`}
              warn={late}
            />
          </View>
          {late && outlook.suggest ? (
            <Button kind="go" tone={readHue} label={`Move to ${shortDate(outlook.suggest, today)}`} onPress={() => void setReadingPace({ by: 'date', finish: outlook.suggest! })} />
          ) : null}
        </Rise>

        <View style={styles.list}>
          <Row label="Pace" detail={paceWord(k.pace)} onPress={() => setPacing(true)} />
          <Row label={reading?.left ? 'Read today' : 'Read more'} detail={reading?.left ? `${Math.max(1, Math.round(reading.minutes))} min` : undefined} onPress={() => router.push({ pathname: '/read', params: reading?.left ? {} : { more: '1' } })} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop this khatm"
          accessibilityHint="Asks first"
          onPress={() => {
            feel.select();
            confirmStop();
          }}
          style={({ pressed }) => [styles.quiet, pressed && { backgroundColor: color.surface }]}>
          <Txt variant="body" tone="muted">
            Stop this khatm
          </Txt>
        </Pressable>
      </ScrollView>

      <Sheet visible={pacing} title="Pace" message="Today is planned again." onClose={() => setPacing(false)}>
        <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false}>
          <PacePicker value={choosing ?? k.pace} onChange={setChoosing} today={today} />
        </ScrollView>
        <Button
          label="Done"
          onPress={() => {
            if (choosing) void setReadingPace(choosing);
            setChoosing(null);
            setPacing(false);
          }}
        />
      </Sheet>
    </SafeAreaView>
  );
}

function Fact({ label, value, detail, warn }: { label: string; value: string; detail: string; warn?: boolean }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}. ${detail}`}>
      <Txt variant="micro" tone="muted">
        {label}
      </Txt>
      <Txt variant="label" tone={warn ? 'coral' : 'text'} style={styles.bold}>
        {value}
      </Txt>
      <Txt variant="caption">{detail}</Txt>
    </View>
  );
}

function Row({ label, detail, onPress }: { label: string; detail?: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}>
      <Txt variant="body" style={styles.flex}>
        {label}
      </Txt>
      {detail ? <Txt variant="caption">{detail}</Txt> : null}
      <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.l },
  flex: { flex: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  hero: { alignItems: 'center', gap: space.s, paddingVertical: space.l },
  footer: { paddingHorizontal: margin.screen, paddingBottom: space.m, paddingTop: space.s },
  card: { borderRadius: radius.card, borderWidth: outline, borderBottomWidth: outline + 2, padding: space.l, gap: space.m, backgroundColor: color.raised },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  facts: { flexDirection: 'row', gap: space.m },
  fact: { flex: 1, gap: 2 },
  list: { borderRadius: radius.card, borderWidth: outline, borderColor: color.hairline, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, paddingHorizontal: space.l, borderBottomWidth: 1, borderBottomColor: color.rule },
  quiet: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.xs, borderRadius: 12 },
  sheetList: { maxHeight: 420 },
});
