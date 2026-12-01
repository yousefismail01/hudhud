/**
 * An ayah's tafsir (lib/tafsir), from the ayah sheet's Tafsir: the passage of Ibn Kathir covering the ayah, as a
 * sheet with its own Close. Bundled with the app: it reads offline from the first launch.
 * `ayah`: a global ayah id.
 */
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ayahRef, TOTAL_AYAHS } from '@/data/quran';
import { router } from '@/lib/router';
import { color, margin, space, useScheme } from '@/ui/tokens';
import { TafsirText, useTafsir } from '@/ui/tafsir-text';
import { Txt } from '@/ui/type';

export default function TafsirScreen() {
  const params = useLocalSearchParams<{ ayah?: string }>();
  const asked = Number(params.ayah);
  const scheme = useScheme();
  const ayah = Number.isInteger(asked) && asked >= 1 && asked <= TOTAL_AYAHS ? asked : 1;
  const passage = useTafsir(ayah);
  const ref = ayahRef(ayah);
  const shown = passage?.value ?? null;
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
          <TafsirText passage={passage} />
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
});
