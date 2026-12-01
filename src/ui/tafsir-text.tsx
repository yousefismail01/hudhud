/**
 * A tafsir passage's text (lib/tafsir `TafsirPassage`): headings, the ayah's translation line, Arabic quotations
 * and paragraphs with their bold and aside runs, then the source. The tafsir screen (app/tafsir.tsx) and the ayah
 * sheet's Tafsir tab (ui/ayah-sheet.tsx) both draw it.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { TAFSIRS, tafsirFor, type TafsirPassage } from '@/lib/tafsir';
import { color, space } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

const STYLE = [undefined, { fontFamily: 'HankenGrotesk_700Bold' }, { color: color.muted }];

/** An ayah's passage, loaded from the bundled tafsir: null while loading, `value: null` when it has none. */
export function useTafsir(ayah: number | null): { ayah: number; value: TafsirPassage | null } | null {
  const [passage, setPassage] = useState<{ ayah: number; value: TafsirPassage | null } | null>(null);
  useEffect(() => {
    if (ayah === null) return;
    let live = true;
    tafsirFor(TAFSIRS[0].id, ayah).then(
      (value) => live && setPassage({ ayah, value }),
      () => live && setPassage({ ayah, value: null }),
    );
    return () => {
      live = false;
    };
  }, [ayah]);
  return passage && passage.ayah === ayah ? passage : null;
}

export function TafsirText({ passage }: { passage: { value: TafsirPassage | null } | null }) {
  if (!passage) return <ActivityIndicator color={color.muted} />;
  const shown = passage.value;
  if (!shown)
    return (
      <Txt variant="body" tone="muted" center>
        No tafsir for this ayah.
      </Txt>
    );
  return (
    <View style={styles.body}>
      {shown.blocks.map((b, i) =>
        b[0] === 'h' ? (
          <Txt key={i} variant="label" accessibilityRole="header" style={styles.heading}>
            {b[1]}
          </Txt>
        ) : b[0] === 't' ? (
          <Txt key={i} variant="body" style={styles.translation}>
            {b[1]}
          </Txt>
        ) : b[0] === 'ar' ? (
          <Text key={i} style={styles.arabic} accessibilityLanguage="ar">
            {b[1]}
          </Text>
        ) : (
          <Txt key={i} variant="body">
            {b[1].map(([text, style], j) => (
              <Text key={j} style={STYLE[style]}>
                {text}
              </Text>
            ))}
          </Txt>
        ),
      )}
      <Txt variant="caption" center style={styles.source}>
        Tafsir Ibn Kathir (abridged), via QUL.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.m },
  heading: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18, marginTop: space.s },
  translation: { fontStyle: 'italic' },
  arabic: { color: color.text, fontFamily: ARABIC, fontSize: 22, lineHeight: 42, textAlign: 'right', writingDirection: 'rtl' },
  source: { marginTop: space.xl },
});
