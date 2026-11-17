import { InviteScreen } from '@/components/invite';

/**
 * A friend invite link: hudhudhifz.com/add/CODE or hifzapp://add/CODE.
 * Asks before a request is sent. Preview in development: /add/HUDHUD2345?preview=full|out|gone|offline.
 */
export default function AddInviteScreen() {
  return <InviteScreen kind="add" />;
}
