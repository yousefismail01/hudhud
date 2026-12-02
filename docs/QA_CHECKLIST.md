# Hudhud QA checklist

Run this before calling any change to a screen done. "Compiles" is not done. Report what you did not check.

## Always

- [ ] `npm run typecheck`, `npx expo lint`, `npm test` pass.
- [ ] Engine changes: `npm run test:long`. Work on a render path: `npm run bench`.
- [ ] Server changes: `npm run test:sql` and `npm run test:integration`, on the local database only.
- [ ] The rendered screen was looked at, not only the code.

## Each changed screen

**Devices and appearance**
- [ ] Smallest iPhone (SE) and a large one (Pro / Pro Max).
- [ ] Light and dark, including the app set to one while the phone is on the other.
- [ ] Largest Dynamic Type size: nothing clipped, truncated or overlapping; rows grow.
- [ ] Reduce Motion on: nothing flies, loops or advances by itself.

**Layout**
- [ ] One clear purpose and one primary action.
- [ ] Nothing hidden under the tab pill, the home indicator, the notch or the keyboard.
- [ ] Long names and long numbers wrap or shorten gracefully (a 40-letter name, a five-digit figure).
- [ ] Tokens and shared components only (`ui-guard.test.ts`).

**States**
- [ ] First load (skeleton), empty, populated, partial, failed, offline, refreshing.
- [ ] Signed out, and signed in with sharing off, where the screen is social.
- [ ] A new reciter, and one with a long history.
- [ ] The dev preview has a state for anything new (`/dev/today`, `/dev/recite`, `?preview=`).

**Behaviour**
- [ ] Every button does what its label says; every row with a chevron goes somewhere.
- [ ] Back, the edge swipe and close all behave; no work is lost silently.
- [ ] Tapping twice quickly does not act twice.
- [ ] Success is shown only after the write succeeded; a failure says what happened and how to recover.
- [ ] Destructive actions confirm or offer Undo.
- [ ] The same figure reads the same on every screen that shows it.
- [ ] Data survives closing and reopening the app.

**Words** (`CONTENT_STYLE_GUIDE.md`)
- [ ] `voice.test.ts` and `terms.test.ts` pass.
- [ ] Sentence case; no exclamation marks, em dashes, slogans or filler subtitles.
- [ ] Glossary terms only.

**Accessibility**
- [ ] VoiceOver: every control has a label and role; the order follows the screen; results are announced.
- [ ] Choices are buttons with `selected`; decorative images are hidden.
- [ ] Status is not colour alone.
- [ ] Targets are at least 44 × 44 pt.

**Quran**
- [ ] Text, ayah numbers, surah and juz boundaries and page numbers are unchanged and correct.
- [ ] Nothing decorative touches Quranic text; no people, Prophets or angels in any art.

## Journeys to walk before a release

1. First launch to the first recitation.
2. A day's tasks from Today to the completion screen.
3. Memorizing new ayahs, with and without Lock in.
4. Opening the mushaf from a task, and from the Quran tab; search; a bookmark.
5. A khatm reading session, logged.
6. Changing minutes, days and the aim in Your plan, and seeing Today follow.
7. Coming back after a week away.
8. Sign in, backup, restore on a second phone.
9. Add a friend, become partners, react to a milestone; a group; a class as student and as teacher.
10. Everything above offline.

## Reporting

Say what was seen (device, appearance, state) and what was not. Never write "verified" for something read only in code.

## Native behaviour

Every screen change also meets the acceptance criteria in `docs/IOS_NATIVE_STANDARDS.md` section 11 (touch down response, the edge swipe or a guard, scroll to top, a sheet that follows the finger, haptics by meaning, no flash of another colour), checked by using it, with anything that needs hardware tried on a phone or reported as not verified.
