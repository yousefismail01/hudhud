# iOS native standards

Permanent (2026-12-01). Hudhud is a React Native and Expo app that should behave like an app written for the iPhone. Every new screen, component and interaction follows this file, beside `DESIGN_STANDARDS.md`, `COMPONENT_STANDARDS.md` and `UX_GUIDELINES.md`. Where this file and an owner decision in `CLAUDE.md` differ, the owner decision stands and is listed in section 2.

The rule in one line: **use what iOS provides; build our own only where the list in section 2 says why.**

## 1. Preferred native components

| Need | Use | Where it lives |
|---|---|---|
| Moving between screens | The native stack (react-native-screens through Expo Router's `Stack`): system push and pop, the edge swipe, interruptible | `src/app/_layout.tsx` |
| A yes/no or a destructive step | A system alert | `ui/confirm.ts` (`confirm`, `tell`), words as an `Ask` in a pure lib |
| A short list of actions on a thing | The system action sheet | `ui/action-menu.ts` |
| On/off | The system `Switch`, tinted from tokens | `rows.tsx` `SwitchRow`, or as a `ListRow`'s `trailing` |
| Pull to refresh | `RefreshControl`, tinted from the palette | the social screens |
| Sharing | The system share sheet | `expo-sharing`, `Share` |
| A modal task with its own Close | A system page sheet: `presentation: 'modal'` on the route | reciters, About this surah, Tafsir |
| Symbols | SF Symbols through `expo-symbols` | everywhere |
| Material on floating controls | Liquid Glass where the phone draws it, solid otherwise | `ui/glass.tsx` (`Glass`, `useGlass`) |
| Haptics | The system's feedback generators, by meaning | `feel` in `ui/core.tsx` |
| Text entry | `TextInput` with the right content type, return key and autofill | `ui/fields.tsx`, `ui/email-auth.tsx` |
| Now Playing and remote commands | The system's, through expo-audio and `modules/now-playing-commands` | `lib/ayah-player.ts` |

Before adding a native API, read the installed package's source or the SDK's versioned documentation (`AGENTS.md`). Never hand-edit `ios/`.

## 2. Approved custom components, and why

Each of these replaces something iOS has. None is to be copied for a new purpose; a new exception is added here first, with its reason.

| Custom piece | Instead of | Why | What it must still do |
|---|---|---|---|
| `FloatingBar` (`ui/tab-bar.tsx`) | The system tab bar | Owner's decision: a floating pill, one size in glass and solid (`tabPillTop`) | Emit `tabPress` so a re-tap scrolls to top; filled symbol on the tab in front; `tab` role and `selected`; Liquid Glass where available; one size in glass and solid |
| `NavBar`, `ModalHeader` (`ui/core.tsx`, `ui/header.tsx`) | The system navigation bar | Screens are composed under their own headers (art, Hudhud, measured layouts) | Title 17 semibold, centred; a 44 pt Back chevron at the leading edge; the edge swipe always works beside it |
| `Sheet` (`ui/sheet.tsx`) | A system sheet with detents | It is opened in place by a `visible` prop at 53 call sites, sized to its content, and sequenced by `lib/sheet-gate.ts` | Follow the finger by its top (grabber, title and line: the body may hold a list that scrolls); settle with a spring from wherever it is; close on a pull past a third or a flick; travel its measured height; dim that follows; fade under Reduce Motion; the two-finger scrub closes it; a close interrupted by a touch still finishes, so the modal never lingers holding the sheet gate |
| `SegmentedControl` (`ui/controls.tsx`) | `UISegmentedControl` | Brand type, tones and Dynamic Type beyond the system control | Buttons with `selected`; one haptic per change |
| `Lipped` buttons, tiles and `Choice` | System buttons | The owner's visual language (the Brilliant reference) | Respond on touch down on the native driver; no delay; a spring that does not bounce |
| Hanken Grotesk for interface text | San Francisco | Owner's decision: one typeface | Sizes map to iOS text styles (section 6); scales with Dynamic Type |
| The reader's Menu (not Back) and its disabled edge swipe | The system back gesture | Swiping turns pages, right to left as printed | A visible way out at all times; Reduce Motion never slides a page by itself |
| Today's large title (`components/today.tsx`) | A system large-title navigation bar | Tab roots have no system header (the tabs are JS tabs under the floating pill) | The title scrolls with the page; a small centred title, with the bar's canvas face and hairline, fades in as it leaves, driven natively with no state per scroll event; the streak and Settings stay in the bar; the bar covers the status bar's safe area and takes no touches until its face is shown (then a tap on it never reaches a row scrolled under it); the status-bar tap and a tab re-tap reach the top; the large title is the one heading VoiceOver hears |
| `SearchField` (`ui/fields.tsx`) | A navigation-bar search field | Needs the system header, which the screens do not use | Clear button, Search return key enabled only with text, selection colour, keyboard leaves on scroll |

Evaluated and not adopted (2026-12-01), so nobody repeats the work without new information:

- **`NativeTabs`**: the owner's decision above.
- **`@expo/ui` `BottomSheet`** for `Sheet`: one measured detent only, children hosted through `RNHostView` with its own touch handling, and a system background and corner the design does not use. Pilot on one short sheet before reconsidering.
- **`@expo/ui` `Menu` / `ContextMenu`** for the ⋯ buttons and held rows: a real improvement, not yet made. It needs a `MenuButton` in `src/ui` over `lib/menu`'s `MenuItem[]`, checked for size, tint and the 44 pt target in a development build (Expo Go cannot show it). Until then ⋯ opens the system action sheet.
- **Reanimated and gesture-handler for motion**: not needed. React Native's `Animated` on the native driver is adequate everywhere measured; the reader's pinch already uses gesture-handler.
- **System large titles**: need the system header. Today has its own large title with a collapsing bar (section 2); the other tab roots keep a plain title until that piece is shared.

## 3. Navigation

- Every pushed screen keeps the edge swipe. Where leaving would lose something, the swipe stays and a guard asks first: `useTimerGuard` (a running timer), `useUnsavedGuard` (unsaved choices). A guard covers every exit: Close, the swipe, Android back. The swipe is off only where it means something else (the reader: it turns the page) or where a screen's own steps lead out (Recite and Read after the work is saved).
- Screens opened from a tab push from the side with Back. A task with its own Close is a page sheet. Like screens are presented alike.
- A page sheet whose content is dragged (reordering) sets `gestureEnabled: false` while that mode is on.
- Tabs keep their screens and scroll positions. Pressing the tab already in front scrolls its screen to the top: each tab root passes its scroller's ref to `useScrollToTop` (from `expo-router`).
- The status bar tap scrolls to the top: a screen has one vertical scroller with `scrollsToTop`; every sideways scroller and every scroller in a sheet sets `scrollsToTop={false}`.
- `router` comes from `@/lib/router` (it drops a second tap on the same destination). Never navigate on a timer.
- A system modal is never presented while another is being dismissed: sheets wait on the sheet gate; a raw `Modal` opens its follow-up from `onDismiss`.
- The window behind the screens is the canvas of the app's theme (`SystemUI.setBackgroundColorAsync` in the root layout), and the splash's colours are the canvas's, so nothing flashes at launch, under a swipe back or behind a sheet.

## 4. Motion

- Motion is on the native driver (transform and opacity). A layout property is not animated per frame; use `LayoutAnimation` for a one-off layout change.
- Durations come from `motion` in `ui/tokens.ts`. Spatial moves ease out or spring; only progress and looping art are linear.
- Springs do not overshoot on functional surfaces (sheets, buttons). A playful bounce belongs to Hudhud and rewards.
- Anything the finger starts can be reversed by the finger: an animation starts from where the thing is, never from its beginning.
- No control waits for an animation to finish. No `setTimeout` before navigating or opening something, except the few sequencing waits iOS requires, each with a comment saying which.
- Scrolling never sets React state per event. Keep the offset in a ref or an `Animated.event`, and set state only when an answer changes.
- A list that can grow without bound is virtualized or capped with "Show more".
- Reduce Motion (`useReducedMotion`): no slides, flights or loops, and nothing advances by itself. A sheet fades.
- Performance is measured, not assumed: `npm run bench` for functions on a render path, `/dev/perf` on Hermes, and a release build on a phone before a claim of smoothness.

## 5. Haptics and sound

`feel` (`ui/core.tsx`) is the only door. Screens never call `expo-haptics` or `ui/sound.ts`.

| Moment | Feedback |
|---|---|
| A choice changes (segment, tile, picker, tab change) | selection |
| A primary action is pressed | light impact |
| Something is committed (Start, Save, Done) | medium impact |
| A recitation is rated, a task or day is completed, a streak, level or khatm is reached | success, with its sound |
| Something failed | error |
| A drag picks up and drops | light impact, then selection |

- Nothing is felt when nothing changed: pressing the tab already in front, a disabled control, a scroll.
- A system control that gives its own haptic (the `Switch`) is not given a second one once that is confirmed on a phone.
- Interface sounds are silent while a recitation holds the audio session (`lib/audio-session.ts`), and always follow the silent switch.
- The Sounds and Haptics settings are respected everywhere, because everything goes through `feel`.

## 6. Typography and symbols

Interface text is Hanken Grotesk through `Txt` variants; Arabic and the mushaf keep their own faces. The variants stand in for the iOS text styles:

| iOS style | `Txt` variant |
|---|---|
| Large Title | `display` |
| Title 1 | `heading` |
| Title 2 | `title` |
| Headline (17 semibold) | `card`, and bar titles |
| Body | `body` |
| Subhead | `caption` |
| Footnote | `micro` (section headers and footers) |
| Caption | `small` |

- Every variant scales with Dynamic Type (to 1.6×; the owner's cap). A cap lower than that is allowed only where the room is fixed by design (the reader's page header and marker, the tab labels) and is commented.
- Text below 12 pt is not added.
- Symbols are SF Symbols: `chevron.left` Back, `xmark` Close, `ellipsis` More, `square.and.arrow.up` Share, `plus` Add, `magnifyingglass` Search, `gearshape` Settings, `trash` Delete. Sizes come from `icon` tokens; a symbol's weight matches the text beside it; the chosen state of a tab or toggle is the filled symbol.
- A row's chevron means it navigates. A row that opens a menu shows ⋯. A chosen option in a list shows a checkmark.
- Rounded surfaces use the continuous corner curve (`borderCurve: 'continuous'`); `Lipped`, `Card`, `Glass` and `GroupedList` set it. React Native applies it only where all four corners share a radius, so a surface rounded at the top only (`Sheet`) keeps circular corners.

## 7. Lists, forms and settings

- Settings and preferences are `GroupedList` and `ListRow` (`ui/list.tsx`): inset groups, a sentence-case header, an explanation in the group's footer (not in a row), rows at least 44 pt, the separator starting at the words.
- A current value is grey at the trailing edge. A destructive row is coral.
- A preference is never a card stack or an oversized control. `Choice` tiles are for answers (ratings, setup); a preference picker is rows with a checkmark.
- Fields set `textContentType`, `autoComplete`, `keyboardType`, `returnKeyType`, `autoCapitalize` and `autoCorrect` for what they hold; a code field accepts the one-time code from Messages.
- A scrolling form sets `keyboardShouldPersistTaps="handled"` and `keyboardDismissMode` (`interactive` for forms, `on-drag` for lists with a search field).
- Safe areas come from `react-native-safe-area-context`; never add padding that repeats an inset.

## 8. The reader

Measured against Apple Books.

- A tap shows and hides the controls with a fade; while reading, only the surah, the juz and the page marker remain.
- Pages turn under the finger, right to left as printed; the last place is kept and restored.
- Glass is for the floating controls only, never the page.
- The page marker never sits on top of text that is being read.
- Arabic keeps its fonts, direction and full text: an ayah is never truncated, and VoiceOver is given the ayah's own words as Arabic (`accessibilityLanguage="ar"`), never glyph codes.
- Recitation: one player; Stop releases the audio; a file that does not load says so; lock screen and Control Center controls stay correct.
- Whatever a hold offers has another way in for VoiceOver (an action on the element).

## 9. System integration

In place: Universal Links (`/join`, `/add`), the share sheet, local reminders, push for the listed events, system appearance with an in-app override, background recitation with Now Playing and remote commands, Sign in with Apple.

Not built (2026-12-01), by value over cost. Each is the owner's call before work starts.

| Opportunity | Value | Cost | Needs |
|---|---|---|---|
| Notification actions on the daily reminder ("Start", "Later") | High | Small | expo-notifications categories; JavaScript only |
| An interrupted recitation's timer survives the app being closed | High | Small to medium | Saving the `Clock` and task id when the app leaves; JavaScript only |
| Home Screen quick actions (Start today's review, Open the mushaf) | Medium | Medium | A package or config plugin |
| Spotlight for surahs | Medium | Medium | A package or config plugin |
| Home Screen and Lock Screen widgets (today's plan, the streak) | High | Large | A widget target through a config plugin, an App Group, shared data |
| App Shortcuts and Siri | Medium | Large | A native intents target |
| A Live Activity for a running recitation timer | Low to medium | Large | A native target; only if a timer on the Lock Screen is wanted |

Anything sent off the phone by a new integration changes `docs/APP_STORE.md` and the site's privacy page with it.

## 10. Platform compatibility

- Liquid Glass is drawn only where `isLiquidGlassAvailable()` and the API say so (iOS 26, built with its SDK). Elsewhere, and with Reduce Transparency on, the solid face is used, at the same size.
- Expo Go has no Liquid Glass, push, Universal Links or `@expo/ui` host views: anything that depends on them is checked in a development build.
- Behaviour that depends on hardware (haptics, audio routes, the lock screen, VoiceOver gestures) is verified on a phone, or reported as not verified.
- A server call the app may reach before a migration is applied treats "no such function" as unsupported, said plainly.

## 11. Acceptance criteria

A change to a screen or shared component is done when all of these hold, or the report says which was not checked:

1. Every control responds on touch down; nothing waits on a timer or an animation.
2. The edge swipe leaves every pushed screen, or a guard asks.
3. Re-tapping the tab scrolls to the top; the status bar tap scrolls to the top.
4. A sheet follows the finger and can be pulled away.
5. No system control is redrawn by hand without a row in section 2.
6. Haptics follow the table in section 5; nothing is felt when nothing changed.
7. Light and dark, the smallest and the largest iPhone, largest Dynamic Type, Reduce Motion, Reduce Transparency, VoiceOver.
8. The keyboard: right type, right return key, leaves on scroll, never covers the field.
9. No flash of another colour at launch or between screens.
10. Checked by using it in a simulator or on a phone, not only by reading. What depends on hardware is tried on hardware or disclosed.
