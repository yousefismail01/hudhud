import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PlanPreview } from '@/components/plan-preview';
import { useStore } from '@/state/store';
import { feel, NavBar } from '@/ui/core';
import { color, hue, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

function Row({ symbol, label, detail, danger, onPress }: { symbol: SFSymbol; label: string; detail?: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surface }]}>
      <SymbolView name={symbol} size={19} weight="medium" tintColor={danger ? hue.coral.text : color.text} />
      <Txt variant="body" tone={danger ? 'coral' : 'text'} style={styles.rowLabel}>
        {label}
      </Txt>
      {detail ? <Txt variant="caption">{detail}</Txt> : null}
      <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={color.faint} />
    </Pressable>
  );
}

/** Settings: the plan, how the app looks, and starting over. */
export default function SettingsScreen() {
  const { snapshot, settings, now, updateSettings, startOver } = useStore();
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
      <NavBar close title="Settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View>
          <Row symbol="flame" label="Streak" onPress={() => router.push('/streak')} />
          <Row symbol="arrow.counterclockwise" label="Start over" danger onPress={confirmStartOver} />
        </View>
        <Txt variant="caption" style={styles.heading}>
          Your plan
        </Txt>
        <PlanPreview snapshot={snapshot} settings={settings} now={now} onChange={updateSettings} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 52, paddingHorizontal: space.xs, borderRadius: 12 },
  rowLabel: { flex: 1 },
  heading: { marginTop: space.l },
});
