import { InviteScreen } from '@/components/invite';

/**
 * A group or class invite link: hudhudhifz.com/join/CODE or hifzapp://join/CODE.
 * Asks before joining. Preview in development: /join/QURAN234?preview=full|out|gone|member|closed|offline.
 */
export default function JoinInviteScreen() {
  return <InviteScreen kind="join" />;
}
