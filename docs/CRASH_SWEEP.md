# Crash sweep (static)

A static sweep for release-only and device-only crashes after the first TestFlight build, 2026-11-17.
Nothing here was run on a device or simulator. Each section gives the class, file:line, the verdict
with library evidence, and the fix commit where there is one.

> **Note, 2026-11-18:** profile photos were removed after this sweep. `expo-image-picker`,
> `expo-image-manipulator`, `src/components/photo-pick.ts` and the photo in `Avatar` are gone;
> the rows below that name them describe the code as it was then.

## Summary

- No uncaught JavaScript throw was proven in any of the seven classes.
- Added: error boundaries at three depths, a global fatal-error recorder and a last-error note
  (commit 29979b6).
- Fixed: `juz/[juz]` accepted a fractional juz (`hudhud://juz/1.5`); it is floored now. That it threw
  was not proven.
- Unfixed defects found by reading: signing in or out remounts every screen
  (`src/state/backup.tsx:130-136`, `src/state/social.tsx:152-158`); a sheet opened from a closing
  sheet may never appear (`src/ui/sheet.tsx`, the UIKit refusal is inferred).
- Memory: bundled PNGs decode to about 300 MiB if every one is shown; one bird keeps 36–47 MiB of
  frames mounted. Jetsam is judged unlikely but was not measured.
- `expo-doctor`: 19 of 20 checks; seven packages a patch or minor behind within SDK 58, left alone.

## 1. Colour tokens reaching JavaScript

Result: **no crash and no wrong-colour offender found; no code changed, no commit.** Every JS-side sink in `src/` (non-test, `src/garden` excluded: parked, not a route) already takes plain strings from `usePalette()` / `resolve()` / `palettes[scheme]`, or is a sink that accepts a dynamic colour natively. Versions read from `node_modules`: react-native 0.88.1, react-native-svg 15.16.0, expo-symbols 58.0.5, expo-modules-core (Expo 58.0.25), expo-image 58.0.18, react-native-view-shot 6.1.1. Not installed / not imported anywhere in `src/`: react-native-reanimated (installed, never imported), expo-linear-gradient, @expo/ui, expo-glass-effect, expo-system-ui.

### Sink kinds and verdicts (from library source)

| Sink | Verdict for a `{dynamic:{light,dark}}` object | Evidence |
| --- | --- | --- |
| react-native-svg `fill` / `stroke` | (a) accepted: sent as `{type:0, payload:<object>}` for `RCTConvert`. No throw. | `node_modules/react-native-svg/src/lib/extract/extractBrush.ts:34-45` |
| react-native-svg `<Stop stopColor>` | (d) silently wrong: `processColor` returns an object, the stop is **dropped** with only `console.warn('"[object Object]" is not a valid color…')`; no throw. | `node_modules/react-native-svg/src/lib/extract/extractGradient.ts:82-90` |
| expo-symbols `SymbolView tintColor` | (a) accepted. JS spreads the raw prop to native (`...props`), native `Prop("tintColor") (UIColor?)` decodes `dynamic` into a trait-aware `UIColor`. A failed conversion is swallowed (`try? prop.set`), so it cannot crash either. | `expo-symbols/src/SymbolView.ios.tsx:33-42`, `expo-symbols/ios/SymbolModule.swift:20`, `expo-modules-core/ios/Core/Coding/JavaScriptCodable+Color.swift` (`uiColorFromAny`, "Handle `PlatformColor` and `DynamicColorIOS`"), `expo-modules-core/ios/Fabric/ExpoFabricView.swift:98`; undefined `highContrast*` keys never reach native: `react-native/ReactCommon/jsi/jsi/JSIDynamic.cpp:186` |
| RN `processColor` / `normalizeColor` | (a) returns the object with each side processed; never throws on an object. | `react-native/Libraries/StyleSheet/processColor.js:20-41`, `PlatformColorValueTypes.ios.js` (`_normalizeColorObject`, `_processColorObject`) |
| Native colour props: `ActivityIndicator color`, `Switch trackColor/thumbColor`, `TextInput placeholderTextColor/selectionColor`, `RefreshControl tintColor`, `Image` style `tintColor`, every style colour | (a) accepted natively and follows the theme. | `react-native/ReactCommon/react/renderer/graphics/platform/ios/react/renderer/graphics/PlatformColorParser.mm:30-40`; `react-native/Libraries/Components/TextInput/RCTTextInputViewConfig.js:128,136`; `Libraries/Components/Switch/Switch.js:266-280` |
| `Animated.View/Image/Text` style holding a token beside animated nodes | (a) safe: a non-node value goes through `AnimatedObject.from(value)`, which finds no node and keeps the value as is. | `react-native/Libraries/Animated/nodes/AnimatedStyle.js:42-58` |
| Animated colour interpolation (`outputRange` of colours), `interpolateColor` | not used anywhere: every `outputRange` in `src/` is numbers, degrees or percentages. | grep |
| String alpha / parsing (`color.x + '80'`, template alpha, `.slice`, hex helpers) | not used anywhere on a colour. | grep |
| Navigation theme, `contentStyle`, `sceneStyle` | theme is built from `palettes[scheme]` (strings): `src/constants/theme.ts:10`; `(tabs)/_layout.tsx:69 sceneStyle` is a plain view style. | source |
| `react-native-view-shot captureRef`, `expo-image` (`Avatar` photo) | no colour prop passed. | `src/ui/share-card.tsx:91`, `src/ui/avatar.tsx:79-87` |

### Sites

| Site | Verdict | Fix |
| --- | --- | --- |
| `src/ui/core.tsx:95-106` `Wash` (gradient stops) | safe: `resolve(from/to, scheme)` | none |
| `src/ui/art.tsx:133-155` `Glow`, `Sparkle` (take `color: ColorValue`) | safe: `resolve(tint, useScheme())` | none |
| `src/ui/art.tsx:67`, `src/emblems/emblem.tsx:155` `Image` style `tintColor` token | safe: native style | none |
| `src/ui/data.tsx:36,153,242` rings and day dots (stops, strokes, animated SVG) | safe: `usePalette()` shadows the module tokens in each component | none |
| `src/ui/beads.tsx:10`, `src/components/onboarding-parts.tsx:44,383`, `src/app/focus.tsx:60` | safe: `usePalette()` (`color.night*` are plain strings) | none |
| `src/ui/surah.tsx:246,361-375` banner and `AyahMark` | safe: `palette(tone, night, useScheme())`, `palettes[scheme]` | none |
| `src/ui/hudhud.tsx:1269` shadow gradient | safe: `palettes[tone].color.birdShadow` | none |
| `src/components/motion.tsx:150` `Blob`, `src/ui/onboarding-art.tsx:42` `P`, `src/ui/sign-in.tsx:74` | safe: literal strings | none |
| ~110 `SymbolView tintColor={color.x / hue.x.y}` sites (all of `src/app`, `src/ui`, `src/components`) | safe: native conversion; borderline only in that `withTintColor` may not repaint on a live theme switch until the symbol reloads (not verified on a device) | none |
| `Switch trackColor` (`src/ui/rows.tsx:100`, `src/ui/social.tsx:300`, `src/components/reminders-sheet.tsx:138`, `src/app/focus.tsx:343-344`) | safe: native | none |
| `TextInput placeholderTextColor/selectionColor` (`src/ui/email-auth.tsx:453`, `src/ui/social.tsx:400`, `src/app/account.tsx:144,153,268`, `src/app/account-delete.tsx:173`) | safe: native | none |
| `ActivityIndicator color` (`src/ui/rows.tsx:51`, `src/ui/social.tsx:72,503`, `src/ui/core.tsx:238`, `src/app/account.tsx:61,192`) | safe: native | none |
| `RefreshControl tintColor` (`src/ui/social.tsx:59`, `src/app/friend-juz.tsx:75`, `src/app/(tabs)/community.tsx:115`) | safe: already `palette.color.muted` | none |

Borderline, unchanged: (1) the `Stop` rule is the one real trap in this class: a future `stopColor={color.x}` would not crash, it would drop the stop and draw the gradient wrong; (2) `resolve()` on a dynamic colour not made by `tokens.ts` returns `"[object Object]"` (no such caller today).

Conclusion for the owner's report: **this class does not explain the crashes.** Proven from source that no dynamic colour reaches a throwing code path; not proven on a device.

## 7. Lists and images at scale

How images are held (proven from source): there is no `expo-updates`, so every `require()`d PNG is a bundle asset; `RCTLocalAssetImageLoader` loads it with `[UIImage imageNamed:]` and hands the `UIImage` straight to the view with no resize or re-decode (`react-native/Libraries/Image/RCTLocalAssetImageLoader.mm:36-54`, `React/Base/RCTUtils.mm:1164`, `Libraries/Image/RCTImageLoader.mm:855-860`). So one asset is decoded **once at full pixel size and shared** by every view and every stacked screen that shows it. Memory grows with the number of *distinct* assets on screen or under the stack, not with the number of views.

Decoded size (w × h × 4) of everything in `assets/`:

| Folder | Files | Pixels | Decoded, all at once |
| --- | --- | --- | --- |
| `assets/mascot` | 54 | 768×768 (2.25 MiB each) | 121.5 MiB |
| `assets/emblems` | 114 | 360×360 (0.49 MiB each) | 56.4 MiB |
| `assets/art` | 14 | up to 1024×1024 | 32.6 MiB |
| `assets/onboarding` | 22 | up to 768×768 | 24.5 MiB |
| `assets/catalogue` | 20 | up to 768×768 | 23.8 MiB |
| `assets/images` | 16 | up to 2172×724 | 22.8 MiB |
| `assets/path` | 8 | 600×600 (1.37 MiB each) | 11.0 MiB |
| `assets/social`, `assets/milestones` | 13 | up to 448×448 | 8.5 MiB |
| **Everything** | | | **about 301 MiB** (hard ceiling for image memory) |

Lists:

| Site | Count mounted at once | Virtualised | Note |
| --- | --- | --- | --- |
| `src/app/collection.tsx:96-109` | 114 emblems (locked ones draw the image twice, same `UIImage`) + 114 shields/locks | no (`ScrollView` + `map`) | about 56 MiB decoded while the screen is mounted, including while it sits under another screen. Bounded. Shown at 64 pt (192 px at 3x) from 360 px sources. |
| `src/app/juz/[juz].tsx:280`, `src/app/friend-juz.tsx:134` | 14–22 path nodes per juz, **39 in Juz 30** | no | only 8 distinct 600×600 images: 11 MiB at most. Fine. |
| `src/app/(tabs)/journey.tsx:74,120` | 30 juz cards | no | bounded. |
| `src/components/memorized-picker.tsx:83` (30 juz), `:230` (114 surahs) | 30 / 114 | juz no; surahs yes (`FlatList`, `initialNumToRender` 12) | fine. |
| `src/app/history.tsx:321` | every log row of the period; the **All** span is the whole `review_log` | no | the only unbounded list. Trivial for a new tester (tens of rows); slow after a year (1,000+ rows). Not changed: it sits inside the page's `ScrollView` under charts, so virtualising is not a small fix. |
| 604 pages, 240 quarters, 6236 ayahs | never mounted as lists | | |

Hudhud (`src/ui/hudhud.tsx`): a bird keeps mounted 2 pose slots plus `overlaysFor(now, other)` (`:364-380`): the pose's face frames (0–5), 6 wing frames, `fly_back`, idle's crouch and jump, plus the wave frames (4) and a pose's own crouch/jump (2 each for now and the pose it came from). That is **about 16 images for idle, up to about 21** after a change of pose (e.g. wave to guide): 36–47 MiB decoded for the first bird. Overlays stay mounted while the screen is out of focus (`paused` only stops the animation: `withOverlays` at `:1094` does not read it), and nothing freezes or unmounts covered screens (no `freezeOnBlur`/`enableFreeze`; visited tabs and every screen under the top of the stack stay mounted). Because frames are shared `UIImage`s, a second bird in the same pose costs nothing more; each new pose adds only its own 1–7 frames.

Worst case for Today → You → Friends → Friend → juz path (inferred by counting distinct frames, not measured): idle/wave set on Today about 22 frames, proud on You +4, guide on the path +5 = about 31 frames = **about 70 MiB**, plus path nodes 11 MiB, Today's art about 7 MiB, the Quran tab's catalogue art up to 24 MiB if visited, avatars 5 MiB: **roughly 100–120 MiB of decoded images**, about 175 MiB if the Collection (56 MiB) is also open underneath. The ceiling whatever the route is 301 MiB.

Could this be the crash? **Unlikely on its own.** iOS ends a foreground app at a per-device limit that is well above 1 GB on current iPhones, and the image ceiling here is 0.3 GB with a realistic 0.1–0.2 GB; memory also does not grow with repeated navigation, since assets are shared and `imageNamed` drops unused ones under pressure. That is an inference from the numbers: it was not measured on a device. A crash that happens within a few taps on a fresh install points at a JS or native exception, not jetsam.

Smallest mitigations, none implemented: (1) add `&& !paused` to `withOverlays` (`src/ui/hudhud.tsx:1094`) so a covered screen keeps only its two pose images (he must then re-show overlays on focus, which needs a look on the `/dev/bird` bench); (2) export the mascot frames at 512×512 (he is drawn at 170–190 pt, 510–570 px at 3x): 121 MiB becomes 54 MiB; (3) emblems at 192–256 px for the grid.
# Static sweep: assets, native modules, native calls

Scope: classes 2, 3 and 5 of the crash sweep, read against `node_modules` at the installed versions (Expo SDK 58.0.25, React Native 0.88.1). Nothing was run on a simulator or device.

**Result: no proven crash in these three classes, so no fix commits.** Every item below is "safe" or "unhandled rejection only", with the library line that says so. The crash the owner sees is therefore more likely a render error (class owned by the routes sweep), a colour value (colours sweep) or something only a device shows; see "Not proven" at the end.

## How React Native 0.88 treats an unhandled promise rejection in release

Proven from source: it is silent, not fatal.

- `node_modules/react-native/Libraries/Core/polyfillPromise.js:25-35`: with Hermes promises, `enablePromiseRejectionTracker` is called only inside `if (__DEV__)`. In release no tracker is installed.
- `node_modules/react-native/Libraries/Promise.js:17-21`: the same `__DEV__` guard for the non-Hermes polyfill.
- `node_modules/react-native/Libraries/promiseRejectionTrackingOptions.js:50-58`: even in development it reports with `isFatal` false.

A synchronous throw in render, an effect, a timer or a native event callback goes to `ErrorUtils`' global handler (`Libraries/Core/setUpErrorHandling.js:24-35`) as fatal, and in release `ExceptionsManager.js:122-132` hands it to native, which ends the app.

## 2. Assets and imports excluded from the build

Script: `/private/tmp/claude-501/-Users-yousef-Projects-hifz-app/45c02501-e0a2-4faf-8f36-f845c0680a0d/scratchpad/check-imports.mjs` (not in the repo). It reads every tracked non-test `.ts/.tsx/.js` under `src/` and `assets/` (217 files), resolves every `import`, `export … from`, `require()` and `import()` specifier (2041, of which 276 name an asset or JSON file) through the `@/` alias and relative paths, and compares the result **byte for byte** with `git ls-files`, so a path that only works on macOS's case-insensitive disk is reported.

| Check | Verdict |
| --- | --- |
| Imports into `/docs`, `/scripts`, `/supabase`, `/site`, `/design`, `/images`, `/.claude`, `/.vscode` | safe: 0 found |
| Imports of a `*.test.ts` from app code | safe: 0 found |
| Imports of a file that is untracked or git-ignored | safe: 0 found; `git ls-files -o -i --exclude-standard -- src assets` is empty |
| Case mismatch between a specifier and the tracked path | safe: 0 found |
| Every `require('…png/jpg/webp/wav/json/ttf')` and static JSON import | safe: all 276 resolve to a tracked file with exact case |
| Non-literal `require(variable)` | safe: none in `src/` |
| Tracked files under `src/` or `assets/` that another `.easignore` pattern would drop (`example`, `dist/`, `*.key`, `*.pem`, `*.orig.*`) | safe: `git ls-files -c -i --exclude-from=.easignore` lists only the eight folders and test files |
| `app.json` paths: `icon.png` (twice), `android-icon-foreground.png`, `android-icon-monochrome.png`, `favicon.png`, `splash-icon.png` (twice) | safe: all tracked |
| `src/lib/testing.ts`, `src/lib/testing-sim.ts` (not excluded) | safe: no app file imports either; they import only `@/data/quran` and `@/lib/*` modules that ship |
| `tsconfig.json` aliases | `@/*` and `@/assets/*` only; `@/assets/` is not used in `src/` |
| `.env.local` | excluded by `.easignore` (`.env*.local`), so the build's Supabase values come from `eas.json` `env`, present in all three profiles |

There is no `babel.config.js` or `metro.config.js`, so nothing custom changes resolution.

## 3. Native modules

### Packages imported in `src/` versus `package.json`

Every bare package imported from non-test code is a direct dependency: `@supabase/supabase-js`, `expo`, `expo-apple-authentication`, `expo-application`, `expo-audio`, `expo-constants`, `expo-crypto`, `expo-device`, `expo-file-system`, `expo-font`, `expo-haptics`, `expo-image`, `expo-image-manipulator`, `expo-image-picker`, `expo-keep-awake`, `expo-linking`, `expo-notifications`, `expo-router`, `expo-sharing`, `expo-splash-screen`, `expo-sqlite`, `expo-status-bar`, `expo-symbols`, `expo-web-browser`, `react`, `react-native`, `react-native-safe-area-context`, `react-native-svg`, `react-native-view-shot`. None is only transitively present.

Installed and linked natively but never imported in `src/`: `@expo/ui`, `expo-glass-effect`, `expo-localization`, `expo-system-ui`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-worklets`, `react-native-screens` (used by the router). So there is no `@expo/ui` or glass-effect availability gate to get wrong, and `expo-store-review` and `expo-secure-store` are not installed.

### Config plugins

Packages that ship `app.plugin.js`, and whether `app.json` lists them:

| Package | In `plugins` | Needed on iOS |
| --- | --- | --- |
| expo-router | yes | required |
| expo-splash-screen | yes | required |
| expo-sqlite | yes | optional (build flags only) |
| expo-apple-authentication | yes, plus `ios.usesAppleSignIn: true` | required for the entitlement |
| expo-audio | yes (`microphonePermission: false`) | optional; no recording is done, so no microphone string is needed |
| expo-notifications | yes (`enableRemoteNotifications: true`) | required for `aps-environment` (`plugin/build/withNotificationsIOS.js:52-56` writes it; EAS sets production at signing). CLAUDE.md still says `false`; the file is `true`, which is what `src/state/push.tsx` needs |
| expo-sharing | yes | optional |
| expo-image-picker | yes (photos string set, camera and microphone off) | required for the photo usage string |
| expo-localization | yes | optional, and the package is not imported |
| expo-asset | yes | optional |
| expo-font | no | optional: fonts load at run time through `useFonts` (`src/app/_layout.tsx`) |
| expo-web-browser | no | optional: the plugin is Android only (`plugin/build/withWebBrowserAndroid.js`) |
| expo-file-system | no | optional (file-sharing flags) |
| expo-image | no | optional |
| expo-status-bar, expo-system-ui | no | optional (Android, or no-op) |

`ios.infoPlist.NSPhotoLibraryAddUsageDescription` is present, so "Save Image" from a share sheet cannot end the app for a missing usage string.

### `npx expo-doctor`

19 of 20 checks pass. The one failure is version drift, all within SDK 58:

```
⚠️ Minor version mismatches
expo-web-browser  ~58.1.0   58.0.8
🔧 Patch version mismatches
@expo/ui          ~58.0.29  58.0.28
expo              ~58.0.26  58.0.25
expo-file-system  ~58.0.14  58.0.13
expo-router       ~58.0.32  58.0.31
expo-sqlite       ~58.0.18  58.0.17
jest-expo         ~58.0.15  58.0.14
```

### `npx expo install --check`

Same seven packages, "Found outdated dependencies". Not changed here: `package.json` and the lock file are shared. In a standalone build the native and JavaScript halves of each package are the same installed version, so this drift is not itself a crash; `npx expo install --fix` before the next build is still the right step.

### `eas.json` and Supabase at import time

- All three profiles set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` (a publishable key). `production` has `autoIncrement`; there is no `channel`, and `expo-updates` is not installed.
- `src/lib/supabase.ts:44-61`: with either value missing, `supabaseConfig` returns null (`src/lib/account.ts:17-30`, the `new URL` in a try) and `create()` returns null at line 67 before touching anything. Safe when absent.
- When present: `createClient` at line 69 runs at import. `storage: globalThis.localStorage` is installed by `expo-sqlite/localStorage/install`. The same code runs in Expo Go with the owner's `.env.local`, so this path is not release-only.
- `src/lib/supabase.ts:80`: the `AppState` listener only starts two promises with `void`. Safe.

## 5. Native calls without a catch

Verdicts: **safe** (cannot throw synchronously, or is inside a try), **rejection only** (a promise may reject unhandled, which is silent in release as shown above).

| Where | What | Verdict | Evidence |
| --- | --- | --- | --- |
| `src/state/push.tsx:35-42` | `getExpoPushTokenAsync({ projectId })`, `supabase.rpc` | safe: both call sites add `.catch` (lines 66, 68) | a missing entitlement or project id rejects |
| `src/state/push.tsx:68` | `addPushTokenListener` in an effect | safe | `expo-notifications/src/TokenEmitter.ts:43-48` only adds a listener |
| `src/state/push.tsx:78-87` | received listener: `readPush`, then `.catch` on each refresh | safe | `readPush` (`src/lib/push.ts:24-30`) accepts any value |
| `src/state/push.tsx:108`, `src/state/reminders.tsx:147` | `clearLastNotificationResponse()` inside a native event listener, no try | safe on iOS | throws only when the native function is missing (`NotificationsEmitter.ts:155`); it exists (`ios/ExpoNotifications/Notifications/Emitter/EmitterModule.swift:30`) |
| `src/state/push.tsx:116`, `src/state/reminders.tsx:156` | `getLastNotificationResponse()` in an effect, no try | safe on iOS | `NotificationsEmitter.ts:122`; native returns a stored dictionary or nil (`EmitterModule.swift:26`); payload parsing is in a try (`utils/mapNotificationResponse.ts`) |
| `src/state/push.tsx:111`, `src/state/reminders.tsx:150` | `router.navigate` | safe: in a try | |
| `src/lib/push-device.ts:19-28` | `unregister_push_device` | safe: try, with a four-second race | |
| `src/state/reminders.tsx:18` | `setNotificationHandler` at module scope | safe | `NotificationsHandler.ts`: only subscribes; the handler body is in a try |
| `src/state/reminders.tsx:44-49` | `getPermissionsAsync` on launch and each foreground | safe: `.catch` | |
| `src/state/reminders.tsx:55-63` | `requestPermissionsAsync` | safe: try | |
| `src/state/reminders.tsx:76-90, 125` | `getAllScheduledNotificationsAsync`, cancel, schedule | safe: the chain ends in `.catch` | trigger `{ type: DATE, date: number }` is valid (`scheduleNotificationAsync.ts:178-203`); a wrong shape would reject, not throw |
| `src/state/account.tsx:192` | `AppleAuthentication.isAvailableAsync()` | safe: `.catch` | |
| `src/ui/sign-in.tsx:87` | `AppleAuthenticationButton` | safe: drawn only when `appleAvailable` | |
| `src/state/account.tsx:301-327` | `signInAsync`, nonce (`Crypto.getRandomBytes`, `digestStringAsync`) | safe: one try | |
| `src/state/account.tsx:330-352` | `WebBrowser.openAuthSessionAsync`, `Linking.createURL` | safe: one try | |
| `src/state/account.tsx:281-282` | `Linking.getInitialURL`, `addEventListener('url')` | safe: both `.catch` | |
| `src/state/account.tsx:548` | `new File(uri).bytes()` | safe: try | |
| `src/ui/sound.ts:52` | `setAudioModeAsync` at launch | safe: an `async` function (`expo-audio/src/ExpoAudio.ts:498`), `.catch` added | |
| `src/ui/sound.ts:54-65` | `createAudioPlayer` × 19 | safe: try per sound | `ExpoAudio.ts:405-442` |
| `src/ui/sound.ts:58-60` | `playbackStatusUpdate` listener calls `seekTo` | safe | `seekTo` is an `AsyncFunction` (`ios/AudioModule.swift:300`): it returns a promise, and `.catch` is added |
| `src/ui/sound.ts:81-97` | `player.playing`, `currentTime`, `play()` | safe: try; skipped unless `AppState.currentState === 'active'` | players are never released, so none is used after release |
| `src/ui/core.tsx:29-36` | haptics | safe: `.catch` on each; native runs on the main actor (`expo-haptics/ios/HapticsModule.swift:7-30`) | |
| `src/lib/appearance.ts:34-48` | `openDatabaseSync` + `getFirstSync` + `closeSync` at import, before `SQLiteProvider` | safe: try/finally/catch | see the note below |
| `src/lib/appearance.ts:51-58` | `Appearance.setColorScheme('unspecified')` at module scope | safe | accepted value (`react-native/src/private/specs_DEPRECATED/modules/NativeAppearance.js:17`, `Libraries/Utilities/Appearance.js:113-125`) |
| `src/lib/appearance.ts:71` | `reloadAppAsync` | safe: `.catch` | |
| `src/state/backup.tsx:98-124`, `src/components/invite.tsx:35-60`, `src/components/group-khatm.tsx:35-48` | `localStorage` (synchronous SQLite) | safe: each in a try | `expo-sqlite/src/WebStorage.ts` methods are synchronous and can throw, hence the tries |
| `src/state/backup.tsx:93` | `Crypto.getRandomBytes(16)` in an effect, no try | safe on iOS | `expo-crypto/src/Crypto.ts:28-48`: throws only when the native function is missing; `SecRandomCopyBytes` failing is the only native throw |
| `src/state/backup.tsx:193-207`, `src/state/social.tsx:235-242` | engine and uploader `flush`/`poke` from effects and `AppState` | safe | `src/lib/social/uploader.ts`: `attempt` wraps `run` in a try; `flush` and `poke` never throw |
| `src/app/recite.tsx:117-119`, `src/app/read.tsx:96-98`, `src/app/focus.tsx:125-127` | `activateKeepAwakeAsync`, `deactivateKeepAwake` with `.catch` | safe | both are `async` (`expo-keep-awake/src/index.ts:81, 93`), so `.catch` exists; native `deactivate` of a tag never activated just removes it from a set (`ios/KeepAwakeModule.swift:19-25`) |
| `src/ui/share-card.tsx:88-110` | `captureRef`, `Share.share`, `Sharing.shareAsync` | safe: every await in a try | |
| `src/app/streak.tsx:163-180` | `captureRef`, `Share.share` | safe: try, and the fallback has `.catch` | |
| `src/components/photo-pick.ts:16-35` | image picker and manipulator | safe: one try | |
| `src/components/export-data.tsx:36-56` | `new File`, `file.create`, `file.write`, sharing | safe: one try (the synchronous `create` is inside it) | |
| `src/components/open-link.ts` | `openBrowserAsync`, `Linking.openURL` | safe: try, `.catch` | |
| `src/ui/email-auth.tsx:253, 257`, `src/app/announce.tsx:85`, `src/app/group-find.tsx:131`, `src/app/announcements.tsx:132` | links | safe: `.catch` | |
| `src/components/reminders-sheet.tsx:61` | `void Linking.openSettings()` | rejection only | no `.catch`; silent in release |
| `src/app/_layout.tsx` (module scope) | `SplashScreen.preventAutoHideAsync()` | rejection only | no `.catch`; silent in release |
| `src/constants/app.ts`, `src/state/push.tsx:29-33` | `Constants.expoConfig`, `Application.native*`, `Device.*` | safe: every read is optional-chained with a fallback | |
| `src/state/store.tsx:640-655` | launch `hydrate` | safe: try, failure shown by `StartupError` | |
| `src/state/store.tsx:664-705` | `AppState` listeners and the midnight timer | safe: only `setNow` and promises with `.catch` | |
| `src/lib/db.ts:28-63` | `migrate` on a fresh install | safe: a rejection reaches `SQLiteProvider`'s `onError`, which `_layout` shows | version 1 creates four tables; nothing reads before it |
| `src/components/active-clock.ts:23-28`, `src/ui/hudhud.tsx:515-529`, `src/components/motion.tsx:16-37`, `src/ui/sheet.tsx:37-38` | `AppState`, `AccessibilityInfo`, `Keyboard` listeners | safe: state setters only | |

### The appearance read and the provider's database

`openDatabaseSync(DATABASE_NAME)` in `src/lib/appearance.ts:37` runs at import, before `SQLiteProvider` mounts, and is closed in the `finally`. In expo-sqlite's native module a second open of the same path and options returns the cached connection with its reference count raised (`ios/SQLiteModule.swift:132-135`), and a close only closes the connection when the count reaches zero (`closeDatabaseIfNeeded`, lines 345-362). So even if the two overlapped, closing one handle would not close the other. The lock they share is an `NSRecursiveLock` (line 19), so the nested locking in `closeDatabase` cannot deadlock.

## Not proven: for a device or simulator walk

These are inferences, not findings from library source.

1. **Memory from full-size art (low to moderate).** Bundled PNGs decode to 305 MB if all were on screen: `assets/mascot` 54 frames at 768×768 (2.3 MB each, 122 MB together), `assets/emblems` 114 at 360×360 (56 MB), `assets/art` up to 1024×1024 (4 MB each). In release, local assets load through `imageNamed:` (`react-native/React/Base/RCTUtils.mm`, `RCTImageFromLocalAssetURL`) at full size, where a development build streams them from Metro and decodes at the view's size. The native stack keeps earlier screens mounted, each with its own bird frames. Walk: Today → Quran → a juz → Collection (114 emblems) → You → Streak → Milestones, repeated several times, watching memory in Xcode's gauge or for a jetsam report (`JetsamEvent-*.ips` in Settings → Privacy → Analytics Data).
2. **Paths that only a real phone takes.** `Device.isDevice` true opens real share sheets (`src/ui/share-card.tsx:82`, `src/components/export-data.tsx`), and a signed-in phone with notifications allowed registers a push token (`src/state/push.tsx:54-70`). All are guarded, so a failure here should be a message, not a crash. Walk: Streak → Share; Settings → Export your data; sign in, allow reminders, background and reopen.
3. **Device locale and calendar.** 29 `toLocaleDateString`/`toLocaleTimeString` calls use the phone's locale (`src/app/history.tsx:53-56`, `src/app/streak.tsx:98-133`, `src/app/goals.tsx:24` and others). A phone set to Arabic or to a non-Gregorian calendar gets different strings than a simulator in English. Not known to throw; worth one walk of History, Streak and Goals with the owner's region settings.
# Static sweep: routes, `__DEV__` paths, sparse data

Read from the worktree at `ffb2622` plus `node_modules` (expo-router 58.0.31, react-native 0.88.1). Nothing was run on a device or simulator.
`npx expo lint`: clean (also `eslint src` with `react-hooks/rules-of-hooks` forced to error: no findings). `npm run typecheck`: clean.

**No uncaught JS throw was proven in either class, so no commit was made.** Three defects were proven by reading that are not throws but would look like "the app restarted" or "the tap did nothing" on a phone; they are listed first in section 6.

## 4. `__DEV__`-guarded paths

| Site | Verdict | Evidence |
| --- | --- | --- |
| `src/app/dev/_layout.tsx:9` (`if (!__DEV__) return <Redirect href="/" />`) | safe | `node_modules/expo-router/build/link/Redirect.js`: `router.replace` runs inside `useFocusEffect` wrapped in `try/catch` (`console.error` only); it returns `null`, no navigator is rendered, so no `dev/*` child mounts. `/` is Today, which never redirects: no loop. `hudhud://dev/bird` in release lands on Today. |
| `src/app/dev/{invite,cards,backup,goals,moments}.tsx` own `if (!__DEV__) return <Redirect>` | safe | Never reached in release (the layout returns first); the returns come after all hooks (lint clean). `dev/bird.tsx` and `dev/arabic.tsx` have no guard of their own and rely on the layout: fine. Route modules are still evaluated at launch; none throws at module scope (the app launches). |
| `src/app/+not-found.tsx`, `src/app/auth/callback.tsx`, `src/app/friends.tsx` | safe | Each is one `<Redirect>` to a route that exists (`/`, `/account`, `/community`) and that does not redirect back. |
| `src/state/social-screen.tsx:204` (`preview = __DEV__ && … ? … : null`) | safe | Release: `preview` is null, `usePreview(null, …)` returns null from its `useMemo` (hooks still run in the same order), and the function falls through to the real account/social values. `me` is null-checked by every reader found (`screen.me?.id`, `me ? … : []`). |
| `src/app/account.tsx:45`, `:209`, `src/app/account-delete.tsx:31`, `src/components/account-preview.ts` | safe | Release takes `real` / `previewing = false`; `previewOf` is never called. |
| `src/app/_layout.tsx:102` (`dev = __DEV__ && pathname.startsWith('/dev')`) | safe | Release: `false`; onboarding gates as written. |
| `src/components/reminders-sheet.tsx:101` ("Test in 1 minute") | safe | Release renders nothing there. `push.settings![row.key]` at :92 is inside `push.settings ? … : null`. |
| `src/ui/bird.tsx:326`, `:556`, `src/ui/avatar.tsx:28` | safe | Dev-only `console` calls. |
| `process.env.EXPO_PUBLIC_SUPABASE_URL` / `_KEY` (`src/lib/supabase.ts:48-50`) | safe | Both are set for the `production` profile in `eas.json`. If absent, `supabaseConfig` returns null and `supabase` is null; every use found is guarded (`if (!supabase …)`, `supabase?.`), and `supabase!` at `src/state/account.tsx:179` is only reached from `AccountProvider` after `if (!supabase) return …`. In release `http:` URLs are refused (`supabaseConfig(env, __DEV__)`), `https:` passes. |
| Every literal route target (`router.push/replace/navigate`, `pathname:`, `to:`, `routeOfPush`, reminder `url: '/'`) | safe | Each one names a file under `src/app/`. The only casts near navigation are `router.navigate(x as '/')` in `src/state/push.tsx:111` and `src/state/reminders.tsx:150`, both inside `try/catch`. |

## 6. Throws in render for sparse data

### Proven by reading, not throws (no fix committed: outside "proven crash", and the fix touches two providers)

1. **Signing in or out remounts every screen.** `src/state/backup.tsx:130-136` and `src/state/social.tsx:152-158` return `<BackupContext value={OFF}>{children}</BackupContext>` / `<SocialContext value={UNAVAILABLE}>{children}</SocialContext>` when signed out and `<SignedIn key={userId}>{children}</SignedIn>` when signed in. The element type at that position changes, so React unmounts and remounts everything beneath: `SocialProvider`, `Gate`, the root `Stack` and every mounted screen, or `Onboarding`. expo-router keeps the navigation state in the container (`useNavigationBuilder.js`: "Navigation state is created globally now"), so the same routes come back, but all component state is lost. This only happens on a real sign-in (Apple and Google only work in a real build). Consequences read from the code:
   - `src/components/backup-sign-in.tsx` (`HaveAccount`, onboarding's "I have an account"): `open` resets to false the moment the sign-in succeeds, so its modal closes before "looking → Restore your progress?" can show.
   - `src/app/recite.tsx:201` / `src/app/read.tsx:147` (`AskFlow` → `AccountOffer`): signing in from the offer after a recitation remounts `recite` on the same `?task=`; the screen opens again on the passage step of the task just completed.
   - `src/app/account-delete.tsx:36-48`: after a successful delete the user becomes null, the screen remounts, `done` is false again, and it shows the signed-out line instead of "Account deleted".
   - Any timer, typed text or open sheet on any mounted screen is lost.
   - Patch shape: keep `children` at a stable position in both providers, e.g. `<XContext value={signedIn ? published : OFF}>{signedIn ? <Engine key={userId} publish={setPublished} /> : null}{children}</XContext>`, with the engine rendering nothing and publishing its value from a layout effect.
2. **A sheet opened from another sheet may never appear** (inferred for UIKit, read for RN). `src/ui/sheet.tsx:28-56` keeps a closing sheet's `Modal` visible for 220 ms; the next sheet's `Modal` becomes visible in the same commit. `node_modules/react-native/React/Fabric/Mounting/ComponentViews/Modal/RCTModalHostViewComponentView.mm:153-186` presents from `[self reactViewController]` (the screen's controller, which is still presenting the first modal) and sets `_isPresented = YES` whether or not UIKit accepted the presentation; it never retries. Sites: `src/app/goals.tsx` (New goal → Which surah / Which juz / How much → By when; goal → Move the date), `src/app/class.tsx:76-77`, `src/app/group.tsx` and `src/app/friend.tsx` (More → Leave / Report / Remove / Block), `src/app/group-find.tsx` (group → Report). Not a throw; a dead tap. For the native sweep to confirm on a device.
3. **Today's art can get a negative size** (`src/app/(tabs)/index.tsx:349-364`): `size = art - cut`, with `art = min(268, width*0.92, height*0.22)` on a phone shorter than 700 pt and `cut` up to 24 + 48 + 102 (a `then` line, marks, text at 1.6×). iPhone SE at the largest text sizes gives about −27 for `Art size` and the art box's `height`. Consequence not verified in library source (Yoga normally ignores a negative dimension): unproven.

### Route params

| Site | Verdict | Evidence |
| --- | --- | --- |
| `src/app/juz/[juz].tsx:97`, `src/app/friend-juz.tsx:57` (`Math.min(30, Math.max(1, Number(param) \|\| 1))`) | safe for `abc`, `0`, `31`, `99`, arrays; **unproven for a fraction** (`hudhud://juz/1.5`) | Non-numbers and arrays give 1; out of range is clamped. `1.5` passes through: `juzRange(1.5)` is `{ start: undefined, end: NaN }` (`src/data/quran.ts:52-55`); followed by hand it draws juz 1's rows with NaN ranges rather than throwing, but not every helper was traced. `Math.trunc` would close it. Deep link only. |
| `src/app/recite.tsx:88-150`, `src/app/focus.tsx:171-216` (`task` missing, unknown, array, completed) | safe | `plan.find` gives undefined → "This task is no longer in the plan", after all hooks. A completed id opens the screen; `completeTask` then resolves null → `router.back()`. |
| `src/app/read.tsx:63-110` (no khatm) | safe | `plan` is null → "No khatm going", after all hooks. |
| `src/app/khatm.tsx:46` (no khatm) | safe | Start page; `outlook.suggest!` at :103 sits inside `late && outlook.suggest`. |
| `src/app/friend.tsx`, `group.tsx`, `group-settings.tsx`, `class.tsx`, `class-report.tsx`, `student.tsx`, `assign.tsx`, `check.tsx`, `announce.tsx`, `announcements.tsx` (no id, array id) | safe | Each uses `typeof params.x === 'string' ? params.x : ''`; an empty id reads as "not here / not a member" through `Loaded`. `data.view!` (`class.tsx:101,119,237`, `class-report.tsx:76`, `student.tsx:67`) and `find(...)!` (`student.tsx:71`) are reached only through a parent that has just checked the same condition, and the parent re-checks on every refresh. |
| `src/components/invite.tsx:109-150` (`join/[code]`, `add/[code]`) | safe | `inviteOf(kind, string or null)`; no invite → "Link not valid". All hooks precede the early returns. `router.dismissTo` and `router.push` are in `try/catch`. |
| `src/app/collection.tsx:32-33` (`?surah=abc`, `999`) | safe | Falls back to `earned[0]?.surah \|\| emblems[0].surah`, then `emblems.find(…) ?? emblems[0]`; `emblems` always has 114 entries. |
| `src/app/goals.tsx:47-63` (`?id=` unknown or array, `?add=`) | safe | Unknown id → `goals.find` undefined → the sheet stays closed. |
| `src/app/history.tsx:80-96` (`?day=` / `?week=` garbage) | safe, inferred | A bad key gives an Invalid Date; `Array.from({ length: NaN })` is empty. `toLocaleDateString` on an Invalid Date returns "Invalid Date" in Hermes (from memory of Hermes' Intl date path; the Hermes source is not in `node_modules`). In-app callers always pass real day keys. |
| `src/app/legal.tsx` | safe | Takes no params. |

### Empty and sparse data

| Site | Verdict | Evidence |
| --- | --- | --- |
| `src/app/(tabs)/index.tsx:91-108` (`pages`, `page = pages[min(index, len-1)]`) | safe | Every branch was followed (no plan, rest day, reading only, no khatm, all skipped, read logged with no khatm): `pages` is never empty. A stale `index` past the end is clamped. No `FlatList`, `scrollToIndex` or `initialScrollIndex` anywhere outside `dev/arabic` and `memorized-picker` (plain `FlatList`, no index scrolling). |
| `src/app/(tabs)/journey.tsx:54-67` (`all.get(juz)!`, `section[0]`) | safe | `all` is built from the same `order`; five sections of six always. |
| `src/app/week.tsx:44-54` (`days[chosen]`, `Math.max(15, ...)`) | safe | `forecast` always returns today first; `top` is at least 15. `read.range!` at :183 is behind `readOf`. |
| `src/app/history.tsx:425-428` (`Math.max(...totals)`, `/ weeks.length`) | safe | `weeks` always has `TREND_WEEKS` (10) entries; `top` is at least 4. |
| `src/app/review.tsx:108-116`, `history.tsx:258`, `ui/filters.tsx`, `ui/data.tsx:289` (`flex: count`) | safe | Zero counts are filtered out or the block is behind `!empty`. |
| Level progress (`you.tsx:95`, `awards.tsx:66`, `review.tsx:156`, `ui/completion.tsx:77`), goal progress (`goals.tsx:136`), juz bars (`journey.tsx:137,170`) | safe | Each division is guarded (`x ? a / x : 0`). |
| `src/ui/data.tsx:36-41,153-155` (rings) | safe | `count = Math.max(parts.length, 1)`, `parts = Math.max(total, 1)`. |
| `src/ui/beads.tsx:13-24` | safe | `settings.streakGoal` defaults to 0 (`DEFAULT_SETTINGS`), `shown` is at least 3. |
| `settings.*.*` reads (`settings.days[i]`, `settings.speed.*`, `settings.goalJuz.*`) | safe | `readSettings` (`src/state/store.tsx:388-398`) spreads saved settings over `DEFAULT_SETTINGS` (and `speed` over the default speed) inside `try/catch`. `reminders`, `timeOfDay`, `mushaf` go through `readReminders`, `readTimeOfDay`, `mushafOf`. |
| `src/app/settings.tsx:70-76` (`pace[k].sure`) | safe | `paceView` fills all four kinds. |
| `src/lib/khatm.ts:204-219` (reading-day loops with no active day) | safe | Both loops stop at 4000 steps. |
| `JSON.parse` (16 sites) | safe | Each is inside `try/catch` or a tolerant reader. |
| Non-null assertions in `src/app`, `src/components`, `src/ui`, `src/state` (22 sites) | safe | Each one read: guarded on the line or by the caller (see the rows above; `juz/[juz].tsx:374` is behind `friendsAt.has`-style check on the same line, `:443` behind `heartTarget(target) ?`, `community.tsx:228` behind `?.unread ?`). |

### Hooks, navigation, engine features

| Check | Verdict | Evidence |
| --- | --- | --- |
| Rules of Hooks | safe | Lint clean. By reading: `recite`, `focus`, `read`, `khatm`, `account-delete`, `InviteScreen`, `Hero`, `TaskCard`, `HowWell`, `PlaceLine`, `Sheet` all call their hooks before any early return. State set during render (`Sheet`, `PlaceLine`, `history.tsx:91-97`, `goals.tsx:60-63`) is the guarded "derive from props" form. `SocialGate` and `Loaded` call their `children` as plain functions that use no hooks. |
| `router.*` during render | safe | Every call is in a handler, an effect or a `Redirect`. |
| `router.back()` with nothing behind (deep link into a screen) | safe | `router.js:219-226`: `back` enqueues `GO_BACK`; nothing throws when it is unhandled. Social screens use `leave()` (`canGoBack() ? back() : replace('/')`). |
| `router.*` before the navigator is ready | safe | `router.js:309-335` throws "The imperative router is unavailable before the first render has finished." until bound; the three launch-time callers (`components/invite.tsx:91`, `state/push.tsx:111`, `state/reminders.tsx:150`) are in `try/catch`. |
| `usePreventRemove` in `focus.tsx:189` | safe | `usePreventRemove.js`: throws only outside a screen; the callback receives `{ data, repeat }` as used. |
| `Intl.*`, `toSorted`, `findLast`, `structuredClone`, `Object.groupBy`, `replaceAll`, lookbehind, named groups, `v` flag | safe | None is used. In use: `toLocaleDateString/TimeString/String` with plain options, `.at(-1)` once (`read.tsx:356`, optional-chained), `padStart`, `localeCompare`, `normalize('NFD')`, `\p{L}\p{M}\p{N}` with the `u` flag at module scope in `src/lib/account.ts:184-191`. All of these already ran in Expo Go on the same Hermes, and a regex Hermes cannot compile fails the release build, not the launch. |
| Reliance on function or component names | safe | No `constructor.name`, `.type.name` or `displayName` logic. |

### For a simulator or device walk

1. Sign in (Apple, Google or email) from: onboarding's "I have an account"; the profile offer after a recitation; Account. Then sign out and delete the account. Watch for screens resetting (item 1 above).
2. Plan → Goals → Add a goal → A surah (then A juz, An amount) → By when → Set goal; open a goal → Move the date. Community: a class, group or friend → More → Leave / Report / Block. Find a group → a group → Report. Does the second sheet appear (item 2)?
3. iPhone SE with the largest accessibility text: Today with a "Relearn …, then …" task carrying a mark (item 3).
4. `hudhud://juz/1.5`, `hudhud://history?day=abc`, `hudhud://dev/bird`, `hudhud://nowhere`.
## Error boundary

Commit `29979b6` (worktree `agent-a60778ce9e5f6ab97`). Nothing was run on a device or simulator: the behaviour below is read from library source or inferred, and marked as such.

### Design

A render error is caught at three depths, nearest first. All three draw the same fallback (`AppError` in `src/components/app-error.tsx`).

| Layer | Where | Catches | Try again | Other button |
| --- | --- | --- | --- | --- |
| `ScreenError` | `export const unstable_settings = { screenErrorBoundary: ScreenError }` in `src/app/_layout.tsx` | Render/effect errors of any one leaf route (every screen, tabs included). Drawn in place of that screen, inside the navigator: the rest of the app stays mounted. | expo-router's `retry` | "Go back" when `router.canGoBack()` (imperative object, no hook) |
| `AppBoundary` (class) | in `RootLayout`, inside `TypeProvider`, around `StartupError` / `SQLiteProvider` → `StoreProvider` → `AccountProvider` → `BackupProvider` → `SocialProvider` → `Gate` (+ `BackupPrompts`) | The providers, `Gate`, `ReminderSync`, `PushSync`, `InviteCatcher`, `Onboarding`, `PendingInvite`, nested layout components such as `(tabs)/_layout`, and the `Stack` itself. Gets React's component stack (`componentDidCatch`). | resets its state, children mount afresh; a second failure shows the fallback again, nothing retries by itself | "Restart app" (`reloadAppAsync`) |
| `RootError` | `export { RootError as ErrorBoundary }` in `src/app/_layout.tsx` | `RootLayout` itself (`useScheme`, `useFonts`, theme) and anything that got past the two above, including a fallback that itself failed. | expo-router's `retry` | "Restart app" |

Outside render: `installErrorHandler()` (`src/lib/error-log.ts`, called once at module scope of `_layout.tsx`) wraps `ErrorUtils.getGlobalHandler()`: it records the error and then always calls the previous handler, in development and release alike. It changes nothing about what happens next.

### Library evidence (read from `node_modules`, expo-router ~58, react-native 0.88)

- The root layout is loaded like any route: `expo-router/build/global-state/useStore.js:77` `rootComponent = getQualifiedRouteComponent(routeNode)`.
- `expo-router/build/useScreens.js:191-245` (`fromImport`): when the module exports `ErrorBoundary`, its default component is wrapped in `<Try catch={ErrorBoundary}>` (lines 213-218). So the ROOT layout's export does cover errors thrown by the root layout component itself and everything it renders.
- Same function, lines 196, 206, 219-223: a layout's `unstable_settings.screenErrorBoundary` is put in `ScreenErrorBoundaryContext`; `useScreens.js:294` reads it and `:347-350` wraps the screen in `<Try>` only when `value.type === 'route'` (leaf routes, not nested layouts). The context is plain React context, so it reaches the screens of `(tabs)` too.
- `expo-router/build/views/Try.js:69-104`: a class with `getDerivedStateFromError` only (no `componentDidCatch`, so no component stack), hides the splash, passes `{ error, retry }`; `retry` clears the error state and re-renders the children. In development it lets only `MetroServerError` through.
- `expo-router/build/ExpoRoot.js:158-169`: the root component is rendered inside `NavigationContainer`, so navigation state survives a root-level retry (the same route is drawn again).
- `react-native/src/private/renderer/errorhandling/ErrorHandlers.js:59-74`: an uncaught render error is `handleException(error, true)` (fatal); one a boundary caught is `handleException(error, false)`. `Libraries/Core/ExceptionsManager.js:107-136`: in release a fatal goes to `NativeExceptionsManager.reportException` as fatal (the crash seen in TestFlight); a caught one is reported as not fatal.
- `react-native/Libraries/Core/setUpErrorHandling.js:25-35` installs the default global handler with `ErrorUtils.setGlobalHandler`; types in `react-native/src/types/ErrorUtils.d.ts:14-17` (`setGlobalHandler`, `getGlobalHandler`, callback `(error, isFatal?)`).
- `expo-sqlite/kv-store` → `build/Storage` (`getItemSync` / `setItemSync`, `Storage.d.ts:51,56`): the same store `expo-sqlite/localStorage/install` wraps (`build/WebStorage.js:1-25`), which `src/lib/supabase.ts` already uses. It is its own database file, so it works before `SQLiteProvider` mounts and when the app database is what failed.

### Development

Nothing is rethrown and nothing is hidden. A caught render error is reported by React Native with `isComponentError: true` (`ErrorHandlers.js:24-55, 69-74`), and `Libraries/LogBox/Data/parseLogBoxLog.js:311-317` gives every component error level `fatal`, which is LogBox's full red screen. So in development the red screen comes up over the fallback as before; dismissing it shows the fallback, which is also how to look at it. Errors outside render go to the previous global handler unchanged (red screen). The app never calls `LogBox.ignore*` (grep of `src/`).

### The last-error note

- Pure: `src/lib/last-error.ts` (`buildRecord`, `parseRecord`, `describeRecord`, `reportText`, `messageOf`, `firstLines`; message capped at 300 characters, 8 stack lines, 8 component-stack lines, 200 characters a line; any thrown value; malformed JSON → no record). Test: `src/lib/last-error.test.ts`, 15 tests.
- Storage: `src/lib/error-log.ts`, key `last_error` in the expo-sqlite key-value store, every access in try/catch. `recordError` also writes `[Hudhud] <message, source, route, time, stack, component stack>` with `console.error`. One error object is recorded once (a WeakSet), so a boundary and the global handler do not double up.
- Route: `Gate` calls `noteRoute(pathname)` while rendering (it already had `usePathname`), a module variable; the fallback uses no hook for it. Inferred, not proven: on the navigation that crashes, `Gate` re-renders before the new screen, so the route is the new one; if not, it is the page before.
- Shown: small, muted, selectable on the fallback (message, route, time); in About as a last selectable footnote "Last error: …" under a rule, only when one exists.
- Holds only the error's words, stack, route and time. A route can contain a parameter (a juz number, an invite code).

### Not covered

- Native crashes (a native module, memory, the watchdog): no JavaScript runs, nothing is recorded.
- Errors in event handlers, timers and other code outside render: recorded, then handled as before, so a fatal one still ends the app in release. The note survives for the next launch.
- Unhandled promise rejections (most `async` code): they do not go through `ErrorUtils`, so nothing is recorded. Not verified what release does with them in 0.88.
- A screen error has no component stack (the router's `Try` does not ask for one), only the JavaScript stack and the route. Whether release stacks are readable without source maps was not checked.
- A root-level or provider-level error that recurs on every retry leaves the reciter on the fallback ("Restart app" reloads the JavaScript; it cannot fix bad saved data).
- `unstable_settings.screenErrorBoundary` is marked unstable by expo-router: re-check on the next SDK.
- The fallback itself was never drawn (no simulator allowed here).

### Crash reporting

No SDK or dependency was added. Recommended next: yes, one is worth adding before a wider TestFlight, since the note here is one record on the tester's phone that someone has to read out, with stacks that need source maps to mean anything; Sentry through its Expo plugin (or EAS Observe, which the Expo tooling already exposes) gives symbolicated JS and native crashes with the route and release attached, which is the only way to see native crashes at all.

### Files

- `src/app/_layout.tsx` (exports, `AppBoundary`, `installErrorHandler()`, `noteRoute`)
- `src/app/about.tsx` (the last-error footnote)
- `src/components/app-error.tsx` (new: `AppError`, `RootError`, `ScreenError`, `AppBoundary`)
- `src/lib/error-log.ts` (new: storage, `recordError`, `readLastError`, `noteRoute`, `installErrorHandler`)
- `src/lib/last-error.ts`, `src/lib/last-error.test.ts` (new, pure)

### Checks

- `npm test -- --maxWorkers=2 src/lib/last-error.test.ts`: 15 passed.
- `npm run typecheck`: clean.
- `npx expo lint`: no output; `npx eslint` on the six files: exit 0.
