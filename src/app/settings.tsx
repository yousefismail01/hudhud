import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/motion';
import { PlanSummaryCard } from '@/components/plan-summary';
import { useStore } from '@/state/store';
import { feel, IconButton } from '@/ui/core';
import { color, margin, space } from '@/ui/tokens';
import { Txt, useType } from '@/ui/type';

function Row({ symbol, label, detail, danger, onPress }: { symbol: SFSymbol; label: string; detail?: string; danger?: boolean; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.row}>
      <SymbolView name={symbol} size={18} weight="light" tintColor={danger ? color.muted : color.text} />
      <Txt variant="label" tone={danger ? 'coral' : 'text'} style={styles.rowLabel}>
        {label}
      </Txt>
      {detail ? <Txt variant="caption">{detail}</Txt> : null}
      <SymbolView name="arrow.right" size={15} weight="light" tintColor={color.muted} />
    </PressScale>
  );
}

/** Settings: the plan, how the app looks, and starting over. */
export default function SettingsScreen() {
  const { snapshot, settings, now, updateSettings, startOver } = useStore();
  const type = useType();
  const confirmStartOver = () =>
    Alert.alert('Start over', 'This clears all your progress, noor and awards. It cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Start over',
        style: 'destructive',
        onPress: () => {
          router.back();
          startOver();
        },
      },
    ]);

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="xmark" label="Close" onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Txt variant="display" accessibilityRole="header">
          Settings
        </Txt>
        <View>
          <Row symbol="textformat" label="Typeface" detail={type.pair === 'A' ? 'Newsreader' : 'Source Serif'} onPress={type.toggle} />
          <Row symbol="flame" label="Streak" onPress={() => router.push('/streak')} />
          <Row symbol="arrow.counterclockwise" label="Start over" danger onPress={confirmStartOver} />
        </View>
        <Txt variant="caption" style={styles.heading}>
          Your plan
        </Txt>
        <PlanSummaryCard snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: { height: 52, paddingHorizontal: margin.screen, justifyContent: 'center', alignItems: 'flex-start' },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.hairline },
  rowLabel: { flex: 1 },
  heading: { marginTop: space.l },
});
