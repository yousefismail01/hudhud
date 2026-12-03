/**
 * The mushaf's player (lib/ayah-player.ts), a glass card over the page: the reciter and the ayah, the ayah's
 * progress, and speed, back, play or pause, on, and how many times each ayah is recited. Part of the reader's
 * overlay: hidden with it by a tap on the page.
 */
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Animated, type ColorValue, Easing, Pressable, StyleSheet, View } from 'react-native';

import { ayahRef } from '@/data/quran';
import { next, nextRate, nextTimes, pause, play, previous, type PlayerState, resume, seekInAyah, stop, usePlayer, useProgress } from '@/lib/ayah-player';
import { readerPrefs } from '@/lib/mushaf-place';
import { spokenClock } from '@/lib/clock';
import { reciterOf } from '@/lib/audio-reciters';
import { router } from '@/lib/router';
import { surahAudio, useSurahAudioVersion } from '@/lib/surah-audio';
import { feel } from '@/ui/core';
import { Glass } from '@/ui/glass';
import { color, hue, opacity, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function PlayerCard({ player }: { player: PlayerState }) {
  // Redrawn as this surah's download moves on.
  useSurahAudioVersion();
  if (!player.queue) return null;
  const { surah, ayah } = ayahRef(player.queue.ayah);
  const repeating = player.queue.times > 1;
  const download = surahAudio(player.reciter, surah.n);
  return (
    <Glass round={radius.card} style={styles.card}>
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
            {player.failed ? (
              'Needs a connection. Try again.'
            ) : (
              <>
                {surah.en}: {player.basmala ? 'Bismillah' : ayah}
                {repeating ? ` · ${player.queue.round + 1} of ${player.queue.times}` : ''}
                {download?.state === 'downloading' ? ' · downloading' : ''}
              </>
            )}
          </Txt>
        </Pressable>
        <Control symbol="xmark" label="Stop" size={14} round onPress={stop} />
      </View>

      <Clocked basmala={player.basmala} />

      <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Speed ${player.rate} times`} onPress={nextRate} style={styles.rate}>
          <Txt variant="label" style={styles.bold}>
            {player.rate}×
          </Txt>
        </Pressable>
        <Control symbol="backward.fill" label="Previous ayah" size={26} onPress={previous} />
        {/* The ayah could not be loaded (no connection): Play becomes Try again, the same ayah from its start. */}
        {player.failed ? (
          <Control symbol="arrow.clockwise" label="Try again" size={30} onPress={() => player.queue && play(player.queue.ayah, player.queue.end, player.queue.times)} />
        ) : (
          <Control symbol={player.paused ? 'play.fill' : 'pause.fill'} label={player.paused ? 'Play' : 'Pause'} size={34} onPress={() => (player.paused ? resume() : pause())} />
        )}
        <Control symbol="forward.fill" label="Next ayah" size={26} onPress={next} />
        <Control symbol={repeating ? 'repeat.1' : 'repeat'} label={player.queue.times === 1 ? 'Each ayah once' : `Each ayah ${player.queue.times} times`} size={22} tint={repeating ? hue.emerald.text : undefined} onPress={nextTimes} />
      </View>
    </Glass>
  );
}

/** The clocks and the track: the only part redrawn as the recitation's clock moves (four times a second). */
function Clocked({ basmala }: { basmala: boolean }) {
  const { time, duration } = useProgress();
  const share = duration > 0 ? Math.min(1, time / duration) : 0;
  const seekable = duration > 0 && !basmala;
  return (
    <View style={styles.progressRow}>
      <Txt variant="caption" style={styles.time}>
        {clock(time)}
      </Txt>
      <SmoothTrack share={share} label={`${spokenClock(time * 1000)} of ${spokenClock(duration * 1000)}`} onSeek={seekable ? seekInAyah : undefined} />
      <Txt variant="caption" style={styles.time}>
        -{clock(Math.max(0, duration - time))}
      </Txt>
    </View>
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
 * The recitation outside the reader (owner, 2026-12-02: once out of the mushaf there was no way to control what
 * was playing): a slim glass bar over the tab pill while something is recited or paused. The name and ayah open
 * the reader at that ayah; Play or Pause and Stop are here. Nothing when nothing is recited.
 */
export function NowReciting() {
  const player = usePlayer();
  if (!player.queue) return null;
  const { surah, ayah } = ayahRef(player.queue.ayah);
  const name = reciterOf(player.reciter || readerPrefs().reciter).name;
  const place = player.failed ? 'Needs a connection' : `${surah.en}: ${player.basmala ? 'Bismillah' : ayah}`;
  const at = player.queue.ayah;
  return (
    <Glass round={radius.full} style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${place}`}
        accessibilityHint="Opens the mushaf at this ayah"
        onPress={() => {
          feel.select();
          router.push({ pathname: '/mushaf', params: { active: String(at) } });
        }}
        style={({ pressed }) => [styles.barName, pressed && styles.pressed]}>
        <Txt variant="label" numberOfLines={1} style={styles.bold}>
          {name}
        </Txt>
        <Txt variant="caption" numberOfLines={1}>
          {place}
        </Txt>
      </Pressable>
      {player.failed ? (
        <Control symbol="arrow.clockwise" label="Try again" size={22} onPress={() => player.queue && play(player.queue.ayah, player.queue.end, player.queue.times)} />
      ) : (
        <Control symbol={player.paused ? 'play.fill' : 'pause.fill'} label={player.paused ? 'Play' : 'Pause'} size={24} onPress={() => (player.paused ? resume() : pause())} />
      )}
      <Control symbol="xmark" label="Stop" size={14} round onPress={stop} />
    </Glass>
  );
}

/**
 * The ayah's progress, gliding: the player reports its place four times a second, and the fill moves to each
 * report over that quarter second (native driver) instead of jumping. Back to the start at once on a new ayah.
 * With `onSeek`, a tap or a drag along it moves within the ayah (owner, 2026-12-01): the fill follows the finger,
 * and the recitation moves there as the finger lifts.
 */
/** The track is thin: its touch reaches a full target above and below. */
const TRACK_SLOP = { top: space.m, bottom: space.m };

function SmoothTrack({ share, label, onSeek }: { share: number; label: string; onSeek?: (share: number) => void }) {
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  const was = useRef(0);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? share;
  useEffect(() => {
    if (dragging !== null || shown < was.current) x.setValue(shown);
    else Animated.timing(x, { toValue: shown, duration: PROGRESS_EVERY_MS, easing: Easing.linear, useNativeDriver: true }).start();
    was.current = shown;
  }, [shown, dragging, x]);
  const at = (locationX: number) => (width > 0 ? Math.max(0, Math.min(1, locationX / width)) : 0);
  return (
    <View
      style={styles.trackTouch}
      hitSlop={TRACK_SLOP}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole={onSeek ? 'adjustable' : undefined}
      // Adjustable, the time is its value (said again after each swipe); otherwise it is the label.
      accessibilityLabel={onSeek ? 'Playback position' : label}
      accessibilityValue={onSeek ? { text: label } : undefined}
      accessibilityActions={onSeek ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={(e) => onSeek?.(Math.max(0, Math.min(1, share + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))}
      onStartShouldSetResponder={() => !!onSeek}
      onMoveShouldSetResponder={() => !!onSeek}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => setDragging(at(e.nativeEvent.locationX))}
      onResponderMove={(e) => setDragging(at(e.nativeEvent.locationX))}
      onResponderRelease={(e) => {
        const to = at(e.nativeEvent.locationX);
        setDragging(null);
        feel.select();
        onSeek?.(to);
      }}
      onResponderTerminate={() => setDragging(null)}>
      <View pointerEvents="none" style={[styles.track, dragging !== null && styles.trackHeld]}>
        <Animated.View style={[styles.fill, dragging !== null && styles.trackHeld, { width, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width, 0], extrapolate: 'clamp' }) }] }]} />
      </View>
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
  bold: { fontFamily: face.bold },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  time: { minWidth: 40, textAlign: 'center', fontVariant: ['tabular-nums'] },
  trackTouch: { flex: 1, paddingVertical: space.s, justifyContent: 'center' },
  trackHeld: { height: 8 },
  track: { height: 5, borderRadius: radius.full, backgroundColor: color.hairline, overflow: 'hidden' },
  fill: { height: 5, borderRadius: radius.full, backgroundColor: color.text },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rate: { minWidth: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  control: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  round: { minWidth: 32, width: 32, height: 32, borderRadius: radius.full, backgroundColor: color.pillOn },
  pressed: { opacity: opacity.pressed },
});
