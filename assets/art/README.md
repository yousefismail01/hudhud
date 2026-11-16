# Hifz Hero Illustrations + Celebrations

**11 standalone transparent PNGs**, 1254 × 1254 px each, intended for the iOS-first React Native / Expo Hifz app. The illustration family uses Hudhud's flat layered 2.5D style and upper-left light source. Text and mascot overlays should be added in React Native.

## Work-type hero art

| Asset | Context | Illustration |
| --- | --- | --- |
| `new_memorization.png` | New memorization | Open blank-page mushaf on a turquoise rehal |
| `recent_review.png` | Recent review | Open blank-page book with sweeping teal review arrow |
| `old_review.png` | Old review | Closed teal book and hourglass |
| `rescue.png` | Rescue | Coral-and-cream lifebuoy with a teal memory star |
| `lock_in.png` | Lock In focus | Gold-and-teal lantern with warm internal light |

## Celebrations and streaks

| Asset | Context | Illustration |
| --- | --- | --- |
| `recitation_complete.png` | Recitation completed | Celebration podium with an empty standing surface for Hudhud |
| `streak_lit.png` | Active streak | Golden feather-spark emblem |
| `streak_unlit.png` | Inactive streak | Same feather-spark shape, muted lavender |
| `streak_freeze.png` | Optional streak protection | Teal shield with stylized feather |
| `streak_card_background.png` | Shareable card | Empty teal square card with outer decorative frame |
| `level_up_badge.png` | Level up | Teal-and-gold star rosette medal |

## React Native usage

Put PNGs into your app assets folder and map them with static `require()` calls:

```ts
export const hifzArt = {
  newMemorization: require('./new_memorization.png'),
  recentReview: require('./recent_review.png'),
  oldReview: require('./old_review.png'),
  rescue: require('./rescue.png'),
  lockIn: require('./lock_in.png'),
  recitationComplete: require('./recitation_complete.png'),
  streakLit: require('./streak_lit.png'),
  streakUnlit: require('./streak_unlit.png'),
  streakFreeze: require('./streak_freeze.png'),
  streakCardBackground: require('./streak_card_background.png'),
  levelUpBadge: require('./level_up_badge.png'),
} as const;
```

Use `resizeMode="contain"` for isolated artwork. The share card background instead should fill the square export container; add the streak count, card title, and Hudhud character as separately positioned components. For a completion moment, position the Hudhud sprite on the empty top face of `recitation_complete.png`.

Static images can be animated with Reanimated transforms (scale, translation, subtle rotation, opacity). For the two streak states, swap the image source or cross-fade on a state change.

## Added from the owner's "Artwork Gaps Kit"

Resized from 1254 px (transparent, centred; nothing redrawn). Mapped in `src/ui/art.tsx`.

| Asset | Size | Used |
| --- | --- | --- |
| `reading_hero.png` | 768 px | Reading's hero (`readArt`, `READING.art`): Today's Reading page, the read flow, the khatm screen, The week ahead; also the "Read it through" goal tile and the "Everything" share level in friend setup |
| `khatm_complete.png` | 768 px | The khatm-complete moment (`src/ui/khatm-moment.tsx`), in a soft glow |
| `streak_screen.png` | 640 px | The Streak screen's card while a streak is alive (the muted `streak_unlit` mark when it is not) |
