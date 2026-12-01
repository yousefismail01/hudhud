import { router } from '@/lib/router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openPage } from '@/components/open-link';
import { APP } from '@/constants/app';
import { CREDITS_URL, PRIVACY_URL, TERMS_URL } from '@/constants/links';
import { readLastError } from '@/lib/error-log';
import { describeSession } from '@/lib/flight';
import { readLastFlight } from '@/lib/flight-recorder';
import { describeRecord } from '@/lib/last-error';
import { versionText } from '@/lib/support';
import { Wordmark } from '@/ui/art';
import { NavBar } from '@/ui/core';
import { Footnote, Row, RowList, Rule } from '@/ui/rows';
import { color, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** About (Settings → About): the name, the version, the site's pages, and whose data this is built on. */
export default function AboutScreen() {
  // The last error the app caught on this phone, if any: small, for a report.
  const [lastError] = useState(readLastError);
  // What the app was doing before this launch (lib/flight): if iOS closed it, what grew.
  const [lastFlight] = useState(readLastFlight);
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
        <Footnote>Quran text and data (surahs, juz, hizb, ruku&apos;) from Tanzil (tanzil.net), CC BY 3.0.</Footnote>
        <Footnote>Page tables from DigitalKhatt, MIT.</Footnote>
        <Footnote>Mushaf fonts and layout by KFGQPC, via Quran.com and QUL.</Footnote>
        <Footnote>Saheeh International, surah introductions (Tafhim al-Qur&apos;an), Tafsir Ibn Kathir and the recitations&apos; timings via QUL; recitation audio from Tarteel and QuranicAudio.</Footnote>
        <Footnote>Ayah themes from QUL (qul.tarteel.ai).</Footnote>
        <Footnote>Emblem symbols adapted from Lucide, ISC.</Footnote>
        {lastError ? (
          <>
            <Rule />
            <Footnote selectable>{`Last error: ${describeRecord(lastError)}`}</Footnote>
          </>
        ) : null}
        {lastFlight ? (
          <>
            <Rule />
            <Footnote selectable>{describeSession(lastFlight)}</Footnote>
          </>
        ) : null}
      </RowList>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { alignItems: 'center', gap: space.m, paddingTop: space.xxl, paddingBottom: space.l },
});
