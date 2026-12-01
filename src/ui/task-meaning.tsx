/**
 * What a task's ayahs mean, beside its mushaf pages on the recite screen (Mushaf | Meaning): each of the task's own
 * ayahs, never the rest of its pages, laid out as the reader's translation view lays them (owner, 2026-12-01: the
 * same pieces, ui/translation-page.tsx): a surah's frame and basmala where it begins, a theme's words where one
 * begins, then each ayah in its page's glyphs with the translation under it (Saheeh International with its
 * footnotes) and Tafsir, which opens Ibn Kathir's passage for it (app/tafsir.tsx). All bundled: it reads offline
 * (the bundled text stands in until a page's font is on the phone). Reading here records nothing.
 */
import { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { type AyahRange, ayahRef } from '@/data/quran';
import { themeOf } from '@/lib/mushaf-shade';
import { BISMILLAH_PAGE, qcfFamily, qcfPageOf } from '@/lib/qcf';
import { useQcfFont } from '@/lib/qcf-fonts';
import { router } from '@/lib/router';
import { type TranslationState, useTranslation } from '@/lib/translation-files';
import { translationOf } from '@/lib/translations';
import { feel } from '@/ui/core';
import { space, usePalette } from '@/ui/tokens';
import { glyphsByAyah, SurahOpening, ThemeBreak, TranslatedAyah } from '@/ui/translation-page';
import { Txt } from '@/ui/type';

type Props = {
  ranges: readonly AyahRange[];
  translation: number;
  active?: number | null;
  onTafsir: (ayah: number) => void;
  onHold?: (ayah: number) => void;
};

const rangesKey = (ranges: readonly AyahRange[]) => ranges.map((r) => `${r.start}-${r.end}`).join(',');

/** The recite screen's mushaf pages are drawn plain (ui/mushaf-page `MushafPages`): so is their meaning. */
const STYLE = 'plain' as const;

/**
 * Recite redraws every second while its timer runs, with fresh ranges and handlers: redrawn only when the ayahs,
 * the translation or the lit ayah change (the handlers do the same thing each render).
 */
export const TaskMeaning = memo(
  function TaskMeaning({ ranges, translation, active, onTafsir, onHold }: Props) {
    const text = useTranslation(translation, true);
    const [width, setWidth] = useState(0);
    const ids: number[] = [];
    for (const r of ranges) for (let id = r.start; id <= r.end; id++) ids.push(id);
    // Grouped by mushaf page: each group draws in its page's font.
    const pages: { page: number; ids: number[] }[] = [];
    for (const id of ids) {
      const page = qcfPageOf(id);
      const last = pages[pages.length - 1];
      if (last && last.page === page) last.ids.push(id);
      else pages.push({ page, ids: [id] });
    }
    return (
      <View style={styles.list} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {pages.map((p) => (
          <PageAyahs key={p.page} page={p.page} ids={p.ids} first={ids[0]} width={width} text={text} translation={translation} active={active} onTafsir={onTafsir} onHold={onHold} />
        ))}
        <Txt variant="caption" tone="muted" center style={styles.credit}>
          {translationOf(translation).name}
        </Txt>
      </View>
    );
  },
  (a, b) => a.translation === b.translation && a.active === b.active && !!a.onHold === !!b.onHold && rangesKey(a.ranges) === rangesKey(b.ranges),
);

/** A surah's header held: its introduction (app/surah-info.tsx), as in the reader. */
const introduce = (surah: number) => {
  feel.press();
  router.push({ pathname: '/surah-info', params: { surah: String(surah) } });
};

/** A page's share of the task's ayahs, in that page's font. */
function PageAyahs({ page, ids, first, width, text, translation, active, onTafsir, onHold }: { page: number; ids: number[]; first: number; width: number; text: TranslationState; translation: number; active?: number | null; onTafsir: (ayah: number) => void; onHold?: (ayah: number) => void }) {
  const font = useQcfFont(page, true, false, STYLE);
  const opens = ids.some((id) => ayahRef(id).ayah === 1);
  const opening = useQcfFont(BISMILLAH_PAGE, opens, false, STYLE);
  const glyphs = font.state === 'ready' ? glyphsByAyah(page) : null;
  const c = usePalette().color;
  return (
    <>
      {ids.map((id) => {
        const ref = ayahRef(id);
        const theme = themeOf(id);
        return (
          <View key={id}>
            {ref.ayah === 1 && width > 0 ? <SurahOpening surah={ref.surah.n} width={width} style={STYLE} ready={opening.state === 'ready'} onHold={introduce} /> : null}
            {theme && (theme.range.start === id || id === first) ? <ThemeBreak text={theme.text} /> : null}
            <TranslatedAyah
              id={id}
              glyphs={glyphs?.get(id)}
              family={qcfFamily(page, STYLE)}
              text={text}
              translation={translation}
              tint={id === active ? (c.ayahGlass as string) : undefined}
              onHold={onHold}
              onTafsir={onTafsir}
            />
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.xs },
  credit: { marginTop: space.s },
});
