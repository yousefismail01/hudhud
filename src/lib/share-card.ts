/**
 * The one line on a share card (ui/share-card): what was reached, and nothing
 * else. A card names the thing being shared and never how much its owner has
 * memorized besides, who they are, or a private group. Pure.
 */

export type Shared =
  | { kind: 'award'; title: string }
  | { kind: 'emblem'; surah: string }
  | { kind: 'khatm'; count: number }
  | { kind: 'level'; level: number }
  | { kind: 'streak'; days: number }
  /** A group's khatm: its name goes out only when the group is public (listed for anyone to find). */
  | { kind: 'groupKhatm'; name: string; public: boolean };

/** "1st", "2nd", "3rd", "11th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

const whole = (n: number) => Math.max(1, Math.floor(Number.isFinite(n) ? n : 1));

/** "Al-Mulk memorized", "3rd khatm", "30-day streak", "Level 4". */
export function shareLine(shared: Shared): string {
  switch (shared.kind) {
    case 'award':
      return shared.title;
    case 'emblem':
      return `${shared.surah} memorized`;
    case 'khatm':
      return whole(shared.count) === 1 ? 'Khatm complete' : `${ordinal(whole(shared.count))} khatm`;
    case 'level':
      return `Level ${whole(shared.level)}`;
    case 'streak':
      return `${whole(shared.days)}-day streak`;
    case 'groupKhatm': {
      const name = shared.public ? shared.name.trim() : '';
      return name ? `${name}: khatm together` : 'Khatm read together';
    }
  }
}

/** The words that go with the image where a share target takes words (and all that goes when no image could be made). */
export function shareMessage(shared: Shared): string {
  return `${shareLine(shared)} on Hudhud`;
}

/** Shared images are square, like the streak card: 1080 px a side whatever the phone. */
export const SHARE_PIXELS = 1080;
