import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useAnimatedValue, useColorScheme, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Emblem } from '@/emblems/emblem';
import type { EmblemState } from '@/emblems/tiers';
import { Cloud, Flower, FlyingBird, PerchedBird, Tree } from '@/garden/art';
import { FLOWER_SPOTS, type Garden, type GardenPick, TREE_SLOTS, treeStatus } from '@/garden/model';
import { GardenPalette } from '@/garden/palette';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The scene is drawn in a fixed 390 x 700 space and scaled to the screen width. */
export const SCENE_WIDTH = 390;
export const SCENE_HEIGHT = 700;

type SceneProps = {
  width: number;
  garden: Garden;
  /** Earned awards; each adds a bird. */
  birds: number;
  /** Clear skies while the streak is alive, cloud when it is not. */
  streak: number;
  /** Today's plan is finished: sunlight breaks over the hills. */
  watered: boolean;
  /** Surahs and juz that grew since the last visit; they sprout with a flourish. */
  fresh: { surahs: number[]; juz: number[] };
  /** What is currently tapped, shown with a callout. */
  picked: GardenPick | null;
  onPick: (pick: GardenPick | null) => void;
  /** Emblem for a surah, shown when its flower is tapped. */
  emblemFor: (surah: number) => EmblemState;
  /** Called when the callout itself is tapped. */
  onOpen: (pick: GardenPick) => void;
};

const CALLOUT_WIDTH = 216;

function useLoop(duration: number, delay = 0) {
  const value = useAnimatedValue(0);
  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [value, duration, delay]);
  return value;
}

function useTravel(duration: number) {
  const value = useAnimatedValue(0);
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    animation.start();
    return () => animation.stop();
  }, [value, duration]);
  return value;
}

export function GardenScene({ width, garden, birds, streak, watered, fresh, picked, emblemFor, onPick, onOpen }: SceneProps) {
  const clear = streak > 0;
  const p = GardenPalette[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const scale = width / SCENE_WIDTH;

  const swayA = useLoop(2100);
  const swayB = useLoop(2600, 400);
  const swayC = useLoop(3300, 900);
  const drift = useLoop(14000);
  const glow = useLoop(2200);
  const flight = useTravel(18000);
  const sways = [swayA, swayB, swayC];
  const turn = useTravel(60000);

  // Water runs downstream. Stroke offsets cannot use the native driver.
  const current = useAnimatedValue(0);
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(current, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: false }),
    );
    animation.start();
    return () => animation.stop();
  }, [current]);

  // Everything grows in when the garden opens; new arrivals follow with a flourish.
  const grow = useAnimatedValue(0);
  const sprout = useAnimatedValue(0);
  useEffect(() => {
    Animated.sequence([
      Animated.timing(grow, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(sprout, { toValue: 1, friction: 4, tension: 60, useNativeDriver: true }),
    ]).start();
  }, [grow, sprout]);
  const grown = (index: number) => {
    const start = ((index * 7) % 10) / 10 * 0.6;
    return grow.interpolate({ inputRange: [start, start + 0.4], outputRange: [0, 1], extrapolate: 'clamp' });
  };
  const freshSurahs = new Set(fresh.surahs);
  const freshJuz = new Set(fresh.juz);

  // The tapped thing gives a small bounce.
  const bounce = useAnimatedValue(0);
  useEffect(() => {
    if (!picked) return;
    bounce.setValue(0);
    Animated.spring(bounce, { toValue: 1, friction: 3, tension: 120, useNativeDriver: true }).start();
  }, [picked, bounce]);
  const bounced = { scale: bounce.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.14, 1] }) };
  const isPicked = (pick: GardenPick) =>
    picked?.kind === pick.kind &&
    (pick.kind === 'tree' ? picked.kind === 'tree' && picked.juz === pick.juz : true) &&
    (pick.kind === 'flower' ? picked.kind === 'flower' && picked.surah === pick.surah : true);
  const rotate = (value: Animated.Value, degrees: number) =>
    value.interpolate({ inputRange: [0, 1], outputRange: [`-${degrees}deg`, `${degrees}deg`] });

  const trees = garden.trees
    .slice(0, TREE_SLOTS.length)
    .map((tree, index) => ({ tree, slot: TREE_SLOTS[index] }))
    .sort((a, b) => a.slot.y - b.slot.y);
  const flowers = garden.flowers
    .slice(0, FLOWER_SPOTS.length)
    .map((flower, index) => ({ flower, spot: FLOWER_SPOTS[index] }))
    .sort((a, b) => a.spot.y - b.spot.y);
  const hasJuz = garden.trees.some((t) => t.stage === 'full');
  const firstSlot = TREE_SLOTS[0];
  const clouds = clear
    ? [{ x: 40, y: 206, w: 58 }, { x: 170, y: 258, w: 36 }]
    : [{ x: 20, y: 200, w: 70 }, { x: 150, y: 232, w: 64 }, { x: 250, y: 186, w: 78 }, { x: 300, y: 248, w: 54 }];

  let callout: { title: string; detail: string; warn: boolean; x: number; y: number; emblem?: EmblemState } | null = null;
  if (picked?.kind === 'tree') {
    const found = trees.find((t) => t.tree.juz === picked.juz);
    if (found) {
      const status = treeStatus(found.tree);
      callout = { title: `Juz ${found.tree.juz}`, detail: status.text, warn: status.warn, x: found.slot.x, y: found.slot.y - found.slot.h };
    }
  } else if (picked?.kind === 'flower') {
    const found = flowers.find((f) => f.flower.surah === picked.surah);
    if (found) {
      const { flower, spot } = found;
      const detail = flower.wilting
        ? flower.daysAgo > 1
          ? `Wilting, ${flower.daysAgo} days without review`
          : 'Wilting, needs review'
        : `${emblemFor(flower.surah).tierLabel} emblem`;
      callout = {
        title: flower.name,
        detail,
        warn: flower.wilting,
        x: spot.x,
        y: spot.y - spot.size * 1.5,
        emblem: emblemFor(flower.surah),
      };
    }
  } else if (picked?.kind === 'bird') {
    callout = {
      title: birds === 1 ? 'Your first award' : `${birds} awards earned`,
      detail: 'Each award brings a bird',
      warn: false,
      x: firstSlot.x + 34,
      y: firstSlot.y - firstSlot.h + 16,
    };
  } else if (picked?.kind === 'sun') {
    callout = {
      title: clear ? 'Clear skies' : 'Cloudy',
      detail: clear ? (streak === 1 ? 'Day 1 of your streak' : `${streak} days in a row`) : 'Recite today to clear the sky',
      warn: false,
      x: 316,
      y: 240,
    };
  }

  return (
    <View style={{ width, height: SCENE_HEIGHT * scale, overflow: 'hidden' }} accessibilityLabel={describe(garden, birds, clear)}>
      <View style={[styles.stage, { transform: [{ scale }] }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onPick(null)} accessible={false} />
        <Svg width={SCENE_WIDTH} height={SCENE_HEIGHT} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Defs>
            <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={p.sky1} />
              <Stop offset="0.75" stopColor={p.sky2} />
            </LinearGradient>
          </Defs>
          <Rect width={SCENE_WIDTH} height={SCENE_HEIGHT} fill="url(#sky)" />
          {p.night && (
            <G fill="#FFFFFF">
              {[[40, 190], [96, 150], [150, 210], [214, 168], [252, 232], [362, 160], [24, 252], [186, 250], [120, 268], [290, 140]].map(
                ([x, y]) => (
                  <Circle key={`${x}-${y}`} cx={x} cy={y} r={1.4} opacity={0.8} />
                ),
              )}
            </G>
          )}
          <Path d="M-10 366L72 272L122 322L192 254L272 344L332 304L400 360V430H-10z" fill={p.mountain} />
          <Path d="M72 272l-17 20 10-3 8 7 9-8 9 5zM192 254l-21 24 12-4 9 8 10-9 12 6z" fill={p.snow} />
          <Path d="M0 376Q90 322 190 356T390 340V700H0z" fill={p.hill1} />
          <Path d="M0 424Q110 376 220 412T390 396V700H0z" fill={p.hill2} />
          {hasJuz && (
            <G>
              <Rect x={256} y={397} width={58} height={5} rx={2} fill={p.stone} />
              <Rect x={260} y={393} width={50} height={5} rx={2} fill={p.stoneLight} />
              <G fill={p.dome}>
                <Rect x={264} y={370} width={4} height={24} />
                <Rect x={283} y={370} width={4} height={24} />
                <Rect x={302} y={370} width={4} height={24} />
                <Rect x={259} y={365} width={52} height={6} rx={2} />
                <Path d="M264 366a21 20 0 0 1 42 0z" />
              </G>
              <Path d="M285 346v-8" stroke={p.flowers[1]} strokeWidth={2} strokeLinecap="round" />
              <Circle cx={285} cy={336} r={2.5} fill={p.flowers[1]} />
            </G>
          )}
          <Path d="M0 482Q120 440 240 472T390 460V700H0z" fill={p.hill3} />
          <Path
            d="M204 414C190 442 262 464 236 502C206 547 120 562 96 700L176 700C194 602 276 568 292 508C304 464 232 442 244 414z"
            fill={p.sand}
            stroke={p.sand}
            strokeWidth={7}
            strokeLinejoin="round"
          />
          <Path
            d="M204 414C190 442 262 464 236 502C206 547 120 562 96 700L176 700C194 602 276 568 292 508C304 464 232 442 244 414z"
            fill={p.water}
          />
          <Ellipse cx={170} cy={622} rx={13} ry={5.5} fill={p.leafLight} />
          <Circle cx={165} cy={620} r={3.5} fill={p.flowers[0]} />
          <Ellipse cx={142} cy={664} rx={11} ry={4.5} fill={p.leaf} />
          <G fill={p.stone}>
            {[[86, 664, 13, 5.5], [96, 632, 12, 5], [118, 602, 11, 4.5], [148, 574, 10, 4], [176, 550, 9, 3.8], [196, 528, 8, 3.4]].map(
              ([cx, cy, rx, ry]) => (
                <Ellipse key={cy} cx={cx} cy={cy} rx={rx} ry={ry} />
              ),
            )}
            <Ellipse cx={286} cy={556} rx={12} ry={7} />
            <Ellipse cx={72} cy={548} rx={10} ry={6} />
          </G>
          <G fill="none" strokeLinecap="round">
            <Path d="M206 506Q256 470 306 500" stroke={p.wood} strokeWidth={8} />
            <Path d="M208 492Q256 456 304 486M214 502V488M235 492V476M256 488V472M277 490V474M298 498V484" stroke={p.trunk} strokeWidth={2.5} />
          </G>
        </Svg>

        {watered && (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }]}>
            <Svg width={SCENE_WIDTH} height={SCENE_HEIGHT}>
              <Defs>
                <LinearGradient id="beam" gradientUnits="userSpaceOnUse" x1={316} y1={206} x2={190} y2={600}>
                  <Stop offset="0" stopColor={p.sun} stopOpacity={p.night ? 0.3 : 0.55} />
                  <Stop offset="1" stopColor={p.sun} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <G fill="url(#beam)">
                <Path d="M316 206L-10 470L40 560z" />
                <Path d="M316 206L96 600L170 620z" />
                <Path d="M316 206L226 620L286 620z" />
                <Path d="M316 206L340 600L390 560z" />
              </G>
            </Svg>
          </Animated.View>
        )}

        <Svg width={SCENE_WIDTH} height={SCENE_HEIGHT} style={StyleSheet.absoluteFill} pointerEvents="none">
          {['M222 422C212 444 268 466 252 500C232 540 160 566 136 690', 'M232 440C250 462 272 480 266 508C256 548 190 580 166 660'].map(
            (d) => (
              <AnimatedPath
                key={d}
                d={d}
                fill="none"
                stroke={p.ripple}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeDasharray="8 20"
                strokeDashoffset={current.interpolate({ inputRange: [0, 1], outputRange: [0, -28] })}
              />
            ),
          )}
          {streak >= 3 &&
            [204, 310].map((x) => (
              <G key={x}>
                <Path d={`M${x} ${x === 204 ? 510 : 504}V${x === 204 ? 484 : 480}`} stroke={p.trunk} strokeWidth={3} strokeLinecap="round" />
                <Rect x={x - 4.5} y={x === 204 ? 471 : 467} width={9} height={13} rx={3} fill={p.flowers[1]} />
              </G>
            ))}
        </Svg>
        {streak >= 3 &&
          [204, 310].map((x) => (
            <Animated.View
              key={x}
              pointerEvents="none"
              style={[
                styles.lanternGlow,
                {
                  left: x - 14,
                  top: (x === 204 ? 477 : 473) - 14,
                  backgroundColor: p.flowers[1],
                  opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [p.night ? 0.3 : 0.12, p.night ? 0.7 : 0.3] }),
                },
              ]}
            />
          ))}

        {clear && !p.night && (
          <Animated.View
            pointerEvents="none"
            style={[styles.rays, { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
            <Svg width={140} height={140} viewBox="-70 -70 140 140">
              <Path
                d="M0 -58v-9M0 58v9M-58 0h-9M58 0h9M-41 -41l-6.500 -6.500M41 41l6.500 6.500M-41 41l-6.500 6.500M41 -41l6.500 -6.500"
                stroke={p.sun}
                strokeWidth={3}
                strokeLinecap="round"
              />
            </Svg>
          </Animated.View>
        )}

        <Animated.View
          style={[styles.sun, { backgroundColor: p.sun, opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.18, clear ? 0.45 : 0.25] }) }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={clear ? 'Clear skies' : 'Cloudy'}
          onPress={() => onPick({ kind: 'sun' })}
          hitSlop={16}
          style={styles.sunCore}>
          <Animated.View
            style={[styles.sunDisc, { backgroundColor: p.sun, opacity: clear ? 1 : 0.6 }, picked?.kind === 'sun' && { transform: [bounced] }]}
          />
        </Pressable>

        {clouds.map((cloud, index) => (
          <Animated.View
            key={index}
            style={[
              styles.abs,
              {
                left: cloud.x,
                top: cloud.y,
                opacity: clear ? 0.95 : 0.85,
                transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [index % 2 ? 30 : -20, index % 2 ? -20 : 36] }) }],
              },
            ]}>
            <Cloud p={p} width={cloud.w} />
          </Animated.View>
        ))}

        {trees.map(({ tree, slot }, index) => {
          const treeWidth = (slot.h * 100) / 120;
          return (
            <Pressable
              key={tree.juz}
              accessibilityRole="button"
              accessibilityLabel={`Juz ${tree.juz}, ${treeStatus(tree).text}`}
              onPress={() => onPick({ kind: 'tree', juz: tree.juz })}
              style={[styles.abs, { left: slot.x - treeWidth / 2, top: slot.y - slot.h }]}>
              <View style={[styles.shade, { backgroundColor: p.shade, width: treeWidth * 0.56, left: treeWidth * 0.22, top: slot.h - 4, height: Math.max(4, slot.h * 0.05), borderRadius: 99 }]} />
              <Animated.View
                style={{
                  transformOrigin: 'bottom',
                  transform: [
                    { scale: freshJuz.has(tree.juz) ? sprout : grown(index) },
                    { rotate: rotate(sways[index % 3], tree.stage === 'sapling' ? 3 : 1.4) },
                    ...(isPicked({ kind: 'tree', juz: tree.juz }) ? [bounced] : []),
                  ],
                }}>
                <Tree p={p} height={slot.h} stage={tree.stage} fruiting={tree.fruiting} wilting={tree.wilting > 0} />
              </Animated.View>
            </Pressable>
          );
        })}

        {birds > 0 && trees.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="A bird, one of your awards"
            onPress={() => onPick({ kind: 'bird' })}
            hitSlop={14}
            style={[styles.abs, { left: firstSlot.x + 22, top: firstSlot.y - firstSlot.h + 16 }]}>
            <Animated.View style={picked?.kind === 'bird' && { transform: [bounced] }}>
              <PerchedBird p={p} size={24} color={p.night ? p.flowers[0] : p.bird} />
            </Animated.View>
          </Pressable>
        )}

        {flowers.map(({ flower, spot }, index) => (
          <Pressable
            key={flower.surah}
            accessibilityRole="button"
            accessibilityLabel={`${flower.name}, ${flower.wilting ? 'wilting' : 'thriving'}`}
            onPress={() => onPick({ kind: 'flower', surah: flower.surah })}
            hitSlop={6}
            style={[styles.abs, { left: spot.x - spot.size / 2, top: spot.y - spot.size * 1.5 }]}>
            <Animated.View
              style={{
                transformOrigin: 'bottom',
                transform: [
                  { scale: freshSurahs.has(flower.surah) ? sprout : grown(index + 3) },
                  { rotate: rotate(sways[index % 3], flower.wilting ? 1 : 3) },
                  ...(isPicked({ kind: 'flower', surah: flower.surah }) ? [bounced] : []),
                ],
              }}>
              <Flower p={p} size={spot.size} kind={flower.surah % 3} color={p.flowers[(flower.surah + index) % 3]} wilting={flower.wilting} />
            </Animated.View>
          </Pressable>
        ))}

        {flowers
          .filter(({ flower }) => freshSurahs.has(flower.surah))
          .map(({ flower, spot }) => (
            <Animated.View
              key={`new-${flower.surah}`}
              pointerEvents="none"
              style={[
                styles.abs,
                {
                  left: spot.x - 10,
                  top: spot.y - spot.size * 1.5 - 22,
                  opacity: sprout.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 0.9] }),
                  transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.2] }) }],
                },
              ]}>
              <View style={[styles.bloom, { backgroundColor: p.flowers[1] }]} />
            </Animated.View>
          ))}

        {birds > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.abs,
              {
                transform: [
                  { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [-70, 440] }) },
                  { translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [312, 224] }) },
                ],
              },
            ]}>
            {Array.from({ length: Math.min(birds, 5) }, (_, index) => (
              <View key={index} style={[styles.abs, { left: index * 20 - (index % 2) * 8, top: (index % 3) * 11 }]}>
                <FlyingBird p={p} size={22 - index * 2} />
              </View>
            ))}
          </Animated.View>
        )}

        {p.night &&
          [[60, 520], [180, 560], [290, 470], [350, 560], [120, 450], [240, 620]].map(([x, y], index) => (
            <Animated.View
              key={index}
              style={[
                styles.firefly,
                {
                  left: x,
                  top: y,
                  backgroundColor: p.flowers[1],
                  opacity: sways[index % 3].interpolate({ inputRange: [0, 1], outputRange: [0.15, 1] }),
                  transform: [{ translateY: sways[(index + 1) % 3].interpolate({ inputRange: [0, 1], outputRange: [0, -12] }) }],
                },
              ]}
            />
          ))}

        <Svg width={SCENE_WIDTH} height={60} style={[styles.abs, { top: SCENE_HEIGHT - 60 }]} pointerEvents="none">
          <Path d="M0 28Q100 0 200 20T390 8V60H0z" fill={p.hill4} />
          <G fill={p.leafDark}>
            <Path d="M-6 60C0 12 16 -10 38 -22C28 8 24 36 26 60z" />
            <Path d="M396 60C390 12 374 -10 352 -22C362 8 366 36 364 60z" />
          </G>
        </Svg>

        {callout && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${callout.title}. ${callout.detail}. Open`}
            onPress={() => picked && onOpen(picked)}
            style={[
              styles.callout,
              {
                backgroundColor: p.night ? '#1C1C1E' : '#FFFFFF',
                left: Math.min(SCENE_WIDTH - CALLOUT_WIDTH - 8, Math.max(8, callout.x - CALLOUT_WIDTH / 2)),
                top: Math.max(150, callout.y - 66),
              },
            ]}>
            {callout.emblem && (
              <Emblem surah={callout.emblem.surah} size={40} tier={callout.emblem.tier} dim={callout.emblem.dim} />
            )}
            <View style={styles.calloutText}>
              <Text style={[styles.calloutTitle, { color: p.night ? '#F5F5F7' : '#0B0B0F' }]} numberOfLines={1}>
                {callout.title}
              </Text>
              <Text style={[styles.calloutDetail, { color: callout.warn ? p.wilt : p.night ? '#A1A1AA' : '#62626B' }]} numberOfLines={1}>
                {callout.detail}
              </Text>
            </View>
            <SymbolView name="chevron.right" size={12} tintColor={p.night ? '#A1A1AA' : '#62626B'} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function describe(garden: Garden, birds: number, clear: boolean): string {
  const trees = garden.trees.length;
  const flowers = garden.flowers.length;
  const wilting = garden.wiltingFlowers.length;
  return [
    'Your garden.',
    trees === 0 ? 'No trees yet.' : `${trees} ${trees === 1 ? 'tree' : 'trees'}.`,
    `${flowers} ${flowers === 1 ? 'flower' : 'flowers'}${wilting ? `, ${wilting} wilting` : ''}.`,
    birds ? `${birds} ${birds === 1 ? 'bird' : 'birds'}.` : '',
    clear ? 'Clear skies.' : 'Cloudy.',
  ].join(' ');
}

const styles = StyleSheet.create({
  stage: { width: SCENE_WIDTH, height: SCENE_HEIGHT, transformOrigin: 'top left' },
  abs: { position: 'absolute' },
  sun: { position: 'absolute', left: 264, top: 154, width: 104, height: 104, borderRadius: 52 },
  sunCore: { position: 'absolute', left: 286, top: 176, width: 60, height: 60 },
  sunDisc: { width: 60, height: 60, borderRadius: 30 },
  callout: {
    position: 'absolute',
    width: CALLOUT_WIDTH,
    minHeight: 48,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  calloutText: { flex: 1 },
  calloutTitle: { fontSize: 15, fontWeight: '600' },
  calloutDetail: { fontSize: 12, marginTop: 1 },
  shade: { position: 'absolute', height: 8, borderRadius: 4 },
  rays: { position: 'absolute', left: 246, top: 136, width: 140, height: 140 },
  lanternGlow: { position: 'absolute', width: 28, height: 28, borderRadius: 14 },
  bloom: { width: 10, height: 10, borderRadius: 5, marginLeft: 5, marginTop: 8, opacity: 0.85 },
  firefly: { position: 'absolute', width: 4, height: 4, borderRadius: 2 },
});
