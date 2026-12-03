/**
 * Mushaf pages (lib/qcf.ts): the Madinah mushaf drawn exactly as printed with each page's QPC V4 font (tajweed or plain).
 * `MushafPage` is one page; `MushafPages` is a task's pages on Recite, swiped right to left like a printed
 * copy, the task's ayahs in full ink and the rest of each page muted (readable, D8). The reader (app/mushaf.tsx) uses
 * `MushafPage` for all 604.
 *
 * A line is one run of glyphs: the spacing between words is in the glyphs themselves (drawing words
 * apart lets iOS measure each by its ink, wider than its advance, and lines overflow). A full line is
 * justified by spreading what is left of the width after each word but the last. A page's font loads as
 * the page comes near; until then the page keeps its size and says so.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ColorValue, FlatList, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { type AyahRange, ayahRef, surahs } from '@/data/quran';
import { BISMILLAH_GLYPHS, BISMILLAH_PAGE, inRanges, QCF_LINE, QCF_WIDEST, qcfFamily, qcfPageRange, type QcfLine, qcfPage, qcfPagesOf, qcfPills, type QcfStyle } from '@/lib/qcf';
import { arabicDigits } from '@/lib/arabic';
import { type HighlightColor } from '@/lib/marks';
import { qcfStyleFor, useQcfFont } from '@/lib/qcf-fonts';
import { ayahText } from '@/lib/quran-text';
import { SurahFrame } from '@/ui/surah-frame';
import { type Palette, space, usePalette } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

/** How long a press lasts before its ayah lights: longer than a tap, well short of the hold that opens its sheet. */
const HOLD_LIGHT_MS = 220;

/** Pages either side of the one in view whose fonts load ahead. */
const AHEAD = 1;

/** Type size for a page width: the widest justified line just fits. */
// Room for the glyphs' ink past their advance (the tajweed fonts' marks reach a little beyond it).
export const mushafType = (width: number) => Math.floor((width / (QCF_WIDEST + 0.45)) * 10) / 10;

/**
 * A line's row when the page spreads over `fill` points of height (owner's request: the page takes more of the
 * screen's top and bottom): the type stays sized by the width, and the 15 rows share the height, at most half as
 * tall again as a line's own height so the lines never drift apart. A whole pixel, so blocks on rows meet.
 */
export function rowOf(width: number, fill: number): number {
  const line = PixelRatio.roundToNearestPixel(mushafType(width) * QCF_LINE);
  return Math.floor(Math.max(line, Math.min(line * MAX_ROW_SHARE, fill / 15)));
}
const MAX_ROW_SHARE = 1.5;

/** The height a page's lines take at a width: 15 lines (the first two pages are shorter and centred in the same room). */
export const mushafHeight = (width: number) => Math.ceil(PixelRatio.roundToNearestPixel(mushafType(width) * QCF_LINE) * 15);

export function spokenPage(page: number): string {
  const { start, end } = qcfPageRange(page);
  const a = ayahRef(start);
  const b = ayahRef(end);
  const to = a.surah.n === b.surah.n ? `${b.ayah}` : `${b.surah.en} ${b.ayah}`;
  return `Page ${page}, ${a.surah.en} ${a.ayah} to ${to}`;
}

/**
 * Plain `Text`, not `Txt`: the glyphs are sized to the page's width and must not grow with Dynamic Type
 * (a line would overflow), and they are not words a screen reader can say (the page is labelled instead).
 */
/** What a page draws besides its text: marks, the ayah in hand or being recited, and what a touch does. */
type Touch = {
  /** The page fonts' style (lib/qcf `QcfStyle`); plain unless asked. */
  style?: QcfStyle;
  /** Shaded ayahs, each with its theme (lib/mushaf-shade): one soft block per theme. */
  shade?: ReadonlyMap<number, number>;
  highlights?: ReadonlyMap<number, HighlightColor>;
  /** The ayah held or being recited: drawn on a wash. */
  active?: number | null;
  /** A tap anywhere on the page. */
  onTap?: () => void;
  /** A long press on an ayah's words. */
  onHold?: (ayah: number) => void;
  /** A long press on a surah's title. */
  onHoldSurah?: (surah: number) => void;
};

/** One line's part of a block, behind the words, its own corners rounded. */
function BlockView({ block: b, tint }: { block: Block; tint: ColorValue }) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.pill,
        {
          left: b.left,
          width: b.width,
          top: 0,
          bottom: 0,
          backgroundColor: tint,
          borderTopRightRadius: b.round.tr ? BLOCK_ROUND : 0,
          borderTopLeftRadius: b.round.tl ? BLOCK_ROUND : 0,
          borderBottomRightRadius: b.round.br ? BLOCK_ROUND : 0,
          borderBottomLeftRadius: b.round.bl ? BLOCK_ROUND : 0,
        },
      ]}
    />
  );
}

/** The group of the ayah in hand or being recited, apart from any highlight colour. */
const ACTIVE = 'active';

function Line({ line, page, size, width, rowHeight, ranges, bismillahReady, blocks, marks, ink, style = 'plain', openingStyle = style, onTap, onHold, onHoldSurah, onPressing }: { line: QcfLine; page: number; size: number; width: number; rowHeight?: number; /** The theme's colours, as plain strings. */ ink: Palette; onPressing?: (ayah: number | null) => void; ranges: readonly AyahRange[] | null; bismillahReady: boolean; /** The bismillah's own font style (lib/qcf-fonts `qcfStyleFor`): it is a page of its own. */ openingStyle?: QcfStyle; blocks: Block[]; marks: Block[] } & Omit<Touch, 'shade' | 'highlights' | 'active'>) {
  // Whole pixels, so a theme's bands on lines one under another meet with no seam.
  // The words' own line, and the row it sits centred in (taller when the page is spread over the screen, `rowOf`).
  const height = PixelRatio.roundToNearestPixel(size * QCF_LINE);
  const row = Math.max(height, rowHeight ?? 0);
  // The text's own box reaches BLEED of the size past the line above and below, taken back by its margins: the marks
  // set high over a word (the stop signs) are drawn whole instead of cut at the line's edge, and nothing moves.
  const bleed = PixelRatio.roundToNearestPixel(size * BLEED);
  const tall = { lineHeight: height + bleed * 2, marginVertical: -bleed };
  if (line.kind === 'title') {
    return (
      <View style={[styles.line, { height: row }]}>
        {/* The owner's frame (ui/surah-frame.tsx) across the line, as tall as the row allows; held, the surah's introduction. */}
        <Pressable
          onPress={onTap}
          onLongPress={onHoldSurah ? () => onHoldSurah(line.surah) : undefined}
          disabled={!onHoldSurah && !onTap}
          accessibilityRole={onHoldSurah || onTap ? 'button' : undefined}
          accessibilityLabel={`Surah ${surahs[line.surah - 1].en}`}
          accessibilityHint={onHoldSurah ? 'Hold for this surah’s introduction' : undefined}>
          <SurahFrame surah={line.surah} width={width} height={Math.round(row * 0.96)} />
        </Pressable>
      </View>
    );
  }
  if (line.kind === 'bismillah') {
    return (
      <View style={[styles.line, { height: row }]}>
        {bismillahReady ? (
          <Text allowFontScaling={false} style={[styles.glyphs, { color: ink.color.text, fontFamily: qcfFamily(BISMILLAH_PAGE, openingStyle), fontSize: size }, tall]}>
            {/* Its words parted by a space of the system's font (the page fonts' own has no width): set end to end, the meem ran into the alif after it. */}
            {BISMILLAH_GLYPHS.flatMap((word, i) =>
              i
                ? [
                    <Text key={i} style={styles.gap}>
                      {' '}
                    </Text>,
                    word,
                  ]
                : [word],
            )}
          </Text>
        ) : null}
      </View>
    );
  }
  const { fit, spread } = setOf(line, width, size);
  const gaps = line.words.length - 1;
  return (
    <View style={[styles.line, { height: row }]}>
      {/* Behind the text: the themes' blocks, then the marks' pills. */}
      {blocks.map((b) => (
        <BlockView key={`b${b.left}`} block={b} tint={ink.color.themeShade} />
      ))}
      {marks.map((b) => (
        <BlockView key={`m${b.left}`} block={b} tint={b.group === ACTIVE ? ink.color.ayahGlass : ink.hue[b.group as HighlightColor].wash} />
      ))}
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.glyphs, { color: ink.color.text, fontFamily: qcfFamily(page, style), fontSize: fit }, tall]}>
        {line.words.map((w, i) => {
          const outside = ranges !== null && !inRanges(w.ayah, ranges);
          return (
            <Text
              key={i}
              style={outside ? { color: ink.color.muted } : undefined}
              onPress={onTap}
              onLongPress={onHold ? () => onHold(w.ayah) : undefined}
              // The ayah under the finger lights up once it is held (owner's request), before its sheet opens; a tap never lights it.
              onPressIn={onHold && onPressing ? () => onPressing(w.ayah) : undefined}
              onPressOut={onHold && onPressing ? () => onPressing(null) : undefined}
              suppressHighlighting>
              {w.glyphs.slice(0, -1)}
              <Text style={i < gaps && spread ? { letterSpacing: spread } : undefined}>{w.glyphs.slice(-1)}</Text>
            </Text>
          );
        })}
      </Text>
    </View>
  );
}

/** How a line is set at a size: smaller for the two lines printed tighter than the rest, and what is left of
 * the width spread after every word but the last (none on a centred line). */
function setOf(line: Extract<QcfLine, { kind: 'ayahs' }>, width: number, size: number): { fit: number; spread: number } {
  const gaps = line.words.length - 1;
  // Justified a little inside the page's edges: a glyph's ink reaches past its advance at the line's ends.
  const room = width - INK * 2;
  const fit = line.width * size > room ? Math.floor((room / line.width) * 10) / 10 : size;
  const spread = line.centred || gaps < 1 ? 0 : Math.max(0, Math.floor(((room - line.width * fit) / gaps) * 100) / 100);
  return { fit, spread };
}

/** How far past its line, as a share of the type size, a line's text may draw (marks set high over a word). */
const BLEED = 0.35;

/** Points kept clear at each end of a justified line. */
const INK = 4;

/**
 * A group's part of one line (a theme, or a highlight colour, or the ayah in hand), and which of its corners
 * are the block's own (rounded) rather than joined to the same group on the line above or below.
 */
type Block = { group: string; left: number; width: number; round: { tl: boolean; tr: boolean; bl: boolean; br: boolean } };
const BLOCK_ROUND = 16;
/** Room either side of a theme's words. */
const BLOCK_PAD = 6;

/**
 * Each line's blocks for a grouping of ayahs (`groupOf`: a theme, a highlight colour; null for none): a group's
 * ayahs on a line joined into one band, and a corner rounded only where the same group does not carry on past
 * it on the line above or below, so a group reads as one block across its lines (owner: highlights as the
 * themes are, not a pill a line).
 */
function blocksOf(lines: readonly QcfLine[], groupOf: ((ayah: number) => string | null) | null, width: number, size: number): Block[][] {
  const rows: Block[][] = lines.map((line) => {
    if (!groupOf || line.kind !== 'ayahs') return [];
    const { fit, spread } = setOf(line, width, size);
    const out: Block[] = [];
    const pills = qcfPills(line, width, fit, spread);
    pills.forEach((pill, i) => {
      const group = groupOf(pill.ayah);
      if (group === null) return;
      // Room either side of the words, never past halfway to the ayah beside it: a block never reaches into
      // its neighbour's words (on a tight line the gap is only the word spacing, sometimes none). Pills run
      // right to left: the one before is to the right, the one after to the left.
      const toRight = i > 0 ? pills[i - 1].left - (pill.left + pill.width) : Infinity;
      const toLeft = i < pills.length - 1 ? pill.left - (pills[i + 1].left + pills[i + 1].width) : Infinity;
      const padRight = Math.max(0, Math.min(BLOCK_PAD, toRight / 2));
      const padLeft = Math.max(0, Math.min(BLOCK_PAD, toLeft / 2));
      const left = pill.left - padLeft;
      const right = pill.left + pill.width + padRight;
      const last = out[out.length - 1];
      // The block to the right in the same group runs on through this ayah (they are next to each other).
      if (last && last.group === group && groupOf(pills[i - 1]?.ayah) === group) {
        last.width = last.left + last.width - left;
        last.left = left;
      } else out.push({ group, left, width: right - left, round: { tl: true, tr: true, bl: true, br: true } });
    });
    return out;
  });
  // A corner is joined when the same theme's block on the next line runs past it.
  const covers = (other: Block[] | undefined, group: string, x: number) => !!other?.some((o) => o.group === group && o.left <= x + 1 && o.left + o.width >= x - 1);
  rows.forEach((row, i) =>
    row.forEach((b) => {
      const right = b.left + b.width;
      b.round = {
        tl: !covers(rows[i - 1], b.group, b.left) || !covers(rows[i - 1], b.group, b.left + BLOCK_ROUND),
        tr: !covers(rows[i - 1], b.group, right) || !covers(rows[i - 1], b.group, right - BLOCK_ROUND),
        bl: !covers(rows[i + 1], b.group, b.left) || !covers(rows[i + 1], b.group, b.left + BLOCK_ROUND),
        br: !covers(rows[i + 1], b.group, right) || !covers(rows[i + 1], b.group, right - BLOCK_ROUND),
      };
    }),
  );
  return rows;
}

/**
 * One page at a width. `ranges`: the ayahs in full ink, the rest muted (null: all in full ink). `wanted`:
 * load its font now. `offline` (dev previews): only a font already on the phone, never a download.
 */
export const MushafPage = memo(function MushafPage({ page, width, fill, numbered = true, ranges = null, wanted = true, offline = false, style = 'plain', shade, highlights, active, onTap, onHold, onHoldSurah }: { page: number; width: number; /** Height the 15 lines may spread over (the reader: the screen less its edges). */ fill?: number; /** The page number under it (the reader draws its own footer). */ numbered?: boolean; ranges?: readonly AyahRange[] | null; wanted?: boolean; offline?: boolean } & Touch) {
  // A page whose other tajweed font holds the shared name this launch is drawn plain (lib/qcf-fonts `qcfStyleFor`, Q-068).
  const drawn = qcfStyleFor(page, style);
  const openingStyle = qcfStyleFor(BISMILLAH_PAGE, style);
  const font = useQcfFont(page, wanted, offline, drawn);
  const ink = usePalette();
  const lines = qcfPage(page);
  const opening = useQcfFont(BISMILLAH_PAGE, wanted && lines.some((l) => l.kind === 'bismillah'), offline, openingStyle);
  const size = mushafType(width);
  const rowHeight = fill ? rowOf(width, fill) : undefined;
  // The ayah a finger is on, lit only once the press has lasted HOLD_LIGHT_MS (owner: on a hold, never a tap),
  // and until the finger lifts.
  const [pressing, setPressing] = useState<number | null>(null);
  const lightAt = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPressing = useCallback((ayah: number | null) => {
    if (lightAt.current) clearTimeout(lightAt.current);
    lightAt.current = null;
    if (ayah === null) setPressing(null);
    else lightAt.current = setTimeout(() => setPressing(ayah), HOLD_LIGHT_MS);
  }, []);
  useEffect(() => () => {
    if (lightAt.current) clearTimeout(lightAt.current);
  }, []);
  const blocks = useMemo(() => blocksOf(lines, shade ? (a) => (shade.has(a) ? `t${shade.get(a)}` : null) : null, width, size), [lines, shade, width, size]);
  // Highlights and the ayah in hand, as blocks the same way: one shape per ayah (or run of one colour) across its lines.
  const marks = useMemo(
    () => blocksOf(lines, highlights?.size || active || pressing ? (a) => (a === active || a === pressing ? ACTIVE : (highlights?.get(a) ?? null)) : null, width, size),
    [lines, highlights, active, pressing, width, size],
  );
  const ayahActions = useMemo(() => {
    const { start, end } = qcfPageRange(page);
    return Array.from({ length: end - start + 1 }, (_, i) => {
      const ref = ayahRef(start + i);
      return { name: `ayah-${start + i}`, label: `${ref.surah.en}, ayah ${ref.ayah}` };
    });
  }, [page]);
  return (
    <Pressable
      style={[styles.page, { width }]}
      onPress={onTap}
      disabled={!onTap}
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenPage(page)}
      // VoiceOver reaches each ayah's sheet (tafsir, play, save, highlight) through the actions rotor, as a hold does
      // (UI audit P0-1, 2026-12-01): the page itself is one element, its glyphs not words to read out.
      accessibilityHint={onHold ? 'Actions: an ayah, to open it' : undefined}
      accessibilityActions={onHold ? ayahActions : undefined}
      onAccessibilityAction={onHold ? (e) => onHold(Number(e.nativeEvent.actionName.slice(5))) : undefined}>
      <View style={[styles.lines, { height: rowHeight ? rowHeight * 15 : mushafHeight(width) }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {font.state === 'ready'
          ? lines.map((line, i) => (
              <Line key={i} line={line} page={page} size={size} width={width} ranges={ranges} bismillahReady={opening.state === 'ready'} rowHeight={rowHeight} blocks={blocks[i]} marks={marks[i]} ink={ink} style={drawn} openingStyle={openingStyle} onTap={onTap} onHold={onHold} onHoldSurah={onHoldSurah} onPressing={onPressing} />
            ))
          : null}
        {/* The bundled text only while the font is still to download (or failed): one on the phone is a moment away, and the page waits for it rather than flashing another font. */}
        {font.state === 'failed' || (font.state === 'loading' && !font.local) ? <PlainPage page={page} size={size} ranges={ranges} /> : null}
      </View>
      {numbered ? (
        <Txt variant="caption" center style={[styles.number, { color: ink.color.muted }]}>
          {page}
        </Txt>
      ) : null}
    </Pressable>
  );
});

/**
 * A page whose font is not on the phone yet (offline, or still downloading): its ayahs from the bundled
 * text in the app's Arabic face, each with its number, so the whole Quran reads offline from the start.
 */
function PlainPage({ page, size, ranges }: { page: number; size: number; ranges: readonly AyahRange[] | null }) {
  const { start, end } = qcfPageRange(page);
  const ids = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const ink = usePalette();
  return (
    <ScrollView style={styles.waiting} contentContainerStyle={styles.plain} showsVerticalScrollIndicator={false}>
      <Text allowFontScaling={false} style={[styles.plainText, { color: ink.color.text, fontSize: size * 0.9, lineHeight: size * 1.9 }]}>
        {ids.map((id) => (
          <Text key={id} style={ranges !== null && !inRanges(id, ranges) ? { color: ink.color.muted } : undefined}>
            {ayahText(id)} ﴿{arabicDigits(ayahRef(id).ayah)}﴾{' '}
          </Text>
        ))}
      </Text>
    </ScrollView>
  );
}

/** A task's pages in a right-to-left pager. `ranges` are the ayahs drawn in full ink. */
export function MushafPages({ ranges: given, width, offline = false, active, onHold }: { ranges: readonly AyahRange[]; width: number; offline?: boolean; active?: number | null; onHold?: (ayah: number) => void }) {
  // Kept by value: Recite redraws every second while its timer runs, with a fresh array each time.
  const key = given.map((r) => `${r.start}-${r.end}`).join(',');
  const ranges = useMemo(() => key.split(',').filter(Boolean).map((s) => ({ start: Number(s.split('-')[0]), end: Number(s.split('-')[1]) })), [key]);
  // Last page first, opened at the right end: the next page is swiped in from the left, as printed.
  const pages = useMemo(() => qcfPagesOf(ranges).reverse(), [ranges]);
  const [index, setIndex] = useState(() => Math.max(0, qcfPagesOf(ranges).length - 1));
  if (!pages.length) return null;
  return (
    <View>
      <FlatList
        data={pages}
        keyExtractor={(p) => String(p)}
        horizontal
        scrollsToTop={false}
        pagingEnabled
        initialScrollIndex={pages.length - 1}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        initialNumToRender={2}
        windowSize={3}
        onMomentumScrollEnd={(e) => setIndex(Math.max(0, Math.min(pages.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))}
        extraData={active}
        renderItem={({ item, index: i }) => <MushafPage page={item} width={width} ranges={ranges} wanted={Math.abs(i - index) <= AHEAD} offline={offline} active={active} onHold={onHold} />}
      />
      {pages.length > 1 ? (
        <Txt variant="micro" tone="muted" center>
          {pages.length - index} of {pages.length}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { overflow: 'hidden' },
  lines: { justifyContent: 'center' },
  line: { alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  glyphs: { textAlign: 'center', writingDirection: 'rtl' },
  gap: { fontFamily: 'System' },
  pill: { position: 'absolute' },
  waiting: { ...StyleSheet.absoluteFill },
  plain: { flexGrow: 1, justifyContent: 'center', paddingVertical: space.s },
  plainText: { fontFamily: ARABIC, textAlign: 'justify', writingDirection: 'rtl' },
  number: { marginTop: space.xs },
});
