import { router } from "@/lib/router";
import { SymbolView } from "expo-symbols";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { captureRef } from "react-native-view-shot";
import { SafeAreaView } from "react-native-safe-area-context";

import { PressScale, Rise } from "@/components/motion";
import { dayKey, shiftDay } from "@/lib/strength";
import { useStore } from "@/state/store";
import { Art, StreakMark } from "@/ui/art";
import { Bird, BirdStage } from "@/ui/bird";
import { Card, feel, IconButton, NavBar, Panel } from "@/ui/core";
import { Choice, Sheet } from "@/ui/sheet";
import { Beads } from "@/ui/beads";
import { color, hue, margin, radius, space } from "@/ui/tokens";
import { Txt } from "@/ui/type";

const INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
const STREAK_GOALS = [7, 14, 30, 50] as const;

function words(streak: number): { title: string; line: string } {
  if (streak === 0)
    return {
      title: "Begin again",
      line: "Recite today to begin.",
    };
  if (streak < 7)
    return {
      title: "You stayed with it!",
      line: "Rest days never break it.",
    };
  if (streak < 30)
    return {
      title: "Great work!",
      line: "A habit is forming.",
    };
  return {
    title: "Steadfast",
    line: "Few keep going this long.",
  };
}

type Cell = {
  day: number;
  key: string;
  recited: boolean;
  today: boolean;
  future: boolean;
  rest: boolean;
};

/** The streak in full: the count, a month of recited days, the record and the goal. */
export default function StreakScreen() {
  return (
    <BirdStage>
      <Streak />
    </BirdStage>
  );
}

function Streak() {
  const { width } = useWindowDimensions();
  const {
    streak,
    log,
    now,
    settings,
    updateSettings,
    bestStreak,
    freezes,
    maxFreezes,
    frozenDays,
    pausedDays,
    daysToNextFreeze,
  } = useStore();
  const [offset, setOffset] = useState(0);
  const [goalOpen, setGoalOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recited = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const best = bestStreak;
  const { title, line } = words(streak);
  const goal = settings.streakGoal;
  const card = Math.min(width - margin.screen * 2, 340);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const week = useMemo(() => {
    const todayIndex = new Date(now).getDay();
    const todayKey = dayKey(now);
    return INITIALS.map((initial, i) => {
      const key = shiftDay(todayKey, i - todayIndex);
      return {
        initial,
        name: new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {
          weekday: "long",
        }),
        kept: recited.has(key),
        // A lighter day (lib/pause) with nothing recited is drawn as a day off, never as a spent freeze.
        frozen: frozenDays.has(key) && !pausedDays.has(key),
        lighter: pausedDays.has(key),
        ahead: i > todayIndex,
        rest: settings.days[i] === false || pausedDays.has(key),
      };
    });
  }, [now, recited, settings.days, frozenDays, pausedDays]);

  const month = useMemo(() => {
    const today = new Date(now);
    const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const count = new Date(
      first.getFullYear(),
      first.getMonth() + 1,
      0,
    ).getDate();
    const todayKey = dayKey(now);
    const cells: Cell[] = [];
    for (let day = 1; day <= count; day++) {
      const date = new Date(first.getFullYear(), first.getMonth(), day, 12);
      const key = dayKey(date.getTime());
      cells.push({
        day,
        key,
        recited: recited.has(key),
        today: key === todayKey,
        future: key > todayKey,
        rest: settings.days[date.getDay()] === false,
      });
    }
    return {
      name: first.toLocaleDateString(undefined, { month: "long" }),
      title: first.toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      }),
      lead: first.getDay(),
      cells,
      done: cells.filter((c) => c.recited).length,
    };
  }, [now, offset, recited, settings.days]);

  const step = (by: number) => {
    feel.select();
    setOffset((o) => Math.min(0, o + by));
  };
  const openDay = (key: string) => {
    feel.select();
    router.push({ pathname: "/history", params: { day: key } });
  };
  const setGoal = async (days: number) => {
    setProblem(null);
    try {
      await updateSettings({ ...settings, streakGoal: days });
      feel.commit();
      setGoalOpen(false);
    } catch {
      feel.error();
      setProblem("Not saved. Try again.");
    }
  };

  const shareCard = async () => {
    try {
      const uri = await captureRef(cardRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      await Share.share({
        url: uri,
        message: `${streak} day streak on Hudhud`,
      });
    } catch {
      // No image to send: the words still go.
      await Share.share({ message: `${streak} day streak on Hudhud` }).catch(
        () => {},
      );
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close title="Streak" onBack={() => router.back()} />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Rise style={styles.cardWrap}>
          <View style={{ width: card, height: card }}>
            <View
              ref={cardRef}
              collapsable={false}
              style={[styles.streakCard, { width: card, height: card }]}
              accessible
              accessibilityLabel={`${streak} day streak. ${title}`}
            >
              <Art
                name="streakCardBackground"
                size={card}
                style={StyleSheet.absoluteFill}
              />
              {/* The owner's streak hero while the streak is alive; the muted mark when it is not. */}
              <View style={[styles.cardTop, { height: card * 0.28 }]}>
                {streak > 0 ? (
                  <Art name="streakScreen" size={card * 0.28} />
                ) : (
                  <StreakMark size={card * 0.2} lit={false} />
                )}
              </View>
              <Txt variant="numeral" center style={styles.cardCount}>
                {streak}
              </Txt>
              <Txt variant="label" center style={styles.cardWord}>
                day streak
              </Txt>
              <View style={styles.cardBird}>
                <Bird
                  mood={streak >= 7 ? "proud" : "celebrate"}
                  size={card * 0.34}
                />
              </View>
            </View>
            {/* The reference's share button on the streak sheet (#108): the card itself goes out as an image. */}
            <View style={styles.shareButton}>
              <IconButton
                symbol="square.and.arrow.up"
                label="Share your streak"
                ring
                onPress={() => void shareCard()}
              />
            </View>
          </View>
        </Rise>
        <Rise delay={100} style={styles.headText}>
          <Txt variant="title" center accessibilityRole="header">
            {title}
          </Txt>
          <Txt variant="body" tone="muted" center>
            {line}
          </Txt>
        </Rise>

        <Rise delay={140} style={styles.week}>
          {week.map((day, i) => (
            <View
              key={i}
              style={styles.weekDay}
              accessible
              accessibilityLabel={`${day.name}, ${day.kept ? "kept" : day.frozen ? "covered by a freeze" : day.lighter ? "lighter day" : day.ahead ? "still to come" : day.rest ? "rest day" : "not recited"}`}
            >
              <View
                style={[
                  styles.weekDot,
                  (day.kept || day.frozen) && styles.weekDotLit,
                  day.frozen && styles.weekDotFrozen,
                  (day.ahead || day.rest) && !day.kept && styles.weekDotAhead,
                ]}
              >
                {day.kept ? (
                  <StreakMark size={26} />
                ) : day.frozen ? (
                  <Art name="streakFreeze" size={26} />
                ) : null}
              </View>
              <Txt
                variant="label"
                style={[
                  styles.weekInitial,
                  !day.kept && { color: color.faint },
                ]}
              >
                {day.initial}
              </Txt>
            </View>
          ))}
        </Rise>

        <Rise delay={160} style={styles.stats}>
          <View
            style={styles.statHalf}
            accessible
            accessibilityLabel={`${best} days, your longest streak`}
          >
            <Txt variant="title">{best}</Txt>
            <Txt variant="caption">Longest streak</Txt>
          </View>
          <View style={styles.statRule} />
          <View
            style={styles.statHalf}
            accessible
            accessibilityLabel={`${month.done} days recited in ${month.name}`}
          >
            <Txt variant="title">{month.done}</Txt>
            <Txt variant="caption">Days in {month.name}</Txt>
          </View>
        </Rise>

        <Rise delay={190} style={styles.freezeCard}>
          <View
            style={styles.freezeShields}
            accessible
            accessibilityLabel={`${freezes} of ${maxFreezes} streak freezes held`}
          >
            {Array.from({ length: maxFreezes }, (_, i) => (
              <View
                key={i}
                style={i < freezes ? undefined : styles.shieldEmpty}
              >
                <Art name="streakFreeze" size={52} />
              </View>
            ))}
          </View>
          <View style={styles.freezeText}>
            <Txt variant="label" style={styles.freezeTitle}>
              {freezes} of {maxFreezes} freezes held
            </Txt>
            <Txt variant="caption">
              {freezes >= maxFreezes
                ? "You hold the most."
                : `${daysToNextFreeze} more ${daysToNextFreeze === 1 ? "day" : "days"} to the next`}
            </Txt>
          </View>
        </Rise>

        <Rise delay={220}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={
              goal > 0
                ? `Streak goal ${goal} days, ${Math.min(streak, goal)} kept. Change goal`
                : "Set a streak goal"
            }
            onPress={() => {
              feel.select();
              setProblem(null);
              setGoalOpen(true);
            }}
          >
            <Card tint="gold" style={styles.goal}>
              <View style={styles.goalHead}>
                <View style={styles.goalText}>
                  <Txt variant="micro" tone="gold">
                    Streak goal
                  </Txt>
                  <Txt variant="title">
                    {goal === 0
                      ? "Choose a goal"
                      : streak >= goal
                        ? `${goal} days reached`
                        : `${goal - streak} ${goal - streak === 1 ? "day" : "days"} to go`}
                  </Txt>
                </View>
                <View style={styles.goalButton}>
                  <Txt variant="micro" tone="text">
                    {goal === 0 ? "Set" : "Change"}
                  </Txt>
                </View>
              </View>
              {goal > 0 ? (
                <Beads
                  kept={Math.min(streak, goal)}
                  goal={goal}
                  width={width - margin.panel * 2 - space.xl * 2}
                />
              ) : null}
            </Card>
          </PressScale>
        </Rise>

        <Rise delay={280}>
          <Panel style={styles.panel}>
            <View style={styles.monthHead}>
              <View style={styles.goalText}>
                <Txt variant="title">{month.title}</Txt>
                <Txt variant="caption">Tap a day to open it in History.</Txt>
              </View>
            </View>
            <View style={styles.stepper}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                hitSlop={12}
                onPress={() => step(-1)}
                style={styles.arrow}
              >
                <SymbolView
                  accessible={false}
                  name="chevron.left"
                  size={13}
                  tintColor={color.text}
                />
              </PressScale>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`${month.title}. Go to this month`}
                accessibilityState={{ disabled: offset === 0 }}
                disabled={offset === 0}
                onPress={() => {
                  feel.select();
                  setOffset(0);
                }}
              >
                <Txt variant="micro" tone="text">
                  {month.name}
                </Txt>
              </PressScale>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Next month"
                accessibilityState={{ disabled: offset >= 0 }}
                disabled={offset >= 0}
                hitSlop={12}
                onPress={() => step(1)}
                style={styles.arrow}
              >
                <SymbolView
                  accessible={false}
                  name="chevron.right"
                  size={13}
                  tintColor={offset >= 0 ? color.faint : color.text}
                />
              </PressScale>
            </View>
            <View style={styles.grid}>
              {INITIALS.map((initial, i) => (
                <View key={`h${i}`} style={styles.cell}>
                  <Txt variant="micro">{initial}</Txt>
                </View>
              ))}
              {Array.from({ length: month.lead }, (_, i) => (
                <View key={`b${i}`} style={styles.cell} />
              ))}
              {month.cells.map((cell, i) => {
                const column = (month.lead + i) % 7;
                // A recited day reaches toward a recited neighbour in the same row, so a run reads as one chain.
                const joinLeft =
                  column > 0 && month.cells[i - 1]?.recited && cell.recited;
                const joinRight =
                  column < 6 && month.cells[i + 1]?.recited && cell.recited;
                return (
                  <View key={cell.key} style={styles.cell}>
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel={`${new Date(`${cell.key}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${cell.recited ? "recited" : pausedDays.has(cell.key) ? "lighter day" : frozenDays.has(cell.key) ? "covered by a freeze" : cell.rest ? "rest day" : "not recited"}. Open in History`}
                      accessibilityState={{ disabled: cell.future }}
                      disabled={cell.future}
                      onPress={() => openDay(cell.key)}
                      style={styles.cellInner}
                    >
                      <View style={styles.dayWrap}>
                        {joinLeft ? (
                          <View style={[styles.link, styles.linkLeft]} />
                        ) : null}
                        {joinRight ? (
                          <View style={[styles.link, styles.linkRight]} />
                        ) : null}
                        <View
                          style={[
                            styles.day,
                            cell.recited && styles.dayRecited,
                            cell.today && !cell.recited && styles.dayToday,
                            cell.future && styles.dayAhead,
                          ]}
                        >
                          {cell.recited ? (
                            <StreakMark size={22} />
                          ) : frozenDays.has(cell.key) &&
                            !pausedDays.has(cell.key) ? (
                            <Art name="streakFreeze" size={22} />
                          ) : (cell.rest || pausedDays.has(cell.key)) &&
                            !cell.future ? (
                            <SymbolView
                              accessible={false}
                              name="moon"
                              size={12}
                              tintColor={color.faint}
                            />
                          ) : null}
                        </View>
                      </View>
                      <Txt
                        variant="micro"
                        tone={
                          cell.future ? "faint" : cell.today ? "text" : "muted"
                        }
                      >
                        {cell.day}
                      </Txt>
                    </PressScale>
                  </View>
                );
              })}
            </View>
            <View
              style={styles.key}
              accessible
              accessibilityLabel="A tick is a recited day, a moon is a rest day"
            >
              <View style={styles.keyItem}>
                <View
                  style={[styles.speck, { backgroundColor: hue.emerald.base }]}
                />
                <Txt variant="caption">recited</Txt>
              </View>
              <View style={styles.keyItem}>
                <SymbolView accessible={false} name="moon" size={11} tintColor={color.faint} />
                <Txt variant="caption">rest day</Txt>
              </View>
            </View>
          </Panel>
        </Rise>
      </ScrollView>

      <Sheet
        visible={goalOpen}
        title="Your streak goal"
        message={
          problem ??
          "How many days in a row will you keep? Rest days do not count against you."
        }
        onClose={() => setGoalOpen(false)}
      >
        {STREAK_GOALS.map((days) => (
          <Choice
            key={days}
            label={`${days} day streak`}
            selected={goal === days}
            hint={goal === days ? "Current goal" : undefined}
            onPress={() => void setGoal(days)}
          />
        ))}
        {goal > 0 ? (
          <Choice label="No goal" danger onPress={() => void setGoal(0)} />
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  cardWrap: { alignItems: "center", marginTop: space.s },
  shareButton: { position: "absolute", top: space.m, right: space.m },
  streakCard: {
    borderRadius: 28,
    overflow: "hidden",
    alignItems: "center",
    paddingTop: space.xl,
  },
  cardTop: { justifyContent: "center", marginTop: -space.s, marginBottom: -space.s },
  cardCount: { color: color.white, fontSize: 110, lineHeight: 114 },
  cardWord: {
    color: color.onStreak,
    fontFamily: "HankenGrotesk_700Bold",
    fontSize: 18,
    marginTop: -space.s,
  },
  cardBird: { position: "absolute", right: space.l, bottom: space.m },
  headText: {
    gap: space.xs,
    paddingHorizontal: margin.screen + space.l,
    marginTop: space.l,
  },
  week: {
    flexDirection: "row",
    justifyContent: "center",
    gap: space.s,
    marginTop: space.l,
  },
  weekDay: { alignItems: "center", gap: 6 },
  weekDot: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2.5,
    borderColor: color.dotRing,
    alignItems: "center",
    justifyContent: "center",
  },
  weekDotLit: { borderWidth: 0, backgroundColor: hue.gold.wash },
  weekDotAhead: { borderColor: color.dotAhead },
  weekDotFrozen: { backgroundColor: hue.emerald.wash },
  freezeCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    marginHorizontal: margin.screen,
    marginBottom: space.l,
    padding: space.l,
    borderRadius: radius.card,
    borderWidth: 2,
    borderColor: color.hairline,
  },
  freezeShields: { flexDirection: "row", gap: 2 },
  shieldEmpty: { opacity: 0.25 },
  freezeText: { flex: 1, gap: 2 },
  freezeTitle: { fontFamily: "HankenGrotesk_700Bold" },
  weekInitial: { fontSize: 13, fontFamily: "HankenGrotesk_700Bold" },
  statHalf: { flex: 1, alignItems: "center", paddingVertical: space.l, gap: 2 },
  statRule: {
    width: 1,
    alignSelf: "stretch",
    marginVertical: space.m,
    backgroundColor: color.divider,
  },
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingBottom: space.xxl, gap: space.s },
  stats: {
    flexDirection: "row",
    marginHorizontal: margin.screen,
    marginVertical: space.l,
    borderRadius: radius.card,
    backgroundColor: color.surface,
  },
  goal: { marginHorizontal: margin.panel, padding: space.xl, gap: space.l },
  goalHead: { flexDirection: "row", alignItems: "center", gap: space.m },
  goalText: { flex: 1, gap: space.xs },
  goalButton: {
    height: 36,
    paddingHorizontal: space.l,
    borderRadius: radius.full,
    backgroundColor: color.raised,
    justifyContent: "center",
  },
  panel: { marginHorizontal: margin.panel, gap: space.l },
  monthHead: { flexDirection: "row", alignItems: "center" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: 44,
    paddingHorizontal: space.l,
    borderRadius: radius.full,
    backgroundColor: color.raised,
  },
  arrow: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: {
    width: `${100 / 7}%`,
    alignItems: "center",
    gap: 4,
    marginBottom: space.m,
  },
  cellInner: { alignItems: "center", gap: 4, width: "100%" },
  dayWrap: {
    width: "100%",
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  day: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: color.raised,
    alignItems: "center",
    justifyContent: "center",
  },
  dayRecited: { backgroundColor: hue.emerald.base },
  dayToday: {
    borderWidth: 1.5,
    borderColor: color.text,
    backgroundColor: color.canvas,
  },
  dayAhead: { opacity: 0.4 },
  link: {
    position: "absolute",
    height: 14,
    backgroundColor: hue.emerald.deep,
    top: 13,
  },
  linkLeft: { left: 0, right: "50%" },
  linkRight: { left: "50%", right: 0 },
  key: { flexDirection: "row", gap: space.l },
  keyItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  speck: { width: 8, height: 8, borderRadius: 4 },
});
