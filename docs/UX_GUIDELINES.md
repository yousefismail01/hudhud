# Hudhud UX guidelines

How Hudhud behaves. It follows Apple's Human Interface Guidelines (https://developer.apple.com/design/human-interface-guidelines/) and keeps its own look. Visual values are in `DESIGN_SYSTEM.md`, components in `COMPONENT_STANDARDS.md`, words in `CONTENT_STYLE_GUIDE.md`, the owner's principles in `DESIGN_STANDARDS.md`.

## What Hudhud is

A Quran memorization and revision companion: focus, tranquility, discipline, reflection, meaningful progress, long-term encouragement. Play supports the purpose and never makes worship feel like a transaction. The mushaf and the recitation are the quietest screens in the app.

## Every screen answers four questions

1. **Why am I here?** One purpose, clear at a glance.
2. **What matters?** The most important thing is the most visible.
3. **What can I do?** One primary action; secondary actions are visibly secondary.
4. **What happens next?** The way on is obvious, and so is the way back.

If a screen cannot answer these, change the screen before decorating it.

## Navigation

- Four tabs: Today, Quran, Community, You. The tab bar stays; nothing adds a second level of tabs beyond one segmented control.
- Pushed screens go back with the bar's arrow and the edge swipe. The swipe is off only where it would lose work: a running recitation or reading timer, and the mushaf (pages swipe).
- Modals are for a self-contained task (tafsir, a surah's information, choosing a reciter) and close with one control.
- Import `router` from `@/lib/router` (it guards double taps).
- Keep context: a screen returned to shows what it showed (scroll position, the chosen tab or filter, an unsent draft).

## Interaction

- **Feedback is immediate.** A press shows at once; a result is said where the action was (`Say`, `Notice`) and announced to VoiceOver.
- **Say success only after it happened.** A write that changes the screen first is undone if the server or the store says no.
- **Do not ask about reversible things.** Offer Undo. Ask first (`confirm`) only for what cannot be taken back, and say plainly what will be lost.
- **One tap, one action.** Busy controls cannot be pressed again.
- **Progressive disclosure.** The essential first; detail behind a tap; advanced controls in Settings. Setup asks only what the first plan needs.
- **Fewer sheets.** A sheet for a light, contextual choice; a screen for anything with steps; inline when one tap will do.
- **Keyboard.** Fields stay visible above it; dragging a list or tapping Done dismisses it; the return key does the obvious thing.
- **Permissions.** Ask at the moment the feature is used, after saying why in the app's own words. A refusal leaves the app working and says where to change it.

## States

Every screen that shows data handles: first load, loading again, empty, partial, failed, offline, and success. See `COMPONENT_STANDARDS.md` for the components. In particular:

- An empty state says why it is empty and offers the next step. Never two empty states stacked on one screen.
- A failure says what could not be done and offers Try again. Content already on screen stays.
- Nothing shifts when data arrives: skeletons hold the shape.
- The app works fully offline and signed out. Nothing depends on an account.

## One source for every number

A figure shown in two places comes from one function: kept sections from `juzCounts` / `overview()`, the streak from `streakFor`, minutes needed from `minutesNeeded()`, a passage's return date from `scheduleOf()`, page numbers from `THE_PRINT`. No screen counts again.

## Encouragement and reward

- Celebrate real progress, once, in proportion. The day's last task gets the full moment; the others a line.
- Streaks never punish: rest days and lighter days never break one, freezes cover a day, and coming back starts warmly.
- Boards and feeds are optional, show no zeros and no "not yet", and never rank what someone keeps private.
- Nothing implies an app figure measures devotion or reward.

## Accessibility

Required, not optional. VoiceOver labels, roles, values and order; Dynamic Type without clipping; 4.5:1 text contrast; 44-pt targets; Reduce Motion; never colour alone; Arabic drawn right to left with correct shaping. Test the flow, not only the properties: `VOICEOVER_CHECKLIST.md` and `QA_CHECKLIST.md`.

## Performance

Scrolling stays smooth and touches answer at once. Long lists are virtualized; pictures go through `Picture`; work a screen does on each render has a bench (`npm run bench`); timers and subscriptions are cleaned up; a screen reads the network once per visit and reuses the social cache.
