/**
 * An ayah's tafsir (lib/tafsir), from the ayah sheet's Tafsir: the passage of Ibn Kathir covering the ayah, as a
 * sheet with its own Close. Bundled with the app: it reads offline from the first launch.
 * `ayah`: a global ayah id.
 */
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ayahRef, TOTAL_AYAHS } from '@/data/quran';
import { router } from '@/lib/router';
import { ModalHeader } from '@/ui/header';
import { color, margin, space, useScheme } from '@/ui/tokens';
import { TafsirText, useTafsir } from '@/ui/tafsir-text';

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
      <ModalHeader title={`Tafsir · ${ref.surah.en} ${span}`} onClose={() => router.back()} slot={56} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator indicatorStyle={scheme === 'dark' ? 'white' : 'black'}>
        <TafsirText passage={passage} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, paddingBottom: space.xxxl, gap: space.m },
});
