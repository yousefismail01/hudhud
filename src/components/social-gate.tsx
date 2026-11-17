import { router } from '@/lib/router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { SharingPanel } from '@/components/sharing-panel';
import type { SocialScreen } from '@/state/social-screen';
import { Bird, BirdStage } from '@/ui/bird';
import { Button } from '@/ui/core';
import { Loading, Page, Problem } from '@/ui/social';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/**
 * What stands in front of every social screen until it can be shown: no
 * accounts yet, signed out, still reading, could not read, or sharing off
 * (the consent screen). Ready, it renders the screen itself.
 */
export function SocialGate({ screen, title, children }: { screen: SocialScreen; title: string; children: () => ReactNode }) {
  if (screen.stage === 'ready') return <>{children()}</>;
  return (
    <BirdStage>
      <Page title={screen.stage === 'consent' ? 'Sharing' : title} onBack={leave}>
        {screen.stage === 'off' || screen.stage === 'out' ? (
          <View style={styles.hero}>
            <Bird mood="idle" size={150} arrive label="Hudhud" />
            <Txt variant="display" center accessibilityRole="header">
              {screen.stage === 'off' ? 'Friends are coming' : 'Recite with friends'}
            </Txt>
            <Txt variant="body" tone="muted" center>
              {screen.stage === 'off' ? 'Accounts aren’t set up yet.' : 'Sign in to add friends and join groups.'}
            </Txt>
            <Button label={screen.stage === 'off' ? 'Account' : 'Sign in'} kind={screen.stage === 'off' ? 'outline' : 'primary'} onPress={() => screen.open('/account')} style={styles.action} />
          </View>
        ) : screen.stage === 'loading' ? (
          <Loading />
        ) : screen.stage === 'failed' && screen.failure ? (
          <Problem failure={screen.failure} onRetry={screen.retry} />
        ) : (
          <SharingPanel screen={screen} />
        )}
      </Page>
    </BirdStage>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.s, paddingTop: space.xxl },
  action: { alignSelf: 'stretch', marginTop: space.l },
});
