/**
 * Choose reciter, from the player's reciter name (ui/player-card.tsx: the card and the closed bar), as the
 * owner's design (2026-11-30): a sheet with Pinned and All reciters as grouped lists, and beside each reciter
 * whether the surah in question is on the phone in that voice (lib/surah-audio). Edit shows a search field,
 * a pin on every row, and a handle to drag the pinned into order. Choosing a reciter switches the recitation
 * at once (lib/ayah-player `setReciter`), keeps it as the reader's reciter, and downloads that surah in that
 * voice when it is not on the phone yet (it streams meanwhile). Pins are a preference of this phone
 * (lib/mushaf-place `ReaderPrefs.pinned`). `surah`: the surah being recited, or on the page in view.
 */
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, Easing, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { movePin, type Reciter, reciterSections, togglePin } from '@/lib/audio-reciters';
import { setReciter, usePlayer } from '@/lib/ayah-player';
import { keepPrefs, readerPrefs } from '@/lib/mushaf-place';
import { router } from '@/lib/router';
import { downloadSurah, surahAudio, type SurahAudio, useSurahAudioVersion } from '@/lib/surah-audio';
import { useReducedMotion } from '@/components/motion';
import { feel } from '@/ui/core';
import { color, hue, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Every row is this tall, so a dragged pinned row's place is its offset over it. */
const ROW = 56;
/** The room Edit's controls take at a row's right: the pin, the drag handle; and the search field's, with its margin. */
const PIN_ROOM = 40;
const HANDLE_ROOM = 40;
const SEARCH_ROOM = 52;

export default function RecitersScreen() {
  const params = useLocalSearchParams<{ surah?: string }>();
  const asked = Number(params.surah);
  const surah = Number.isInteger(asked) && asked >= 1 && asked <= 114 ? asked : null;
  const player = usePlayer();
  useSurahAudioVersion();
  const [prefs, setPrefs] = useState(() => readerPrefs());
  const [editing, setEditing] = useState(false);
  // Edit's controls slide in and out (owner's request): `shown` runs 0 → 1, and they stay drawn until it is back at 0.
  const [shown] = useState(() => new Animated.Value(0));
  const [drawn, setDrawn] = useState(false);
  const reduced = useReducedMotion();
  const toggleEdit = () => {
    feel.select();
    const next = !editing;
    setEditing(next);
    setQuery('');
    if (next) setDrawn(true);
    // A timed ease, not a spring: a spring overshoots past 0 on the way out and the widths would go negative.
    Animated.timing(shown, { toValue: next ? 1 : 0, duration: reduced ? 0 : 240, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(({ finished }) => {
      if (finished && !next) setDrawn(false);
    });
  };
  const [query, setQuery] = useState('');
  const current = player.reciter || prefs.reciter;
  const { pinned, rest } = reciterSections(prefs.pinned, editing ? query : '');

  const savePins = (next: string[]) => {
    const all = { ...readerPrefs(), pinned: next };
    setPrefs(all);
    keepPrefs(all);
  };
  // Stable, reading the saved pins: a dragged row's handlers stay the same for the whole drag.
  const moveTo = useCallback((from: number, to: number) => {
    const all = { ...readerPrefs() };
    all.pinned = movePin(all.pinned, from, to);
    setPrefs(all);
    keepPrefs(all);
  }, []);
  const choose = (r: Reciter) => {
    feel.select();
    const all = { ...readerPrefs(), reciter: r.id };
    keepPrefs(all);
    setReciter(r.id);
    if (surah && surahAudio(r.id, surah).state !== 'kept') void downloadSurah(r.id, surah);
    router.back();
  };

  const row = (r: Reciter, index: number, last: boolean, inPinned: boolean) => (
    <ReciterRow
      key={r.id}
      reciter={r}
      audio={surah ? surahAudio(r.id, surah) : null}
      selected={r.id === current}
      pinned={prefs.pinned.includes(r.id)}
      editing={editing}
      drawn={drawn}
      shown={shown}
      last={last}
      onChoose={() => choose(r)}
      onPin={() => {
        feel.toggle();
        savePins(togglePin(prefs.pinned, r.id));
      }}
      drag={inPinned && drawn && !query ? { index, count: pinned.length, onMove: moveTo } : null}
    />
  );

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Done' : 'Edit'}
          onPress={toggleEdit}
          style={({ pressed }) => [styles.slot, pressed && styles.pressed]}>
          <View style={editing ? styles.done : styles.edit}>
          {editing ? (
            <SymbolView accessible={false} name="checkmark" size={18} weight="bold" tintColor={hue.emerald.ink} />
          ) : (
            <Txt variant="label">Edit</Txt>
          )}
          </View>
        </Pressable>
        <Txt variant="label" center accessibilityRole="header" style={styles.title}>
          Choose reciter
        </Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={({ pressed }) => [styles.slot, styles.slotEnd, pressed && styles.pressed]}>
          <View style={styles.close}>
            <SymbolView accessible={false} name="xmark" size={16} weight="semibold" tintColor={color.text} />
          </View>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {drawn ? (
          <Animated.View style={{ height: shown.interpolate({ inputRange: [0, 1], outputRange: [0, SEARCH_ROOM], extrapolate: 'clamp' }), opacity: shown, overflow: 'hidden' }}>
            <View style={styles.search}>
              <SymbolView accessible={false} name="magnifyingglass" size={16} tintColor={color.muted} />
              <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor={color.muted} style={styles.searchInput} autoCorrect={false} clearButtonMode="while-editing" accessibilityLabel="Search reciters" />
            </View>
          </Animated.View>
        ) : null}

        {pinned.length ? (
          <>
            <Txt variant="title" style={styles.section}>
              Pinned
            </Txt>
            <View style={styles.group}>{pinned.map((r, i) => row(r, i, i === pinned.length - 1, true))}</View>
          </>
        ) : null}

        {rest.length ? (
          <>
            <Txt variant="title" style={styles.section}>
              All reciters
            </Txt>
            <View style={styles.group}>{rest.map((r, i) => row(r, i, i === rest.length - 1, false))}</View>
          </>
        ) : (
          <Txt variant="caption" center style={styles.lead}>
            No reciter by that name
          </Txt>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ReciterRow({
  reciter,
  audio,
  selected,
  pinned,
  editing,
  drawn,
  shown,
  last,
  onChoose,
  onPin,
  drag,
}: {
  reciter: Reciter;
  audio: SurahAudio | null;
  selected: boolean;
  pinned: boolean;
  editing: boolean;
  /** Edit's controls are drawn (editing, or sliding away); `shown` is how far in they are, 0 to 1. */
  drawn: boolean;
  shown: Animated.Value;
  last: boolean;
  onChoose: () => void;
  onPin: () => void;
  drag: { index: number; count: number; onMove: (from: number, to: number) => void } | null;
}) {
  const [y] = useState(() => new Animated.Value(0));
  const [lifted, setLifted] = useState(false);
  const index = drag?.index ?? -1;
  const count = drag?.count ?? 0;
  const onMove = drag?.onMove ?? null;
  // Made again only when the row's place changes, never mid-drag (lifting re-renders the row).
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          feel.press();
          setLifted(true);
        },
        onPanResponderMove: (_, g) => y.setValue(g.dy),
        onPanResponderRelease: (_, g) => {
          setLifted(false);
          y.setValue(0);
          if (!onMove) return;
          const to = Math.max(0, Math.min(count - 1, index + Math.round(g.dy / ROW)));
          if (to !== index) {
            feel.select();
            onMove(index, to);
          }
        },
        onPanResponderTerminate: () => {
          setLifted(false);
          y.setValue(0);
        },
      }),
    [index, count, onMove, y],
  );
  const status = audio?.state === 'kept' ? 'on this phone' : audio?.state === 'downloading' ? `downloading, ${audio.have} of ${audio.total}` : audio?.state === 'failed' ? 'download stopped' : audio ? 'not downloaded' : '';
  return (
    <Animated.View style={[styles.rowWrap, lifted && styles.lifted, { transform: [{ translateY: y }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${reciter.name}${reciter.note ? `, ${reciter.note}` : ''}${status ? `, ${status}` : ''}`}
        accessibilityHint={audio && audio.state !== 'kept' ? 'Recites in this voice and downloads this surah' : 'Recites in this voice'}
        onPress={onChoose}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
        <View style={styles.icon}>{audio ? <Download audio={audio} /> : null}</View>
        <View style={[styles.rowBody, !last && styles.rule]}>
          <View style={styles.flex}>
            <Txt variant="body" numberOfLines={1} style={selected && { color: hue.emerald.text }}>
              {reciter.name}
            </Txt>
            {reciter.note ? (
              <Txt variant="caption" numberOfLines={1}>
                {reciter.note}
              </Txt>
            ) : null}
          </View>
          {selected ? (
            <Animated.View style={{ opacity: shown.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
              <SymbolView accessible={false} name="checkmark" size={16} weight="semibold" tintColor={hue.emerald.text} />
            </Animated.View>
          ) : null}
          {drawn ? (
            // Slides in from the right edge as Edit opens, and back out as it closes.
            <Animated.View
              pointerEvents={editing ? 'auto' : 'none'}
              style={[
                styles.tools,
                {
                  width: shown.interpolate({ inputRange: [0, 1], outputRange: [0, drag ? PIN_ROOM + HANDLE_ROOM : PIN_ROOM], extrapolate: 'clamp' }),
                  opacity: shown,
                  transform: [{ translateX: shown.interpolate({ inputRange: [0, 1], outputRange: [24, 0], extrapolate: 'clamp' }) }],
                },
              ]}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: pinned }} accessibilityLabel={pinned ? `Unpin ${reciter.name}` : `Pin ${reciter.name}`} onPress={onPin} hitSlop={8} style={styles.pin}>
                <SymbolView accessible={false} name={pinned ? 'pin.slash.fill' : 'pin'} size={18} tintColor={pinned ? hue.emerald.base : color.muted} />
              </Pressable>
              {drag ? (
                <View {...responder.panHandlers} accessible accessibilityLabel={`Move ${reciter.name}`} accessibilityHint="Drag up or down to reorder" style={styles.handle}>
                  <SymbolView accessible={false} name="line.3.horizontal" size={18} tintColor={color.muted} />
                </View>
              ) : null}
            </Animated.View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

/** The surah in this voice: an outlined arrow (not on the phone), a spinner (downloading), a filled circle (on the phone). */
function Download({ audio }: { audio: SurahAudio }) {
  if (audio.state === 'downloading') return <ActivityIndicator size="small" color={color.muted} />;
  return (
    <SymbolView
      accessible={false}
      name={audio.state === 'kept' ? 'arrow.down.circle.fill' : audio.state === 'failed' ? 'exclamationmark.circle' : 'arrow.down.circle'}
      size={20}
      tintColor={audio.state === 'kept' ? hue.emerald.base : audio.state === 'failed' ? hue.coral.text : color.muted}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.s, gap: space.s },
  title: { flex: 1, fontFamily: 'HankenGrotesk_600SemiBold' },
  edit: { minWidth: 64, height: 40, paddingHorizontal: space.l, borderRadius: radius.full, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  // Both ends the same width, whatever Edit shows, so the title never moves.
  slot: { width: 72, alignItems: 'flex-start' },
  slotEnd: { alignItems: 'flex-end' },
  done: { width: 40, height: 40, borderRadius: 20, backgroundColor: hue.emerald.solid, alignItems: 'center', justifyContent: 'center' },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.s, height: 44, paddingHorizontal: space.m, borderRadius: radius.full, backgroundColor: color.surface, marginTop: space.s },
  searchInput: { flex: 1, color: color.text, fontFamily: 'HankenGrotesk_400Regular', fontSize: 16 },
  lead: { marginTop: space.s },
  section: { marginTop: space.xl, marginBottom: space.s, marginLeft: space.l },
  group: { backgroundColor: color.raised, borderRadius: radius.tile, overflow: 'hidden' },
  rowWrap: { backgroundColor: color.raised },
  lifted: { zIndex: 2, shadowColor: color.shadow, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: ROW, paddingLeft: space.l },
  rowPressed: { backgroundColor: color.surface },
  icon: { width: 28, alignItems: 'center' },
  rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: ROW, marginLeft: space.m, paddingRight: space.l },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.hairline },
  flex: { flex: 1 },
  tools: { flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  pin: { width: PIN_ROOM, height: 32, alignItems: 'center', justifyContent: 'center' },
  handle: { width: HANDLE_ROOM, height: ROW, alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.hairline, marginRight: -space.s },
});
