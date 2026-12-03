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
import { GroupedList, ListNote, ListRow, ListScroll } from '@/ui/list';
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
      <ListScroll>
        <View style={styles.head}>
          <Wordmark width={168} />
          <Txt variant="caption" selectable>
            {versionText(APP)}
          </Txt>
        </View>
        <GroupedList>
          <ListRow title="Credits" external onPress={() => void openPage(CREDITS_URL)} />
          <ListRow title="Privacy" external onPress={() => void openPage(PRIVACY_URL)} />
          <ListRow title="Terms" external onPress={() => void openPage(TERMS_URL)} />
        </GroupedList>
        <View style={styles.notes}>
          <ListNote>Quran text and data (surahs, juz, hizb, ruku&apos;) from Tanzil (tanzil.net), CC BY 3.0.</ListNote>
          <ListNote>Page tables from DigitalKhatt, MIT.</ListNote>
          <ListNote>Mushaf fonts and layout by KFGQPC, via Quran.com and QUL.</ListNote>
          <ListNote>Saheeh International, surah introductions (Tafhim al-Qur&apos;an), Tafsir Ibn Kathir and the recitations&apos; timings via QUL; recitation audio from Tarteel and QuranicAudio.</ListNote>
          <ListNote>Ayah themes from QUL (qul.tarteel.ai).</ListNote>
          <ListNote>Emblem symbols adapted from Lucide, ISC.</ListNote>
        </View>
        {lastError ? <ListNote selectable>{`Last error: ${describeRecord(lastError)}`}</ListNote> : null}
        {lastFlight ? <ListNote selectable>{describeSession(lastFlight)}</ListNote> : null}
      </ListScroll>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  head: { alignItems: 'center', gap: space.m, paddingTop: space.xl },
  notes: { gap: space.m },
});
