import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Rise } from '@/components/motion';
import { AnswerGrid, type Answer, FadingScroll, TopBar } from '@/components/onboarding-parts';
import { clockText, DAY_PARTS, type DayPart, PART_ORDER, stepTime, type TimeOfDay } from '@/lib/reminders';
import { Bird } from '@/ui/bird';
import { Button, Card, feel, Lipped } from '@/ui/core';
import { timeArt } from '@/ui/onboarding-art';
import { Sheet } from '@/ui/sheet';
import { color, margin, outline, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const PARTS: Answer<DayPart>[] = PART_ORDER.map((part) => ({ value: part, label: DAY_PARTS[part].label, art: timeArt[part] }));

/** "After Fajr, 6:30 AM". */
export function timeOfDayText(time: TimeOfDay): string {
  return `${DAY_PARTS[time.part].label}, ${clockText(time.minutes)}`;
}

/**
 * The answers to "How will reciting fit into your day?" (reference #18–#19):
 * four picture tiles, the chosen one washed, and under them the time it means,
 * which can be changed. "Another time" opens the clock at once.
 */
export function TimeOfDayChoice({
  value,
  onChange,
  width,
  height,
}: {
  value: TimeOfDay | null;
  onChange: (time: TimeOfDay) => void;
  width: number;
  height: number;
}) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <FadingScroll contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <AnswerGrid
          answers={PARTS}
          isOn={(part) => value?.part === part}
          onPick={(part) => {
            // A part keeps a time already set for it; otherwise it starts at its usual hour.
            onChange({ part, minutes: value?.part === part ? value.minutes : DAY_PARTS[part].minutes });
            if (part === 'other') setPicking(true);
          }}
          width={width}
          height={height}
        />
      </FadingScroll>
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Time, ${clockText(value.minutes)}`}
          accessibilityHint="Change the time"
          onPress={() => {
            feel.select();
            setPicking(true);
          }}
          style={({ pressed }) => [styles.timeRow, pressed && styles.pressed]}>
          <SymbolView accessible={false} name="clock" size={18} tintColor={color.muted} />
          <Txt variant="label" style={styles.timeText}>
            {clockText(value.minutes)}
          </Txt>
          <Txt variant="label" style={styles.change}>
            Change
          </Txt>
        </Pressable>
      ) : null}
      <TimeSheet
        visible={picking}
        title={value ? DAY_PARTS[value.part].label : 'Pick a time'}
        minutes={value?.minutes ?? DAY_PARTS.other.minutes}
        onChange={(minutes) => value && onChange({ ...value, minutes })}
        onClose={() => setPicking(false)}
      />
    </>
  );
}

/** A sheet to set a clock time: hours and quarter hours, each with − and +. */
export function TimeSheet({
  visible,
  title,
  minutes,
  onChange,
  onClose,
}: {
  visible: boolean;
  title: string;
  minutes: number;
  onChange: (minutes: number) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <TimeSteppers minutes={minutes} onChange={onChange} />
      <Button label="Done" onPress={onClose} />
    </Sheet>
  );
}

/** The clock, large, over an hour stepper and a quarter-hour stepper. */
export function TimeSteppers({ minutes, onChange, compact }: { minutes: number; onChange: (minutes: number) => void; compact?: boolean }) {
  return (
    <>
      <Txt variant="numeral" center style={compact ? styles.clockSmall : styles.clock} accessibilityElementsHidden importantForAccessibility="no">
        {clockText(minutes)}
      </Txt>
      <Stepper label="Hour" value={clockText(minutes)} onStep={(up) => onChange(stepTime(minutes, up ? 60 : -60))} />
      <Stepper label="Minutes" value={clockText(minutes)} onStep={(up) => onChange(stepTime(minutes, up ? 15 : -15))} />
    </>
  );
}

/** A row with − and +, adjustable for VoiceOver (swipe up or down). */
function Stepper({ label, value, onStep }: { label: string; value: string; onStep: (up: boolean) => void }) {
  const step = (up: boolean) => {
    feel.select();
    onStep(up);
  };
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment')}>
      <StepButton symbol="minus" onPress={() => step(false)} />
      <Txt variant="label" center style={styles.stepLabel}>
        {label}
      </Txt>
      <StepButton symbol="plus" onPress={() => step(true)} />
    </View>
  );
}

function StepButton({ symbol, onPress }: { symbol: 'minus' | 'plus'; onPress: () => void }) {
  return (
    <Lipped onPress={onPress} face={color.raised} edge={color.hairline} depth={3} faceStyle={styles.stepButton} accessible={false}>
      <SymbolView accessible={false} name={symbol} size={18} weight="bold" tintColor={color.text} />
    </Lipped>
  );
}

/**
 * The reminder primer (reference #20): Hudhud perched on a reminder as it
 * would arrive, what it is, and the choice. "Turn on reminders" shows the
 * system prompt, and only then; "Not now" goes on without asking.
 */
export function RemindStep({
  time,
  recommended,
  progress,
  onBack,
  onAllow,
  onSkip,
}: {
  time: TimeOfDay | null;
  /** The reciter wants a daily habit: say reminders are the suggested answer. */
  recommended?: boolean;
  progress?: number;
  onBack: () => void;
  onAllow: () => Promise<void>;
  onSkip: () => void;
}) {
  const { width } = useWindowDimensions();
  const [busy, setBusy] = useState(false);
  const bird = Math.round(Math.min(width, 480) * 0.3);
  return (
    <SafeAreaView style={styles.screen}>
      <TopBar onBack={busy ? undefined : onBack} progress={progress} />
      <View style={styles.primer}>
        <Rise style={styles.perchWrap}>
          <View style={{ paddingTop: bird * 0.72 }}>
            <Card style={styles.banner} accessible accessibilityLabel="A reminder: Time to recite. Old review and 5 new ayahs, 20 minutes.">
              <Image source={require('../../assets/images/icon.png')} style={styles.appIcon} accessible={false} />
              <View style={styles.bannerWords}>
                <View style={styles.bannerTop}>
                  <Txt variant="label" style={styles.bannerTitle}>
                    Time to recite
                  </Txt>
                  <Txt variant="caption">now</Txt>
                </View>
                <Txt variant="caption" numberOfLines={1}>
                  Old review and 5 new ayahs · 20 min
                </Txt>
              </View>
            </Card>
          </View>
          <Bird mood="encourage" size={bird} style={[styles.perch, { marginLeft: -bird / 2 }]} ground={false} />
        </Rise>
        <Rise delay={150} style={styles.words}>
          {recommended ? (
            <Txt variant="micro" tone="emerald" center>
              Suggested for a daily habit
            </Txt>
          ) : null}
          <Txt variant="display" center accessibilityRole="header" lineBreakStrategyIOS="push-out">
            Keep your time with reminders
          </Txt>
          <Txt variant="body" tone="muted" center>
            {time ? `A nudge at ${clockText(time.minutes)} on your days. Turn it off any time.` : 'A nudge on your days. Turn it off any time.'}
          </Txt>
        </Rise>
      </View>
      <View style={styles.footer}>
        <Button
          label="Turn on reminders"
          busy={busy}
          onPress={async () => {
            setBusy(true);
            await onAllow();
            setBusy(false);
          }}
        />
        <Button kind="outline" label="Not now" disabled={busy} onPress={onSkip} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: space.s },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: space.s,
    minHeight: 44,
    paddingHorizontal: space.l,
    borderRadius: radius.full,
    borderWidth: outline,
    borderColor: color.hairline,
  },
  timeText: { fontSize: 17 },
  change: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.5 },
  clock: { fontSize: 56, lineHeight: 64, letterSpacing: -1 },
  clockSmall: { fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stepLabel: { flex: 1, fontSize: 17 },
  stepButton: { width: 56, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: outline, borderColor: color.hairline },
  screen: { flex: 1, backgroundColor: color.canvas, paddingHorizontal: margin.screen },
  primer: { flex: 1, justifyContent: 'center', gap: space.xxl },
  perchWrap: { alignSelf: 'stretch', paddingHorizontal: space.s },
  perch: { position: 'absolute', left: '50%', top: 0 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.m },
  appIcon: { width: 40, height: 40, borderRadius: 10 },
  bannerWords: { flex: 1, gap: 2 },
  bannerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bannerTitle: { fontSize: 16 },
  words: { gap: space.m, paddingHorizontal: space.s },
  footer: { gap: space.s, paddingTop: space.s, paddingBottom: space.s },
});
