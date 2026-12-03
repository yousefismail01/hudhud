import { router } from '@/lib/router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { MIN_MINUTES } from '@/components/plan-summary';
import { weakSpots } from '@/lib/forecast';
import { FOCUS_LABEL } from '@/lib/focus';
import { daysWord, GOAL_WORD, goalToSay, pastWord } from '@/lib/goals';
import { hasMotive, suggestsFewerMinutes } from '@/lib/motives';
import { dayKey } from '@/lib/strength';
import { useStore } from '@/state/store';
import { useHeartOffer } from '@/ui/heart-sheet';
import { IconButton, PressCard } from '@/ui/core';
import { color, hue, type HueName, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Weak spots counted for the line; the week view lists the weakest of them. */
const WEAK_COUNTED = 99;

type Note = {
  key: string;
  text: string;
  /** What VoiceOver reads; defaults to `text`. */
  spoken?: string;
  hint?: string;
  symbol: SFSymbol;
  tone: HueName;
  onPress?: () => void;
  onDismiss?: () => void;
};

/** Today shows at most this many lines of notes, so they never stack into a wall of nags. */
export const MAX_NOTES = 2;

/**
 * Today's one slot of quiet lines, at most MAX_NOTES of them, in this order:
 * 1. behind the finish date ("Finish by a certain date"): something to act on;
 *    then one dated goal (lib/goals) that is late, behind or due within a week;
 * 2. short surahs by heart, in the first week after setup (lib/asks `heartNudge`:
 *    setup no longer asks), until taken or dismissed;
 * 3. the focus dial (lib/guidance): announced once when it is first offered, or
 *    one suggestion to move it a step, which one tap takes;
 * 4. fewer minutes when days are being missed ("Go at a pace I can keep");
 * 5. how many weak spots there are ("Fix my weak spots");
 * 6. on track for the finish date.
 * The suggestions are dismissible and remembered (`motive_hints`). Today's by-heart card counts
 * toward the two (`room`) and comes before the focus suggestion, which waits while it shows (`suggesting`). `onMinutes`
 * opens Today's minutes sheet, `onFocus` the Focus sheet, `onHeart` the by-heart sheet.
 */
export function MotiveNotes({
  onMinutes,
  onFocus,
  onHeart,
  room = MAX_NOTES,
  suggesting = false,
  saidGoal = false,
}: {
  /** Today's one line above the card (lib/shown `focusLine`) already names the goal: not said again here. */
  saidGoal?: boolean;
  onMinutes: () => void;
  onFocus: () => void;
  onHeart: () => void;
  /** Lines this slot may use: fewer while another surface on Today (the by-heart card) takes one. */
  room?: number;
  /** Another suggestion is showing (the by-heart card): the focus one waits, so only one asks at a time. */
  suggesting?: boolean;
}) {
  const { settings, status, snapshot, now, log, motiveHints, dismissPaceHint, guidance, dismissGuidance, setFocus, markAsked, goals, pausedDays, daysSet } = useStore();
  const heart = useHeartOffer();
  const motives = settings.motives;
  const hifz = settings.hifz !== false;
  const wantsWeak = hifz && hasMotive(motives, 'weak');
  const weak = useMemo(() => (wantsWeak ? weakSpots(snapshot, now, WEAK_COUNTED).length : 0), [wantsWeak, snapshot, now]);
  const recitedDays = useMemo(() => new Set(log.map((row) => row.day)), [log]);
  const today = dayKey(now);

  const all: Note[] = [];
  const dated = hifz && hasMotive(motives, 'date') && settings.targetAt > 0 && settings.goal !== 'keep';
  if (dated && status.targetMissed) {
    const fix = status.neededMinutes > settings.minutes;
    all.push({
      key: 'date',
      text: fix ? `${status.neededMinutes} min a day meets your finish date` : 'Finish date needs more time',
      spoken: fix ? `Your finish date needs more time. ${status.neededMinutes} minutes a day would meet it.` : 'Your finish date needs more time',
      hint: fix ? 'Opens your minutes a day' : 'Opens your plan',
      symbol: 'flag',
      tone: 'coral',
      onPress: fix ? onMinutes : () => router.push('/plan'),
    });
  }
  // One dated goal at most (lib/goals): late, behind, or due within a week. It opens the goal.
  const goal = hifz && !saidGoal ? goalToSay(goals) : null;
  if (goal) {
    const off = goal.status !== 'on-track';
    const word = goal.status === 'behind' ? GOAL_WORD.behind : goal.status === 'late' ? pastWord(goal.daysLeft) : daysWord(goal.daysLeft);
    all.push({
      key: 'goal',
      text: `${goal.title} · ${word}`,
      spoken: `Your goal, ${goal.title}. ${word}.`,
      hint: 'Opens the goal',
      symbol: 'target',
      tone: off ? 'coral' : 'emerald',
      onPress: () => router.push({ pathname: '/goals', params: { id: goal.goal.id } }),
    });
  }
  if (heart.nudge) {
    all.push({
      key: 'heart',
      text: 'Know short surahs by heart?',
      hint: 'Opens the short surahs you know',
      symbol: 'star',
      tone: 'gold',
      onPress: onHeart,
      onDismiss: () => void markAsked('heart'),
    });
  }
  if (hifz && guidance && !suggesting) {
    if (guidance.kind === 'available') {
      all.push({
        key: 'focus',
        text: 'You can now choose your focus',
        hint: 'Opens Focus',
        symbol: 'dial.medium',
        tone: 'emerald',
        onPress: onFocus,
        onDismiss: () => void dismissGuidance('available'),
      });
    } else {
      const review = guidance.kind === 'more-review';
      all.push({
        key: 'focus',
        text: review ? `${guidance.count} sections slipped. Review more?` : 'Holding well. More new lines?',
        spoken: review ? `${guidance.count} sections slipped this month. Review a little more?` : 'You’re holding well. Room for more new lines?',
        hint: `Changes your focus to ${FOCUS_LABEL[guidance.to]}`,
        symbol: review ? 'arrow.triangle.2.circlepath' : 'leaf',
        tone: review ? 'blue' : 'gold',
        onPress: () => void setFocus(guidance.to),
        onDismiss: () => void dismissGuidance(guidance.kind),
      });
    }
  }
  if (hifz && suggestsFewerMinutes({ settings, recitedDays, today, hints: motiveHints, minMinutes: MIN_MINUTES, paused: pausedDays, daysSet })) {
    all.push({
      key: 'pace',
      text: 'Fewer minutes may fit better',
      hint: 'Opens your minutes a day',
      symbol: 'tortoise',
      tone: 'blue',
      onPress: onMinutes,
      onDismiss: () => void dismissPaceHint(),
    });
  }
  if (weak > 0) {
    all.push({
      key: 'weak',
      text: `${weak} weak ${weak === 1 ? 'spot' : 'spots'}`,
      hint: 'Opens the week ahead',
      symbol: 'bandage',
      tone: 'sand',
      onPress: () => router.push('/week'),
    });
  }
  if (dated && !status.targetMissed && status.finishAt !== null) {
    const date = new Date(settings.targetAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    all.push({ key: 'date', text: `On track for ${date}`, symbol: 'flag', tone: 'emerald' });
  }
  const notes = all.slice(0, Math.max(0, Math.min(MAX_NOTES, room)));
  if (!notes.length) return null;

  return (
    <View style={styles.list}>
      {notes.map((note) => {
        const body = (
          <View style={styles.row}>
            <SymbolView accessible={false} name={note.symbol} size={17} weight="semibold" tintColor={hue[note.tone].text} />
            <Txt variant="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.text, { color: hue[note.tone].text }]}>
              {note.text}
            </Txt>
            {note.onPress ? <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.faint} /> : null}
          </View>
        );
        return (
          <View key={note.key} style={styles.line}>
            {note.onPress ? (
              <PressCard label={note.spoken ?? note.text} hint={note.hint} onPress={note.onPress} style={styles.grow} faceStyle={styles.face}>
                {body}
              </PressCard>
            ) : (
              <View accessible accessibilityRole="text" accessibilityLabel={note.spoken ?? note.text} style={[styles.grow, styles.plain]}>
                {body}
              </View>
            )}
            {note.onDismiss ? <IconButton symbol="xmark" label="Dismiss" onPress={note.onDismiss} /> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.s },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  grow: { flex: 1 },
  face: { paddingVertical: space.m, paddingHorizontal: space.l },
  plain: { paddingVertical: space.m, paddingHorizontal: space.l },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  text: { flex: 1, fontFamily: 'HankenGrotesk_700Bold' },
});
