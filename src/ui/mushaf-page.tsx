/**
 * Mushaf pages (lib/qcf.ts): the Madinah mushaf drawn exactly as printed with each page's QPC V4 font (tajweed or plain).
 * `MushafPage` is one page; `MushafPages` is a task's pages on Recite, swiped right to left like a printed
 * copy, the task's ayahs in full ink and the rest of each page faint. The reader (app/mushaf.tsx) uses
 * `MushafPage` for all 604.
 *
 * A line is one run of glyphs: the spacing between words is in the glyphs themselves (drawing words
 * apart lets iOS measure each by its ink, wider than its advance, and lines overflow). A full line is
 * justified by spreading what is left of the width after each word but the last. A page's font loads as
 * the page comes near; until then the page keeps its size and says so.
 */
import { memo, useMemo, useState } from 'react';
import { type ColorValue, FlatList, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { type AyahRange, ayahRef } from '@/data/quran';
import { BISMILLAH_GLYPHS, BISMILLAH_PAGE, inRanges, QCF_LINE, QCF_WIDEST, qcfFamily, qcfPageRange, type QcfLine, qcfPage, qcfPagesOf, qcfPills, type QcfStyle } from '@/lib/qcf';
import { arabicDigits } from '@/lib/arabic';
import { type HighlightColor } from '@/lib/marks';
import { useQcfFont } from '@/lib/qcf-fonts';
import { ayahText } from '@/lib/quran-text';
import { SurahHeader } from '@/ui/surah';
import { color, hue, space } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

/** Pages either side of the one in view whose fonts load ahead. */
const AHEAD = 1;

/** Type size for a page width: the widest justified line just fits. */
// Room for the glyphs' ink past their advance (the tajweed fonts' marks reach a little beyond it).
export const mushafType = (width: number) => Math.floor((width / (QCF_WIDEST + 0.45)) * 10) / 10;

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

function Line({ line, page, size, width, ranges, bismillahReady, blocks, marks, style = 'plain', onTap, onHold }: { line: QcfLine; page: number; size: number; width: number; ranges: readonly AyahRange[] | null; bismillahReady: boolean; blocks: Block[]; marks: Block[] } & Omit<Touch, 'shade' | 'highlights' | 'active'>) {
  // Whole pixels, so a theme's bands on lines one under another meet with no seam.
  const height = PixelRatio.roundToNearestPixel(size * QCF_LINE);
  if (line.kind === 'title') {
    return (
      <View style={[styles.line, { height }]}>
        <SurahHeader surah={line.surah} details={false} height={Math.round(height * 0.94)} style={styles.title} />
      </View>
    );
  }
  if (line.kind === 'bismillah') {
    return (
      <View style={[styles.line, { height }]}>
        {bismillahReady ? (
          <Text allowFontScaling={false} style={[styles.glyphs, { fontFamily: qcfFamily(BISMILLAH_PAGE, style), fontSize: size, lineHeight: height }]}>
            {BISMILLAH_GLYPHS.join('')}
          </Text>
        ) : null}
      </View>
    );
  }
  const { fit, spread } = setOf(line, width, size);
  const gaps = line.words.length - 1;
  return (
    <View style={[styles.line, { height }]}>
      {/* Behind the text: the themes' blocks, then the marks' pills. */}
      {blocks.map((b) => (
        <BlockView key={`b${b.left}`} block={b} tint={color.themeShade} />
      ))}
      {marks.map((b) => (
        <BlockView key={`m${b.left}`} block={b} tint={b.group === ACTIVE ? color.ayahGlass : hue[b.group as HighlightColor].wash} />
      ))}
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.glyphs, { fontFamily: qcfFamily(page, style), fontSize: fit, lineHeight: height }]}>
        {line.words.map((w, i) => {
          const faint = ranges !== null && !inRanges(w.ayah, ranges);
          return (
            <Text
              key={i}
              style={faint ? styles.faint : undefined}
              onPress={onTap}
              onLongPress={onHold ? () => onHold(w.ayah) : undefined}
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
    for (const pill of qcfPills(line, width, fit, spread)) {
      const group = groupOf(pill.ayah);
      if (group === null) continue;
      const last = out[out.length - 1];
      if (last && last.group === group) {
        last.width = last.left + last.width - (pill.left - BLOCK_PAD);
        last.left = pill.left - BLOCK_PAD;
      } else out.push({ group, left: pill.left - BLOCK_PAD, width: pill.width + BLOCK_PAD * 2, round: { tl: true, tr: true, bl: true, br: true } });
    }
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
 * One page at a width. `ranges`: the ayahs in full ink, the rest faint (null: all in full ink). `wanted`:
 * load its font now. `offline` (dev previews): only a font already on the phone, never a download.
 */
export const MushafPage = memo(function MushafPage({ page, width, ranges = null, wanted = true, offline = false, style = 'plain', shade, highlights, active, onTap, onHold }: { page: number; width: number; ranges?: readonly AyahRange[] | null; wanted?: boolean; offline?: boolean } & Touch) {
  const font = useQcfFont(page, wanted, offline, style);
  const lines = qcfPage(page);
  const opening = useQcfFont(BISMILLAH_PAGE, wanted && lines.some((l) => l.kind === 'bismillah'), offline, style);
  const size = mushafType(width);
  const blocks = useMemo(() => blocksOf(lines, shade ? (a) => (shade.has(a) ? `t${shade.get(a)}` : null) : null, width, size), [lines, shade, width, size]);
  // Highlights and the ayah in hand, as blocks the same way: one shape per ayah (or run of one colour) across its lines.
  const marks = useMemo(
    () => blocksOf(lines, highlights?.size || active ? (a) => (a === active ? ACTIVE : (highlights?.get(a) ?? null)) : null, width, size),
    [lines, highlights, active, width, size],
  );
  return (
    <Pressable style={[styles.page, { width }]} onPress={onTap} disabled={!onTap} accessible accessibilityRole="text" accessibilityLabel={spokenPage(page)}>
      <View style={[styles.lines, { height: mushafHeight(width) }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {font.state === 'ready'
          ? lines.map((line, i) => (
              <Line key={i} line={line} page={page} size={size} width={width} ranges={ranges} bismillahReady={opening.state === 'ready'} blocks={blocks[i]} marks={marks[i]} style={style} onTap={onTap} onHold={onHold} />
            ))
          : null}
        {/* The bundled text only while the font is still to download (or failed): one on the phone is a moment away, and the page waits for it rather than flashing another font. */}
        {font.state === 'failed' || (font.state === 'loading' && !font.local) ? <PlainPage page={page} size={size} ranges={ranges} /> : null}
      </View>
      <Txt variant="caption" center style={styles.number}>
        {page}
      </Txt>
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
  return (
    <ScrollView style={styles.waiting} contentContainerStyle={styles.plain} showsVerticalScrollIndicator={false}>
      <Text allowFontScaling={false} style={[styles.plainText, { fontSize: size * 0.9, lineHeight: size * 1.9 }]}>
        {ids.map((id) => (
          <Text key={id} style={ranges !== null && !inRanges(id, ranges) ? styles.faint : undefined}>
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
  glyphs: { color: color.text, textAlign: 'center', writingDirection: 'rtl' },
  faint: { color: color.faint },
  pill: { position: 'absolute' },
  title: { alignSelf: 'stretch' },
  waiting: { ...StyleSheet.absoluteFill },
  plain: { flexGrow: 1, justifyContent: 'center', paddingVertical: space.s },
  plainText: { fontFamily: ARABIC, color: color.text, textAlign: 'justify', writingDirection: 'rtl' },
  number: { marginTop: space.xs },
});
