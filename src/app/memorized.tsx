import { useLocalSearchParams } from 'expo-router';

import { THE_PRINT } from '@/data/mushafs';
import { router } from '@/lib/router';
import { useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HowWell, MEMORIZED_LINE, MemorizedPicker, type PickKind, pickerStyles, REVIEW_DAYS, type Reviewed, STRENGTHS } from '@/components/memorized-picker';
import { FadingScroll, PillRow, SegmentedControl } from '@/ui/controls';
import { type AyahRange, juzRange, surahRange, TOTAL_AYAHS, TOTAL_JUZ } from '@/data/quran';
import { titleOfRanges } from '@/lib/labels';
import { allKnown, applyAsk, diffMemorized, DISCARD, type Hold, type HoldChange, knownMask, knownPassages, knownShare, NOT_SAVED, partlyKnown, withKnown, withSections } from '@/lib/memorized';
import { AyahState, type Confidence, DAY_MS } from '@/lib/strength';
import { useStore } from '@/state/store';
import { useUnsavedGuard } from '@/components/unsaved-guard';
import { confirm, tell } from '@/ui/confirm';
import { Button, feel, NavBar } from '@/ui/core';
import { color, type HueName, margin, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

type Change = 'same' | Confidence;
// Four across: each answer takes the rating's own word (Solid, Shaky, Forgot), short enough for a quarter of a small phone.
const CHANGES: { value: Change; label: string; tone?: HueName }[] = [{ value: 'same', label: 'As is' }, ...STRENGTHS.map((o) => (o.value === 'weak' ? { ...o, label: 'Forgot' } : o))];
const rangeOf = (kind: PickKind, n: number) => (kind === 'juz' ? juzRange(n) : surahRange(n));

/** The stretches of a juz that pass `test`, as ranges. */
function within(juz: number, test: (id: number) => boolean): AyahRange[] {
  const { start, end } = juzRange(juz);
  const out: AyahRange[] = [];
  for (let id = start; id <= end; id++) {
    if (!test(id)) continue;
    const last = out[out.length - 1];
    if (last && last.end === id - 1) last.end = id;
    else out.push({ start: id, end: id });
  }
  return out;
}

/**
 * What you've memorized (Your plan → What you've memorized): setup's picker,
 * opened on what the reciter knows now, to add, remove, or say how well a juz
 * is held. Nothing is saved until the summary is confirmed; what was already
 * memorized keeps its strength and dates unless a change names it (lib/memorized).
 */
export default function MemorizedScreen() {
  const { width } = useWindowDimensions();
  // Opened from a juz path or a surah heading: land on it, its sections showing.
  const params = useLocalSearchParams<{ juz?: string; surah?: string }>();
  const [start] = useState(() => {
    const juz = Number(params.juz);
    const surah = Number(params.surah);
    if (Number.isInteger(juz) && juz >= 1 && juz <= TOTAL_JUZ) return { kind: 'juz' as const, n: juz };
    if (Number.isInteger(surah) && surah >= 1 && surah <= 114) return { kind: 'surah' as const, n: surah };
    return null;
  });
  const { snapshot, settings, editMemorized, byHeart, asides } = useStore();
  const [now] = useState(() => Date.now());
  const [known, setKnown] = useState(() => knownMask(snapshot));
  const [step, setStep] = useState<'pick' | 'hold'>('pick');
  // Answers for what is added, a part per juz; and changes to what was already there, per juz.
  const [strengths, setStrengths] = useState<Record<string, Confidence>>({});
  const [reviews, setReviews] = useState<Record<string, Reviewed>>({});
  const [changes, setChanges] = useState<Record<number, Confidence>>({});
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const inner = Math.min(width, 480) - margin.screen * 2;

  // What is new in each juz, and which juz already hold something that stays.
  const { addedParts, existing } = useMemo(() => {
    const addedParts: { key: string; label: string; ranges: AyahRange[] }[] = [];
    const existing: { juz: number; ranges: AyahRange[] }[] = [];
    for (let juz = 1; juz <= TOTAL_JUZ; juz++) {
      const fresh = within(juz, (id) => known[id] === 1 && snapshot.state[id] === AyahState.NotStarted);
      if (fresh.length) {
        const whole = fresh.length === 1 && fresh[0].start === juzRange(juz).start && fresh[0].end === juzRange(juz).end;
        addedParts.push({ key: `j${juz}`, label: whole ? `Juz ${juz}` : titleOfRanges(fresh), ranges: fresh });
      }
      const kept = within(juz, (id) => known[id] === 1 && snapshot.state[id] !== AyahState.NotStarted);
      if (kept.length) existing.push({ juz, ranges: kept });
    }
    return { addedParts, existing };
  }, [known, snapshot]);
  const strengthOf = (key: string): Confidence => strengths[key] ?? 'solid';
  const reviewOf = (key: string): Reviewed => reviews[key] ?? 'week';

  const diff = useMemo(() => {
    const added: Hold[] = addedParts.map((part) => ({ ranges: part.ranges, confidence: strengths[part.key] ?? 'solid', reviewedAt: now - REVIEW_DAYS[reviews[part.key] ?? 'week'] * DAY_MS }));
    const changed: HoldChange[] = existing.filter((e) => changes[e.juz]).map((e) => ({ ranges: e.ranges, confidence: changes[e.juz] }));
    return diffMemorized(snapshot, { known, added, changed }, now);
  }, [snapshot, known, addedParts, existing, strengths, reviews, changes, now]);

  const saved = useUnsavedGuard(diff.rows.length > 0, DISCARD);

  const toggleWhole = (kind: PickKind, n: number) => setKnown((mask) => withKnown(mask, [rangeOf(kind, n)], !allKnown(mask, rangeOf(kind, n))));
  // Only the sections the sheet changed: one left alone keeps its ayahs (a custom range inside it).
  const setSections = (kind: PickKind, n: number, chosen: ReadonlySet<number>, _every: number, before: ReadonlySet<number>, touched: ReadonlySet<number>) =>
    setKnown((mask) => withSections(mask, rangeOf(kind, n), chosen, before, touched));

  // Asked natively with the summary as its line; nothing is saved until Apply.
  const apply = async () => {
    if (busy || !(await confirm(applyAsk(diff)))) return;
    setBusy(true);
    try {
      await editMemorized(diff.rows);
      saved();
      router.back();
    } catch {
      void tell(NOT_SAVED.title, NOT_SAVED.message);
    } finally {
      setBusy(false);
    }
  };

  // Leaving with choices made asks first, by Close or by the swipe back: nothing here is saved until Apply.
  const leave = () => router.back();

  useAnnounce(diff.rows.length === 0 ? null : diff.summary);
  // A reader who does no hifz has nothing to edit here.
  if (settings.hifz === false) {
    return (
      <SafeAreaView style={styles.screen}>
        <NavBar close title="What you’ve memorized" onBack={() => router.back()} />
        <View style={styles.off}>
          <Txt variant="title" center accessibilityRole="header">
            Reading only
          </Txt>
          <Txt variant="body" tone="muted" center>
            Memorization is off. Turn it on in Your plan, under Memorization.
          </Txt>
          <Button kind="outline" label="Open Your plan" onPress={() => router.replace('/plan')} />
        </View>
      </SafeAreaView>
    );
  }

  const also = [byHeart.length ? `${byHeart.length} by heart` : null, asides.length ? `${asides.length} set aside` : null].filter(Boolean).join(' · ');
  const nothing = diff.rows.length === 0;
  return (
    <SafeAreaView style={styles.screen}>
      <NavBar close={step === 'pick'} title="What you’ve memorized" onBack={() => (step === 'hold' ? setStep('pick') : leave())} />
      <View style={styles.body}>
        {step === 'pick' ? (
          <>
            <View style={styles.intro}>
              <Txt variant="heading" accessibilityRole="header">
                What have you memorized?
              </Txt>
              <Txt variant="caption">{also ? `${MEMORIZED_LINE} ${also}.` : MEMORIZED_LINE}</Txt>
            </View>
            <MemorizedPicker
              width={inner}
              whole={(kind, n) => allKnown(known, rangeOf(kind, n))}
              picks={(kind, n) => knownPassages(known, rangeOf(kind, n))}
              onWhole={toggleWhole}
              onSections={setSections}
              shareOf={(kind, n) => knownShare(known, rangeOf(kind, n))}
              partOf={(passage, range) => partlyKnown(known, passage, range)}
              onRange={(range) => setKnown((mask) => withKnown(mask, [range], true))}
              onAll={() => {
                const before = known;
                setKnown((mask) => withKnown(mask, [{ start: 1, end: TOTAL_AYAHS }], true));
                return () => setKnown(before);
              }}
              mushaf={THE_PRINT}
              start={start}
            />
          </>
        ) : (
          <FadingScroll contentContainerStyle={pickerStyles.ratings} showsVerticalScrollIndicator={false}>
            {addedParts.length ? (
              <>
                <Txt variant="card">
                  How well do you hold what you added?
                </Txt>
                <HowWell
                  parts={addedParts}
                  strengthOf={strengthOf}
                  reviewOf={reviewOf}
                  onStrength={(keys, value) => setStrengths((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }))}
                  onReview={(keys, value) => setReviews((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, value])) }))}
                  allLabel="All you added"
                />
              </>
            ) : null}
            {existing.length ? (
              <PillRow label="Change how well you hold a juz" hint={`${existing.length} juz`} selected={changing} onPress={() => setChanging((on) => !on)} />
            ) : null}
            {changing
              ? existing.map(({ juz }) => (
                  <View key={juz} style={styles.change}>
                    <Txt variant="card" style={styles.changeTitle}>
                      Juz {juz}
                    </Txt>
                    <SegmentedControl
                      options={CHANGES}
                      value={changes[juz] ?? 'same'}
                      accessibilityLabel={`Juz ${juz}`}
                      onChange={(value) =>
                        setChanges((current) => {
                          const next = { ...current };
                          if (value === 'same') delete next[juz];
                          else next[juz] = value;
                          return next;
                        })
                      }
                    />
                  </View>
                ))
              : null}
            {changing ? <Txt variant="caption">A change replaces the strength your recitations earned.</Txt> : null}
          </FadingScroll>
        )}
      </View>
      <View style={styles.footer}>
        {/* What changes, once anything does (the total above is the progress). */}
        {nothing ? null : (
          <Txt variant="caption" center>
            {diff.summary}
          </Txt>
        )}
        {step === 'pick' ? (
          <Button kind="accent" label="Continue" feedback={feel.select} onPress={() => setStep('hold')} />
        ) : (
          <Button label={nothing ? 'No changes' : 'Apply'} disabled={nothing} busy={busy} onPress={() => void apply()} />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  body: { flex: 1, gap: space.m, paddingHorizontal: margin.screen },
  footer: { gap: space.s, paddingHorizontal: margin.screen, paddingTop: space.s, paddingBottom: space.s },
  intro: { gap: space.xxs },
  change: { gap: space.s, padding: space.m, borderRadius: radius.tile, backgroundColor: color.wellSoft },
  changeTitle: { paddingHorizontal: space.xs },
  off: { flex: 1, justifyContent: 'center', gap: space.m, paddingHorizontal: space.xl, paddingBottom: space.huge },
});
