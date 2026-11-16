import { Redirect, useLocalSearchParams } from 'expo-router';

import { InviteScreen, loadPending } from '@/components/invite';
import { Txt } from '@/ui/type';

/**
 * Development only: the invite screens before setup is done (the real routes,
 * /join/CODE and /add/CODE, wait behind onboarding).
 * `/dev/invite?kind=join&code=QURAN234&preview=full|out|off|gone|member|closed|offline|consent`,
 * `/dev/invite?kind=add&code=HUDHUD2345&preview=full|gone`.
 * `/dev/invite?kind=pending` says which invite is waiting on this phone, if any.
 */
export default function InviteBench() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  if (!__DEV__) return <Redirect href="/" />;
  if (kind === 'pending') {
    const pending = loadPending();
    return (
      <Txt variant="title" center style={{ marginTop: 160 }}>
        {pending ? `Waiting: ${pending.kind} ${pending.code}` : 'No invite waiting'}
      </Txt>
    );
  }
  return <InviteScreen kind={kind === 'add' ? 'add' : 'join'} />;
}
