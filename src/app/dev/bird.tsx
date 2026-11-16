import { Stack } from 'expo-router';
import { useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BIRD_EVENTS, BIRD_GESTURES, BIRD_MOODS, type BirdEvent } from '@/lib/bird-director';
import { Pop, Rise } from '@/components/motion';
import { Bird, BirdStage, useBird, useBirdLook } from '@/ui/bird';
import { Hudhud, HUDHUD_FRAMES, type HudhudCue, type HudhudFlight, type HudhudFrame, type HudhudMood } from '@/ui/hudhud';
import { color, hue, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * A review bench for Hudhud's motion, not linked from the app: open
 * /dev/bird. Every mood, every director event, every gesture on its own,
 * moves between places (A and B are close and one size, so he hops; the sheet
 * is another size, so he flies; Far is far enough that he glides, and every
 * flight puts its feet out before touchdown), an entrance from each edge, taps (tap him:
 * each tap differs, a third in a row startles him), fidgets on or off,
 * shadows on both canvases, Quiet and a Reduce Motion override. Tap Quiet or
 * leave the screen to check that his loops stop.
 */
type Place = 'a' | 'b' | 'far' | 'pop' | 'rise' | 'sheet';
type Motion = 'system' | 'reduced' | 'full';

export default function BirdBench() {
  const [motion, setMotion] = useState<Motion>('system');
  const [night, setNight] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [slow, setSlow] = useState(1);
  const [entry, setEntry] = useState<{ key: number; from: 'above' | 'left' | 'right' | null }>({ key: 0, from: null });
  return (
    <BirdStage
      key={entry.key}
      night={night}
      quiet={quiet}
      slowMotion={slow}
      reduceMotion={motion === 'system' ? undefined : motion === 'reduced'}>
      <Stack.Screen options={{ title: 'Hudhud bench' }} />
      <Bench
        motion={motion}
        setMotion={setMotion}
        night={night}
        setNight={setNight}
        quiet={quiet}
        setQuiet={setQuiet}
        slow={slow}
        setSlow={setSlow}
        entry={entry.from}
        enter={(from) => setEntry((e) => ({ key: e.key + 1, from }))}
      />
    </BirdStage>
  );
}

function Bench({
  motion,
  setMotion,
  night,
  setNight,
  quiet,
  setQuiet,
  slow,
  setSlow,
  entry,
  enter,
}: {
  motion: Motion;
  setMotion: (m: Motion) => void;
  night: boolean;
  setNight: (on: boolean) => void;
  quiet: boolean;
  setQuiet: (on: boolean) => void;
  slow: number;
  setSlow: (n: number) => void;
  entry: 'above' | 'left' | 'right' | null;
  enter: (from: 'above' | 'left' | 'right') => void;
}) {
  const bird = useBird();
  const look = useBirdLook();
  const [mood, setMood] = useState<HudhudMood>('idle');
  const [place, setPlace] = useState<Exclude<Place, 'sheet'>>('a');
  const [sheet, setSheet] = useState(false);
  const [ground, setGround] = useState(true);
  const [tappable, setTappable] = useState(true);
  const [alive, setAlive] = useState(true);
  const [last, setLast] = useState<string>('');
  const [lab, setLab] = useState(false);

  const fire = (event: BirdEvent) => {
    setLast(event);
    bird.react(event);
  };
  const scene = night ? color.night : color.canvas;
  const ink = night ? 'nightText' : 'text';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: night ? color.night : color.mist }]}>
      {lab ? (
        <FrameLab slow={slow} reduced={motion === 'reduced' ? true : motion === 'full' ? false : undefined} night={night} />
      ) : (
      <View style={[styles.scene, { backgroundColor: scene }]}>
        {/* The page: he stands in one of two places. */}
        <View style={styles.placeA}>
          {place === 'a' ? (
            <Bird mood={mood} size={112} arrive={entry !== null} from={entry ?? 'above'} ground={ground} tappable={tappable} alive={alive} label="Hudhud" />
          ) : (
            <View style={styles.marker} />
          )}
        </View>
        <View style={styles.placeB}>
          {place === 'b' ? <Bird mood={mood} size={112} ground={ground} tappable={tappable} alive={alive} label="Hudhud" /> : <View style={styles.marker} />}
        </View>
        {/* Far from A: a flight long enough to glide. */}
        {place === 'far' ? (
          <View style={styles.placeFar}>
            <Bird mood={mood} size={112} ground={ground} tappable={tappable} alive={alive} label="Hudhud" />
          </View>
        ) : null}
        {/* Slots inside entrance animations: measured only once they are at full size. */}
        {place === 'pop' ? (
          <Pop style={styles.placePop}>
            <Bird mood={mood} size={96} ground={ground} tappable={tappable} alive={alive} label="Hudhud" />
          </Pop>
        ) : null}
        {place === 'rise' ? (
          <Rise distance={60} style={styles.placeRise}>
            <Bird mood={mood} size={96} ground={ground} tappable={tappable} alive={alive} label="Hudhud" />
          </Rise>
        ) : null}
        {/* The glance target: the scene's primary action. */}
        <View ref={look} style={[styles.target, { borderColor: night ? color.nightLine : color.hairline }]}>
          <Txt variant="micro" tone={night ? 'nightMuted' : 'muted'}>
            PRIMARY
          </Txt>
        </View>
        {sheet ? (
          // The sheet opens (rises 60 pt) while he flies to it.
          <Rise distance={60} style={[styles.sheet, { backgroundColor: night ? color.nightSurface : hue.emerald.wash }]}>
            <Bird mood={mood} size={84} priority={1} ground={ground} tappable={tappable} alive={alive} label="Hudhud" />
            <Txt variant="label" tone={ink} style={styles.flex}>
              A sheet takes him with priority 1.
            </Txt>
          </Rise>
        ) : null}
      </View>
      )}

      <ScrollView contentContainerStyle={styles.controls}>
        <Row title="View">
          <Chip label="Scene" on={!lab} onPress={() => setLab(false)} />
          <Chip label="Frame lab" on={lab} onPress={() => setLab(true)} />
          <Chip label={slow === 1 ? 'Speed: normal' : `Speed: ${slow}x slower`} on={slow > 1} onPress={() => setSlow(slow === 1 ? 4 : slow === 4 ? 10 : 1)} />
        </Row>
        <Row title="Move to">
          <Chip label="Place A" on={place === 'a' && !sheet} onPress={() => (setSheet(false), setPlace('a'))} />
          <Chip label="Place B" on={place === 'b' && !sheet} onPress={() => (setSheet(false), setPlace('b'))} />
          <Chip label="Far (glides)" on={place === 'far' && !sheet} onPress={() => (setSheet(false), setPlace('far'))} />
          <Chip label="In a Pop" on={place === 'pop' && !sheet} onPress={() => (setSheet(false), setPlace('pop'))} />
          <Chip label="In a Rise" on={place === 'rise' && !sheet} onPress={() => (setSheet(false), setPlace('rise'))} />
          <Chip label="Sheet" on={sheet} onPress={() => setSheet(!sheet)} />
        </Row>
        <Row title="Enter from">
          <Chip label="Left" onPress={() => enter('left')} />
          <Chip label="Right" onPress={() => enter('right')} />
          <Chip label="Above" onPress={() => enter('above')} />
        </Row>
        <Row title={`Director${last ? ` (last: ${last})` : ''}`}>
          {BIRD_EVENTS.map((e) => (
            <Chip key={e} label={e} onPress={() => fire(e)} />
          ))}
        </Row>
        <Row title="Gesture">
          {BIRD_GESTURES.map((g) => (
            <Chip key={g} label={g} onPress={() => (setLast(g), bird.gesture(g))} />
          ))}
        </Row>
        <Row title="Mood">
          {BIRD_MOODS.map((m) => (
            <Chip key={m} label={m} on={mood === m} onPress={() => setMood(m)} />
          ))}
        </Row>
        <Row title="Options">
          <Chip label={`Motion: ${motion}`} onPress={() => setMotion(motion === 'system' ? 'reduced' : motion === 'reduced' ? 'full' : 'system')} />
          <Chip label="Night canvas" on={night} onPress={() => setNight(!night)} />
          <Chip label="Quiet" on={quiet} onPress={() => setQuiet(!quiet)} />
          <Chip label="Shadow" on={ground} onPress={() => setGround(!ground)} />
          <Chip label="Tappable" on={tappable} onPress={() => setTappable(!tappable)} />
          <Chip label="Fidgets" on={alive} onPress={() => setAlive(!alive)} />
        </Row>
      </ScrollView>
    </SafeAreaView>
  );
}

const CUES: HudhudCue[] = ['blink', 'lookLeft', 'lookRight', 'lookUp', ...BIRD_GESTURES];
const FRAME_NAMES = Object.keys(HUDHUD_FRAMES) as HudhudFrame[];

/**
 * One bird outside the stage, for studying the frames: step through every
 * frame as drawn (with the component's registration applied), or play each
 * sequence, slowed down if you like: each pose's blink and looks (pick the
 * mood, then blink / lookLeft / lookRight / lookUp), each pose's own hop
 * (hop, jump, bounce in celebrate, proud or wave), the turn in the air
 * through the back view (twirl), the feather ruffle (shake, in idle), and a
 * flight in place with or without the glide, ending on the landing frame.
 */
function FrameLab({ slow, reduced, night }: { slow: number; reduced?: boolean; night: boolean }) {
  const [frame, setFrame] = useState<HudhudFrame | null>(null);
  const [mood, setMood] = useState<HudhudMood>('idle');
  const [cue, setCue] = useState<{ gesture: HudhudCue; key: number } | null>(null);
  // A flight in place, on its own clock, as the stage drives one: the beat, the glide, the landing frame.
  const [progress] = useState(() => new Animated.Value(0));
  const [flight, setFlight] = useState<HudhudFlight | null>(null);
  const fly = (glide: boolean) => {
    setFrame(null);
    setMood('fly');
    const plan: HudhudFlight = { progress, glide: glide ? [0.3, 0.68] : null, land: 0.88 };
    setFlight(plan);
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: (glide ? 1600 : 900) * slow, easing: Easing.linear, useNativeDriver: true }).start(() => {
      setFlight((f) => (f === plan ? null : f));
      // Touchdown: the landing transition, onto idle's crouch.
      setMood('idle');
    });
  };
  const pick = (m: HudhudMood) => (setFrame(null), setFlight(null), setMood(m));
  return (
    <View style={[styles.lab, { backgroundColor: night ? color.night : color.canvas }]}>
      <Hudhud
        mood={mood}
        size={180}
        frame={frame ?? undefined}
        cue={cue}
        flight={flight}
        slow={slow}
        reduceMotion={reduced}
        alive={false}
        tappable
        ground={night ? 'dark' : 'light'}
      />
      <ScrollView horizontal contentContainerStyle={styles.chips} style={styles.labRow}>
        <Chip label="live" on={frame === null} onPress={() => setFrame(null)} />
        {FRAME_NAMES.map((f) => (
          <Chip key={f} label={f} on={frame === f} onPress={() => setFrame(f)} />
        ))}
      </ScrollView>
      <ScrollView horizontal contentContainerStyle={styles.chips} style={styles.labRow}>
        {LAB_MOODS.map((m) => (
          <Chip key={m} label={`mood: ${m}`} on={mood === m && !flight} onPress={() => pick(m)} />
        ))}
      </ScrollView>
      <View style={[styles.chips, styles.labRow]}>
        <Chip label="flight: beat + land" onPress={() => fly(false)} />
        <Chip label="flight: glide + land" onPress={() => fly(true)} />
        {CUES.map((c) => (
          <Chip key={c} label={c} onPress={() => (setFrame(null), setCue((p) => ({ gesture: c, key: (p?.key ?? 0) + 1 })))} />
        ))}
      </View>
    </View>
  );
}

/** The moods worth stepping through in the lab: every pose with its own blink, looks, crouch or jump, and the flight. */
const LAB_MOODS: HudhudMood[] = ['idle', 'guide', 'proud', 'thinking', 'listening', 'wave', 'celebrate', 'fly', 'surprised'];

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <Txt variant="micro" tone="muted">
        {title.toUpperCase()}
      </Txt>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

function Chip({ label, on = false, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, on && { backgroundColor: hue.emerald.wash, borderColor: hue.emerald.base }]}>
      <Txt variant="caption" tone="text">
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scene: { height: 340, overflow: 'hidden' },
  placeA: { position: 'absolute', left: 28, top: 24 },
  placeB: { position: 'absolute', right: 36, top: 120 },
  placeFar: { position: 'absolute', right: 8, bottom: 6 },
  placePop: { position: 'absolute', left: 150, top: 40 },
  placeRise: { position: 'absolute', left: 150, top: 150 },
  marker: { width: 112, height: 112, borderRadius: 56, borderWidth: 2, borderStyle: 'dashed', borderColor: color.ledge, opacity: 0.6 },
  target: {
    position: 'absolute',
    left: 40,
    top: 180,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderRadius: radius.full,
    borderWidth: 2,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 110,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.l,
    gap: space.m,
  },
  flex: { flex: 1 },
  lab: { alignItems: 'center', paddingTop: space.l, paddingBottom: space.s, gap: space.xs },
  labRow: { flexGrow: 0, alignSelf: 'stretch', paddingHorizontal: space.s },
  controls: { padding: space.l, gap: space.l },
  row: { gap: space.s },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  chip: {
    paddingHorizontal: space.m,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: color.hairline,
    backgroundColor: color.raised,
  },
});
