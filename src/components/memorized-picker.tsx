import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { Cell, chosen as chosenWash, FadingScroll, pale, PillRow, Segmented } from '@/components/onboarding-parts';
import { LONG_SURAH_SECTIONS, passagesOf, SectionPickerSheet } from '@/components/onboarding-pages';
import { juzRange, type Surah, surahRange, surahs, TOTAL_JUZ } from '@/data/quran';
import { type Confidence } from '@/lib/strength';
import { feel, Wash } from '@/ui/core';
import { color, hue, type HueName, ratingHue, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/**
 * Saying what you have memorized, shared by setup and "What you've memorized"
 * (`/memorized`): all thirty juz on one screen or the surahs as a list, a juz
 * or a long surah opened into its sections, and "How well do you hold it?".
 * The pieces hold no selection of their own: each screen keeps it in its own
 * form (setup as picks, the editor as a mask over the ayahs) and answers
 * `whole` / `picks` for a juz or a surah.
 */
export type PickKind = 'juz' | 'surah';
export type Reviewed = 'week' | 'month' | 'longer';

/** Each answer takes the colour that rating has everywhere in the app. */
export const STRENGTHS: { value: Confidence; label: string; tone: HueName }[] = [
  { value: 'solid', label: 'Strong', tone: ratingHue.solid },
  { value: 'shaky', label: 'Shaky', tone: ratingHue.shaky },
  { value: 'weak', label: 'Forgotten', tone: ratingHue.weak },
];
export const REVIEWS: { value: Reviewed; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'longer', label: 'Longer' },
];
/** How long ago each answer is taken to mean, in days. */
export const REVIEW_DAYS: Record<Reviewed, number> = { week: 3, month: 15, longer: 60 };

const JUZ_COLUMNS = 5;
const GAP = space.s;

/** "3 of 9 sections". */
export function sectionsWord(picked: number, total: number): string {
  return `${picked} of ${total} ${total === 1 ? 'section' : 'sections'}`;
}

/**
 * All thirty juz on one screen: five across where they fit the room, else six,
 * else six made smaller. A juz partly chosen shows its share. With `onOpen`, a
 * long press (or a tap while `opening`) opens the juz to its sections.
 */
export function JuzPickGrid({
  width,
  isOn,
  some,
  onToggle,
  onOpen,
  opening,
}: {
  /** The width the grid may take. */
  width: number;
  isOn: (juz: number) => boolean;
  /** Sections chosen in a juz not wholly chosen. */
  some?: (juz: number) => number;
  onToggle: (juz: number) => void;
  onOpen?: (juz: number) => void;
  opening?: boolean;
}) {
  const [room, setRoom] = useState(0);
  const fit = (columns: number) => Math.floor((width - GAP * (columns - 1)) / columns);
  const layout = (() => {
    const pad = space.xs * 2;
    for (const columns of [JUZ_COLUMNS, 6]) {
      const size = fit(columns);
      const rows = Math.ceil(TOTAL_JUZ / columns);
      if (room === 0 || rows * size + (rows - 1) * GAP + pad <= room) return { columns, size: room === 0 ? fit(JUZ_COLUMNS) : size };
    }
    return { columns: 6, size: Math.max(40, Math.floor((room - pad - 4 * GAP) / 5)) };
  })();
  return (
    <View style={styles.grow} onLayout={(event) => setRoom(Math.floor(event.nativeEvent.layout.height))}>
      <FadingScroll contentContainerStyle={[styles.juzGrid, { gap: GAP, width: layout.columns * layout.size + (layout.columns - 1) * GAP }]} showsVerticalScrollIndicator={false}>
        {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((juz) => {
          const on = isOn(juz);
          const count = on ? 0 : (some?.(juz) ?? 0);
          const total = onOpen ? passagesOf(juzRange(juz)).length : 0;
          const part = count > 0;
          return (
            <Cell
              key={juz}
              size={layout.size}
              label={String(juz)}
              sub="juz"
              selected={on}
              share={part ? count / total : 0}
              accessibilityLabel={part ? `Juz ${juz}, ${sectionsWord(count, total)}` : `Juz ${juz}`}
              accessibilityActions={onOpen ? [{ name: 'activate', label: 'Choose sections' }, { name: 'longpress', label: 'Choose sections' }] : undefined}
              onAccessibilityAction={onOpen ? () => onOpen(juz) : undefined}
              onLongPress={
                onOpen
                  ? () => {
                      feel.select();
                      onOpen(juz);
                    }
                  : undefined
              }
              onPress={() => (onOpen && opening ? onOpen(juz) : onToggle(juz))}
            />
          );
        })}
      </FadingScroll>
    </View>
  );
}

/**
 * The picker itself: by juz or by surah, whole or in part. `whole` says a juz
 * or surah is wholly chosen, `picks` which of its sections (passages) are
 * when it is not; `onWhole` toggles all of it, `onSections` sets its sections
 * (all of them is the whole, none is nothing).
 */
export function MemorizedPicker({
  width,
  whole,
  picks,
  onWhole,
  onSections,
  mushaf,
  start,
}: {
  /** Open on this juz or surah, its sections showing (`/memorized?juz=3`, `?surah=67`). */
  start?: { kind: PickKind; n: number } | null;
  width: number;
  whole: (kind: PickKind, n: number) => boolean;
  picks: (kind: PickKind, n: number) => number[];
  onWhole: (kind: PickKind, n: number) => void;
  onSections: (kind: PickKind, n: number, chosen: ReadonlySet<number>, every: number) => void;
  mushaf: string;
}) {
  const [mode, setMode] = useState<PickKind>(start?.kind ?? 'juz');
  // While on, tapping a juz opens its sections instead of toggling all of it.
  const [detail, setDetail] = useState(false);
  const [opened, setOpened] = useState<{ kind: PickKind; n: number } | null>(start ?? null);
  const [sheetOpen, setSheetOpen] = useState(!!start);
  const open = (kind: PickKind, n: number) => {
    setOpened({ kind, n });
    setSheetOpen(true);
  };
  const renderSurah = ({ item }: { item: Surah }) => {
    const selected = whole('surah', item.n);
    const total = passagesOf(surahRange(item.n)).length;
    const long = total > LONG_SURAH_SECTIONS;
    const some = selected ? 0 : picks('surah', item.n).length;
    const part = some > 0;
    return (
      <View style={styles.surahItem}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={part ? `${item.en}, part, ${sectionsWord(some, total)}` : `${item.en}, ${item.ayahs} ayahs`}
          accessibilityState={{ selected }}
          onPress={() => {
            feel.select();
            onWhole('surah', item.n);
          }}
          style={styles.surahRow}>
          <Wash from={selected ? color.pillChosen : pale.from} to={selected ? chosenWash.to : pale.from} angle="across" round={14} />
          <View style={[styles.surahNumber, (selected || part) && { backgroundColor: hue.emerald.solid }]}>
            <Txt variant="caption" style={[styles.surahNumberText, (selected || part) && { color: hue.emerald.ink }]}>
              {item.n}
            </Txt>
          </View>
          <View style={styles.grow}>
            <Txt variant="label" style={styles.surahName}>
              {item.en}
            </Txt>
            <Txt variant="caption" style={selected ? { color: color.text } : undefined}>
              {part ? `Part, ${sectionsWord(some, total)}` : `${item.ayahs} ayahs`}
            </Txt>
          </View>
          <Txt variant="arabic" style={styles.surahArabic}>
            {item.ar}
          </Txt>
          <SymbolView
            accessible={false}
            name={selected ? 'checkmark.circle.fill' : part ? 'circle.lefthalf.filled' : 'circle'}
            size={24}
            tintColor={selected || part ? hue.emerald.solid : color.faint}
          />
        </PressScale>
        {long ? (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Choose sections of ${item.en}`}
            onPress={() => {
              feel.select();
              open('surah', item.n);
            }}
            style={styles.sectionsButton}>
            <Txt variant="caption" tone="emerald" style={styles.sectionsLabel}>
              Sections
            </Txt>
            <SymbolView accessible={false} name="chevron.right" size={11} weight="semibold" tintColor={hue.emerald.text} />
          </PressScale>
        ) : null}
      </View>
    );
  };
  const within = opened ? (opened.kind === 'juz' ? juzRange(opened.n) : surahRange(opened.n)) : null;
  const openedPassages = within ? passagesOf(within) : [];
  const openedPicked: ReadonlySet<number> = !opened ? new Set() : whole(opened.kind, opened.n) ? new Set(openedPassages) : new Set(picks(opened.kind, opened.n));
  return (
    <>
      <Segmented
        options={[
          { value: 'juz', label: 'By juz' },
          { value: 'surah', label: 'By surah' },
        ]}
        value={mode}
        onPick={setMode}
        label="Choose by"
      />
      <View style={styles.grow}>
        {mode === 'juz' ? (
          <JuzPickGrid
            width={width}
            isOn={(juz) => whole('juz', juz)}
            some={(juz) => picks('juz', juz).length}
            onToggle={(juz) => onWhole('juz', juz)}
            onOpen={(juz) => open('juz', juz)}
            opening={detail}
          />
        ) : (
          <FlatList
            data={surahs}
            keyExtractor={(item) => String(item.n)}
            renderItem={renderSurah}
            // The rows read the selection through `whole` and `picks`, which change with it.
            extraData={[whole, picks]}
            initialNumToRender={12}
            contentContainerStyle={styles.surahList}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
      {mode === 'juz' ? (
        <PillRow
          role="checkbox"
          label={detail ? 'Tap a juz to choose its sections' : 'Part of a juz?'}
          hint={detail ? 'Done' : 'Choose sections'}
          selected={detail}
          onPress={() => setDetail((on) => !on)}
        />
      ) : null}
      <SectionPickerSheet
        visible={sheetOpen}
        title={opened ? (opened.kind === 'juz' ? `Juz ${opened.n}` : surahs[opened.n - 1].en) : ''}
        within={within ?? { start: 1, end: 1 }}
        passages={openedPassages}
        mushaf={mushaf}
        selected={openedPicked}
        onChange={(next) => opened && onSections(opened.kind, opened.n, next, openedPassages.length)}
        onClose={() => setSheetOpen(false)}
      />
    </>
  );
}

/**
 * "How well do you hold it?": one answer for all of it (Strong / Shaky /
 * Forgotten, and when it was last reviewed), with each part's own answer a tap
 * away. Forgotten has no last review: it is relearned.
 */
export function HowWell({
  parts,
  strengthOf,
  reviewOf,
  onStrength,
  onReview,
  allLabel = 'All of it',
}: {
  parts: { key: string; label: string }[];
  strengthOf: (key: string) => Confidence;
  reviewOf: (key: string) => Reviewed;
  onStrength: (keys: string[], value: Confidence) => void;
  onReview: (keys: string[], value: Reviewed) => void;
  allLabel?: string;
}) {
  const [each, setEach] = useState(false);
  if (!parts.length) return null;
  const one = parts.length === 1;
  const kept = parts.filter((part) => strengthOf(part.key) !== 'weak');
  const strength = strengthOf(parts[0].key);
  const sameStrength = parts.every((part) => strengthOf(part.key) === strength);
  const review = kept.length ? reviewOf(kept[0].key) : null;
  const sameReview = kept.every((part) => reviewOf(part.key) === review);
  const all = parts.map((part) => part.key);
  const title = one ? parts[0].label : allLabel;
  return (
    <>
      <View style={[styles.rating, styles.ratingAll]}>
        <Txt variant="label" style={styles.ratingTitle}>
          {title}
        </Txt>
        <Segmented options={STRENGTHS} value={sameStrength ? strength : null} onPick={(value) => onStrength(all, value)} label={title} />
        {kept.length > 0 ? (
          <>
            <Txt variant="caption" style={styles.ratingSub}>
              Last reviewed
            </Txt>
            <Segmented options={REVIEWS} value={sameReview ? review : null} onPick={(value) => onReview(all, value)} label="Last reviewed" />
          </>
        ) : null}
      </View>
      {one ? null : <PillRow role="checkbox" label="Answer for each part" hint={`${parts.length} parts`} selected={each} onPress={() => setEach((on) => !on)} />}
      {each && !one
        ? parts.map((part) => (
            <View key={part.key} style={styles.rating}>
              <Txt variant="label" style={styles.ratingTitle}>
                {part.label}
              </Txt>
              <Segmented options={STRENGTHS} value={strengthOf(part.key)} onPick={(value) => onStrength([part.key], value)} label={part.label} />
              {strengthOf(part.key) === 'weak' ? null : (
                <Segmented options={REVIEWS} value={reviewOf(part.key)} onPick={(value) => onReview([part.key], value)} label={`${part.label}, last reviewed`} />
              )}
            </View>
          ))
        : null}
    </>
  );
}

export const pickerStyles = StyleSheet.create({
  ratings: { gap: space.m, paddingBottom: space.l },
});

const styles = StyleSheet.create({
  grow: { flex: 1 },
  juzGrid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center', paddingVertical: space.xs },
  surahList: { gap: space.s, paddingVertical: space.xs, paddingBottom: space.l },
  surahItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  surahRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 60,
    paddingVertical: space.s,
    paddingHorizontal: space.m,
    borderRadius: 14,
    overflow: 'hidden',
  },
  surahNumber: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: color.badge },
  surahNumberText: { fontFamily: 'HankenGrotesk_700Bold', color: color.text, fontSize: 13 },
  surahName: { fontFamily: 'HankenGrotesk_700Bold' },
  surahArabic: { color: color.muted },
  sectionsButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, minWidth: 44, paddingLeft: space.xs },
  sectionsLabel: { fontFamily: 'HankenGrotesk_700Bold' },
  rating: { gap: space.s, padding: space.m, borderRadius: 18, backgroundColor: color.wellSoft },
  ratingAll: { backgroundColor: hue.emerald.wash },
  ratingSub: { paddingHorizontal: space.xs, marginTop: space.xs },
  ratingTitle: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 17, paddingHorizontal: space.xs },
});
