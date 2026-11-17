import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openPage } from '@/components/open-link';
import { APP } from '@/constants/app';
import { CREDITS_URL, PRIVACY_URL, TERMS_URL } from '@/constants/links';
import { versionText } from '@/lib/support';
import { Wordmark } from '@/ui/art';
import { NavBar } from '@/ui/core';
import { Footnote, Row, RowList, Rule } from '@/ui/rows';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** About (Settings → About): the name, the version, the site's pages, and whose data this is built on. */
export default function AboutScreen() {
  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="About" onBack={() => router.back()} />
      <RowList>
        <View style={styles.head}>
          <Wordmark width={168} />
          <Txt variant="caption" selectable>
            {versionText(APP)}
          </Txt>
        </View>
        <Rule />
        <Row label="Credits" external onPress={() => void openPage(CREDITS_URL)} />
        <Row label="Privacy" external onPress={() => void openPage(PRIVACY_URL)} />
        <Row label="Terms" external onPress={() => void openPage(TERMS_URL)} />
        <Rule />
        <Footnote>Quran data from Tanzil, CC BY 3.0.</Footnote>
        <Footnote>Page tables from DigitalKhatt, MIT.</Footnote>
        <Footnote>Emblem symbols adapted from Lucide, ISC.</Footnote>
      </RowList>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { alignItems: 'center', gap: space.m, paddingTop: space.xxl, paddingBottom: space.l },
});
