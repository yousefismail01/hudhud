/**
 * The mushaf's settings (app/mushaf.tsx): the view, the translation (each downloaded once, lib/translations),
 * the reciter (lib/reciters), and the whole mushaf for offline reading (lib/qcf-fonts). Preferences of this
 * phone (lib/mushaf-place `ReaderPrefs`), read again by the reader when it comes back into view.
 */
import { SymbolView } from 'expo-symbols';
import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Segmented } from '@/components/onboarding-parts';
import { keepPrefs, type ReaderPrefs, readerPrefs, styleOf } from '@/lib/mushaf-place';
import { downloadMushaf, useMushafDownload } from '@/lib/qcf-fonts';
import { RECITERS } from '@/lib/audio-reciters';
import { router } from '@/lib/router';
import { TRANSLATIONS } from '@/lib/translations';
import { Button, feel, NavBar } from '@/ui/core';
import { color, hue, margin, space, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export default function MushafSettingsScreen() {
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => readerPrefs());
  const style = styleOf(prefs, useScheme());
  const download = useMushafDownload(style);
  const change = (next: Partial<ReaderPrefs>) => {
    const all = { ...prefs, ...next };
    setPrefs(all);
    keepPrefs(all);
  };
  const done = download.have >= download.total;
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <NavBar title="Mushaf" close onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Section title="View">
          <Segmented
            label="View"
            value={prefs.mode}
            onPick={(mode) => change({ mode })}
            options={[
              { value: 'page', label: 'Mushaf' },
              { value: 'translation', label: 'Translation' },
            ]}
          />
        </Section>

        <Section title="Script">
          <Segmented
            label="Script"
            value={prefs.script}
            onPick={(script) => change({ script })}
            options={[
              { value: 'tajweed', label: 'Tajweed' },
              { value: 'plain', label: 'Plain' },
            ]}
          />
        </Section>

        <Section title="Shade by">
          <Segmented
            label="Shade by"
            value={prefs.shade}
            onPick={(shade) => change({ shade })}
            options={[
              { value: 'themes', label: 'Themes' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </Section>

        <Section title="Offline">
          <Txt variant="body">{done ? 'Every page is on this phone.' : `${Math.max(0, download.have)} of ${download.total} pages on this phone.`}</Txt>
          {!done ? (
            <Button kind="outline" small label={download.running ? 'Downloading…' : download.failed ? 'Try again' : 'Download all'} disabled={download.running} onPress={() => void downloadMushaf(style)} />
          ) : null}
        </Section>

        <Section title="Translation">
          {TRANSLATIONS.map((t) => (
            <Choice key={t.id} label={t.name} detail={t.language} selected={prefs.translation === t.id} onPress={() => change({ translation: t.id })} />
          ))}
        </Section>

        <Section title="Reciter">
          {RECITERS.map((r) => (
            <Choice key={r.id} label={r.name} detail={r.note} selected={prefs.reciter === r.id} onPress={() => change({ reciter: r.id })} />
          ))}
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Txt variant="micro" tone="muted">
        {title}
      </Txt>
      {children}
    </View>
  );
}

function Choice({ label, detail, selected, onPress }: { label: string; detail?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.flex}>
        <Txt variant="label" tone={selected ? 'emerald' : 'text'} style={styles.bold}>
          {label}
        </Txt>
        {detail ? <Txt variant="caption">{detail}</Txt> : null}
      </View>
      {selected ? <SymbolView accessible={false} name="checkmark" size={18} tintColor={hue.emerald.text} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xl * 2, gap: space.xl },
  section: { gap: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  pressed: { opacity: 0.6 },
  flex: { flex: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
});
