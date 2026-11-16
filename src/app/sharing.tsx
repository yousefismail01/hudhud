import { leave, SocialGate } from '@/components/social-gate';
import { SharingPanel } from '@/components/sharing-panel';
import { useSocialScreen } from '@/state/social-screen';
import { BirdStage } from '@/ui/bird';
import { Page } from '@/ui/social';

/**
 * Sharing and privacy: what others see, per audience, and the way to turn it
 * all off. Signed out or with sharing off it is the same gate the Friends
 * screen shows. Preview in development: /sharing?preview=consent|full|out|off.
 */
export default function SharingScreen() {
  const screen = useSocialScreen();
  return (
    <SocialGate screen={screen} title="Sharing">
      {() => (
        <BirdStage>
          <Page title="Sharing" onBack={leave}>
            <SharingPanel screen={screen} />
          </Page>
        </BirdStage>
      )}
    </SocialGate>
  );
}
