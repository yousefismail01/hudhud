/**
 * The mushaf's settings (app/mushaf.tsx), as grouped cards (owner's design, 2026-12-01): Arabic (the script, the
 * themes' shading), Translation & Tafsir (each one, bundled: named, nothing to choose), Recitation (the reciter,
 * lib/audio-reciters; the speed, lib/ayah-player), Display (the view; the app's theme, as in Settings) and On this phone (the whole mushaf, lib/qcf-fonts,
 * and the recitations kept, lib/surah-audio, each with the room it takes; kept recitations can be cleared).
 * A screen of its own, pushed (owner: not a sheet). Preferences of this phone (lib/mushaf-place `ReaderPrefs`), read again by the reader when it comes back into view.
 */
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { reciterOf } from '@/lib/audio-reciters';
import { currentRate, setRate, stop as stopRecitation } from '@/lib/ayah-player';
import { sizeWords } from '@/lib/files';
import { clearKeptAudio, downloadingAudio, keptAudioBytes, useSurahAudioVersion } from '@/lib/surah-audio';
import { THEMED } from '@/lib/appearance';
import { keepPrefs, type ReaderPrefs, readerPrefs, SPEEDS, styleOf } from '@/lib/mushaf-place';
import { downloadMushaf, mushafBytes, useMushafDownload } from '@/lib/qcf-fonts';
import { router } from '@/lib/router';
import { useStore } from '@/state/store';
import { TAFSIRS } from '@/lib/tafsir';
import { translationOf } from '@/lib/translations';
import { feel, NavBar } from '@/ui/core';
import { SegmentedControl } from '@/ui/controls';
import { GroupedList, ListRow } from '@/ui/list';
import { color, control, hue, icon, margin, opacity, radius, space, useScheme } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

export default function MushafSettingsScreen() {
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => readerPrefs());
  const [rate, setRateShown] = useState(() => currentRate());
  // Back from the reciters, the reciter may have changed.
  useFocusEffect(useCallback(() => setPrefs(readerPrefs()), []));
  const style = styleOf(prefs, useScheme());
  const { appearance, setAppearance } = useStore();
  const download = useMushafDownload(style);
  const change = (next: Partial<ReaderPrefs>) => {
    const all = { ...readerPrefs(), ...prefs, ...next };
    setPrefs(all);
    keepPrefs(all);
  };
  const done = download.have >= download.total;
  // The room each takes, counted a moment after the screen opens (a walk over every file), again as downloads change.
  const audioVersion = useSurahAudioVersion();
  const [room, setRoom] = useState<{ pages: number; audio: number } | null>(null);
  useEffect(() => {
    const later = setTimeout(() => setRoom({ pages: mushafBytes(), audio: keptAudioBytes() }), 250);
    return () => clearTimeout(later);
  }, [audioVersion, download.have]);
  const clearAudio = () => {
    if (downloadingAudio()) {
      Alert.alert('Still downloading', 'Clear once the download in progress is done.');
      return;
    }
    Alert.alert('Clear recitations?', 'They play by streaming again, and can be downloaded again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          stopRecitation();
          if (clearKeptAudio()) feel.done();
          setRoom((r) => (r ? { ...r, audio: keptAudioBytes() } : r));
        },
      },
    ]);
  };
  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Mushaf settings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GroupedList title="Arabic">
          <ListRow
            symbol="textformat"
            title="Script"
            below={<SegmentedControl accessibilityLabel="Script" value={prefs.script} onChange={(script) => change({ script })} options={[{ value: 'tajweed', label: 'Tajweed' }, { value: 'plain', label: 'Plain' }]} />}
          />
          <ListRow symbol="square.stack" title="Shade themes" subtitle="Every other theme shaded" trailing={<Toggle label="Shade themes" value={prefs.shade === 'themes'} onChange={(on) => change({ shade: on ? 'themes' : 'off' })} />} />
        </GroupedList>

        <GroupedList title="Translation and tafsir">
          <ListRow symbol="book" title="Translation" subtitle={translationOf(prefs.translation).name} />
          <ListRow symbol="square.stack.3d.up" title="Tafsir" subtitle={`${TAFSIRS[0].name} (abridged)`} />
        </GroupedList>

        <GroupedList title="Recitation">
          <ListRow symbol="mic" title="Reciter" subtitle={reciterOf(prefs.reciter).name} onPress={() => router.push('/reciters')} />
          {/* Its own full-width line under the title, so every speed shows whole on a 375-pt phone. */}
          <ListRow
            symbol="speedometer"
            title="Speed"
            below={
              <SegmentedControl
                accessibilityLabel="Speed"
                value={String(rate)}
                onChange={(r) => {
                  const next = Number(r);
                  setRate(next);
                  setRateShown(next);
                }}
                options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
              />
            }
          />
        </GroupedList>

        <GroupedList title="Display">
          <ListRow
            symbol="rectangle.on.rectangle"
            title="View"
            below={
              <SegmentedControl
                accessibilityLabel="View"
                value={prefs.mode}
                onChange={(mode) => change({ mode })}
                options={[
                  { value: 'page', label: 'Mushaf', icon: 'book' },
                  { value: 'arabic', label: 'Arabic', icon: 'text.alignright' },
                  { value: 'translation', label: 'Translation', icon: 'text.alignleft' },
                ]}
              />
            }
          />
          {/* The app's own Appearance, the same choice as in Settings: the whole app, at once. Only iOS has dark. */}
          {THEMED ? (
            <ListRow
              symbol="circle.lefthalf.filled"
              title="Theme"
              subtitle="Whole app"
              below={
                <SegmentedControl
                  accessibilityLabel="Theme"
                  value={appearance}
                  onChange={(choice) => void setAppearance(choice)}
                  options={[
                    { value: 'dark', label: 'Dark' },
                    { value: 'light', label: 'Light' },
                    { value: 'system', label: 'System' },
                  ]}
                />
              }
            />
          ) : null}
        </GroupedList>

        <GroupedList title="On this phone">
          <ListRow
            symbol="arrow.down.circle"
            title="Mushaf pages"
            subtitle={`${done ? 'Every page, for reading offline' : `${Math.max(0, download.have)} of ${download.total}`}${room ? ` · ${sizeWords(room.pages)}` : ''}`}
            trailing={
              done ? (
                <SymbolView accessibilityLabel="Downloaded" name="checkmark.circle.fill" size={icon.xl} tintColor={hue.emerald.text} />
              ) : (
                <SmallButton
                  label={download.running ? 'Downloading…' : download.failed ? 'Try again' : 'Download'}
                  tone="emerald"
                  disabled={download.running}
                  onPress={() => void downloadMushaf(style)}
                />
              )
            }
          />
          <ListRow
            symbol="waveform"
            title="Recitations"
            subtitle={room === null ? ' ' : room.audio > 0 ? `Kept for offline · ${sizeWords(room.audio)}` : 'Streamed, none kept'}
            trailing={room && room.audio > 0 ? <SmallButton label="Clear" spoken="Clear recitations" tone="coral" onPress={clearAudio} /> : undefined}
          />
        </GroupedList>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A small pale pill of an action at a row's end (Download, Clear): 44 pt tall. */
function SmallButton({ label, spoken, tone, disabled, onPress }: { label: string; spoken?: string; tone: 'emerald' | 'coral'; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
      <Txt variant="caption" tone={tone} style={styles.bold}>
        {label}
      </Txt>
    </Pressable>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={(on) => {
        onChange(on);
        feel.toggle();
      }}
      trackColor={{ true: hue.emerald.base, false: color.hairline }}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.xxxl, gap: space.xl },
  small: { minHeight: control.minTouch, paddingHorizontal: space.m, borderRadius: radius.full, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  bold: { fontFamily: face.bold },
  pressed: { opacity: opacity.pressedFace },
});
