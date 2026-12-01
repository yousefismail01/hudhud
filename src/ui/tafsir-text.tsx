/**
 * A tafsir passage's text (lib/tafsir `TafsirPassage`): headings, the ayah's translation line, Arabic quotations
 * and paragraphs with their bold and aside runs, then the source. The tafsir screen (app/tafsir.tsx) and the ayah
 * sheet's Tafsir tab (ui/ayah-sheet.tsx) both draw it; the sheet a preview (`preview`): its opening, about
 * PREVIEW_CHARS of it, without the ayah's translation (the sheet's own tab), the last paragraph cut at PREVIEW_LINES, and
 * its source.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Skeleton } from '@/ui/states';

import { TAFSIRS, tafsirFor, type TafsirPassage } from '@/lib/tafsir';
import { Button } from '@/ui/core';
import { color, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';

/** About how much of a tafsir the ayah sheet shows before Read more. */
const PREVIEW_CHARS = 420;
const PREVIEW_LINES = 5;
type Block = TafsirPassage['blocks'][number];
const lengthOf = (b: Block) => (b[0] === 'p' ? b[1].reduce((n, [t]) => n + t.length, 0) : b[1].length);

/** The opening blocks of a tafsir, up to about PREVIEW_CHARS, and whether anything is left out. */
function previewOf(passage: TafsirPassage): { blocks: Block[]; cut: boolean } {
  const all = passage.blocks.filter((b) => b[0] !== 't');
  const blocks: Block[] = [];
  let chars = 0;
  for (const b of all) {
    blocks.push(b);
    chars += lengthOf(b);
    if (chars >= PREVIEW_CHARS && b[0] !== 'h') break;
  }
  return { blocks, cut: blocks.length < all.length || chars > PREVIEW_CHARS };
}

/** Whether a tafsir is longer than its preview. */
export const tafsirIsLong = (passage: TafsirPassage) => previewOf(passage).cut;

const STYLE = [undefined, { fontFamily: face.bold }, { color: color.muted }];

/**
 * The source joins an ayah's number to what is around it ("(23)And they said", "(24)\"Is it", "(her)(29)"). For the eye
 * only, a space goes between a parenthesised number and a letter, quote or bracket right after it, and between a
 * number and a letter, bracket, quote or stop right before it, within a run or across two; no word is changed.
 */
const AFTER = /(\(\d+\))(?=[A-Za-z"“‘'(\[])/g;
const BEFORE = /([A-Za-z0-9)\]"”’.,;:!?])(?=\(\d+\))/g;
const spaced = (text: string) => text.replace(AFTER, '$1 ').replace(BEFORE, '$1 ');
const endsInNumber = /\(\d+\)$/;
const startsAfterNumber = /^[A-Za-z"“‘'(\[]/;
const endsBeforeNumber = /[A-Za-z0-9)\]"”’.,;:!?]$/;
const startsWithNumber = /^\(\d+\)/;
function runsOf(runs: [string, 0 | 1 | 2][]): [string, 0 | 1 | 2][] {
  return runs.map(([text, style], i) => {
    const next = runs[i + 1]?.[0];
    const shown = spaced(text);
    const gap = next !== undefined && ((endsInNumber.test(shown) && startsAfterNumber.test(next)) || (endsBeforeNumber.test(shown) && startsWithNumber.test(next)));
    return [gap ? `${shown} ` : shown, style];
  });
}

type Loaded = { ayah: number; value: TafsirPassage | null; failed?: boolean; retry?: () => void };

/**
 * An ayah's passage, loaded from the bundled tafsir: null while loading, `value: null` when it has none, and
 * `failed` (with `retry`) when the tafsir could not be read.
 */
export function useTafsir(ayah: number | null): Loaded | null {
  const [passage, setPassage] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (ayah === null) return;
    let live = true;
    tafsirFor(TAFSIRS[0].id, ayah).then(
      (value) => live && setPassage({ ayah, value }),
      () => live && setPassage({ ayah, value: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [ayah, attempt]);
  if (!passage || passage.ayah !== ayah) return null;
  return passage.failed
    ? {
        ...passage,
        retry: () => {
          setPassage(null);
          setAttempt((n) => n + 1);
        },
      }
    : passage;
}

export function TafsirText({ passage, preview = false }: { passage: Loaded | { value: TafsirPassage | null } | null; preview?: boolean }) {
  if (!passage) return <Skeleton heading={false} lines={5} />;
  const shown = passage.value;
  if (!shown && 'failed' in passage && passage.failed)
    return (
      <View style={styles.failed}>
        <Txt variant="body" tone="muted" center>
          Couldn&apos;t load the tafsir.
        </Txt>
        {passage.retry ? <Button kind="text" label="Try again" onPress={passage.retry} /> : null}
      </View>
    );
  if (!shown)
    return (
      <Txt variant="body" tone="muted" center>
        No tafsir for this ayah.
      </Txt>
    );
  const blocks = preview ? previewOf(shown).blocks : shown.blocks;
  const last = blocks.length - 1;
  return (
    <View style={styles.body}>
      {blocks.map((b, i) =>
        b[0] === 'h' ? (
          <Txt key={i} variant="voice" accessibilityRole="header" style={styles.heading}>
            {b[1]}
          </Txt>
        ) : b[0] === 't' ? (
          <Txt key={i} variant="body" style={styles.translation}>
            {spaced(b[1])}
          </Txt>
        ) : b[0] === 'ar' ? (
          <Txt key={i} variant="arabic" style={styles.arabic} accessibilityLanguage="ar">
            {b[1]}
          </Txt>
        ) : (
          <Txt key={i} variant="body" numberOfLines={preview && i === last ? PREVIEW_LINES : undefined}>
            {runsOf(b[1]).map(([text, style], j) => (
              <Text key={j} style={STYLE[style]}>
                {text}
              </Text>
            ))}
          </Txt>
        ),
      )}
      <Txt variant="caption" center={!preview} style={preview ? undefined : styles.source}>
        Tafsir Ibn Kathir (abridged)
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.m },
  heading: { fontFamily: face.bold, marginTop: space.s },
  translation: { fontStyle: 'italic' },
  arabic: { lineHeight: 42, textAlign: 'right' },
  source: { marginTop: space.xl },
  failed: { alignItems: 'center', gap: space.s },
});
