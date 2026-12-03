import { type SFSymbol, SymbolView } from 'expo-symbols';
import { useMemo, useState } from 'react';
import { FlatList, Keyboard, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PressScale } from '@/components/motion';
import { Cell, FadingScroll, PillRow, SegmentedControl } from '@/ui/controls';
import { passagesOf } from '@/components/onboarding-pages';
import { type AyahRange, juzRange, passageRange, quarterOfAyah, surahOfAyah, surahRange, surahs, TOTAL_AYAHS, TOTAL_JUZ } from '@/data/quran';
import { mushafOf } from '@/data/mushafs';
import { linesOf } from '@/lib/khatm';
import { surahMatches } from '@/lib/mushaf-search';
import { pageRefOf, spokenText, titleOf } from '@/lib/labels';
import { type Confidence } from '@/lib/strength';
import { Sheet } from '@/ui/sheet';
import { confirm } from '@/ui/confirm';
import { Button, feel } from '@/ui/core';
import { Checkbox, SearchField, TextField } from '@/ui/fields';
import { ProgressBar } from '@/ui/stats';
import { color, hue, type HueName, icon, radius, ratingHue, space, usePalette } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

/**
 * Saying what you have memorized, shared by setup and "What you've memorized"
 * (`/memorized`): all thirty juz on one screen or the surahs as a list, a juz
 * or a long surah opened into its sections, and "How well do you hold it?".
 * The pieces hold no selection of their own: each screen keeps it in its own
 * form (setup as picks, the editor as a mask over the ayahs) and answers
 * `whole` / `picks` for a juz or a surah.
 */
export type PickKind = 'juz' | 'surah';

/** The line under "What have you memorized?" (setup and the editor alike). */
export const MEMORIZED_LINE = 'Include portions you’ve memorized before, even if you’ve forgotten them.';
export type Reviewed = 'week' | 'month' | 'longer';

/** Each answer takes the colour that rating has everywhere in the app. */
export const STRENGTHS: { value: Confidence; label: string; tone: HueName }[] = [
  { value: 'solid', label: 'Solid', tone: ratingHue.solid },
  { value: 'shaky', label: 'Shaky', tone: ratingHue.shaky },
  { value: 'weak', label: 'Forgot', tone: ratingHue.weak },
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

/** A stretch's length in lines of the Madinah print. */
const lengthOf = ({ start, end }: { start: number; end: number }) => linesOf(start, end);

/**
 * The picker itself (owner's redesign, 2026-12-01: Hudhud_Memorization_Redesign.pdf): the total memorized, then by
 * juz (thirty tiles, a partial one with its share, a whole one Done) or by surah (a numbered list with each one's
 * state), the same selection either way. A tap opens a juz, or a surah of more than one section, in a sheet: its
 * sections by hizb quarter, checked or not, applied together (closing it keeps nothing). With `onRange`, a surah's
 * sheet also takes a custom range of ayahs.
 *
 * `whole` says a juz or surah is wholly chosen, `picks` which of its sections (passages) are when it is not; `onWhole`
 * toggles all of it, `onSections` sets its sections (`before`: as the sheet opened, so a section left alone keeps
 * what it had). `shareOf` (default: from the sections) and `partOf` (a section partly chosen) come from the ayahs.
 */
export function MemorizedPicker({
  width,
  whole,
  picks,
  onWhole,
  onSections,
  shareOf,
  partOf,
  onRange,
  onAll,
  mushaf,
  start,
}: {
  /** "All 30 juz" for a hafiz: chooses the whole Quran and returns how to undo it (back to what was chosen before). */
  onAll?: () => () => void;
  /** Open on this juz or surah, its sections showing (`/memorized?juz=3`, `?surah=67`). */
  start?: { kind: PickKind; n: number } | null;
  width: number;
  whole: (kind: PickKind, n: number) => boolean;
  picks: (kind: PickKind, n: number) => number[];
  onWhole: (kind: PickKind, n: number) => void;
  onSections: (kind: PickKind, n: number, chosen: ReadonlySet<number>, every: number, before: ReadonlySet<number>, touched: ReadonlySet<number>) => void;
  shareOf?: (kind: PickKind, n: number) => number;
  partOf?: (passage: number, within: AyahRange) => boolean;
  onRange?: (range: AyahRange) => void;
  mushaf: string;
}) {
  const [mode, setMode] = useState<PickKind>(start?.kind ?? 'juz');
  const [opened, setOpened] = useState<{ kind: PickKind; n: number } | null>(start ?? null);
  const [sheetOpen, setSheetOpen] = useState(!!start);
  const [custom, setCustom] = useState(false);
  const [query, setQuery] = useState('');
  // Undo after "All 30 juz", as after Clear all; any other change takes it away.
  const [undoAll, setUndoAll] = useState<(() => void) | null>(null);
  const open = (kind: PickKind, n: number) => {
    setUndoAll(null);
    feel.select();
    Keyboard.dismiss();
    setOpened({ kind, n });
    setSheetOpen(true);
  };
  // All of a juz or surah in one tap, from its own checkbox (Q-054: a short surah took four actions through its sheet).
  const wholeOf = (kind: PickKind, n: number) => {
    setUndoAll(null);
    onWhole(kind, n);
  };
  const rangeOf = (kind: PickKind, n: number) => (kind === 'juz' ? juzRange(n) : surahRange(n));
  const share = (kind: PickKind, n: number): number => {
    if (whole(kind, n)) return 1;
    if (shareOf) return shareOf(kind, n);
    const within = rangeOf(kind, n);
    const picked = picks(kind, n).reduce((sum, p) => sum + lengthOf({ start: Math.max(passageRange(p).start, within.start), end: Math.min(passageRange(p).end, within.end) }), 0);
    return picked / lengthOf(within);
  };
  // Coverage is measured by length (lines of the Madinah print, as the plan measures): the total is each juz's
  // share weighted by its length, never an average of percentages.
  const juzShares = Array.from({ length: TOTAL_JUZ }, (_, i) => share('juz', i + 1));
  const total = juzShares.reduce((sum, s, i) => sum + s * lengthOf(juzRange(i + 1)), 0) / lengthOf({ start: 1, end: TOTAL_AYAHS });
  const juzDone = juzShares.filter((s) => s >= 1).length;
  const tile = Math.floor((width - GAP * (JUZ_COLUMNS - 1)) / JUZ_COLUMNS);
  const found = useMemo(() => surahs.filter((x) => surahMatches(query, x)), [query]);

  const within = opened ? rangeOf(opened.kind, opened.n) : null;
  const openedPassages = within ? passagesOf(within) : [];
  const openedPicked: ReadonlySet<number> = !opened ? new Set() : whole(opened.kind, opened.n) ? new Set(openedPassages) : new Set(picks(opened.kind, opened.n));

  return (
    <>
      <MemorizationSummary share={total} juzDone={juzDone} />
      <SegmentedControl
        options={[
          { value: 'juz', label: 'By juz' },
          { value: 'surah', label: 'By surah' },
        ]}
        value={mode}
        onChange={setMode}
        accessibilityLabel="Choose by"
      />
      <View style={styles.grow}>
        {mode === 'juz' ? (
          <FadingScroll contentContainerStyle={styles.tiles} showsVerticalScrollIndicator={false}>
            {/* The whole Quran in one tap for a hafiz (thirty tiles one by one was the longest setup); Undo puts back what was chosen. */}
            {onAll && (undoAll || juzDone < TOTAL_JUZ) ? (
              <View style={styles.allRow}>
                {undoAll ? (
                  <Button
                    kind="outline"
                    small
                    label="Undo"
                    onPress={() => {
                      undoAll();
                      setUndoAll(null);
                    }}
                  />
                ) : (
                  <Button
                    kind="outline"
                    small
                    label="All 30 juz"
                    accessibilityHint="Chooses the whole Quran"
                    onPress={() => {
                      feel.select();
                      const undo = onAll();
                      setUndoAll(() => undo);
                    }}
                  />
                )}
              </View>
            ) : null}
            <View style={[styles.grid, { gap: GAP }]}>
              {juzShares.map((s, i) => (
                <JuzTile key={i} juz={i + 1} share={s} width={tile} onPress={() => open('juz', i + 1)} onWhole={() => wholeOf('juz', i + 1)} />
              ))}
            </View>
            <View style={styles.legendRow}>
              <View style={styles.legend} accessible accessibilityLabel="Key: none, partial, complete">
                <Key state="none" label="None" />
                <Key state="part" label="Partial" />
                <Key state="done" label="Complete" />
              </View>
              {onRange ? <TextLink label="Custom range" onPress={() => setCustom(true)} /> : null}
            </View>
          </FadingScroll>
        ) : (
          <View style={styles.grow}>
            <SearchField label="Search surahs" placeholder="Search by name or number" value={query} onChange={setQuery} style={styles.search} />
            <FlatList
              data={found}
              keyExtractor={(item) => String(item.n)}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              renderItem={({ item, index }) => (
                <SurahRow surah={item} share={share('surah', item.n)} first={index === 0} last={index === found.length - 1} onPress={() => open('surah', item.n)} onWhole={() => wholeOf('surah', item.n)} />
              )}
              ListEmptyComponent={
                <Txt variant="caption" center style={styles.empty}>
                  No surah matches “{query.trim()}”.
                </Txt>
              }
              ListFooterComponent={
                onRange ? (
                  <View style={styles.listFoot}>
                    <TextLink label="Custom range" onPress={() => setCustom(true)} />
                  </View>
                ) : undefined
              }
              extraData={[whole, picks, shareOf]}
              initialNumToRender={14}
              contentContainerStyle={styles.surahList}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
      </View>
      <SectionsSheet
        visible={sheetOpen}
        kind={opened?.kind ?? 'juz'}
        n={opened?.n ?? 1}
        within={within ?? { start: 1, end: 1 }}
        passages={openedPassages}
        mushaf={mushaf}
        selected={openedPicked}
        partOf={partOf}
        onApply={(next, touched) => opened && onSections(opened.kind, opened.n, next, openedPassages.length, openedPicked, touched)}
        onRange={opened?.kind === 'surah' ? onRange : undefined}
        onClose={() => {
          // The range fields may have held the keyboard: it never stays up over Continue once the sheet is gone (Q-054).
          Keyboard.dismiss();
          setSheetOpen(false);
        }}
      />
      {onRange ? (
        <CustomRangeSheet
          visible={custom}
          onAdd={onRange}
          onClose={() => {
            Keyboard.dismiss();
            setCustom(false);
          }}
        />
      ) : null}
    </>
  );
}

/** "5.0%" for the total (one decimal), "36%" for a tile or a row (whole, at least 1%). */
function percentWord(share: number, tile = false): string {
  const p = share * 100;
  if (tile) return `${Math.max(1, Math.floor(p))}%`;
  return p >= 99.95 ? '100%' : `${p.toFixed(1)}%`;
}

/** The total: the share of the Quran memorized, one bar, and the juz complete. */
function MemorizationSummary({ share, juzDone }: { share: number; juzDone: number }) {
  return (
    <View style={styles.total} accessible accessibilityLabel={`Total memorized ${percentWord(share)}. ${juzDone} of 30 juz complete`}>
      <View style={styles.totalRow}>
        <View style={styles.totalFigure}>
          <Txt variant="title" style={styles.totalValue}>
            {percentWord(share)}
          </Txt>
          <Txt variant="caption">of the Quran</Txt>
        </View>
        <Txt variant="caption" tone="text">
          {juzDone} of 30 juz complete
        </Txt>
      </View>
      <ProgressBar value={share} />
    </View>
  );
}

/** The borders this picker draws, as plain strings in the app's own theme (tokens `useLines`). */
function useEdges() {
  const { color: c, hue: h } = usePalette();
  return useMemo(
    () => ({
      part: { borderColor: h.emerald.deep },
      done: { borderColor: h.emerald.wash },
      swatch: { borderColor: c.hairline },
      emptyDot: { borderColor: c.faint },
      line: { borderTopColor: c.hairline },
      empty: { borderColor: c.faint },
    }),
    [c, h],
  );
}

/** A juz: its number and its own checkbox (all of it in one tap, Q-054); partly memorized, an accent outline and its share. A tap elsewhere opens its sections. */
function JuzTile({ juz, share, width, onPress, onWhole }: { juz: number; share: number; width: number; onPress: () => void; onWhole: () => void }) {
  const edges = useEdges();
  const done = share >= 1;
  const part = !done && share > 0;
  const toggle = done ? `Clear Juz ${juz}` : `Mark all of Juz ${juz}`;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Juz ${juz}`}
      accessibilityValue={{ text: done ? 'memorized' : part ? `${percentWord(share, true)} memorized` : 'not memorized' }}
      accessibilityHint="Opens its sections"
      accessibilityState={{ selected: done }}
      // The checkbox is inside the tile's label for VoiceOver, so all of it is an action of the tile.
      accessibilityActions={[{ name: 'activate' }, { name: 'whole', label: toggle }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'whole' ? onWhole() : onPress())}
      onPress={onPress}
      style={[styles.tile, { width, minHeight: Math.round(width * 0.82) }, part && [styles.tilePart, edges.part], done && [styles.tileDone, edges.done]]}>
      <View style={styles.tileTop}>
        <Txt variant="card" style={(done || part) && styles.accentText}>
          {juz}
        </Txt>
        <View style={styles.tileCheck}>
          <Checkbox state={done ? 'on' : part ? 'partial' : 'off'} onPress={onWhole} label={toggle} />
        </View>
      </View>
      {part ? (
        <Txt variant="small" style={styles.tileShare}>
          {percentWord(share, true)}
        </Txt>
      ) : null}
    </PressScale>
  );
}

function Key({ state, label }: { state: 'none' | 'part' | 'done'; label: string }) {
  const edges = useEdges();
  return (
    <View style={styles.key}>
      <View style={[styles.keySwatch, edges.swatch, state === 'part' && [styles.tilePart, edges.part], state === 'done' && [styles.tileDone, edges.done]]}>
        {state === 'done' ? <SymbolView accessible={false} name="checkmark" size={8} weight="bold" tintColor={hue.emerald.text} /> : null}
      </View>
      <Txt variant="caption">{label}</Txt>
    </View>
  );
}

function TextLink({ label, symbol = 'plus', onPress }: { label: string; symbol?: SFSymbol; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={styles.textLink}>
      <SymbolView accessible={false} name={symbol} size={12} weight="bold" tintColor={hue.emerald.text} />
      <Txt variant="caption" tone="emerald" style={styles.bold}>
        {label}
      </Txt>
    </PressScale>
  );
}

/** A surah in the grouped list: number, name and ayahs, its share when partly chosen, its own checkbox (all of it in one tap, Q-054), a chevron to its sections. */
function SurahRow({ surah: x, share, first, last, onPress, onWhole }: { surah: (typeof surahs)[number]; share: number; first: boolean; last: boolean; onPress: () => void; onWhole: () => void }) {
  const edges = useEdges();
  const done = share >= 1;
  const part = !done && share > 0;
  const toggle = done ? `Clear ${x.en}` : `Mark all of ${x.en}`;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${x.n}, ${x.en}, ${x.ayahs} ayahs`}
      accessibilityValue={{ text: done ? 'memorized' : part ? `${percentWord(share, true)} memorized` : 'not memorized' }}
      accessibilityHint="Opens its sections"
      accessibilityState={{ selected: done }}
      accessibilityActions={[{ name: 'activate' }, { name: 'whole', label: toggle }]}
      onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'whole' ? onWhole() : onPress())}
      onPress={onPress}
      style={[styles.surahRow, first && styles.groupTop, last && styles.groupBottom, !first && [styles.rowLine, edges.line]]}>
      <Txt variant="caption" style={styles.surahNumber}>
        {x.n}
      </Txt>
      <View style={styles.grow}>
        <Txt variant="label" numberOfLines={1}>
          {x.en}
        </Txt>
        <Txt variant="caption">{x.ayahs} ayahs</Txt>
      </View>
      {part ? (
        <View style={styles.partStatus}>
          <Txt variant="caption" style={styles.accentText}>
            {percentWord(share, true)}
          </Txt>
          <ProgressBar value={share} height={4} width={36} min={0.04} />
        </View>
      ) : null}
      <Checkbox state={done ? 'on' : part ? 'partial' : 'off'} onPress={onWhole} label={toggle} />
      <SymbolView accessible={false} name="chevron.right" size={icon.xs} weight="semibold" tintColor={color.muted} />
    </PressScale>
  );
}

/**
 * A juz or a surah opened into its sections (owner's redesign): the surahs it spans, how many sections are chosen
 * with one bar, Select all and Clear all (Undo after clearing), then each hizb quarter ("Hizb 57 · Quarter 1", how
 * many of its sections, its own checkbox: all, some or none) over its sections as rows (a checkbox, the ayahs, the
 * pages). Chosen on a draft: Apply selection keeps it, closing asks before dropping changes. Dragged up, it grows to
 * nearly the whole screen. A section partly known (a custom range in it) shows a dash and is left as it is unless
 * changed. With `onRange` (a surah), a custom range of ayahs is added at once.
 */
function SectionsSheet({
  visible,
  kind,
  n,
  within,
  passages,
  selected,
  partOf,
  onApply,
  onRange,
  onClose,
  mushaf,
}: {
  visible: boolean;
  kind: PickKind;
  n: number;
  within: AyahRange;
  passages: number[];
  selected: ReadonlySet<number>;
  partOf?: (passage: number, within: AyahRange) => boolean;
  /** What is chosen, and the sections the reciter acted on (one of those left off is cleared even if it was only partly known). */
  onApply: (next: ReadonlySet<number>, touched: ReadonlySet<number>) => void;
  onRange?: (range: AyahRange) => void;
  onClose: () => void;
  mushaf: string;
}) {
  const edges = useEdges();
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState<Set<number> | null>(null);
  // The sections acted on here: a partly known one stays as it is until it is, and is cleared once it is left off.
  const [touched, setTouched] = useState<Set<number>>(() => new Set());
  const [undo, setUndo] = useState<{ draft: Set<number> | null; touched: Set<number> } | null>(null);
  const [expanded, setExpanded] = useState(false);
  // A new opening starts from what is chosen now.
  const [openedFor, setOpenedFor] = useState('');
  const key = `${visible}${kind}${n}`;
  if (key !== openedFor) {
    setOpenedFor(key);
    setDraft(null);
    setTouched(new Set());
    setUndo(null);
    setExpanded(false);
  }
  const chosen = draft ?? selected;
  const print = mushafOf(mushaf);
  const count = passages.filter((p) => chosen.has(p)).length;
  const groups = useMemo(() => quarters(within, passages), [within, passages]);
  const partly = (p: number) => !!partOf?.(p, within);
  // Changed: the choice differs, or a partly known section was acted on (on or off, it is no longer as it was).
  const changed = (!!draft && (draft.size !== selected.size || [...draft].some((p) => !selected.has(p)))) || [...touched].some((p) => !selected.has(p) && partly(p));
  const set = (list: number[], on: boolean) => {
    const next = new Set(chosen);
    for (const p of list) {
      if (on) next.add(p);
      else next.delete(p);
    }
    feel.select();
    setUndo(null);
    setDraft(next);
    setTouched((was) => new Set([...was, ...list]));
  };
  // Everything in the stretch, the partly known sections too: with none wholly chosen there may still be ayahs to clear.
  const anything = count > 0 || passages.some((p) => !touched.has(p) && partly(p));
  const clearAll = () => {
    if (!anything) return;
    const before = { draft, touched };
    set(passages, false);
    setUndo(before);
  };
  const close = () => {
    if (!changed) {
      onClose();
      return;
    }
    void confirm({ title: 'Discard changes?', message: 'What you chose here is not applied.', confirm: 'Discard', cancel: 'Keep choosing', destructive: true }).then((yes) => yes && onClose());
  };
  const title = kind === 'juz' ? `Juz ${n}` : surahs[n - 1].en;
  const first = surahOfAyah(within.start);
  const last = surahOfAyah(within.end);
  const span = kind === 'juz' ? (first.n === last.n ? first.en : `${first.en} – ${last.en}`) : `Surah ${n} · ${surahs[n - 1].ayahs} ayahs`;

  return (
    <Sheet visible={visible} title={title} message={span} onClose={close} keyboard={!!onRange} onExpand={setExpanded} expanded={expanded}>
      <View style={styles.sheetHead}>
        <View style={styles.totalRow}>
          <Txt variant="label" tone="emerald" style={styles.bold}>
            {sectionsWord(count, passages.length)} selected
          </Txt>
          {undo ? (
            <TextLink
              label="Undo"
              symbol="arrow.uturn.backward"
              onPress={() => {
                setDraft(undo.draft);
                setTouched(undo.touched);
                setUndo(null);
              }}
            />
          ) : null}
        </View>
        <ProgressBar value={passages.length ? count / passages.length : 0} />
        <View style={styles.shortcuts}>
          <PressScale accessibilityRole="button" accessibilityLabel="Select all sections" onPress={() => set(passages, true)} style={styles.shortcut}>
            <SymbolView accessible={false} name="checkmark.circle" size={16} tintColor={color.text} />
            <Txt variant="label">Select all</Txt>
          </PressScale>
          <PressScale accessibilityRole="button" accessibilityLabel="Clear all sections" onPress={clearAll} style={styles.shortcut}>
            <SymbolView accessible={false} name="xmark.circle" size={16} tintColor={color.text} />
            <Txt variant="label">Clear all</Txt>
          </PressScale>
        </View>
      </View>
      <ScrollView scrollsToTop={false} style={{ maxHeight: height * (expanded ? 0.62 : 0.4) }} contentContainerStyle={styles.groups} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* First, where it is seen as the sheet opens (it sat under the whole list of sections, and a reciter who knows
            only some ayahs did not find it). */}
        {onRange ? (
          <View style={styles.custom}>
            <Txt variant="label" style={styles.bold}>
              A range of ayahs
            </Txt>
            <Txt variant="caption">Know only some ayahs of this surah? Give the first and the last.</Txt>
            <RangeFields
              surah={n}
              onAdd={(range) => {
                onRange(range);
                onClose();
              }}
            />
          </View>
        ) : null}
        {groups.map((g) => {
          const inGroup = g.passages.filter((p) => chosen.has(p)).length;
          const all = inGroup === g.passages.length;
          const hizb = Math.ceil(g.quarter / 4);
          const quarter = ((g.quarter - 1) % 4) + 1;
          return (
            <View key={g.quarter} style={styles.group}>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`Hizb ${hizb}, quarter ${quarter}`}
                accessibilityValue={{ text: `${inGroup} of ${g.passages.length} selected` }}
                accessibilityState={{ selected: all }}
                accessibilityHint={all ? 'Clears its sections' : 'Selects its sections'}
                onPress={() => set(g.passages, !all)}
                style={styles.groupHead}>
                <Checkbox state={all ? 'on' : inGroup > 0 ? 'partial' : 'off'} />
                <View style={styles.grow}>
                  <Txt variant="label" accessibilityRole="header" style={styles.bold}>
                    Hizb {hizb} · Quarter {quarter}
                  </Txt>
                  <Txt variant="caption">
                    {inGroup} of {g.passages.length} selected
                  </Txt>
                </View>
                <Txt variant="caption" tone="emerald" style={styles.bold}>
                  {all ? 'Clear' : 'Select all'}
                </Txt>
              </PressScale>
              <View style={styles.groupCard}>
                {g.passages.map((p, i) => {
                  const range = { start: Math.max(passageRange(p).start, within.start), end: Math.min(passageRange(p).end, within.end) };
                  const on = chosen.has(p);
                  // Partly known until it is acted on: then it is on or off, as the row says.
                  const part = !on && !touched.has(p) && partly(p);
                  const pages = pageRefOf([range], print);
                  return (
                    <PressScale
                      key={p}
                      accessibilityRole="button"
                      accessibilityLabel={spokenText(`${titleOf(range)}${pages ? `, ${pages}` : ''}`)}
                      accessibilityValue={part ? { text: 'partly memorized' } : undefined}
                      accessibilityState={{ selected: on }}
                      onPress={() => set([p], !on)}
                      style={[styles.section, i > 0 && [styles.rowLine, edges.line]]}>
                      <Checkbox state={on ? 'on' : part ? 'partial' : 'off'} />
                      <View style={styles.grow}>
                        <Txt variant="label">
                          {titleOf(range)}
                        </Txt>
                        {pages ? <Txt variant="caption">{pages.charAt(0).toUpperCase() + pages.slice(1)}</Txt> : null}
                      </View>
                    </PressScale>
                  );
                })}
              </View>
            </View>
          );
        })}
      </ScrollView>
      <Button
        kind="accent"
        label="Apply selection"
        style={styles.apply}
        onPress={() => {
          if (draft) onApply(draft, touched);
          onClose();
        }}
      />
    </Sheet>
  );
}

/**
 * From and To ayah in a surah, checked against its ayahs, the count said, and Add. Ranges are ayahs switched on in
 * one record (lib/memorized), so one that overlaps what is already known adds only what is new, never twice.
 */
function RangeFields({ surah, onAdd }: { surah: number; onAdd: (range: AyahRange) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const ayahs = surahs[surah - 1].ayahs;
  const a = Number(from);
  const b = Number(to);
  const filled = from !== '' && to !== '';
  const ok = filled && a >= 1 && b >= a && b <= ayahs;
  const problem = !filled ? ' ' : a < 1 || b > ayahs ? `Surah ${surah} has ayahs 1 to ${ayahs}.` : b < a ? 'To comes after From.' : ' ';
  useAnnounce(ok ? null : problem.trim());
  return (
    <>
      <View style={styles.fields}>
        <TextField label="From ayah" value={from} onChange={(t) => setFrom(digits(t))} keyboardType="number-pad" placeholder="1" />
        <TextField label="To ayah" value={to} onChange={(t) => setTo(digits(t))} keyboardType="number-pad" placeholder={String(ayahs)} />
      </View>
      <Txt variant="caption" tone={ok || !filled ? 'muted' : 'coral'}>
        {ok ? `${b - a + 1} ${b === a ? 'ayah' : 'ayahs'} selected` : problem}
      </Txt>
      <Button
        kind="accent"
        label="Add memorized range"
        disabled={!ok}
        feedback={feel.done}
        style={styles.addRange}
        onPress={() => {
          const s0 = surahRange(surah).start;
          onAdd({ start: s0 + a - 1, end: s0 + b - 1 });
          setFrom('');
          setTo('');
        }}
      />
    </>
  );
}

/** A custom range from the overview: the surah chosen by search, then its ayahs. */
function CustomRangeSheet({ visible, onAdd, onClose }: { visible: boolean; onAdd: (range: AyahRange) => void; onClose: () => void }) {
  const edges = useEdges();
  const [query, setQuery] = useState('');
  const [surah, setSurah] = useState<number | null>(null);
  const found = useMemo(() => surahs.filter((x) => surahMatches(query, x)).slice(0, 5), [query]);
  const close = () => {
    setQuery('');
    setSurah(null);
    onClose();
  };
  return (
    <Sheet visible={visible} title="Custom memorized range" message="Exact ayahs, when a section is more than you know." onClose={close} keyboard>
      {surah === null ? (
        <>
          <SearchField label="Search surahs" value={query} onChange={setQuery} placeholder="Surah name or number" style={styles.search} />
          <View style={styles.groupCard}>
            {found.map((x, i) => (
              <PressScale
                key={x.n}
                accessibilityRole="button"
                accessibilityLabel={`${x.n}, ${x.en}, ${x.ayahs} ayahs`}
                onPress={() => {
                  feel.select();
                  setSurah(x.n);
                }}
                style={[styles.section, i > 0 && [styles.rowLine, edges.line]]}>
                <Txt variant="caption" style={styles.surahNumber}>
                  {x.n}
                </Txt>
                <View style={styles.grow}>
                  <Txt variant="label">
                    {x.en}
                  </Txt>
                  <Txt variant="caption">{x.ayahs} ayahs</Txt>
                </View>
                <SymbolView accessible={false} name="chevron.right" size={13} weight="semibold" tintColor={color.muted} />
              </PressScale>
            ))}
          </View>
        </>
      ) : (
        <>
          <PressScale accessibilityRole="button" accessibilityLabel={`Surah: ${surahs[surah - 1].en}`} accessibilityHint="Choose another surah" onPress={() => setSurah(null)} style={styles.chosenSurah}>
            <View style={styles.grow}>
              <Txt variant="caption">Surah</Txt>
              <Txt variant="label">
                {surah}. {surahs[surah - 1].en}
              </Txt>
            </View>
            <Txt variant="caption" tone="emerald" style={styles.bold}>
              Change
            </Txt>
          </PressScale>
          <RangeFields
            surah={surah}
            onAdd={(range) => {
              onAdd(range);
              close();
            }}
          />
        </>
      )}
    </Sheet>
  );
}

/** Only digits, at most three: an ayah number. */
const digits = (text: string) => text.replace(/[^0-9]/g, '').slice(0, 3);

/** Sections under the hizb quarter each begins in (within the stretch). */
function quarters(within: AyahRange, passages: number[]): { quarter: number; passages: number[] }[] {
  const out: { quarter: number; passages: number[] }[] = [];
  for (const p of passages) {
    const quarter = quarterOfAyah(Math.max(passageRange(p).start, within.start));
    const current = out[out.length - 1];
    if (current && current.quarter === quarter) current.passages.push(p);
    else out.push({ quarter, passages: [p] });
  }
  return out;
}

/**
 * "How well do you hold it?": one answer for all of it (Solid / Shaky /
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
        <Txt variant="card" style={styles.ratingTitle}>
          {title}
        </Txt>
        <SegmentedControl options={STRENGTHS} value={sameStrength ? strength : null} onChange={(value) => onStrength(all, value)} accessibilityLabel={title} />
        {kept.length > 0 ? (
          <>
            <Txt variant="caption" style={styles.ratingSub}>
              Last reviewed
            </Txt>
            <SegmentedControl options={REVIEWS} value={sameReview ? review : null} onChange={(value) => onReview(all, value)} accessibilityLabel="Last reviewed" />
          </>
        ) : null}
      </View>
      {one ? null : <PillRow label="Answer for each part" hint={`${parts.length} parts`} selected={each} onPress={() => setEach((on) => !on)} />}
      {each && !one
        ? parts.map((part) => (
            <View key={part.key} style={styles.rating}>
              <Txt variant="card" style={styles.ratingTitle}>
                {part.label}
              </Txt>
              <SegmentedControl options={STRENGTHS} value={strengthOf(part.key)} onChange={(value) => onStrength([part.key], value)} accessibilityLabel={part.label} />
              {strengthOf(part.key) === 'weak' ? null : (
                <SegmentedControl options={REVIEWS} value={reviewOf(part.key)} onChange={(value) => onReview([part.key], value)} accessibilityLabel={`${part.label}, last reviewed`} />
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
  bold: { fontFamily: face.bold },
  juzGrid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center', paddingVertical: space.xs },
  total: { gap: space.s, padding: space.m + 2, borderRadius: radius.field, backgroundColor: color.surface },
  totalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.s },
  totalFigure: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  totalValue: { color: hue.emerald.text },
  tiles: { gap: space.m, paddingTop: space.xs, paddingBottom: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { borderRadius: radius.control, paddingHorizontal: space.s + 2, paddingVertical: space.s, backgroundColor: color.surface, borderWidth: 1, borderColor: 'transparent', gap: 2 },
  tilePart: { },
  tileDone: { backgroundColor: hue.emerald.wash },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // The checkbox's 44-pt target reaches past the tile's padding, so the tile keeps its size.
  tileCheck: { margin: -space.s - space.xxs },
  accentText: { color: hue.emerald.text },
  tileShare: { color: hue.emerald.text, fontFamily: face.semibold },
  allRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.s },
  legend: { flexDirection: 'row', gap: space.m },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keySwatch: { width: 14, height: 14, borderRadius: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface, borderWidth: 1 },
  textLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: space.xs },
  search: { marginBottom: space.s },
  empty: { paddingVertical: space.xl },
  listFoot: { alignItems: 'flex-start', paddingTop: space.s },
  surahList: { paddingBottom: space.l },
  surahRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 58, paddingHorizontal: space.m, paddingVertical: space.s, backgroundColor: color.surface },
  groupTop: { borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  groupBottom: { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth },
  surahNumber: { minWidth: 26, textAlign: 'center', fontFamily: face.bold, color: color.muted },
  partStatus: { alignItems: 'flex-end', gap: 3 },
  emptyDot: { width: 18, height: 18, borderRadius: radius.full, borderWidth: 1.5 },
  sheetHead: { gap: space.s },
  shortcuts: { flexDirection: 'row', gap: space.s, marginTop: space.xs },
  shortcut: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44, borderRadius: radius.control, paddingHorizontal: space.m, backgroundColor: color.surface },
  groups: { gap: space.l, paddingVertical: space.s },
  group: { gap: space.xs },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, paddingHorizontal: space.m },
  groupCard: { borderRadius: radius.field, backgroundColor: color.surface, overflow: 'hidden' },
  section: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 58, paddingHorizontal: space.m, paddingVertical: space.s },
  custom: { gap: space.xs, padding: space.m, borderRadius: radius.field, backgroundColor: color.surface },
  chosenSurah: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, paddingHorizontal: space.m, borderRadius: radius.control, backgroundColor: color.surface },
  fields: { flexDirection: 'row', gap: space.s, marginTop: space.xs },
  addRange: { marginTop: space.xs },
  apply: { marginTop: space.s },
  rating: { gap: space.s, padding: space.m, borderRadius: radius.tile, backgroundColor: color.wellSoft },
  ratingAll: { backgroundColor: hue.emerald.wash },
  ratingSub: { paddingHorizontal: space.xs, marginTop: space.xs },
  ratingTitle: { paddingHorizontal: space.xs },
});
