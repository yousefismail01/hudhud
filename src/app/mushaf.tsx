/**
 * The mushaf: all 604 pages of the Madinah 1421 print (lib/qcf.ts), swiped right to left like a printed
 * copy, or the same pages as ayahs with a translation (ui/translation-page.tsx). Opens at `?page=N`, else
 * where it was left (lib/mushaf-place.ts), else page 1.
 *
 * A tap shows or hides the controls: the index and the place at the top, the view and the settings; the
 * player (while reciting) and the page strip at the bottom. Holding an ayah opens its sheet
 * (ui/ayah-sheet.tsx: save, play, repeat, translation, copy, share, highlight). While reciting, the ayah
 * is marked and the pages turn with it. The whole mushaf downloads in the background (lib/qcf-fonts.ts);
 * a page not yet on the phone reads from the bundled text.
 *
 * Reading here records nothing (no log row, no khatm, no plan change).
 */
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ayahRef, juzOfAyah, surahRange, surahs, TOTAL_AYAHS } from '@/data/quran';
import { play, usePlayer } from '@/lib/ayah-player';
import { highlightMap, isBookmarked } from '@/lib/marks';
import { ayahHifz, tasksOnPage } from '@/lib/mushaf-hifz';
import { HOLD_HINT, holdHintDue, holdHintSeen, keepPage, keepPrefs, lastPage, type ReaderPrefs, readerOpened, readerPrefs, sizeAfter, styleOf, takePlace } from '@/lib/mushaf-place';
import { themeOf, themeShade } from '@/lib/mushaf-shade';
import { similarIn } from '@/lib/similar';
import { passageOutlook, type PassageOutlook } from '@/lib/plan';
import { AYAH_SHEET_SHARE, ayahLines, liftFor } from '@/lib/mushaf-lift';
import { QCF_PAGES, qcfPage, qcfPageOf, qcfPageRange, qcfPlaceOf, readPage } from '@/lib/qcf';
import { downloadMushaf, loadQcfFont, PREFETCH_PAGES, prefetchQcfFonts, qcfFontReady, qcfStyleFor } from '@/lib/qcf-fonts';
import { hizbMarkIn, titleOfRanges } from '@/lib/labels';
import { LOG_FAILED, loggedLine } from '@/lib/log-session';
import { pageGlyph } from '@/lib/page-glyph';
import { router } from '@/lib/router';
import { AyahState } from '@/lib/strength';
import { useStore } from '@/state/store';
import { AyahSheet } from '@/ui/ayah-sheet';
import { Picture } from '@/ui/picture';
import { PlayerBar, PlayerCard } from '@/ui/player-card';
import { Glass } from '@/ui/glass';
import { tell } from '@/ui/confirm';
import { feel, IconButton } from '@/ui/core';
import { Notice } from '@/ui/states';
import { MushafPage, mushafHeight, rowOf } from '@/ui/mushaf-page';
import { color, control, margin, opacity, palettes, radius, space, stroke, usePalette, useScheme } from '@/ui/tokens';
import Svg, { Circle, Path } from 'react-native-svg';
import { useReducedMotion } from '@/components/motion';
import { HideStatusBar } from '@/ui/status-bar';
import { TranslationPage } from '@/ui/translation-page';
import { face, Txt } from '@/ui/type';

/** Last page first: page 1 sits at the right end, and each next page is swiped in from the left, as printed. */
const PAGES = Array.from({ length: QCF_PAGES }, (_, i) => QCF_PAGES - i);
const indexOf = (page: number) => QCF_PAGES - page;
/** Room under a page for its number. */
const NUMBER_ROOM = 28;
/** How long a verse reached from the sheet's similar verses stays marked. */
const LANDED_MS = 2200;
/** How long a result line without Undo stays (Mark as memorized's has Undo and stays until replaced). */
const RESULT_MS = 4000;
/** How far into the status bar's room the page's header sits (the status bar is hidden with the controls), and how far into the home indicator's the footer. */
/** The page's header sits just under the island (owner, 2026-12-01): this far above the safe area's edge. */
const HEADER_RISE = 10;
/** The header's line with its breathing room: what the translation view's text stays clear of. */
const EDGE_LINE = 26;
const FOOTER_SINK = 12;
/** After a jump from the strip, how long the page in view is drawn alone before its neighbours. */
const JUMP_SETTLE_MS = 120;
/** The page strip's tiles, set in pairs as a book's facing pages: a hair between the two, a gap between spreads. */
const TILE = 30;
/** A strip tile's corners; the frame over the middle tile is a point wider each side, its corners a point rounder (concentric). */
const TILE_RADIUS = 8;
/** The strip's glide: how much of its speed a flick keeps each millisecond (iOS's list is 0.998). */
const STRIP_GLIDE = 0.9995;
/** The strip slides to a page this many tiles away or fewer; further, it is put there at once. */
const STRIP_SLIDE_TILES = 12;
/** Below this speed (points per ms) the strip readies the fonts of the page under its frame. */
const STRIP_WARM_SPEED = 0.6;
const SPREAD_IN = 0;
const SPREAD_OUT = 8;
// Index 0 is page 604 (the strip runs as the book does, right to left): an even index is a spread's left page.
const gapAfter = (i: number) => (i % 2 === 0 ? SPREAD_IN : SPREAD_OUT);
const tileOffset = (i: number) => Math.floor(i / 2) * (2 * TILE + SPREAD_IN + SPREAD_OUT) + (i % 2) * (TILE + SPREAD_IN);
/** The tile under a point of the strip's content. */
function tileAt(x: number): number {
  const spread = 2 * TILE + SPREAD_IN + SPREAD_OUT;
  const i = Math.floor(x / spread) * 2 + (x % spread > TILE + SPREAD_IN / 2 ? 1 : 0);
  return Math.max(0, Math.min(QCF_PAGES - 1, i));
}
/** How many times Repeat recites an ayah. */
const REPEAT_TIMES = 5;

export default function MushafScreen() {
  // `ayah` opens on that ayah with its sheet up; `active` opens on that ayah and marks it a moment (a search result);
  // `mode=translation` opens the translation view.
  const params = useLocalSearchParams<{
    page?: string;
    ayah?: string;
    active?: string;
    mode?: string;
  }>();
  const ayahParam = (value: string | undefined) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= TOTAL_AYAHS ? n : null;
  };
  const openAyah = ayahParam(params.ayah);
  const markAyah = ayahParam(params.active);
  const startAyah = openAyah ?? markAyah;
  const { width, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { marks, toggleBookmark, setHighlight, snapshot, now, settings, agenda, plan, khatm, pinNext, markRanges, undoEdit, logReading } = useStore();
  const player = usePlayer();
  const [first] = useState(() => (startAyah ? qcfPageOf(startAyah) : null) ?? readPage(params.page) ?? lastPage() ?? 1);
  const [page, setPage] = useState(first);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => (params.mode === 'translation' ? { ...readerPrefs(), mode: 'translation' } : readerPrefs()));
  const [chrome, setChrome] = useState(true);
  // The result of a change made here (Mark as memorized, Read to here), with Undo where there is one.
  const [result, setResult] = useState<{ text: string; tone: 'coral' | 'emerald'; undo?: number } | null>(null);
  const say = useCallback((next: { text: string; tone: 'coral' | 'emerald'; undo?: number }) => {
    setChrome(true);
    setResult(next);
  }, []);
  const undoMark = useCallback(
    (seq: number) => {
      setResult(null);
      undoEdit(seq).then(
        (undone) => {
          if (!undone) throw new Error('not undone');
          feel.commit();
          setResult({ text: 'Undone', tone: 'emerald' });
        },
      ).catch(() => {
        feel.error();
        setResult({ text: 'Not undone. Try again.', tone: 'coral' });
      });
    },
    [undoEdit],
  );
  useEffect(() => {
    // A result without Undo goes after a moment; Undo is never taken away on a timer.
    if (!result || result.undo !== undefined) return;
    const timer = setTimeout(() => setResult(null), RESULT_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const [held, setHeld] = useState<number | null>(openAyah);
  const list = useRef<FlatList<number>>(null);
  const strip = useRef<FlatList<number>>(null);
  const [shown] = useState(() => new Animated.Value(1));
  const scheme = useScheme();
  const style = styleOf(prefs, scheme);
  const ink = palettes[scheme].color;

  // Settings may change while the reader is under them.
  // The view it is in stays (it may have been opened in the translation by a link; a change of view is kept as it is made).
  useFocusEffect(useCallback(() => setPrefs((p) => ({ ...readerPrefs(), mode: p.mode })), []));
  // The whole mushaf, in the background: pages not yet on the phone read from the bundled text meanwhile.
  useEffect(() => {
    void downloadMushaf(style);
  }, [style]);
  // The fonts of the pages around this one, registered ahead so a swipe lands on a page already in its own font.
  useEffect(() => {
    prefetchQcfFonts(page, style);
  }, [page, style]);
  useEffect(() => {
    Animated.timing(shown, {
      toValue: chrome ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [chrome, shown]);

  // The page fits the screen: the full width, or narrower on a short phone so all 15 lines show.
  const pageWidth = useMemo(() => {
    const room = screenHeight - insets.top - insets.bottom - 24;
    let w = width - margin.screen * 2;
    while (w > 200 && mushafHeight(w) + NUMBER_ROOM > room) w -= 4;
    return w;
  }, [width, screenHeight, insets.top, insets.bottom]);

  // The height the page's 15 lines spread over: the screen less its edges and the page number.
  const pageFill = screenHeight - insets.top - insets.bottom - 24;

  const highlights = useMemo(() => highlightMap(marks), [marks]);
  /** Every other theme on a page, shaded (lib/mushaf-shade). */
  const shadeOf = useCallback((p: number) => (prefs.shade === 'themes' ? themeShade(qcfPageRange(p)) : undefined), [prefs.shade]);
  // What the plan says of the ayah in hand: read only while the sheet is up.
  const holding = held !== null;
  const outlook = useMemo(
    () => (holding ? new Map(passageOutlook(snapshot, settings, now, agenda).map((o) => [o.passage, o])) : new Map<number, PassageOutlook>()),
    [holding, snapshot, settings, now, agenda],
  );
  const heldHifz = held !== null && settings.hifz !== false ? ayahHifz(snapshot, held, now, outlook, plan) : null;
  // Today's tasks on the page in view: one line under the top controls.
  const today = settings.hifz !== false ? (tasksOnPage(plan, qcfPageRange(page))[0] ?? null) : null;
  const reciting = player.queue?.ayah ?? null;
  // A similar verse opened from the sheet, or a search result (`active`), is marked for a moment where it lands (`landed`).
  const [landed, setLanded] = useState<number | null>(openAyah === null ? markAyah : null);
  useEffect(() => {
    if (landed === null) return;
    const done = setTimeout(() => setLanded(null), LANDED_MS);
    return () => clearTimeout(done);
  }, [landed]);
  const active = reciting ?? held ?? landed;
  // A similar verse is a tap away once the sheet shows it: its page's font is registered now.
  useEffect(() => {
    if (held === null) return;
    for (const s of similarIn([{ start: held, end: held }]).flatMap((x) => x.like)) {
      const at = qcfPageOf(s.start);
      const drawn = qcfStyleFor(at, style);
      if (!qcfFontReady(at, drawn)) loadQcfFont(at, false, drawn).catch(() => undefined);
    }
  }, [held, style]);
  const place = qcfPlaceOf(page);

  /** Scrolls to a page; the page in view is settled from the scroll itself (`onScroll`). */
  const goTo = useCallback((target: number, animated = false) => {
    list.current?.scrollToIndex({
      index: indexOf(Math.max(1, Math.min(QCF_PAGES, target))),
      animated,
    });
  }, []);
  // Fonts ahead of the finger (owner: every page instant): registered around wherever a swipe or the strip is
  // passing, not only where it rests, so the page is in its own font when it lands.
  const warmed = useRef(0);
  const warm = (target: number) => {
    if (target === warmed.current) return;
    warmed.current = target;
    prefetchQcfFonts(target, style);
  };
  const settle = (offset: number) => {
    warm(Math.max(1, Math.min(QCF_PAGES, QCF_PAGES - Math.round(offset / width))));
    // Only once a page sits square in view: a swipe or a jump has come to rest.
    if (Math.abs(offset / width - Math.round(offset / width)) > 0.01) return;
    const next = Math.max(1, Math.min(QCF_PAGES, QCF_PAGES - Math.round(offset / width)));
    if (next !== page) {
      setPage(next);
      keepPage(next);
    }
  };
  // The pages turn with the recitation: only when the next ayah starts, so the reciter can look through other
  // pages while it plays (the page they leave it on is read from a ref, not a dependency).
  const pageNow = useRef(page);
  useEffect(() => {
    pageNow.current = page;
  }, [page]);
  // A surah, juz or search result chosen in the index or search over this reader (lib/mushaf-place): gone to as the
  // reader comes back into view, the result marked a moment where it lands.
  useEffect(() => readerOpened(), []);
  useFocusEffect(
    useCallback(() => {
      const chosen = takePlace();
      if (!chosen) return;
      if (chosen.page !== pageNow.current) {
        goTo(chosen.page);
        setPage(chosen.page);
        keepPage(chosen.page);
      }
      if (chosen.ayah) setLanded(chosen.ayah);
    }, [goTo]),
  );
  // The ayah being recited when the reader opened: opening at a page (a link, Continue) stays there until the
  // recitation moves on to its next ayah.
  const recitingAtOpen = useRef(reciting);
  const reducedMotion = useReducedMotion();
  // The held ayah stays in view above its sheet (lib/mushaf-lift, Q-053): the page view lifts the page just enough;
  // the ayah views scroll to it (`follow`, with room under the last ayah while the sheet is up).
  const sheetRoom = Math.round(screenHeight * AYAH_SHEET_SHARE);
  const liftBy = useMemo(() => {
    if (held === null || prefs.mode !== 'page') return 0;
    const spot = ayahLines(qcfPage(qcfPageOf(held)), held);
    if (!spot) return 0;
    const row = rowOf(pageWidth, pageFill);
    const blockTop = insets.top + (screenHeight - insets.top - insets.bottom - spot.count * row) / 2;
    return liftFor({ top: blockTop + spot.first * row, bottom: blockTop + (spot.last + 1) * row, sheetTop: screenHeight - sheetRoom, gap: space.m });
  }, [held, prefs.mode, pageWidth, pageFill, insets.top, insets.bottom, screenHeight, sheetRoom]);
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(lift, { toValue: -liftBy, duration: reducedMotion ? 0 : 240, useNativeDriver: true }).start();
  }, [liftBy, lift, reducedMotion]);
  useEffect(() => {
    if (reciting === null || reciting === recitingAtOpen.current) return;
    recitingAtOpen.current = null;
    const at = qcfPageOf(reciting);
    // Slides only to the page beside it: a long animated scroll outruns the list's rendering and can rest on a
    // page the header has already moved past (seen on a phone), so anything further is a jump.
    // With Reduce Motion nothing slides by itself: the page is simply the next one.
    if (at !== pageNow.current) goTo(at, !reducedMotion && Math.abs(at - pageNow.current) === 1);
  }, [reciting, goTo, reducedMotion]);
  // Where the strip's frame is, as a tile index (kept from its scroll), for how far a move would go.
  const stripAt = useRef(indexOf(first));
  /**
   * The strip to a page's tile: slid when it is a few tiles away, else put there at once. A long slide outruns
   * the list's drawing and could rest on tiles not drawn until touched (owner, 2026-12-01).
   */
  const stripTo = useCallback((target: number) => {
    const i = indexOf(target);
    strip.current?.scrollToOffset({ offset: tileOffset(i), animated: Math.abs(i - stripAt.current) <= STRIP_SLIDE_TILES });
    stripAt.current = i;
  }, []);
  // The strip keeps the page in view.
  useEffect(() => {
    if (chrome) stripTo(page);
    stripCount.current?.(page);
  }, [page, chrome, stripTo]);

  const toggleChrome = useCallback(() => setChrome((c) => !c), []);
  // The strip: where a drag came to rest picks the page, which the reader fades to.
  const [stripWidth, setStripWidth] = useState(0);
  // Once the strip is laid out, put it at the page at once: a list opened far into the book draws only the tiles
  // near its start until it is scrolled (seen after choosing a surah in the index).
  // A point off and back: a placement alone sends the list no scroll, and it draws its tiles from scrolls (seen: none
  // drawn on one side of the frame until the strip was touched).
  useEffect(() => {
    if (!stripWidth) return;
    const offset = tileOffset(indexOf(pageNow.current));
    strip.current?.scrollToOffset({ offset: offset + 1, animated: false });
    const frame = requestAnimationFrame(() => strip.current?.scrollToOffset({ offset, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [stripWidth]);
  const stripDragged = useRef(false);
  // The frame's count, set straight from the scroll: only the frame redraws.
  const stripCount = useRef<((page: number) => void) | null>(null);
  const [pageFade] = useState(() => new Animated.Value(1));
  const settleStrip = (x: number) => {
    if (!stripDragged.current || !stripWidth) return;
    stripDragged.current = false;
    const target = PAGES[tileAt(x + TILE / 2)];
    if (!target) return;
    // Back on the page in view: the strip settles its tile under the frame again.
    if (target === pageNow.current) {
      stripTo(target);
      return;
    }
    feel.select();
    Animated.timing(pageFade, { toValue: 0, duration: reducedMotion ? 0 : 110, useNativeDriver: true }).start(() => {
      goTo(target);
      setPage(target);
      keepPage(target);
      Animated.timing(pageFade, { toValue: 1, duration: reducedMotion ? 0 : 200, useNativeDriver: true }).start();
    });
  };
  // The reader's actions open only on a hold, so it says so once (lib/mushaf-place): until an ayah or a title is
  // held, or this reader closes. Nothing times it away.
  const [hint, setHint] = useState(holdHintDue);
  const found = useCallback(() => {
    holdHintSeen();
    setHint(false);
  }, []);
  useEffect(() => holdHintSeen, []);
  // Holding a surah's title opens its introduction (app/surah-info.tsx).
  const holdSurah = useCallback((n: number) => {
    feel.press();
    found();
    router.push({ pathname: '/surah-info', params: { surah: String(n) } });
  }, [found]);
  const hold = useCallback((ayah: number) => {
    feel.press();
    found();
    setHeld(ayah);
  }, [found]);
  // The view changes under a fade (owner's request): out; then only the page in view is drawn in the other view
  // (`only`), and once it is on screen it fades in; the pages either side are drawn after, out of sight. Fading in
  // before the new view is drawn showed the old one again for a moment, then the new one popping in.
  const [only, setOnly] = useState<number | null>(null);
  const fadeIn = useRef(false);
  // A page chosen on the strip (owner, 2026-12-01: at once, no stutter): that page alone is drawn first, the pages
  // either side a moment after, out of sight; its font is asked for as the finger lands, before it lifts.
  const jumped = useRef(false);
  const jumpTo = (target: number) => {
    if (target === pageNow.current) return;
    jumped.current = true;
    setOnly(target);
    goTo(target);
    setPage(target);
    keepPage(target);
  };
  useEffect(() => {
    if (!jumped.current) return;
    jumped.current = false;
    const after = setTimeout(() => setOnly(null), JUMP_SETTLE_MS);
    return () => clearTimeout(after);
  }, [page]);
  // Two fingers change the reading view's text size, and the text itself follows them: everything on the page is
  // set again at each step the fingers pass (lib/mushaf-place `sizeAfter`), its lines wrapping anew, never the
  // page drawn larger. The size is kept when they lift.
  const translating = prefs.mode !== 'page';
  // The tajweed pages are colour fonts, drawn again far more slowly at each size: fewer, larger steps while the
  // fingers move, so the text keeps up with them. Where they lift is kept as finely either way.
  const coarse = prefs.script !== 'plain';
  const [live, setLive] = useState<number | null>(null);
  const textSize = live ?? prefs.size;
  const pinch = useMemo(
    () =>
      sizePinch(translating, coarse, setLive, (size) => {
        setPrefs((p) => {
          if (p.size === size) return p;
          const kept = { ...p, size };
          keepPrefs(kept);
          return kept;
        });
        setLive(null);
      }),
    [translating, coarse],
  );
  const setMode = (mode: ReaderPrefs['mode']) => {
    const next = { ...prefs, mode };
    Animated.timing(pageFade, { toValue: 0, duration: reducedMotion ? 0 : 140, useNativeDriver: true }).start(() => {
      fadeIn.current = true;
      setOnly(pageNow.current);
      setPrefs(next);
      keepPrefs(next);
    });
  };
  useEffect(() => {
    if (!fadeIn.current) return;
    fadeIn.current = false;
    // A frame after the commit: the page in view is drawn.
    const frame = requestAnimationFrame(() =>
      Animated.timing(pageFade, { toValue: 1, duration: reducedMotion ? 0 : 220, useNativeDriver: true }).start(() => setOnly(null)),
    );
    return () => cancelAnimationFrame(frame);
  }, [prefs.mode, pageFade, reducedMotion]);

  return (
    <View style={[styles.screen, { backgroundColor: ink.canvas }]}>
      {/* The page's header takes the status bar's place while the controls are hidden: only the mushaf shows. */}
      <HideStatusBar hidden={!chrome} />
      <GestureHandlerRootView style={styles.flex}>
      <GestureDetector gesture={pinch}>
      <Animated.View style={[styles.flex, { opacity: pageFade, transform: [{ translateY: lift }] }]}>
      <FlatList
        ref={list}
        data={PAGES}
        extraData={`${prefs.mode}${prefs.translation}${prefs.shade}${textSize}${style}${active}${held}${only}`}
        // Keyed by the font style too: a change of light/dark mounts each page fresh with the scheme's page fonts (the
        // native text kept the first family it was given: dark text on the dark page after a switch, verification D1).
        keyExtractor={(p) => `${p}-${style}`}
        horizontal
        scrollsToTop={false}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={indexOf(first)}
        getItemLayout={(_, i) => ({
          length: width,
          offset: width * i,
          index: i,
        })}
        initialNumToRender={1}
        // Two pages drawn either side (each page is 15 lines of glyphs); their fonts are registered further out
        // (PREFETCH_PAGES), which is what makes a swipe land at once.
        windowSize={5}
        maxToRenderPerBatch={2}
        scrollEventThrottle={64}
        onScroll={(e) => settle(e.nativeEvent.contentOffset.x)}
        renderItem={({ item }) => {
          // While the view changes, the pages either side wait (blank, out of sight) until the page in view has faded in.
          if (only !== null && item !== only) return <View style={{ width }} />;
          const near = Math.abs(item - page) <= PREFETCH_PAGES;
          // The ayah in hand or recited only for the page it is on: the others' props stay the same, so as the
          // recitation moves only that page draws again (the pages are memoised).
          const range = qcfPageRange(item);
          const mine = active !== null && active >= range.start && active <= range.end ? active : null;
          const followed = reciting !== null && reciting >= range.start && reciting <= range.end ? reciting : null;
          const heldHere = held !== null && held >= range.start && held <= range.end ? held : null;
          const headTop = Math.max(space.s, insets.top - HEADER_RISE);
          const footBottom = Math.max(space.s, insets.bottom - FOOTER_SINK);
          return prefs.mode !== 'page' ? (
            // The ayahs scroll from under the header's line to the screen's foot; the page number floats over them where a
            // printed page has it, always in view (owner, 2026-12-01). Scrolled to its end, the page's last ayah rests just above it.
            <View style={[styles.reading, { width, paddingTop: headTop + EDGE_LINE }]}>
              <PageHeader page={item} top={headTop} hidden={shown} />
              <TranslationPage
                page={item}
                width={width}
                translation={prefs.translation}
                wanted={near}
                style={style}
                shade={shadeOf(item)}
                highlights={highlights}
                active={mine}
                // While two fingers move, only the page under them is set again; the others take the size once they lift.
                size={item === page ? textSize : prefs.size}
                bare={prefs.mode === 'arabic'}
                // While its sheet is up, room under the last ayah so the held one can sit above the sheet.
                foot={footBottom + MARKER_HEIGHT + space.s + (heldHere !== null ? sheetRoom : 0)}
                // The held ayah while its sheet is up, else the ayah being recited, else one just landed on (a search
                // result, a similar verse), scrolled into view.
                follow={heldHere ?? followed ?? (landed !== null && landed >= range.start && landed <= range.end ? landed : null)}
                onTap={toggleChrome}
                onHold={hold}
                onHoldSurah={holdSurah}
              />
              <PageFooter page={item} bottom={footBottom} backed />
            </View>
          ) : (
            <View style={[styles.slot, { width, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
              <PageHeader page={item} top={headTop} hidden={shown} />
              <PageFooter page={item} bottom={footBottom} />
              <MushafPage page={item} width={pageWidth} fill={pageFill} numbered={false} onHoldSurah={holdSurah} wanted={near} style={style} shade={shadeOf(item)} highlights={highlights} active={mine} onTap={toggleChrome} onHold={hold} />
            </View>
          );
        }}
      />

      </Animated.View>
      </GestureDetector>
      </GestureHandlerRootView>
      {/* The controls: fade with a tap, and never take touches while hidden. */}
      <Animated.View accessibilityElementsHidden={!chrome} importantForAccessibility={chrome ? 'auto' : 'no-hide-descendants'} pointerEvents={chrome ? 'box-none' : 'none'} style={[styles.top, { paddingTop: insets.top + space.xs, opacity: shown }]}>
        <Glass round={radius.full}>
          {/* The menu, not Back (owner's choice): the Quran tab, the mushaf's home, wherever the reader was opened from. */}
          <IconButton symbol="list.bullet" label="Quran" onPress={() => router.navigate('/journey')} />
        </Glass>
        <Glass round={radius.full} style={styles.flex}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${surahs[place.surah - 1].en}, juz ${place.juz}, page ${page}. Opens the index${hint ? `. ${HOLD_HINT}` : ''}`}
            onPress={() => {
              feel.press();
              router.push({
                pathname: '/mushaf-index',
                params: { page: String(page) },
              });
            }}
            style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
            <Txt variant="label" numberOfLines={1} style={styles.bold}>
              {surahs[place.surah - 1].en}
            </Txt>
            {/* The hold hint, once (lib/mushaf-place), in the controls' own line: never a layer over the text (Q-053). */}
            <Txt variant="caption" numberOfLines={1} tone={hint ? 'text' : undefined}>
              {hint ? HOLD_HINT : `Juz ${place.juz} · ${page}`}
            </Txt>
          </Pressable>
        </Glass>
        <Glass round={radius.full} style={styles.buttons}>
          <IconButton
            // One button steps through the three views: the pages, the ayahs in Arabic alone, the ayahs with the translation.
            symbol={NEXT_VIEW[prefs.mode].symbol}
            label={NEXT_VIEW[prefs.mode].label}
            onPress={() => setMode(NEXT_VIEW[prefs.mode].mode)}
          />
          <IconButton symbol="gearshape" label="Mushaf settings" onPress={() => router.push('/mushaf-settings')} />
        </Glass>
      </Animated.View>

      <Animated.View accessibilityElementsHidden={!chrome} importantForAccessibility={chrome ? 'auto' : 'no-hide-descendants'} pointerEvents={chrome ? 'box-none' : 'none'} style={[styles.bottom, { paddingBottom: insets.bottom + space.xs, opacity: shown }]}>
        <Notice
          text={result?.text ?? null}
          tone={result?.tone}
          action={result?.undo !== undefined ? { label: 'Undo', onPress: () => void undoMark(result.undo!) } : undefined}
          style={styles.result}
        />
        {today ? (
          <Glass round={radius.full} style={styles.todayFace}>
            <Txt variant="caption" tone="text" numberOfLines={1} style={styles.flex}>
              Today: {today.title}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Start ${today.title}`}
              onPress={() => {
                feel.commit();
                router.push({ pathname: '/recite', params: { task: today.id } });
              }}
              style={({ pressed }) => [styles.todayStart, pressed && styles.pressed]}>
              <Txt variant="label" tone="emerald" style={styles.bold}>
                Start
              </Txt>
            </Pressable>
          </Glass>
        ) : null}
        {/* Playing: the card. Closed (or not begun): the bar, Play reciting from this page on, the pages following. */}
        {/* Narrower than the strip under it (owner's reference): inset a little more from the screen's edges. */}
        <View style={styles.playerSlot}>
          {player.queue ? (
            <PlayerCard player={player} />
          ) : (
            <PlayerBar surah={ayahRef(qcfPageRange(page).start).surah.n} onPlay={() => play(qcfPageRange(page).start, TOTAL_AYAHS)} />
          )}
        </View>
        <View style={styles.stripRow}>
          <Glass round={radius.full}>
            <IconButton symbol="magnifyingglass" label="Search" onPress={() => router.push('/mushaf-search')} />
          </Glass>
          <Glass round={radius.full} style={styles.flex}>
            {/* One adjustable control for VoiceOver (swipe up or down a page), not 604 stops (UI audit, 2026-12-01). */}
            <View
              onLayout={(e) => setStripWidth(e.nativeEvent.layout.width)}
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel="Pages"
              accessibilityValue={{ text: `Page ${page} of ${QCF_PAGES}` }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={(e) => {
                const target = Math.max(1, Math.min(QCF_PAGES, page + (e.nativeEvent.actionName === 'increment' ? 1 : -1)));
                if (target !== page) goTo(target);
              }}>
              <FlatList
                ref={strip}
                data={PAGES}
                keyExtractor={(p) => `t${p}`}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.strip}
                scrollsToTop={false}
                // The tiles scroll under a frame fixed in the middle (owner's design): room either side so the first and last can sit under it.
                contentContainerStyle={{ paddingHorizontal: Math.max(0, stripWidth / 2 - TILE / 2) }}
                getItemLayout={(_, i) => ({ length: TILE + gapAfter(i), offset: tileOffset(i), index: i })}
                initialNumToRender={24}
                // Tiles are small and a flick crosses many: drawn well ahead so a fast glide never shows a gap.
                windowSize={21}
                maxToRenderPerBatch={60}
                // Opened at the page, drawn there (a starting offset alone drew only the tiles near the list's start).
                initialScrollIndex={indexOf(first)}
                contentOffset={{ x: tileOffset(indexOf(first)), y: 0 }}
                // Loose (owner's request): a flick carries on and slows, no tile-by-tile snapping on the way; where it
                // comes to rest picks the page, and the strip then settles that tile under the frame. It glides about four
                // times as far as a list (iOS's "normal" is 0.998): 604 pages are a few flicks end to end (owner, 2026-12-01).
                decelerationRate={STRIP_GLIDE}
                scrollEventThrottle={32}
                onScroll={(e) => {
                  stripAt.current = tileAt(e.nativeEvent.contentOffset.x + TILE / 2);
                  const under = PAGES[stripAt.current] ?? page;
                  stripCount.current?.(under);
                  // Fonts readied only as it slows: a fast glide passes pages it will not stop on.
                  const speed = Math.abs(e.nativeEvent.velocity?.x ?? 0);
                  if (stripDragged.current && speed < STRIP_WARM_SPEED) warm(under);
                }}
                // A drag turns no page until it comes to rest; then the page fades to the tile under the frame.
                onScrollBeginDrag={() => {
                  stripDragged.current = true;
                }}
                onScrollEndDrag={(e) => {
                  if (Math.abs(e.nativeEvent.velocity?.x ?? 0) < 0.05) settleStrip(e.nativeEvent.contentOffset.x);
                }}
                onMomentumScrollEnd={(e) => settleStrip(e.nativeEvent.contentOffset.x)}
                renderItem={({ item, index }) => (
                  <PageTile
                    page={item}
                    index={index}
                    onPressIn={() => warm(item)}
                    onPress={() => {
                      feel.select();
                      // At once: no slide; the strip brings the tile under the frame.
                      jumpTo(item);
                    }}
                  />
                )}
              />
              {stripWidth ? <StripFrame first={first} countRef={stripCount} left={stripWidth / 2 - TILE / 2 - 1} /> : null}
            </View>
          </Glass>
        </View>
      </Animated.View>

      <AyahSheet
        ayah={held}
        translation={prefs.translation}
        saved={held !== null && isBookmarked(marks, held)}
        highlight={held !== null ? (highlights.get(held) ?? null) : null}
        onClose={() => setHeld(null)}
        onSave={() => held !== null && void toggleBookmark(held)}
        onHighlight={(c) => {
          if (held !== null) void setHighlight(held, c);
          setHeld(null);
        }}
        onPlay={() => {
          if (held === null) return;
          play(held, surahRange(ayahRef(held).surah.n).end);
          setHeld(null);
          setChrome(true);
        }}
        onRepeat={() => {
          if (held === null) return;
          play(held, held, REPEAT_TIMES);
          setHeld(null);
          setChrome(true);
        }}
        hifz={heldHifz}
        theme={held !== null ? (themeOf(held)?.text ?? null) : null}
        similar={held !== null ? similarIn([{ start: held, end: held }]).flatMap((s) => s.like) : undefined}
        onOpenAyah={(ayah) => {
          // Close the sheet, go to the verse's page, and mark the verse there a moment: never a sheet that changes under the finger.
          const to = qcfPageOf(ayah);
          setHeld(null);
          goTo(to);
          setPage(to);
          keepPage(to);
          setLanded(ayah);
        }}
        onStartTask={() => {
          if (!heldHifz?.task) return;
          const id = heldHifz.task.id;
          setHeld(null);
          router.push({ pathname: '/recite', params: { task: id } });
        }}
        onMemorizeNext={() => {
          if (held === null) return;
          const name = ayahRef(held).surah.en;
          setHeld(null);
          void pinNext(ayahRef(held).surah.n).then((pinned) => {
            if (pinned) void tell(`${name} is next`, 'It comes first in your learning order.');
          });
        }}
        onMarkMemorized={() => {
          if (!heldHifz) return;
          const section = heldHifz.section;
          setHeld(null);
          // As the juz screen does (Q-034): a commit, an inline result with Undo, and a failure said.
          markRanges([section], AyahState.Memorized, 'solid').then(
            (seq) => {
              feel.commit();
              say({ text: 'Marked memorized', tone: 'emerald', undo: seq || undefined });
            },
            () => {
              feel.error();
              say({ text: 'Not saved. Try again.', tone: 'coral' });
            },
          );
        }}
        onLogReview={() => {
          if (!heldHifz) return;
          const { start, end } = heldHifz.section;
          setHeld(null);
          // The one Log a session flow, on this section as review (without a kind it opened empty).
          router.push({ pathname: '/log-session', params: { kind: 'review', start: String(start), end: String(end) } });
        }}
        onTafsir={() => {
          if (held === null) return;
          const at = held;
          setHeld(null);
          router.push({ pathname: '/tafsir', params: { ayah: String(at) } });
        }}
        onReadToHere={
          held !== null && khatm.current && held >= khatm.current.position
            ? () => {
                const to = held;
                setHeld(null);
                // Logging's one result (lib/log-session), shown and spoken by the Notice; a failure felt and said (Q-035).
                logReading(to).then(
                  (read) => {
                    if (!read) throw new Error('not read');
                    feel.commit();
                    say({ text: loggedLine(titleOfRanges([read.range]), read.earned), tone: 'emerald' });
                  },
                ).catch(() => {
                  feel.error();
                  say({ text: LOG_FAILED, tone: 'coral' });
                });
              }
            : undefined
        }
      />
    </View>
  );
}

/** Sizes to a unit while a pinch moves over the tajweed (colour) fonts: twentieths, against the fiftieths kept. */
const COARSE_STEPS = 20;

/** The view the reader's view button goes to from each, with the button's symbol and what it says. */
const NEXT_VIEW: Record<ReaderPrefs['mode'], { mode: ReaderPrefs['mode']; symbol: SFSymbol; label: string }> = {
  page: { mode: 'arabic', symbol: 'text.alignright', label: 'Show ayah by ayah' },
  arabic: { mode: 'translation', symbol: 'text.alignleft', label: 'Show the translation' },
  translation: { mode: 'page', symbol: 'book', label: 'Show the mushaf' },
};

/**
 * Two fingers on the reading view: `move` is told the size the fingers are at as they move (a step of the sizes
 * the text can take: the same step is told again and React drops it), `end` the size they left it at, also when
 * the system takes the pinch away.
 */
function sizePinch(enabled: boolean, coarse: boolean, move: (size: number) => void, end: (size: number) => void) {
  let from = 1;
  let latest = 1;
  let frame: number | null = null;
  return Gesture.Pinch()
    .runOnJS(true)
    .enabled(enabled)
    .onStart(() => {
      from = readerPrefs().size;
    })
    .onUpdate((e) => {
      // At most one size a frame, the latest: the fingers report faster than the text can be set.
      const size = sizeAfter(from, e.scale);
      latest = coarse ? Math.round(size * COARSE_STEPS) / COARSE_STEPS : size;
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        move(latest);
      });
    })
    .onEnd((e) => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      end(sizeAfter(from, e.scale));
    });
}

/**
 * A page in the strip (owner's design): three short lines, one lit for each surah beginning on it, and a small
 * pie where a hizb quarter begins (lib/page-glyph), at that line's beginning (its right) or end. Only the page in
 * view is outlined and carries its number.
 */
const PageTile = memo(function PageTile({ page, index, onPress, onPressIn }: { page: number; index: number; onPress: () => void; onPressIn?: () => void }) {
  const left = index % 2 === 0;
  const palette = usePalette();
  const { starts, quarter } = pageGlyph(page);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Page ${page}${starts ? `, ${starts === 1 ? 'a surah begins' : `${starts} surahs begin`}` : ''}${quarter ? `, ${quarter.fill === 4 ? 'a hizb' : 'a quarter'} begins` : ''}`}
      onPress={onPress}
      onPressIn={onPressIn}
      style={[styles.tile, { marginRight: gapAfter(index) }, left ? [styles.tileLeft, { borderRightColor: palette.color.hairline }] : styles.tileRight]}>
      <View style={styles.tileLines}>
        {[0, 1, 2].map((i) => {
          const pie = quarter?.line === i ? quarter : null;
          return (
            // A pie at the line's end (its left) or beginning (its right), a hair of space before it, the line shorter
            // by that: the row keeps the others' width, so every row lines up.
            <View key={i} style={[styles.tileRow, pie && !pie.end ? styles.tileRowReverse : null]}>
              {pie ? <Pie fill={pie.fill} color={palette.color.text} /> : null}
              <View style={[styles.tileLine, { backgroundColor: i < starts ? palette.color.text : palette.color.faint }]} />
            </View>
          );
        })}
      </View>
    </Pressable>
  );
});

/**
 * The frame over the strip's middle tile (owner's design): a white outline with the page's number at its foot,
 * fixed while the tiles scroll under it. It keeps its own count, set from the scroll (`countRef`), so nothing else
 * redraws while the strip moves.
 */
function StripFrame({ first, countRef, left }: { first: number; countRef: React.RefObject<((page: number) => void) | null>; left: number }) {
  const [n, setN] = useState(first);
  const edge = usePalette().color.text;
  useEffect(() => {
    countRef.current = (page: number) => setN((was) => (was === page ? was : page));
    return () => {
      countRef.current = null;
    };
  }, [countRef]);
  return (
    <View pointerEvents="none" style={[styles.frame, { left, borderColor: edge }]} accessibilityElementsHidden>
      <View style={styles.frameBadge}>
        <Txt variant="micro" style={[styles.tileNumber, styles.frameNumber]}>
          {n}
        </Txt>
      </View>
    </View>
  );
}

/** A hizb quarter's pie: ¼, ½ or ¾ of a circle from the top, clockwise, or the whole circle where a hizb begins. */
function Pie({ fill, color: ink }: { fill: 1 | 2 | 3 | 4; color: string }) {
  const r = PIE / 2;
  const angle = (fill / 4) * 2 * Math.PI;
  const x = r + r * Math.sin(angle);
  const y = r - r * Math.cos(angle);
  return (
    <Svg width={PIE} height={PIE} accessible={false}>
      <Circle cx={r} cy={r} r={r - 0.5} stroke={ink} strokeWidth={1} fill="none" />
      {fill === 4 ? <Circle cx={r} cy={r} r={r} fill={ink} /> : <Path d={`M${r},${r} L${r},0 A${r},${r} 0 ${fill > 2 ? 1 : 0} 1 ${x},${y} Z`} fill={ink} />}
    </Svg>
  );
}
const PIE = 6;

/**
 * A page's header (owner, 2026-12-01): one line just under the island, its surah at one side and its juz at the
 * other, level with each other; nothing up in the corners beside the island. Shown while the controls (and the status bar with them) are hidden: the reverse of their fade.
 */
/** The header's words grow this far with larger text and no further: beyond it they would print over the page's first line. */
const HEADER_SCALE = 1.2;

const PageHeader = memo(function PageHeader({ page, top, hidden }: { page: number; top: number; hidden: Animated.Value }) {
  const first = qcfPageRange(page).start;
  const opacity = hidden.interpolate({ inputRange: [0, 1], outputRange: [1, 0], extrapolate: 'clamp' });
  const ink = { color: usePalette().color.text };
  return (
    // Its room above the page is fixed, so the words stop growing early (as the page marker's do).
    <Animated.View style={[styles.header, { top, opacity }]} pointerEvents="none" accessible accessibilityLabel={`${ayahRef(first).surah.en}, juz ${juzOfAyah(first)}`}>
      <Txt variant="caption" numberOfLines={1} maxFontSizeMultiplier={HEADER_SCALE} style={[styles.headerText, styles.headerSide, ink]}>
        {ayahRef(first).surah.en}
      </Txt>
      <Txt variant="caption" numberOfLines={1} maxFontSizeMultiplier={HEADER_SCALE} style={[styles.headerText, ink]}>
        Juz {juzOfAyah(first)}
      </Txt>
    </Animated.View>
  );
});

/** The owner's page markers (images/mushaf-page-markers-compact, 2026-12-01: white and black in light, charcoal in dark): one frame per width, never stretched. */
const MARKERS = {
  light: { small: require('../../assets/mushaf/page-marker-light-small.png'), medium: require('../../assets/mushaf/page-marker-light-medium.png'), large: require('../../assets/mushaf/page-marker-light-large.png') },
  dark: { small: require('../../assets/mushaf/page-marker-dark-small.png'), medium: require('../../assets/mushaf/page-marker-dark-medium.png'), large: require('../../assets/mushaf/page-marker-dark-large.png') },
} as const;
/** The frames' drawn height, and each one's width at it (they are 42 points tall as supplied: 112, 176 and 204 wide). */
const MARKER_HEIGHT = 24;
const MARKER_WIDTH = { small: (112 * MARKER_HEIGHT) / 42, medium: (176 * MARKER_HEIGHT) / 42, large: (204 * MARKER_HEIGHT) / 42 } as const;

/**
 * A page's foot: its number in the owner's marker, with the hizb mark beside it only on a page where a quarter
 * begins (the wider frames), on the page's outer side (odd pages are the book's right). Fixed: always in view.
 */
const PageFooter = memo(function PageFooter({ page, bottom, backed }: { page: number; bottom: number; /** Over text that scrolls beneath it (the translation view): the page's own colour behind the frame, so the two never print over each other. */ backed?: boolean }) {
  const scheme = useScheme();
  const ink = palettes[scheme].color;
  const mark = hizbMarkIn(qcfPageRange(page));
  // "Hizb 47" fits the medium frame; a quarter's fraction before it needs the large one.
  const size = !mark ? 'small' : mark.startsWith('Hizb') ? 'medium' : 'large';
  const right = page % 2 === 1;
  return (
    <View
      pointerEvents="none"
      style={[styles.footer, right ? styles.footerRight : styles.footerLeft, { bottom, width: MARKER_WIDTH[size], height: MARKER_HEIGHT }, backed && [styles.footerBacked, { backgroundColor: ink.canvas }]]}
      accessible
      accessibilityLabel={[`Page ${page}`, mark].filter(Boolean).join(', ')}>
      <Picture accessible={false} source={MARKERS[scheme][size]} style={StyleSheet.absoluteFill} />
      {/* The number at the frame's outer end, the hizb at its inner end (owner, 2026-12-01): mirrored with the page's side. */}
      <View style={[styles.footerWords, !mark && styles.footerAlone, mark && right ? styles.footerMirrored : null]}>
        <Txt variant="small" allowFontScaling={false} numberOfLines={1} style={[styles.footerNumber, { color: ink.text }]}>
          {page}
        </Txt>
        {mark ? (
          <Txt variant="small" allowFontScaling={false} numberOfLines={1} style={{ color: ink.text }}>
            {mark}
          </Txt>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { position: 'absolute', left: margin.screen + space.xs, right: margin.screen + space.xs, flexDirection: 'row', alignItems: 'center', gap: space.m },
  headerText: { fontFamily: face.semibold },
  headerSide: { flex: 1 },
  // The translation view: the text scrolls between the header's line and the page number's.
  reading: { flex: 1 },
  footer: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  footerBacked: { borderRadius: radius.full },
  // Clear of the ornament at each end (24 points of the 42-point frame, at the drawn height).
  footerWords: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.m + space.xxs },
  footerAlone: { justifyContent: 'center' },
  footerMirrored: { flexDirection: 'row-reverse' },
  footerLeft: { left: margin.screen + space.xs },
  footerRight: { right: margin.screen + space.xs },
  // The page's foot is `small`, a little smaller than a caption (owner's request): not a line to read.
  footerNumber: { fontVariant: ['tabular-nums'], fontFamily: face.semibold },
  todayFace: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.xs, minHeight: control.minTouch },
  todayStart: { paddingHorizontal: space.m, minHeight: control.minTouch, justifyContent: 'center' },
  slot: { alignItems: 'center', justifyContent: 'center' },
  top: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: margin.screen - 6,
  },
  pill: {
    alignItems: 'center',
    paddingVertical: space.xs,
    paddingHorizontal: space.m,
  },
  buttons: { flexDirection: 'row' },
  pressed: { opacity: opacity.pressedFace },
  bold: { fontFamily: face.bold },
  flex: { flex: 1 },
  // The pinch scales from the top of the view: the lines being read stay under the fingers' upper edge and grow downward.
  playerSlot: { paddingHorizontal: space.s },
  result: { alignSelf: 'stretch', marginHorizontal: margin.screen, marginBottom: space.s },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.s,
    paddingHorizontal: margin.screen - 6,
  },
  playerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingLeft: space.l,
    paddingRight: space.xs,
    paddingVertical: space.xs,
  },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  strip: { paddingVertical: space.xs, borderRadius: radius.full },
  tileLines: { gap: 0, alignItems: 'center' },
  tileRow: { width: 16, height: PIE, flexDirection: 'row', alignItems: 'center', gap: 2 },
  tileRowReverse: { flexDirection: 'row-reverse' },
  tileLine: { flex: 1, height: 2.5, borderRadius: radius.full },
  tile: {
    width: TILE,
    height: control.minTouch,
    borderRadius: TILE_RADIUS,
    alignItems: 'center',
    // The lines sit toward the tile's top, as a page's do (owner, 2026-12-01), clear of the number at the frame's foot.
    justifyContent: 'flex-start',
    paddingTop: space.s,
    gap: 2,
    backgroundColor: color.surface,
  },
  // A spread's two pages touch, a hairline between: rounded only at the spread's outer corners.
  tileLeft: { borderTopRightRadius: 0, borderBottomRightRadius: 0, borderRightWidth: StyleSheet.hairlineWidth },
  tileRight: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  frame: { position: 'absolute', top: 2, width: TILE + 2, height: 48, borderRadius: TILE_RADIUS + 1, borderWidth: stroke.strong, alignItems: 'center', justifyContent: 'flex-end' },
  frameNumber: { color: color.canvas, fontFamily: face.bold },
  frameBadge: { marginBottom: -1, paddingHorizontal: 5, borderRadius: 6, backgroundColor: color.text },
  tileNumber: { fontSize: 9, lineHeight: 11, letterSpacing: 0, fontVariant: ['tabular-nums'] },
});
