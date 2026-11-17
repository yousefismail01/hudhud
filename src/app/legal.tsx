import { router } from '@/lib/router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { openPage } from '@/components/open-link';
import { PRIVACY_URL, TERMS_URL } from '@/constants/links';
import { NavBar } from '@/ui/core';
import { Row, RowList } from '@/ui/rows';
import { color } from '@/ui/tokens';

/** Legal (Settings → Legal): the two pages the sign-up line names. */
export default function LegalScreen() {
  return (
    <SafeAreaView style={styles.screen}>
      <NavBar title="Legal" onBack={() => router.back()} />
      <RowList>
        <Row label="Privacy" external onPress={() => void openPage(PRIVACY_URL)} />
        <Row label="Terms" external onPress={() => void openPage(TERMS_URL)} />
      </RowList>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
});
