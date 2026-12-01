/**
 * The mushaf's player (lib/ayah-player.ts), a glass card over the page: the reciter and the ayah, the ayah's
 * progress, and speed, back, play or pause, on, and how many times each ayah is recited. Part of the reader's
 * overlay: hidden with it by a tap on the page.
 */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Animated, type ColorValue, Easing, Pressable, StyleSheet, View } from 'react-native';

import { ayahRef } from '@/data/quran';
import { next, nextRate, nextTimes, pause, previous, type PlayerState, resume, stop, usePlayer, useProgress } from '@/lib/ayah-player';
import { readerPrefs } from '@/lib/mushaf-place';
import { reciterOf } from '@/lib/audio-reciters';
import { router } from '@/lib/router';
import { surahAudio, useSurahAudioVersion } from '@/lib/surah-audio';
import { feel } from '@/ui/core';
import { Glass } from '@/ui/glass';
import { color, hue, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PlayerCard({ player }: { player: PlayerState }) {
  const { time, duration } = useProgress();
  // Redrawn as this surah's download moves on.
  useSurahAudioVersion();
  if (!player.queue) return null;
  const { surah, ayah } = ayahRef(player.queue.ayah);
  const share = duration > 0 ? Math.min(1, time / duration) : 0;
  const repeating = player.queue.times > 1;
  const download = surahAudio(player.reciter, surah.n);
  return (
    <Glass round={28} style={styles.card}>
      <View style={styles.head}>
        <View style={styles.side} />
        {/* The reciter's name opens every reciter, with whether this surah is downloaded in each (app/reciters.tsx). */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Reciter: ${reciterOf(player.reciter).name}`}
          accessibilityHint="Choose another reciter"
          onPress={() => {
            feel.select();
            router.push({ pathname: '/reciters', params: { surah: String(surah.n) } });
          }}
          hitSlop={6}
          style={({ pressed }) => [styles.flex, pressed && styles.pressed]}>
          <View style={styles.name}>
            <Txt variant="label" center numberOfLines={1} style={[styles.bold, styles.shrink]}>
              {reciterOf(player.reciter).name}
            </Txt>
            <SymbolView accessible={false} name="chevron.down" size={11} weight="semibold" tintColor={color.muted} />
          </View>
          <Txt variant="caption" center numberOfLines={1}>
            {surah.en}: {player.basmala ? 'Bismillah' : ayah}
            {repeating ? ` · ${player.queue.round + 1} of ${player.queue.times}` : ''}
            {player.failed ? ' · needs a connection' : download?.state === 'downloading' ? ' · downloading' : ''}
          </Txt>
        </Pressable>
        <Control symbol="xmark" label="Stop" size={14} round onPress={stop} />
      </View>

      <View style={styles.progressRow} accessible accessibilityLabel={`${clock(time)} of ${clock(duration)}`}>
        <Txt variant="caption" style={styles.time}>
          {clock(time)}
        </Txt>
        <SmoothTrack share={share} />
        <Txt variant="caption" style={styles.time}>
          -{clock(Math.max(0, duration - time))}
        </Txt>
      </View>

      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${player.rate} times`} onPress={nextRate} style={styles.rate}>
          <Txt variant="label" style={styles.bold}>
            {player.rate}×
          </Txt>
        </Pressable>
        <Control symbol="backward.fill" label="Previous ayah" size={26} onPress={previous} />
        <Control symbol={player.paused ? 'play.fill' : 'pause.fill'} label={player.paused ? 'Play' : 'Pause'} size={34} onPress={() => (player.paused ? resume() : pause())} />
        <Control symbol="forward.fill" label="Next ayah" size={26} onPress={next} />
        <Control symbol={repeating ? 'repeat.1' : 'repeat'} label={`Each ayah ${player.queue.times} times`} size={22} tint={repeating ? hue.emerald.text : undefined} onPress={nextTimes} />
      </View>
    </Glass>
  );
}

/**
 * The player closed (owner's design, 2026-11-30): a slim glass bar with the reciter's name and Play, so a
 * recitation is one tap away. The name opens the reciters, as on the card; Play recites from the page in view
 * (the reader) or the task's ayahs (Recite), `playLabel` saying which.
 */
export function PlayerBar({ surah, onPlay, playLabel = 'Play from this page' }: { surah: number; onPlay: () => void; playLabel?: string }) {
  // Always the reader's last choice (lib/ayah-player): the player's once it has one, else the saved one.
  const player = usePlayer();
  const name = reciterOf(player.reciter || readerPrefs().reciter).name;
  return (
    <Glass round={radius.full} style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Reciter: ${name}`}
        accessibilityHint="Choose another reciter"
        onPress={() => {
          feel.select();
          router.push({ pathname: '/reciters', params: { surah: String(surah) } });
        }}
        style={({ pressed }) => [styles.barName, pressed && styles.pressed]}>
        <Txt variant="label" numberOfLines={1} style={styles.bold}>
          {name}
        </Txt>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playLabel}
        onPress={() => {
          feel.commit();
          onPlay();
        }}
        hitSlop={8}
        style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
        <SymbolView accessible={false} name="play.fill" size={24} tintColor={color.text} />
      </Pressable>
    </Glass>
  );
}

/**
 * The ayah's progress, gliding: the player reports its place four times a second, and the fill moves to each
 * report over that quarter second (native driver) instead of jumping. Back to the start at once on a new ayah.
 */
function SmoothTrack({ share }: { share: number }) {
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  const was = useRef(0);
  useEffect(() => {
    if (share < was.current) x.setValue(share);
    else Animated.timing(x, { toValue: share, duration: PROGRESS_EVERY_MS, easing: Easing.linear, useNativeDriver: true }).start();
    was.current = share;
  }, [share, x]);
  return (
    <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.fill, { width, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width, 0], extrapolate: 'clamp' }) }] }]} />
    </View>
  );
}
/** How often the player reports its place (lib/ayah-player `updateInterval`). */
const PROGRESS_EVERY_MS = 250;

function Control({ symbol, label, size, tint, round, onPress }: { symbol: SFSymbol; label: string; size: number; tint?: ColorValue; round?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        feel.select();
        onPress();
      }}
      hitSlop={8}
      style={({ pressed }) => [styles.control, round && styles.round, pressed && styles.pressed]}>
      <SymbolView accessible={false} name={symbol} size={size} tintColor={tint ?? color.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.l, paddingRight: space.s, minHeight: 52 },
  barName: { flex: 1, paddingVertical: space.s },
  card: { paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.s, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  side: { width: 32 },
  flex: { flex: 1 },
  name: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  shrink: { flexShrink: 1 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  time: { minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums'] },
  track: { flex: 1, height: 5, borderRadius: radius.full, backgroundColor: color.hairline, overflow: 'hidden' },
  fill: { height: 5, borderRadius: radius.full, backgroundColor: color.text },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rate: { minWidth: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  control: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  round: { minWidth: 32, width: 32, height: 32, borderRadius: 16, backgroundColor: color.pillOn },
  pressed: { opacity: 0.5 },
});
