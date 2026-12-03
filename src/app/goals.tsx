import { useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { type ReactNode, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Cell, SegmentedControl } from '@/ui/controls';
import { juzOfAyah, juzRange, surahOfAyah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { countLine, fixLabel, fixLine, fixOf, goalDay, goalFor, moveDays, paceLine, paceTone, prefillOf, previewGoal, sheetMessage, standingLine, suggestedDays } from '@/lib/goal-words';
import { type AmountUnit, daysWord, GOAL_PRESETS, GOAL_WORD, type GoalOutlook, type GoalTarget, GOALS_FULL, goalTitle, MAX_GOALS, type NewGoal, rangeOfGoal, sameTarget } from '@/lib/goals';
import { finishWindow, type Window } from '@/lib/plan';
import { AyahState, dayKey, dayStart, shiftDay } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, feel, NavBar, PressCard } from '@/ui/core';
import { Progress } from '@/ui/data';
import { Choice, Sheet } from '@/ui/sheet';
import { color, hue, type HueName, margin, radius, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

const AMOUNTS: Record<AmountUnit, number[]> = { juz: [1, 2, 3, 5, 10], sections: [5, 10, 20, 40] };
const TONE: Record<GoalOutlook['status'], HueName> = { met: 'gold', 'on-track': 'emerald', behind: 'coral', late: 'coral', aside: 'sand' };

/** "3 March", with the year when it is not this one (lib/goal-words: one wording for a goal's day). */
const dayWord = goalDay;

/**
 * Every step of the one sheet. Adding: what (the plan's next surah and juz as
 * one-tap picks), then which, then by when, where a live line says what the plan
 * will do. A goal: how it stands and the one fix, then Move or Remove.
 * One sheet whose content steps, never a sheet opened from another: iOS refuses a
 * modal while another is closing (lib/sheet-gate).
 */
type Step =
  | { k: 'what' }
  | { k: 'surah' }
  | { k: 'juz' }
  | { k: 'amount'; of: AmountUnit }
  | { k: 'when'; wanted: NewGoal; days: number; back: Step | null }
  | { k: 'goal'; id: string }
  | { k: 'move'; id: string; days: number }
  | { k: 'remove'; id: string };

/**
 * Goals (You → Goals, Your plan, the juz path, Today's goal line): each dated goal
 * with how far along it is, how it stands and the one action that fixes it; a way
 * to add one. Links: `?id=` opens one, `?add=1` the add flow, `?add=1&unit=juz|surah&n=`
 * goes straight to "By when?" for that juz or surah (or opens its goal when one is set).
 * A change replans today only while nothing has been recited.
 */
export default function GoalsScreen() {
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{ id?: string; add?: string; unit?: string; n?: string }>();
  const { goals, addGoal, updateGoal, removeGoal, status, settings, updateSettings, now, log, snapshot, agenda, plan, outlook } = useStore();
  // Each goal's landing as a window (lib/plan `finishWindow`): two projections more than the status, once per state.
  const windows = useMemo(() => (goals.some((g) => g.status !== 'met') ? finishWindow(snapshot, settings, dayStart(now), agenda, outlook).goals : null), [goals, snapshot, settings, now, agenda, outlook]);
  const windowOf = (id: string) => {
    const w = windows?.get(id);
    return w ? { window: w, now } : undefined;
  };
  const today = dayKey(now);
  const unmet = goals.filter((g) => g.status !== 'met');
  const met = goals.filter((g) => g.status === 'met');
  const full = unmet.length >= MAX_GOALS;

  /** "By when?" for `wanted`, starting on the first preset the plan reaches it by. */
  const whenFor = (wanted: NewGoal, back: Step | null): Step => {
    const far = previewGoal(snapshot, settings, now, agenda, { add: wanted, by: shiftDay(today, GOAL_PRESETS[GOAL_PRESETS.length - 1].days) }, outlook);
    return { k: 'when', wanted, days: far.ok ? suggestedDays(far.outlook.landsOn, today) : 30, back };
  };
  // Links: `?id=` (Today's line, Your plan's rows), `?add=1` (with `unit` and `n` from a juz or surah).
  const linked = (): Step | null => {
    if (params.id) return { k: 'goal', id: params.id };
    if (!params.add) return null;
    const wanted = prefillOf(params.unit, params.n);
    if (wanted) {
      const there = goalFor(goals, wanted.unit, wanted.n);
      if (there) return { k: 'goal', id: there.goal.id };
    }
    // At the cap the list says so beside the disabled Add; a link does not open a flow that cannot save.
    if (full) return null;
    if (wanted) return whenFor(wanted, { k: 'what' });
    return params.add === 'juz' ? { k: 'juz' } : { k: 'what' };
  };
  const [open, setOpen] = useState<Step | null>(linked);
  // The same links while the screen is already open (a second tap on Today's line): followed as they change.
  const link = `${params.id ?? ''}|${params.add ?? ''}|${params.unit ?? ''}|${params.n ?? ''}`;
  const [followed, setFollowed] = useState(link);
  if (link !== followed) {
    setFollowed(link);
    setOpen(linked());
  }
  // The step last shown, kept while the sheet slides away so it does not empty as it goes.
  const [lastOpen, setLastOpen] = useState(open);
  if (open && open !== lastOpen) setLastOpen(open);
  const step = open ?? lastOpen;
  const [failed, setFailed] = useState<string | null>(null);
  // Met goals sit folded at the foot, so ten open ones stay one scannable list.
  const [metOpen, setMetOpen] = useState(false);
  const close = () => setOpen(null);
  const later = log.some((r) => r.day === today) ? 'Your plan follows from tomorrow.' : null;
  const juzCell = Math.floor((Math.min(width, 480) - margin.screen * 2 - space.s * 5) / 6);

  const act = async (work: Promise<boolean | { ok: boolean; message: string | null }>) => {
    setFailed(null);
    close();
    try {
      const done = await work;
      const ok = typeof done === 'boolean' ? done : done.ok;
      if (ok) feel.commit();
      else setFailed((typeof done === 'boolean' ? null : done.message) ?? 'Not saved. Try again.');
    } catch {
      feel.error();
      setFailed('Not saved. Try again.');
    }
  };
  // More minutes a day is the one change here that reaches past the goals: what it was is kept, said, and can be put back.
  const [minutesWas, setMinutesWas] = useState<number | null>(null);
  const adoptMinutes = (minutes: number) => {
    const was = settings.minutes;
    void act(
      updateSettings({ ...settings, minutes }).then(() => {
        // The figure before any change here: a second adoption still undoes to it.
        setMinutesWas((kept) => kept ?? was);
        return true;
      }),
    );
  };
  const undoMinutes = () => {
    if (minutesWas === null) return;
    const was = minutesWas;
    void act(
      updateSettings({ ...settings, minutes: was }).then(() => {
        setMinutesWas(null);
        return true;
      }),
    );
  };

  // The same goal already open (lib/goals `sameTarget`: the one rule `addGoal` refuses by).
  const taken = (wanted: NewGoal) => unmet.some((g) => sameTarget(g.goal.target, wanted as GoalTarget));
  const memorizedIn = (start: number, end: number) => {
    for (let id = start; id <= end; id++) if (snapshot.state[id] !== AyahState.Memorized) return false;
    return true;
  };
  const surahDone = (n: number) => memorizedIn(surahRange(n).start, surahRange(n).end);
  const juzDone = (n: number) => memorizedIn(juzRange(n).start, juzRange(n).end);

  // The plan's next new lines: their surah and juz are the likeliest goals, one tap each.
  const next = plan.find((t) => t.kind === 'new' && !t.relearn && t.ranges.length)?.ranges[0].start ?? null;
  const quick: { unit: 'surah' | 'juz'; n: number }[] = next
    ? [
        { unit: 'surah' as const, n: surahOfAyah(next).n },
        { unit: 'juz' as const, n: juzOfAyah(next) },
      ].filter((w) => !taken(w))
    : [];

  // The live line: the plan run with this goal added (or moved), as it would stand once saved.
  const change = step?.k === 'when' ? { add: step.wanted, by: shiftDay(today, step.days) } : step?.k === 'move' ? { move: step.id, by: shiftDay(today, step.days) } : null;
  const changeKey = change ? JSON.stringify(change) : '';
  const preview = useMemo(
    () => (change ? previewGoal(snapshot, settings, now, agenda, change, outlook) : null),
    // One projection per change: `change` is a fresh object each render, its key is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [changeKey, snapshot, settings, now, agenda, outlook],
  );

  const shown = step && (step.k === 'goal' || step.k === 'move' || step.k === 'remove') ? goals.find((g) => g.goal.id === step.id) : undefined;

  const starts = (back: Step | null) => (
    <>
      {quick.map((w) => (
        <Choice key={`${w.unit}${w.n}`} label={goalTitle(w)} hint="Next in your plan" onPress={() => setOpen(whenFor(w, back))} />
      ))}
      <Choice label="A surah" onPress={() => setOpen({ k: 'surah' })} />
      <Choice label="A juz" onPress={() => setOpen({ k: 'juz' })} />
      <Choice label="An amount" hint="2 more juz, 10 more sections" onPress={() => setOpen({ k: 'amount', of: 'juz' })} />
    </>
  );

  useAnnounce(preview ? paceLine(preview, today) : null);
  const whenBody = (days: number, set: (days: number) => void, done: () => void, label: string, back: Step | null) => {
    const on = shiftDay(today, days);
    const usable = !!preview?.ok && preview.outlook.status !== 'met';
    return (
      <>
        {GOAL_PRESETS.map((p) => (
          <Choice key={p.days} label={p.label} hint={dayWord(shiftDay(today, p.days), today)} selected={days === p.days} onPress={() => set(p.days)} />
        ))}
        <View style={styles.stepper}>
          <Button kind="outline" small label="− 1 week" disabled={days <= 7} onPress={() => set(Math.max(1, days - 7))} repeat />
          <Txt variant="label" center style={styles.grow} accessibilityLabel={`By ${dayWord(on, today)}`}>
            {dayWord(on, today)}
          </Txt>
          <Button kind="outline" small label="+ 1 week" onPress={() => set(days + 7)} repeat />
        </View>
        {preview ? (
          <Txt variant="label" tone={paceTone(preview)} center>
            {paceLine(preview, today)}
          </Txt>
        ) : null}
        <Button label={label} disabled={!usable} onPress={done} />
        {back ? <Button kind="text" label="Back" onPress={() => setOpen(back)} /> : null}
      </>
    );
  };

  // The one sheet: its title, line and content by step.
  const sheet = (): { title: string; message?: string; body: ReactNode } | null => {
    const open = step;
    if (!open) return null;
    switch (open.k) {
      case 'what':
        return { title: 'New goal', message: 'What do you want to memorize?', body: starts({ k: 'what' }) };
      case 'surah':
        return {
          title: 'Which surah?',
          body: (
            <>
              <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
                {surahs.map((s) => {
                  const wanted: NewGoal = { unit: 'surah', n: s.n };
                  const done = surahDone(s.n);
                  const set = taken(wanted);
                  return <Choice key={s.n} label={`${s.n}. ${s.en}`} hint={done ? 'Memorized' : set ? 'Already a goal' : undefined} disabled={done || set} onPress={() => setOpen(whenFor(wanted, { k: 'surah' }))} />;
                })}
              </ScrollView>
              <Button kind="text" label="Back" onPress={() => setOpen({ k: 'what' })} />
            </>
          ),
        };
      case 'juz':
        return {
          title: 'Which juz?',
          message: 'Faded: memorized or already a goal.',
          body: (
            <>
              <View style={styles.cells}>
                {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((n) => (
                  <Cell
                    key={n}
                    size={juzCell}
                    label={String(n)}
                    selected={false}
                    disabled={juzDone(n) || taken({ unit: 'juz', n })}
                    many={false}
                    accessibilityLabel={`Juz ${n}${juzDone(n) ? ', memorized' : taken({ unit: 'juz', n }) ? ', already a goal' : ''}`}
                    onPress={() => setOpen(whenFor({ unit: 'juz', n }, { k: 'juz' }))}
                  />
                ))}
              </View>
              <Button kind="text" label="Back" onPress={() => setOpen({ k: 'what' })} />
            </>
          ),
        };
      case 'amount': {
        const of = open.of;
        return {
          title: 'How much more?',
          message: 'Whatever your plan learns next.',
          body: (
            <>
              <SegmentedControl
                accessibilityLabel="Counted in"
                options={[
                  { value: 'juz', label: 'Juz' },
                  { value: 'sections', label: 'Sections' },
                ]}
                value={of}
                onChange={(unit) => setOpen({ k: 'amount', of: unit })}
              />
              {AMOUNTS[of].map((count) => {
                const wanted: NewGoal = { unit: 'amount', of, count };
                return <Choice key={count} label={goalTitle({ ...wanted, base: 0 })} disabled={taken(wanted)} onPress={() => setOpen(whenFor(wanted, { k: 'amount', of }))} />;
              })}
              <Button kind="text" label="Back" onPress={() => setOpen({ k: 'what' })} />
            </>
          ),
        };
      }
      case 'when': {
        const at = open;
        return {
          title: `${goalTitle(at.wanted.unit === 'amount' ? { ...at.wanted, base: 0 } : at.wanted)} by when?`,
          message: later ?? undefined,
          body: whenBody(
            at.days,
            (days) => setOpen({ ...at, days }),
            () => void act(addGoal(at.wanted, shiftDay(today, at.days))),
            'Set goal',
            at.back,
          ),
        };
      }
      case 'goal': {
        if (!shown) return { title: 'Goal', message: 'This goal is no longer there.', body: <Button label="Done" onPress={close} /> };
        const fix = fixOf(shown, status.neededMinutes, settings.minutes, goals);
        const material = rangeOfGoal(shown.goal.target);
        return {
          title: shown.title,
          message: sheetMessage(shown, standingLine(shown, (d) => dayWord(d, today), windowOf(shown.goal.id))),
          body: (
            <>
              <View style={styles.sheetProgress}>
                <Progress value={shown.count.total ? shown.count.kept / shown.count.total : 0} tone={shown.status === 'met' ? 'gold' : 'emerald'} />
                <View style={styles.head}>
                  <Txt variant="caption" style={styles.grow}>
                    {countLine(shown)}
                  </Txt>
                  <Txt variant="caption">{shown.status === 'met' ? dayWord(shown.goal.met ?? shown.goal.by, today) : `By ${dayWord(shown.goal.by, today)}`}</Txt>
                </View>
              </View>
              {/* What would bring it back on track, and what that changes, said before it is done. Leaving it as it is needs nothing. */}
              {fix && fix.kind !== 'move' ? (
                <Txt variant="caption" tone="text">
                  {fixLine(fix, settings.minutes)}
                </Txt>
              ) : null}
              {fix?.kind === 'minutes' ? <Button label={fixLabel(fix)} accessibilityHint="Changes your daily minutes" onPress={() => adoptMinutes(fix.minutes)} /> : null}
              {fix?.kind === 'waits' ? <Button kind="outline" label={fixLabel(fix)} onPress={() => setOpen({ k: 'goal', id: fix.id })} /> : null}
              {/* Set-aside material is brought back where it was set aside: its juz. */}
              {shown.status === 'aside' && material ? (
                <Choice
                  label="Open its juz"
                  hint="Bring it back there"
                  onPress={() => {
                    close();
                    router.push({ pathname: '/juz/[juz]', params: { juz: String(juzOfAyah(material.start)) } });
                  }}
                />
              ) : null}
              {shown.status !== 'met' ? (
                <Choice label="Move the date" hint={dayWord(shown.goal.by, today)} onPress={() => setOpen({ k: 'move', id: shown.goal.id, days: fix ? moveDays(shown, today) : Math.max(7, shown.daysLeft) })} />
              ) : null}
              <Choice danger label="Remove goal" onPress={() => setOpen({ k: 'remove', id: shown.goal.id })} />
            </>
          ),
        };
      }
      case 'move': {
        if (!shown) return null;
        const at = open;
        return {
          title: 'Move the date',
          message: later ? `${shown.title}. ${later}` : shown.title,
          body: whenBody(
            at.days,
            (days) => setOpen({ ...at, days }),
            () => void act(updateGoal(at.id, shiftDay(today, at.days))),
            'Save',
            { k: 'goal', id: at.id },
          ),
        };
      }
      case 'remove': {
        if (!shown) return null;
        const id = open.id;
        return {
          title: `Remove ${shown.title}?`,
          message: shown.status === 'met' ? 'It leaves your list.' : 'Your plan goes back to its usual order.',
          body: (
            <>
              <Choice danger label="Remove goal" onPress={() => void act(removeGoal(id))} />
              <Button kind="text" label="Keep it" onPress={() => setOpen({ k: 'goal', id })} />
            </>
          ),
        };
      }
    }
  };
  const current = sheet();

  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Goals" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {minutesWas !== null && !failed ? (
          <View style={styles.fix}>
            <Txt variant="label" style={styles.grow}>
              Daily minutes are now {settings.minutes}
            </Txt>
            <Button kind="text" small label="Undo" accessibilityHint={`Back to ${minutesWas} minutes a day`} onPress={undoMinutes} />
          </View>
        ) : null}
        {failed ? (
          <Txt variant="body" tone="coral">
            {failed}
          </Txt>
        ) : null}
        {unmet.length ? (
          <>
            <Txt variant="body" tone="muted">
              Your plan starts with these, nearest date first.
            </Txt>
            {/* The one minutes figure meets every goal more minutes can meet: said once, above them all. */}
            {unmet.some((g) => fixOf(g, status.neededMinutes, settings.minutes, goals)?.kind === 'minutes') ? (
              <View style={styles.fix}>
                <View style={styles.grow}>
                  <Txt variant="label">Needs {status.neededMinutes} min a day</Txt>
                  <Txt variant="caption">You have {settings.minutes} now.</Txt>
                </View>
                <Button kind="go" tone="coral" small label={`Use ${status.neededMinutes} min`} accessibilityHint="Sets your daily minutes to what your goals need" onPress={() => adoptMinutes(status.neededMinutes)} />
              </View>
            ) : null}
            {unmet.map((g) => (
              <GoalCard
                key={g.goal.id}
                goal={g}
                window={windowOf(g.goal.id)}
                today={today}
                neededMinutes={status.neededMinutes}
                minutes={settings.minutes}
                all={goals}
                onSee={(id) => setOpen({ k: 'goal', id })}
                onOpen={() => setOpen({ k: 'goal', id: g.goal.id })}
                onMove={() => setOpen({ k: 'move', id: g.goal.id, days: moveDays(g, today) })}
              />
            ))}
            <Button label="Add a goal" symbol="plus" disabled={full} onPress={() => setOpen({ k: 'what' })} />
            {full ? (
              <Txt variant="caption" center>
                {GOALS_FULL}
              </Txt>
            ) : null}
          </>
        ) : (
          // No open goal: say what one is, and start right here (no extra tap on "Add").
          <View style={styles.empty}>
            <Txt variant="title" accessibilityRole="header">
              {met.length ? 'All goals met' : 'Set a goal'}
            </Txt>
            <Txt variant="body" tone="muted">
              Pick what to memorize and a day. Your plan puts it first.
            </Txt>
            <View style={styles.starts}>{starts(null)}</View>
          </View>
        )}
        {met.length ? <Button kind="text" label={metOpen ? `Hide met (${met.length})` : `Met (${met.length})`} onPress={() => setMetOpen(!metOpen)} style={styles.section} /> : null}
        {(metOpen ? met : []).map((g) => (
          <PressCard key={g.goal.id} label={`${g.title}. Met ${dayWord(g.goal.met ?? g.goal.by, today)}`} hint="Opens the goal" onPress={() => setOpen({ k: 'goal', id: g.goal.id })} faceStyle={styles.card}>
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

      <Sheet visible={!!open && !!current} title={current?.title ?? ''} message={current?.message} onClose={close}>
        {current?.body}
      </Sheet>
    </SafeAreaView>
  );
}

/** One open goal: what it is, how far along, how it stands, and the one fix when it is not on track. */
function GoalCard({
  goal: g,
  window,
  today,
  neededMinutes,
  minutes,
  all,
  onSee,
  onOpen,
  onMove,
}: {
  goal: GoalOutlook;
  /** Its landing as a window, when the projection has one. */
  window?: { window: Window; now: number };
  today: string;
  neededMinutes: number;
  minutes: number;
  /** Every goal, for the one this waits behind (lib/goal-words `fixOf`). */
  all: readonly GoalOutlook[];
  onSee: (id: string) => void;
  onOpen: () => void;
  onMove: () => void;
}) {
  const fix = fixOf(g, neededMinutes, minutes, all);
  const line = standingLine(g, (d) => dayWord(d, today), window);
  return (
    <View style={styles.goal}>
      <PressCard label={`${g.title}. ${GOAL_WORD[g.status]}. ${countLine(g)}. ${daysWord(g.daysLeft)}. ${fix?.kind === 'waits' ? fixLine(fix, minutes) : line}`} hint="Opens the goal" onPress={onOpen} faceStyle={styles.card}>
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
            {countLine(g)}
          </Txt>
          <Txt variant="caption">{daysWord(g.daysLeft)}</Txt>
        </View>
        <Txt variant="caption" tone="muted">
          {fix?.kind === 'waits' ? fixLine(fix, minutes) : line}
        </Txt>
      </PressCard>
      {/* More minutes are offered once, above the list; here only another day, when minutes cannot meet it. */}
      {fix?.kind === 'move' ? <Button kind="outline" small label={fixLabel(fix)} onPress={onMove} /> : null}
      {fix?.kind === 'waits' ? <Button kind="outline" small label={fixLabel(fix)} onPress={() => onSee(fix.id)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxl, gap: space.m },
  goal: { gap: space.s },
  fix: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.card, backgroundColor: hue.coral.wash },
  card: { padding: space.l, gap: space.s },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  title: { flex: 1, fontFamily: face.bold },
  word: { fontFamily: face.bold },
  grow: { flex: 1 },
  section: { marginTop: space.l },
  empty: { gap: space.s, paddingTop: space.m },
  starts: { gap: space.s, marginTop: space.m },
  sheetProgress: { gap: space.s, marginBottom: space.s },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  list: { maxHeight: 360 },
  listContent: { gap: space.s, paddingBottom: space.s },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});
