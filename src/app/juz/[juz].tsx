import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale, Rise } from '@/components/motion';
import { type AyahRange, juzPages, juzRange, pageRange, surahs, surahsOnPage } from '@/data/quran';
import { pageOutlook } from '@/lib/plan';
import { summarize } from '@/lib/snapshot';
import { AyahState, type AyahStateValue, type Confidence, confidenceOf } from '@/lib/strength';
import { useStore } from '@/state/store';
import { Button, feel, IconButton, Panel } from '@/ui/core';
import { LegendChips, PressablePill } from '@/ui/filters';
import { outlookLine } from '@/ui/outlook';
import { Choice, Sheet } from '@/ui/sheet';
import { SimilarOnPage } from '@/ui/similar';
import { color, hue, margin, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Level = Confidence | 'none';
const WORD: Record<Level, string> = {
  solid: 'Solid',
  shaky: 'Shaky',
  weak: 'Slipping',
  none: 'Not yet',
};
const MARK: Record<Confidence, SFSymbol> = {
  solid: 'checkmark',
  shaky: 'minus',
  weak: 'exclamationmark',
};

const CHOICES: {
  key: Level;
  label: string;
  state: AyahStateValue;
  confidence?: Confidence;
}[] = [
  {
    key: 'solid',
    label: 'Memorized, solid',
    state: AyahState.Memorized,
    confidence: 'solid',
  },
  {
    key: 'shaky',
    label: 'Memorized, shaky',
    state: AyahState.Memorized,
    confidence: 'shaky',
  },
  {
    key: 'weak',
    label: 'Memorized, slipping',
    state: AyahState.Memorized,
    confidence: 'weak',
  },
  { key: 'none', label: 'Not memorized', state: AyahState.NotStarted },
];

type Target = {
  title: string;
  message: string;
  range: AyahRange;
  current?: Level;
  /** A single page: the sheet also says which of its verses resemble verses elsewhere. */
  page?: boolean;
};

/** One juz, page by page: a disc per page coloured by how firmly it is kept. Tap a page to change it. */
export default function JuzScreen() {
  const { juz: param } = useLocalSearchParams<{ juz: string }>();
  const juz = Math.min(30, Math.max(1, Number(param) || 1));
  const { snapshot, settings, now, markRanges } = useStore();
  const [picked, setPicked] = useState<Level | undefined>();
  const [target, setTarget] = useState<Target | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const numbers = juzPages[juz - 1];
  const pages = useMemo(
    () =>
      numbers.map((page) => {
        const found = summarize(snapshot, pageRange(page), now);
        const level: Level = found.memorized === 0 ? 'none' : confidenceOf(found.strength);
        return { page, level, share: found.memorized / found.total };
      }),
    [numbers, snapshot, now],
  );
  // How the plan treats each memorized page, and when it comes back.
  const outlook = useMemo(() => new Map(pageOutlook(snapshot, settings, now).map((p) => [p.page, p])), [snapshot, settings, now]);
  const counts = useMemo(() => {
    const c: Record<Level, number> = { solid: 0, shaky: 0, weak: 0, none: 0 };
    for (const p of pages) c[p.level]++;
    return c;
  }, [pages]);
  const inJuz = useMemo(() => {
    const range = juzRange(juz);
    return surahs
      .filter((s) => s.start <= range.end && s.start + s.ayahs - 1 >= range.start)
      .map((s) => {
        const start = Math.max(s.start, range.start);
        const end = Math.min(s.start + s.ayahs - 1, range.end);
        const found = summarize(snapshot, { start, end }, now);
        const level: Level = found.memorized === 0 ? 'none' : confidenceOf(found.strength);
        return {
          surah: s,
          range: { start, end },
          from: start - s.start + 1,
          to: end - s.start + 1,
          level,
          kept: found.memorized / found.total,
        };
      });
  }, [juz, snapshot, now]);

  const ask = (next: Target) => {
    setProblem(null);
    setTarget(next);
    setOpen(true);
  };
  const choose = async (choice: (typeof CHOICES)[number]) => {
    if (!target) return;
    setBusy(true);
    setProblem(null);
    try {
      await markRanges([target.range], choice.state, choice.confidence);
      feel.commit();
      setOpen(false);
    } catch {
      feel.error();
      setProblem('That could not be saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const kept = pages.filter((p) => p.level !== 'none').length;
  const first = inJuz[0]?.surah.en ?? '';
  const last = inJuz[inJuz.length - 1]?.surah.en ?? '';

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <IconButton symbol="chevron.left" label="Back to Journey" onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Rise style={styles.head}>
          <Txt variant="display" accessibilityRole="header">
            Juz {juz}
          </Txt>
          <Txt variant="caption">
            {first === last ? first : `${first} to ${last}`} · pages {numbers[0]}–{numbers[numbers.length - 1]}
          </Txt>
        </Rise>

        <Rise delay={80}>
          <Panel style={styles.panel}>
            <View style={styles.summary}>
              <Txt variant="title" style={styles.big}>
                {kept}
                <Txt variant="title" tone="muted" style={styles.big}>
                  /{numbers.length}
                </Txt>
              </Txt>
              <Txt variant="micro" style={styles.summaryLabel}>
                pages{'\n'}kept
              </Txt>
            </View>
            <PressablePill
              unit="pages"
              rest={counts.none}
              picked={picked === 'none' ? undefined : (picked as Confidence | undefined)}
              onPick={setPicked}
              parts={(['solid', 'shaky', 'weak'] as Confidence[]).map((level) => ({
                key: level,
                tone: ratingHue[level],
                share: counts[level],
                label: WORD[level],
              }))}
            />
            <LegendChips
              unit="pages"
              picked={picked}
              onPick={setPicked}
              items={(['solid', 'shaky', 'weak', 'none'] as Level[]).map((level) => ({
                key: level,
                tone: level === 'none' ? undefined : ratingHue[level],
                label: WORD[level],
                count: counts[level],
              }))}
            />
          </Panel>
        </Rise>

        <Rise delay={140}>
          <Panel style={styles.panel}>
            <View>
              <Txt variant="title">Pages</Txt>
              <Txt variant="caption">Tap a page to set how well you know it.</Txt>
            </View>
            <View style={styles.grid}>
              {pages.map(({ page, level, share }) => {
                const dimmed = picked !== undefined && picked !== level;
                const tone = level === 'none' ? undefined : ratingHue[level];
                return (
                  <View key={page} style={styles.cell}>
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel={`Page ${page}, ${level === 'none' ? 'not memorized' : `${WORD[level].toLowerCase()}${share < 1 ? `, ${Math.round(share * 100)} percent memorized` : ''}`}. Change`}
                      onPress={() => {
                        feel.select();
                        ask({
                          title: `Page ${page}`,
                          message: [
                            surahsOnPage(page)
                              .map((s) => s.en)
                              .join(', '),
                            ...(outlook.has(page) ? [outlookLine(outlook.get(page)!, now)] : []),
                          ].join('\n'),
                          range: pageRange(page),
                          current: share === 1 || level === 'none' ? level : undefined,
                          page: true,
                        });
                      }}
                      style={[styles.cellInner, dimmed && styles.dimmed]}>
                      <View style={[styles.disc, tone ? { backgroundColor: hue[tone].base } : styles.blank]}>
                        {tone ? (
                          <SymbolView name={MARK[level as Confidence]} size={15} weight="bold" tintColor={hue[tone].ink} />
                        ) : (
                          <SymbolView name="plus" size={13} weight="regular" tintColor={color.faint} />
                        )}
                        {tone && share < 1 ? <View style={styles.partial} /> : null}
                      </View>
                      <Txt variant="micro" tone={picked === level ? 'text' : 'muted'}>
                        {page}
                      </Txt>
                    </PressScale>
                  </View>
                );
              })}
            </View>
          </Panel>
        </Rise>

        <Rise delay={200} style={styles.list}>
          <Txt variant="micro" style={styles.listHead}>
            Surahs in this juz ({inJuz.length})
          </Txt>
          {inJuz.map((item) => (
            <PressScale
              key={item.surah.n}
              accessibilityRole="button"
              accessibilityLabel={`${item.surah.en}, ayahs ${item.from} to ${item.to}, ${item.level === 'none' ? 'not memorized' : WORD[item.level].toLowerCase()}. Change`}
              onPress={() => {
                feel.select();
                ask({
                  title: item.surah.en,
                  message: `Ayahs ${item.from}–${item.to} in juz ${juz}`,
                  range: item.range,
                  current: item.kept === 1 || item.level === 'none' ? item.level : undefined,
                });
              }}
              style={styles.row}>
              <View style={[styles.dot, item.level === 'none' ? styles.hollow : { backgroundColor: hue[ratingHue[item.level]].base }]} />
              <View style={styles.rowText}>
                <Txt variant="label">
                  {item.surah.n}. {item.surah.en}
                </Txt>
                <Txt variant="caption">
                  Ayahs {item.from}–{item.to} · {WORD[item.level]}
                </Txt>
              </View>
              <Txt variant="arabic" style={styles.arabic}>
                {item.surah.ar}
              </Txt>
              <SymbolView name="arrow.right" size={15} weight="light" tintColor={color.muted} />
            </PressScale>
          ))}
        </Rise>
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label="Set the whole juz"
          onPress={() =>
            ask({
              title: `Juz ${juz}`,
              message: `Applies to all ${numbers.length} pages.`,
              range: juzRange(juz),
              current: counts[picked ?? 'solid'] === numbers.length ? picked : undefined,
            })
          }
        />
      </View>

      <Sheet visible={open} title={target?.title ?? ''} message={problem ?? target?.message} onClose={() => !busy && setOpen(false)}>
        {target?.page ? <SimilarOnPage key={target.title} range={target.range} snapshot={snapshot} onLeave={() => setOpen(false)} /> : null}
        {CHOICES.map((choice) => (
          <Choice
            key={choice.key}
            label={choice.label}
            danger={choice.key === 'none'}
            selected={target?.current === choice.key}
            disabled={busy}
            hint={target?.current === choice.key ? 'Current' : undefined}
            onPress={() => void choose(choice)}
          />
        ))}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  nav: {
    height: 52,
    paddingHorizontal: margin.screen,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  content: { paddingBottom: space.xl, gap: space.s },
  head: {
    paddingHorizontal: margin.screen,
    gap: space.xs,
    marginBottom: space.l,
  },
  panel: { marginHorizontal: margin.panel, gap: space.l },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  big: { fontSize: 44, lineHeight: 48 },
  summaryLabel: { lineHeight: 15 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.m },
  cell: { width: '20%', alignItems: 'center' },
  cellInner: { alignItems: 'center', gap: 6, minWidth: 52 },
  dimmed: { opacity: 0.25 },
  disc: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blank: { backgroundColor: color.raised },
  partial: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: color.raised,
    borderWidth: 2,
    borderColor: color.surface,
  },
  list: { paddingHorizontal: margin.screen, marginTop: space.xl },
  listHead: { marginBottom: space.s },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.hairline,
  },
  rowText: { flex: 1, gap: 2 },
  arabic: { fontSize: 18 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  hollow: { borderWidth: 1, borderColor: color.muted },
  footer: {
    paddingHorizontal: margin.screen,
    paddingBottom: space.s,
    paddingTop: space.m,
  },
});
