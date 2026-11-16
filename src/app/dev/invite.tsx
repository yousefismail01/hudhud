import { Redirect, useLocalSearchParams } from 'expo-router';

import { InviteScreen } from '@/components/invite';

/**
 * Development only: the invite screens before setup is done (the real routes,
 * /join/CODE and /add/CODE, wait behind onboarding).
 * `/dev/invite?kind=join&code=QURAN234&preview=full|out|off|gone|member|closed|offline|consent`,
 * `/dev/invite?kind=add&code=HUDHUD2345&preview=full|gone`.
 */
export default function InviteBench() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  if (!__DEV__) return <Redirect href="/" />;
  return <InviteScreen kind={kind === 'add' ? 'add' : 'join'} />;
}
