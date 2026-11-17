import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Cell, Segmented } from '@/components/onboarding-parts';
import { surahs, TOTAL_JUZ } from '@/data/quran';
import { type AmountUnit, daysUntil, daysWord, GOAL_PRESETS, GOAL_WORD, type GoalOutlook, GOALS_FULL, goalTitle, MAX_GOALS, type NewGoal } from '@/lib/goals';
import { dayKey, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, feel, NavBar, PressCard } from '@/ui/core';
import { Progress } from '@/ui/data';
import { Choice, Sheet } from '@/ui/sheet';
import { color, type HueName, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const AMOUNTS: Record<AmountUnit, number[]> = { juz: [1, 2, 3, 5, 10], sections: [5, 10, 20, 40] };
const TONE: Record<GoalOutlook['status'], HueName> = { met: 'gold', 'on-track': 'emerald', behind: 'coral', late: 'coral', aside: 'sand' };

/** "3 March", with the year when it is not this one. */
function dayWord(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
}

/** One line for how a goal stands: the word, then what the plan expects. */
function standing(g: GoalOutlook, today: string): string {
  if (g.status === 'met') return `Met on ${dayWord(g.goal.met ?? g.goal.by, today)}.`;
  if (g.status === 'aside') return 'Set aside. Bring it back to go on.';
  if (g.status === 'on-track') return `On track for ${dayWord(g.goal.by, today)}.`;
  const lands = g.landsOn ? `At this pace: ${dayWord(g.landsOn, today)}.` : 'Not reached at this pace.';
  return `${g.status === 'late' ? 'Late' : 'Behind'}. ${lands}`;
}

type Adding = { step: 'what' } | { step: 'surah' } | { step: 'juz' } | { step: 'amount'; of: AmountUnit } | { step: 'when'; wanted: NewGoal; days: number };
type Open = { kind: 'add'; at: Adding } | { kind: 'goal'; id: string } | { kind: 'move'; id: string; days: number } | null;

/**
 * Goals (Your plan → Goals; Today's goal line): each dated goal with its
 * progress and how it stands, a way to add one (what, then by when), and for
 * each: more minutes when that would meet it, another day, or removing it.
 * A change replans today only while nothing has been recited.
 */
export default function GoalsScreen() {
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ id?: string; add?: string }>();
  const { goals, addGoal, updateGoal, removeGoal, status, settings, updateSettings, now, log } = useStore();
  // `?id=` opens that goal (Today's line, Your plan's rows); `?add=1` opens the add flow.
  const [open, setOpen] = useState<Open>(() => {
    if (params.id) return { kind: 'goal', id: params.id };
    if (params.add === 'juz') return { kind: 'add', at: { step: 'juz' } };
    if (params.add === 'when') return { kind: 'add', at: { step: 'when', wanted: { unit: 'juz', n: 29 }, days: 91 } };
    return params.add ? { kind: 'add', at: { step: 'what' } } : null;
  });
  // The same links while the screen is already open (a second tap on Today's line).
  useEffect(() => {
    if (params.id) setOpen({ kind: 'goal', id: params.id });
    else if (params.add) setOpen({ kind: 'add', at: params.add === 'juz' ? { step: 'juz' } : params.add === 'when' ? { step: 'when', wanted: { unit: 'juz', n: 29 }, days: 91 } : { step: 'what' } });
  }, [params.id, params.add]);
  const [failed, setFailed] = useState<string | null>(null);
  // Met goals sit folded at the foot, so ten open ones stay one scannable list.
  const [metOpen, setMetOpen] = useState(false);
  const today = dayKey(now);
  const unmet = goals.filter((g) => g.status !== 'met');
  const met = goals.filter((g) => g.status === 'met');
  const full = unmet.length >= MAX_GOALS;
  const close = () => setOpen(null);
  const when = log.some((r) => r.day === today) ? 'The plan follows from tomorrow.' : undefined;
  const juzCell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 5) / 6);

  const act = async (work: Promise<boolean | { ok: boolean; message: string | null }>) => {
    setFailed(null);
    try {
      const done = await work;
      const ok = typeof done === 'boolean' ? done : done.ok;
      if (ok) feel.commit();
      else setFailed((typeof done === 'boolean' ? null : done.message) ?? 'Not saved. Try again.');
    } catch {
      feel.error();
      setFailed('Not saved. Try again.');
    }
    close();
  };

  const shown = open?.kind === 'goal' ? goals.find((g) => g.goal.id === open.id) : undefined;
  const adding = open?.kind === 'add' ? open.at : null;
  const taken = (wanted: NewGoal) => unmet.some((g) => g.goal.target.unit === wanted.unit && (wanted.unit === 'amount' ? (g.goal.target as { of: string }).of === wanted.of : (g.goal.target as { n: number }).n === wanted.n));
  const pick = (wanted: NewGoal) => setOpen({ kind: 'add', at: { step: 'when', wanted, days: 30 } });
  const nudge = (days: number, by: number) => Math.max(1, days + by);

  const whenBody = (days: number, set: (days: number) => void, done: () => void, label: string) => (
    <>
      {GOAL_PRESETS.map((p) => (
        <Choice key={p.days} label={p.label} hint={dayWord(shiftDay(today, p.days), today)} selected={days === p.days} onPress={() => set(p.days)} />
      ))}
      <View style={styles.stepper}>
        <Button kind="outline" small label="− 1 week" disabled={days <= 7} onPress={() => set(nudge(days, -7))} />
        <Txt variant="label" center style={styles.grow} accessibilityLabel={`By ${dayWord(shiftDay(today, days), today)}`}>
          {dayWord(shiftDay(today, days), today)}
        </Txt>
        <Button kind="outline" small label="+ 1 week" onPress={() => set(nudge(days, 7))} />
      </View>
      <Button label={label} onPress={done} />
    </>
  );

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Goals" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Txt variant="body" tone="muted">
          {failed ? failed : unmet.length ? 'Learned first, nearest date first.' : 'Something to memorize by a date.'}
        </Txt>
        {unmet.map((g) => (
          <PressCard key={g.goal.id} label={`${g.title}. ${standing(g, today)}`} hint="Opens the goal" onPress={() => setOpen({ kind: 'goal', id: g.goal.id })} faceStyle={styles.card}>
            <View style={styles.head}>
              <Txt variant="label" numberOfLines={1} style={styles.title}>
                {g.title}
              </Txt>
              <Txt variant="caption" tone={TONE[g.status]} style={styles.word}>
                {GOAL_WORD[g.status]}
              </Txt>
            </View>
            <Progress value={g.count.total ? g.count.kept / g.count.total : 0} tone={g.status === 'on-track' ? 'emerald' : 'gold'} />
            <View style={styles.head}>
              <Txt variant="caption" style={styles.grow}>
                {g.goal.target.unit === 'amount' ? `${g.count.kept} of ${g.count.total}` : `${g.count.kept} of ${g.count.total} sections`}
              </Txt>
              <Txt variant="caption">{daysWord(g.daysLeft)}</Txt>
            </View>
          </PressCard>
        ))}
        <Button label="Add a goal" symbol="plus" disabled={full} onPress={() => setOpen({ kind: 'add', at: { step: 'what' } })} />
        {full ? (
          <Txt variant="caption" center>
            {GOALS_FULL}
          </Txt>
        ) : null}
        {met.length ? <Button kind="text" label={metOpen ? `Hide met (${met.length})` : `Met (${met.length})`} onPress={() => setMetOpen(!metOpen)} style={styles.section} /> : null}
        {(metOpen ? met : []).map((g) => (
          <PressCard key={g.goal.id} label={`${g.title}. ${standing(g, today)}`} hint="Opens the goal" onPress={() => setOpen({ kind: 'goal', id: g.goal.id })} faceStyle={styles.card}>
            <View style={styles.head}>
              <Txt variant="label" numberOfLines={1} style={styles.title}>
                {g.title}
              </Txt>
              <Txt variant="caption" tone="gold" style={styles.word}>
                {dayWord(g.goal.met ?? g.goal.by, today)}
              </Txt>
            </View>
          </PressCard>
        ))}
      </ScrollView>

      {/* Adding: what, then by when. */}
      <Sheet visible={adding?.step === 'what'} title="New goal" message="What do you want to memorize?" onClose={close}>
        <Choice label="A surah" onPress={() => setOpen({ kind: 'add', at: { step: 'surah' } })} />
        <Choice label="A juz" onPress={() => setOpen({ kind: 'add', at: { step: 'juz' } })} />
        <Choice label="An amount" hint="So many more juz or sections" onPress={() => setOpen({ kind: 'add', at: { step: 'amount', of: 'juz' } })} />
      </Sheet>
      <Sheet visible={adding?.step === 'surah'} title="Which surah?" onClose={close}>
        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {surahs.map((s) => {
            const wanted: NewGoal = { unit: 'surah', n: s.n };
            return <Choice key={s.n} label={`${s.n}. ${s.en}`} disabled={taken(wanted)} onPress={() => pick(wanted)} />;
          })}
        </ScrollView>
      </Sheet>
      <Sheet visible={adding?.step === 'juz'} title="Which juz?" onClose={close}>
        <View style={styles.cells}>
          {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((n) => (
            <Cell key={n} size={juzCell} label={String(n)} selected={false} disabled={taken({ unit: 'juz', n })} role="radio" accessibilityLabel={`Juz ${n}`} onPress={() => pick({ unit: 'juz', n })} />
          ))}
        </View>
      </Sheet>
      <Sheet visible={adding?.step === 'amount'} title="How much more?" message="Whatever your plan learns next." onClose={close}>
        {adding?.step === 'amount' ? (
          <>
            <Segmented
              label="Counted in"
              options={[
                { value: 'juz', label: 'Juz' },
                { value: 'sections', label: 'Sections' },
              ]}
              value={adding.of}
              onPick={(of) => setOpen({ kind: 'add', at: { step: 'amount', of } })}
            />
            {AMOUNTS[adding.of].map((count) => {
              const wanted: NewGoal = { unit: 'amount', of: adding.of, count };
              return <Choice key={count} label={goalTitle({ ...wanted, base: 0 })} disabled={taken(wanted)} onPress={() => pick(wanted)} />;
            })}
          </>
        ) : null}
      </Sheet>
      <Sheet visible={adding?.step === 'when'} title="By when?" message={when} onClose={close}>
        {adding?.step === 'when'
          ? whenBody(
              adding.days,
              (days) => setOpen({ kind: 'add', at: { ...adding, days } }),
              () => void act(addGoal(adding.wanted, shiftDay(today, adding.days))),
              'Set goal',
            )
          : null}
      </Sheet>

      {/* One goal: how it stands, and what can be done about it. */}
      <Sheet visible={!!shown} title={shown?.title ?? ''} message={shown ? standing(shown, today) : undefined} onClose={close}>
        {shown && shown.status !== 'met' ? (
          <>
            {shown.canMeet && status.neededMinutes > settings.minutes ? (
              <Button
                label={`Use ${status.neededMinutes} min a day`}
                accessibilityHint="Changes your daily minutes so the goal is met"
                onPress={() => {
                  void updateSettings({ ...settings, minutes: status.neededMinutes });
                  feel.commit();
                  close();
                }}
              />
            ) : null}
            <Choice label="Move the date" hint={dayWord(shown.goal.by, today)} onPress={() => setOpen({ kind: 'move', id: shown.goal.id, days: Math.max(7, daysUntil(today, shown.goal.by)) })} />
          </>
        ) : null}
        {shown ? <Choice danger label="Remove goal" onPress={() => void act(removeGoal(shown.goal.id))} /> : null}
      </Sheet>
      <Sheet visible={open?.kind === 'move'} title="Move the date" message={when} onClose={close}>
        {open?.kind === 'move'
          ? whenBody(
              open.days,
              (days) => setOpen({ ...open, days }),
              () => void act(updateGoal(open.id, shiftDay(today, open.days))),
              'Save',
            )
          : null}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.m },
  card: { padding: space.l, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1, fontFamily: 'HankenGrotesk_700Bold' },
  word: { fontFamily: 'HankenGrotesk_700Bold' },
  grow: { flex: 1 },
  section: { marginTop: space.l },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  list: { maxHeight: 380 },
  listContent: { gap: space.s, paddingBottom: space.s },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
