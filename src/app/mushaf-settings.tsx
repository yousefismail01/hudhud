/**
 * The mushaf's settings (app/mushaf.tsx), as grouped cards (owner's design, 2026-12-01): Arabic (the script, the
 * themes' shading), Translation & Tafsir (each one, bundled: named, nothing to choose), Recitation (the reciter,
 * lib/audio-reciters; the speed, lib/ayah-player), Display (the view; the app's theme, as in Settings) and Offline (the whole mushaf, lib/qcf-fonts).
 * Preferences of this phone (lib/mushaf-place `ReaderPrefs`), read again by the reader when it comes back into view.
 */
import { useFocusEffect } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { type ReactNode, useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { reciterOf } from '@/lib/audio-reciters';
import { currentRate, setRate } from '@/lib/ayah-player';
import { THEMED } from '@/lib/appearance';
import { keepPrefs, type ReaderPrefs, readerPrefs, SPEEDS, styleOf } from '@/lib/mushaf-place';
import { downloadMushaf, useMushafDownload } from '@/lib/qcf-fonts';
import { router } from '@/lib/router';
import { useStore } from '@/state/store';
import { TAFSIRS } from '@/lib/tafsir';
import { translationOf } from '@/lib/translations';
import { feel } from '@/ui/core';
import { color, hue, margin, radius, space, useScheme } from '@/ui/tokens';
import { Txt } from '@/ui/type';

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
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <View style={styles.head}>
        <View style={styles.slot} />
        <Txt variant="title" center accessibilityRole="header" style={styles.title}>
          Mushaf settings
        </Txt>
        <View style={[styles.slot, styles.slotEnd]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={() => router.back()} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <SymbolView accessible={false} name="xmark" size={16} weight="semibold" tintColor={color.text} />
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Group title="Arabic">
          <Item symbol="textformat" title="Script">
            <Pills label="Script" value={prefs.script} onPick={(script) => change({ script })} options={[{ value: 'tajweed', label: 'Tajweed' }, { value: 'plain', label: 'Plain' }]} />
          </Item>
          <Item symbol="square.stack" title="Shade themes" detail="Every other theme shaded">
            <Toggle label="Shade themes" value={prefs.shade === 'themes'} onChange={(on) => change({ shade: on ? 'themes' : 'off' })} />
          </Item>
        </Group>

        <Group title="Translation & Tafsir">
          <Item symbol="book" title="Translation" detail={translationOf(prefs.translation).name} />
          <Item symbol="square.stack.3d.up" title="Tafsir" detail={`${TAFSIRS[0].name} (abridged)`} />
        </Group>

        <Group title="Recitation">
          <Item symbol="mic" title="Reciter" detail={reciterOf(prefs.reciter).name} onPress={() => router.push('/reciters')} />
          <View style={styles.speedRow}>
            <Txt variant="label" style={styles.bold}>
              Speed
            </Txt>
            <Pills
              label="Speed"
              stretch
              value={rate}
              onPick={(r) => {
                setRate(r);
                setRateShown(r);
              }}
              options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
            />
          </View>
        </Group>

        <Group title="Display">
          <Item symbol="rectangle.on.rectangle" title="View">
            <Pills
              label="View"
              value={prefs.mode}
              onPick={(mode) => change({ mode })}
              options={[
                { value: 'page', label: 'Mushaf', symbol: 'book' },
                { value: 'translation', label: 'Translation', symbol: 'text.alignleft' },
              ]}
            />
          </Item>
          {/* The app's own Appearance, the same choice as in Settings: the whole app, at once. Only iOS has dark. */}
          {THEMED ? (
            <Item symbol="circle.lefthalf.filled" title="Theme" detail="Whole app">
              <Pills
                label="Theme"
                value={appearance}
                onPick={(choice) => void setAppearance(choice)}
                options={[
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                  { value: 'system', label: 'System' },
                ]}
              />
            </Item>
          ) : null}
        </Group>

        <Group title="Offline">
          <Item
            symbol="arrow.down.circle"
            title="Pages on this phone"
            detail={done ? 'Every page, for reading offline' : `${Math.max(0, download.have)} of ${download.total}`}>
            {done ? (
              <SymbolView accessibilityLabel="Downloaded" name="checkmark.circle.fill" size={24} tintColor={hue.emerald.text} />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: download.running }}
                disabled={download.running}
                onPress={() => {
                  feel.select();
                  void downloadMushaf(style);
                }}
                style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
                <Txt variant="caption" tone="emerald" style={styles.bold}>
                  {download.running ? 'Downloading…' : download.failed ? 'Try again' : 'Download'}
                </Txt>
              </Pressable>
            )}
          </Item>
        </Group>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A titled card of rows, a hairline between them. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <View style={styles.group}>
      <Txt variant="label" tone="muted" accessibilityRole="header" style={styles.groupTitle}>
        {title}
      </Txt>
      <View style={styles.card}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 ? <View style={styles.rule} /> : null}
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/** A row: its icon, title and a line under it, and what it does on the right (a chevron when it opens a page). */
function Item({ symbol, title, detail, onPress, children }: { symbol: SFSymbol; title: string; detail?: string; onPress?: () => void; children?: ReactNode }) {
  const body = (
    <>
      <SymbolView accessible={false} name={symbol} size={22} tintColor={hue.emerald.text} style={styles.icon} />
      <View style={styles.words}>
        <Txt variant="label" style={styles.bold}>
          {title}
        </Txt>
        {detail ? <Txt variant="caption">{detail}</Txt> : null}
      </View>
      {children}
      {onPress ? <SymbolView accessible={false} name="chevron.right" size={14} weight="semibold" tintColor={color.muted} /> : null}
    </>
  );
  if (!onPress)
    return (
      <View style={styles.item} accessible={!children} accessibilityLabel={detail ? `${title}, ${detail}` : title}>
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/** A few choices side by side in a pill; the chosen one outlined in emerald. */
function Pills<T extends string | number>({ label, value, options, onPick, stretch }: { label: string; value: T; options: { value: T; label: string; symbol?: SFSymbol }[]; onPick: (value: T) => void; stretch?: boolean }) {
  return (
    <View style={[styles.pills, stretch && styles.flex]} accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${o.label}`}
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              feel.select();
              onPick(o.value);
            }}
            style={[styles.pill, stretch && styles.flex, on && styles.pillOn]}>
            {o.symbol ? <SymbolView accessible={false} name={o.symbol} size={15} tintColor={on ? color.text : color.muted} /> : null}
            <Txt variant="caption" tone={on ? 'text' : 'muted'} numberOfLines={1} style={on ? styles.bold : undefined}>
              {o.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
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
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.s },
  slot: { width: 44 },
  slotEnd: { alignItems: 'flex-end' },
  title: { flex: 1, fontFamily: 'HankenGrotesk_700Bold' },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.xxxl, gap: space.xl },
  group: { gap: space.s },
  groupTitle: { fontFamily: 'HankenGrotesk_700Bold', paddingHorizontal: space.xs },
  card: { borderRadius: 20, backgroundColor: color.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: color.hairline, overflow: 'hidden' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.hairline, marginHorizontal: space.l },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 64, paddingHorizontal: space.l, paddingVertical: space.m },
  icon: { width: 26, height: 26 },
  words: { flex: 1, gap: 2 },
  speedRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, margin: space.s, padding: space.xs, paddingLeft: space.m, borderRadius: radius.full, backgroundColor: color.surface },
  pills: { flexDirection: 'row', padding: 3, borderRadius: radius.full, borderWidth: StyleSheet.hairlineWidth, borderColor: color.hairline },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36, paddingHorizontal: space.m, borderRadius: radius.full, borderWidth: 1.5, borderColor: 'transparent' },
  pillOn: { borderColor: hue.emerald.base, backgroundColor: hue.emerald.wash },
  small: { minHeight: 36, paddingHorizontal: space.m, borderRadius: radius.full, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  pressed: { opacity: 0.6 },
});
