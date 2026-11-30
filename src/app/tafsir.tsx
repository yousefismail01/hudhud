/**
 * An ayah's tafsir (lib/tafsir), from the ayah sheet's Tafsir: the passage of Ibn Kathir covering the ayah, as a
 * sheet with its own Close. Bundled with the app: it reads offline from the first launch.
 * `ayah`: a global ayah id.
 */
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ayahRef, TOTAL_AYAHS } from '@/data/quran';
import { router } from '@/lib/router';
import { TAFSIRS, tafsirFor, type TafsirPassage } from '@/lib/tafsir';
import { color, margin, space, useScheme } from '@/ui/tokens';
import { ARABIC, Txt } from '@/ui/type';

const TAFSIR = TAFSIRS[0];

const STYLE = [undefined, { fontFamily: 'HankenGrotesk_700Bold' }, { color: color.muted }];

export default function TafsirScreen() {
  const params = useLocalSearchParams<{ ayah?: string }>();
  const asked = Number(params.ayah);
  const scheme = useScheme();
  const ayah = Number.isInteger(asked) && asked >= 1 && asked <= TOTAL_AYAHS ? asked : 1;
  const [passage, setPassage] = useState<{ ayah: number; value: TafsirPassage | null } | null>(null);
  useEffect(() => {
    let live = true;
    tafsirFor(TAFSIR.id, ayah).then(
      (value) => live && setPassage({ ayah, value }),
      () => live && setPassage({ ayah, value: null }),
    );
    return () => {
      live = false;
    };
  }, [ayah]);
  const ref = ayahRef(ayah);
  const shown = passage && passage.ayah === ayah ? passage.value : null;
  const span = shown && shown.end > shown.start ? `${ayahRef(shown.start).ayah}–${ayahRef(shown.end).ayah}` : String(ref.ayah);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <View style={styles.head}>
        <View style={styles.slot} />
        <Txt variant="label" center accessibilityRole="header" style={styles.title}>
          {`Tafsir · ${ref.surah.en} ${span}`}
        </Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} style={({ pressed }) => [styles.slot, styles.slotEnd, pressed && styles.pressed]}>
          <View style={styles.close}>
            <SymbolView accessible={false} name="xmark" size={16} weight="semibold" tintColor={color.text} />
          </View>
        </Pressable>
      </View>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator indicatorStyle={scheme === 'dark' ? 'white' : 'black'}>
          {!passage ? <ActivityIndicator color={color.muted} /> : null}
          {passage && !shown ? (
            <Txt variant="body" tone="muted" center>
              No tafsir for this ayah.
            </Txt>
          ) : null}
          {shown?.blocks.map((b, i) =>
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
          {shown ? (
            <Txt variant="caption" center style={styles.source}>
              Tafsir Ibn Kathir (abridged), via QUL.
            </Txt>
          ) : null}
        </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: margin.screen, paddingTop: space.l, paddingBottom: space.s, gap: space.s },
  title: { flex: 1, fontFamily: 'HankenGrotesk_600SemiBold' },
  slot: { width: 56, alignItems: 'flex-start' },
  slotEnd: { alignItems: 'flex-end' },
  close: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.m },
  heading: { fontFamily: 'HankenGrotesk_700Bold', fontSize: 18, marginTop: space.s },
  translation: { fontStyle: 'italic' },
  arabic: { color: color.text, fontFamily: ARABIC, fontSize: 22, lineHeight: 42, textAlign: 'right', writingDirection: 'rtl' },
  source: { marginTop: space.xl },
});
