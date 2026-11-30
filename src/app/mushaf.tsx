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
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ayahRef, surahRange, surahs, TOTAL_AYAHS } from '@/data/quran';
import { play, usePlayer } from '@/lib/ayah-player';
import { highlightMap, isBookmarked } from '@/lib/marks';
import { ayahHifz, tasksOnPage } from '@/lib/mushaf-hifz';
import { keepPage, keepPrefs, lastPage, type ReaderPrefs, readerPrefs, styleOf } from '@/lib/mushaf-place';
import { themeOf, themeShade } from '@/lib/mushaf-shade';
import { similarIn } from '@/lib/similar';
import { passageOutlook, type PassageOutlook } from '@/lib/plan';
import { QCF_PAGES, qcfPageOf, qcfPageRange, qcfPlaceOf, readPage } from '@/lib/qcf';
import { downloadMushaf, PREFETCH_PAGES, prefetchQcfFonts } from '@/lib/qcf-fonts';
import { router } from '@/lib/router';
import { AyahState } from '@/lib/strength';
import { useStore } from '@/state/store';
import { AyahSheet } from '@/ui/ayah-sheet';
import { PlayerBar, PlayerCard } from '@/ui/player-card';
import { Glass } from '@/ui/glass';
import { feel, IconButton } from '@/ui/core';
import { MushafPage, mushafHeight } from '@/ui/mushaf-page';
import { color, hue, margin, radius, space, useScheme } from '@/ui/tokens';
import { TranslationPage } from '@/ui/translation-page';
import { Txt } from '@/ui/type';

/** Last page first: page 1 sits at the right end, and each next page is swiped in from the left, as printed. */
const PAGES = Array.from({ length: QCF_PAGES }, (_, i) => QCF_PAGES - i);
const indexOf = (page: number) => QCF_PAGES - page;
/** Room under a page for its number. */
const NUMBER_ROOM = 28;
/** The page strip's tiles. */
const TILE = 34;
/** How many times Repeat recites an ayah. */
const REPEAT_TIMES = 5;

export default function MushafScreen() {
  // `ayah` opens on that ayah with its sheet up; `mode=translation` opens the translation view.
  const params = useLocalSearchParams<{
    page?: string;
    ayah?: string;
    mode?: string;
  }>();
  const asked = Number(params.ayah);
  const openAyah = Number.isInteger(asked) && asked >= 1 && asked <= 6236 ? asked : null;
  const { width, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { marks, toggleBookmark, setHighlight, snapshot, now, settings, agenda, plan, khatm, pinNext, markRanges, undoEdit, logReading } = useStore();
  const player = usePlayer();
  const [first] = useState(() => (openAyah ? qcfPageOf(openAyah) : null) ?? readPage(params.page) ?? lastPage() ?? 1);
  const [page, setPage] = useState(first);
  const [prefs, setPrefs] = useState<ReaderPrefs>(() => (params.mode === 'translation' ? { ...readerPrefs(), mode: 'translation' } : readerPrefs()));
  const [chrome, setChrome] = useState(true);
  const [held, setHeld] = useState<number | null>(openAyah);
  const list = useRef<FlatList<number>>(null);
  const strip = useRef<FlatList<number>>(null);
  const [shown] = useState(() => new Animated.Value(1));
  const scheme = useScheme();
  const style = styleOf(prefs, scheme);

  // Settings may change while the reader is under them.
  useFocusEffect(useCallback(() => setPrefs(readerPrefs()), []));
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
  const active = reciting ?? held;
  const place = qcfPlaceOf(page);

  /** Scrolls to a page; the page in view is settled from the scroll itself (`onScroll`). */
  const goTo = useCallback((target: number, animated = false) => {
    list.current?.scrollToIndex({
      index: indexOf(Math.max(1, Math.min(QCF_PAGES, target))),
      animated,
    });
  }, []);
  const settle = (offset: number) => {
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
  // The ayah being recited when the reader opened: opening at a page (a link, Continue) stays there until the
  // recitation moves on to its next ayah.
  const recitingAtOpen = useRef(reciting);
  useEffect(() => {
    if (reciting === null || reciting === recitingAtOpen.current) return;
    recitingAtOpen.current = null;
    const at = qcfPageOf(reciting);
    // Slides only to the page beside it: a long animated scroll outruns the list's rendering and can rest on a
    // page the header has already moved past (seen on a phone), so anything further is a jump.
    if (at !== pageNow.current) goTo(at, Math.abs(at - pageNow.current) === 1);
  }, [reciting, goTo]);
  // The strip keeps the page in view.
  useEffect(() => {
    if (chrome)
      strip.current?.scrollToIndex({
        index: indexOf(page),
        animated: true,
        viewPosition: 0.5,
      });
  }, [page, chrome]);

  const toggleChrome = useCallback(() => setChrome((c) => !c), []);
  const hold = useCallback((ayah: number) => {
    feel.press();
    setHeld(ayah);
  }, []);
  const setMode = (mode: ReaderPrefs['mode']) => {
    const next = { ...prefs, mode };
    setPrefs(next);
    keepPrefs(next);
  };

  return (
    <View style={styles.screen}>
      <FlatList
        ref={list}
        data={PAGES}
        extraData={`${prefs.mode}${prefs.translation}${prefs.shade}${style}${active}`}
        keyExtractor={(p) => String(p)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={indexOf(first)}
        getItemLayout={(_, i) => ({
          length: width,
          offset: width * i,
          index: i,
        })}
        initialNumToRender={1}
        windowSize={5}
        maxToRenderPerBatch={2}
        scrollEventThrottle={64}
        onScroll={(e) => settle(e.nativeEvent.contentOffset.x)}
        renderItem={({ item }) => {
          const near = Math.abs(item - page) <= PREFETCH_PAGES;
          return prefs.mode === 'translation' ? (
            <TranslationPage
              page={item}
              width={width}
              translation={prefs.translation}
              wanted={near}
              style={style}
              shade={shadeOf(item)}
              highlights={highlights}
              active={active}
              onTap={toggleChrome}
              onHold={hold}
            />
          ) : (
            <View style={[styles.slot, { width, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
              <MushafPage page={item} width={pageWidth} wanted={near} style={style} shade={shadeOf(item)} highlights={highlights} active={active} onTap={toggleChrome} onHold={hold} />
            </View>
          );
        }}
      />

      {/* The controls: fade with a tap, and never take touches while hidden. */}
      <Animated.View pointerEvents={chrome ? 'box-none' : 'none'} style={[styles.top, { paddingTop: insets.top + space.xs, opacity: shown }]}>
        <Glass round={radius.full}>
          <IconButton symbol="chevron.left" label="Back" onPress={() => router.back()} />
        </Glass>
        <Glass round={radius.full} style={styles.flex}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${surahs[place.surah - 1].en}, juz ${place.juz}, page ${page}. Opens the index`}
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
            <Txt variant="caption" numberOfLines={1}>
              Juz {place.juz} · {page}
            </Txt>
          </Pressable>
        </Glass>
        <Glass round={radius.full} style={styles.buttons}>
          <IconButton
            symbol={prefs.mode === 'translation' ? 'book' : 'text.alignleft'}
            label={prefs.mode === 'translation' ? 'Show the mushaf' : 'Show the translation'}
            onPress={() => setMode(prefs.mode === 'translation' ? 'page' : 'translation')}
          />
          <IconButton symbol="gearshape" label="Mushaf settings" onPress={() => router.push('/mushaf-settings')} />
        </Glass>
      </Animated.View>

      <Animated.View pointerEvents={chrome ? 'box-none' : 'none'} style={[styles.bottom, { paddingBottom: insets.bottom + space.xs, opacity: shown }]}>
        {today ? (
          <Glass round={radius.full} style={styles.todayFace}>
            <Txt variant="caption" tone="text" numberOfLines={1} style={styles.flex}>
              Today · {today.title}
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
        {player.queue ? (
          <PlayerCard player={player} />
        ) : (
          <PlayerBar reciter={prefs.reciter} surah={ayahRef(qcfPageRange(page).start).surah.n} onPlay={() => play(qcfPageRange(page).start, TOTAL_AYAHS, prefs.reciter)} />
        )}
        <View style={styles.stripRow}>
          <Glass round={radius.full}>
            <IconButton symbol="magnifyingglass" label="Search" onPress={() => router.push('/mushaf-search')} />
          </Glass>
          <Glass round={radius.full} style={styles.flex}>
            <FlatList
              ref={strip}
              data={PAGES}
              keyExtractor={(p) => `t${p}`}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.strip}
              initialScrollIndex={Math.max(0, indexOf(first) - 4)}
              getItemLayout={(_, i) => ({
                length: TILE + 4,
                offset: (TILE + 4) * i,
                index: i,
              })}
              initialNumToRender={20}
              renderItem={({ item }) => {
                const on = item === page;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Page ${item}`}
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      feel.select();
                      // At once: no slide, and the place and strip follow in the same moment.
                      goTo(item);
                      setPage(item);
                      keepPage(item);
                    }}
                    style={[styles.tile, on && styles.tileOn]}>
                    <SymbolView accessible={false} name="text.alignright" size={12} tintColor={on ? hue.emerald.text : color.faint} />
                    <Txt variant="micro" tone={on ? 'emerald' : 'muted'} style={styles.tileNumber}>
                      {item}
                    </Txt>
                  </Pressable>
                );
              }}
            />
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
          play(held, surahRange(ayahRef(held).surah.n).end, prefs.reciter);
          setHeld(null);
          setChrome(true);
        }}
        onRepeat={() => {
          if (held === null) return;
          play(held, held, prefs.reciter, REPEAT_TIMES);
          setHeld(null);
          setChrome(true);
        }}
        onLibrary={() => {
          setHeld(null);
          router.push('/mushaf-settings');
        }}
        hifz={heldHifz}
        theme={held !== null ? (themeOf(held)?.text ?? null) : null}
        similar={held !== null ? similarIn([{ start: held, end: held }]).flatMap((s) => s.like) : undefined}
        onOpenAyah={(ayah) => {
          goTo(qcfPageOf(ayah));
          setPage(qcfPageOf(ayah));
          setHeld(ayah);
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
          void pinNext(ayahRef(held).surah.n).then((pinned) => pinned && Alert.alert(`${name} is next`, 'It comes first in Up next.'));
        }}
        onMarkMemorized={() => {
          if (!heldHifz) return;
          const section = heldHifz.section;
          setHeld(null);
          void markRanges([section], AyahState.Memorized, 'solid').then((seq) => {
            feel.done();
            Alert.alert('Marked memorized', undefined, [{ text: 'Undo', style: 'cancel', onPress: () => void undoEdit(seq) }, { text: 'OK' }]);
          });
        }}
        onLogReview={() => {
          if (!heldHifz) return;
          const { start, end } = heldHifz.section;
          setHeld(null);
          router.push({ pathname: '/log-session', params: { start: String(start), end: String(end) } });
        }}
        onReadToHere={
          held !== null && khatm.current && held >= khatm.current.position
            ? () => {
                const to = held;
                setHeld(null);
                void logReading(to).then((read) => read && feel.done());
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  todayFace: { flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.xs, minHeight: 44 },
  todayStart: { paddingHorizontal: space.m, minHeight: 40, justifyContent: 'center' },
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
  pressed: { opacity: 0.6 },
  bold: { fontFamily: 'HankenGrotesk_700Bold' },
  flex: { flex: 1 },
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
  strip: { paddingVertical: 4, borderRadius: radius.full },
  tile: {
    width: TILE,
    height: 44,
    marginHorizontal: 2,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tileOn: {
    backgroundColor: hue.emerald.wash,
    borderWidth: 1.5,
    borderColor: hue.emerald.base,
  },
  tileNumber: { fontSize: 10, letterSpacing: 0, fontVariant: ['tabular-nums'] },
});
