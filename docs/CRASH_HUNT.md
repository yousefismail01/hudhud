# Crash hunt: release build on the simulator

Started 2026-11-17. The owner's first TestFlight build "is crashing a lot" while clicking through pages. This log records a walk through a **Release** build on an iOS 27.2 simulator (`crash-walk`), signed out, as a local reciter.

`?preview=` fixtures are disabled in release, so signed-in screens (group, class, student, friend…) can only be opened signed out or without parameters here.

## Results

| Route / step | Result | Error and top frames | Cause | Fix |
| --- | --- | --- | --- | --- |
| Fresh install → onboarding (Memorize the Quran, nothing yet, every day, 30 → 35 min, date sheet "In 3 years", Commit) | ok | | | |
| Today: Why this? sheet, Hudhud tap, streak pill → Streak | ok | | | |
| Streak → "Share your streak" | **app froze** (no crash report; main thread never came back, app had to be killed) | main thread: `-[RCTActionSheetManager showShareActionSheetWithOptions:…]` → `-[UIActivityViewController viewDidLoad]` → `-[SFShareSheetSlotManager ensureConnectionEstablished]` → `xpc_connection_send_message_with_reply_sync` | The system share sheet waiting on its own XPC service in the simulator. The capture (`captureRef`) had finished and the JS thread was idle. Believed to be the simulator's share service, not the app: **must be tried on a real phone** | none |

## Not reached

(to fill)

## Memory

(to fill)

## Build notes

All from the worktree, with `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` exported (the public values in `eas.json`):

1. `npx expo prebuild -p ios --no-install` (2 s; it rewrites the `ios`/`android` scripts in `package.json`: `git checkout package.json` afterwards).
2. `cd ios && pod install` (51 s).
3. `xcodebuild -workspace Hudhud.xcworkspace -scheme Hudhud -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS=arm64 ONLY_ACTIVE_ARCH=YES` (1 min 55 s; React Native and Hermes come prebuilt).
4. `xcrun simctl install <udid> ios/build/Build/Products/Release-iphonesimulator/Hudhud.app`, `xcrun simctl launch <udid> com.hudhudapp.ios`. The scheme is `hudhud://`.

`ios/` is git-ignored and was removed at the end.

**Driving the UI.** No `idb`, `axe` or `cliclick` on this machine, and AppleScript has no Accessibility permission; the Expo MCP automation tools need a dev server, so they do not reach a release build. A throwaway XCUITest bundle (kept outside the repository, in the session scratchpad) was used instead: it attaches to `com.hudhudapp.ios` by bundle id, reads commands from a file (tap by accessibility label, tap at a point, drag, type, dump the accessibility tree) and never waits for the app to be idle (Hudhud never is: the bird always moves). Liveness is the app's pid in `launchctl list`; memory is `footprint <pid>` on the host.

## 2026-11-17 (evening): idle and navigation on build 1.0.3

The owner, on 1.0.3: crashes "after moving from page to page", then "the app is just sitting here and it crashed" (untouched). Reproduced on tag `v1.0.3` (`a6f6236`): a Release build on the iPhone 17 simulator (iOS 26.2), signed out, with a set-up database copied in (Juz 29–30 memorized, nothing recited), and a dev build in Expo Go beside it.

**No crash was reproduced**: no `Hudhud-*.ips` in `~/Library/Logs/DiagnosticReports`, the pid never changed, and the dev build showed no red box and no repeating warning. What was found is below.

### Idle (Release, footprint every 30 s)

| Screen, untouched | Time | Footprint | Hermes heap (untagged VM_ALLOCATE) | Reading |
| --- | --- | --- | --- | --- |
| Today | 20 min | 308 → 374 MB (+28 in the first 2 min, then steps of 11–13 MB, flat at 373–374 for the last 5.5 min) | 16 → 28 MB, then flat | The steps are ImageIO (77 → 102 MB): Hudhud's frames decoded the first time each peek or pose shows. Bounded by the mascot set (54 frames at 768 px, about 121 MB). Threads 52–53 throughout; open files 1208 → 1227. Not a leak. |
| Quran tab | 3 min | 362 MB flat | flat | — |
| You | 4 min | 388 → 404 MB (one step) | flat | a pose's frames |
| Juz 30 path | 6 min | 484 → 496 MB (2 MB/min) | 30 → 36 MB | +80 MB on opening (ImageIO and CoreAnimation 8 → 45 MB: banners and nodes). The heap climb stopped once the walk below began (it plateaus around 155–170 MB). |
| Today again, fresh launch, with the sheet fix below | 10 min | 295 → 298 MB (0.3 MB/min, flat for the last 5 min) | 15 MB throughout | Flat. The first Today run is less clean: at 22:01 the app was found on the You tab without this walk having moved it, so another session probably touched that simulator during it. |

The log stream for the process was quiet while idle except one burst of about 450 CoreAudio `HALC_ProxyIOContext` Pause/ResumeIO lines over a minute (21:48), with no sound asked for; nothing repeated after it. In the dev build, Metro printed only the two Expo Go notification warnings at launch over 20 idle minutes.

Idle timers read against this: Hudhud's breath, sway and bounce rebuild one native-driven sequence per cycle and stop it on cleanup; blink and fidget timers are cleared; the wing and wave loops are stopped; `later()` keeps timer ids in an array that only grows (a few integers a minute, harmless). The store's midnight timer re-arms once a day; the social and backup uploaders back off to 10 minutes and stop when signed out. None reschedules itself faster than that.

### Navigation (Release, deep links in quick succession)

| Walk | Result | Footprint |
| --- | --- | --- |
| 37 routes a round (every stack route, tabs, `juz/1`, `juz/29`, `juz/30`, `recite`, `read`, `goals?add=1`, the social routes signed out), 9 rounds at 1.0–1.2 s | ok | 496 → 835 MB; Hermes heap 36 → 172 MB |
| Each of settings, `juz/30`, week, collection, goals, history alternated with You, 20–30 times each | ok | heap 170 → 158 → 166 → 162 → 158 → 158 → 154 MB: no screen leaks on its own; the heap had grown to its working size and stays there |
| 6 × background (Settings app) and back | ok | 785 → 681 MB (iOS trimmed it in the background) |
| After the fix: 3 rounds at 0.8 s, 2 rounds at 0.3 s (links landing mid-animation) | ok | 599 → 732 MB |

The simulator inflates the figures (`__DATA_CONST` alone is 121–130 MB here, most of it shared on a phone). Still, after a long walk the app holds 210 MB of decoded images, a 150–170 MB JS heap and 50–70 MB of CoreAnimation. **That is the likeliest reading of "it crashed while sitting there" if the phone locked or another app came forward**: iOS ends large suspended apps first, and an app ended in the background reopens at its splash, which looks like a crash. That writes a `JetsamEvent-*.ips` on the phone (Settings → Privacy & Security → Analytics & Improvements → Analytics Data), not a `Hudhud-*.ips`. Not proven: no phone was measured.

### Found and fixed

| Route / step | Result | Error and top frames | Cause | Fix |
| --- | --- | --- | --- | --- |
| `hudhud://goals?add=1` (the "New goal" sheet up), then `hudhud://settings`; also seen after the goals screen had left the stack | the sheet stayed over Settings, and over whatever came next, after its own screen was gone | none (no throw, no native exception logged) | `Sheet` is a React Native `Modal`, presented over the whole window. Its `visible` followed only the screen's state, so a sheet left open when another route was pushed (a link, a notification's or reminder's tap, a pending invite, a row that navigates while its sheet closes) stayed on top of the new screen, and outlived its screen when that was removed. UIKit then has a modal from a dead screen presenting over a live stack: the "chained native modals" class the sheet gate was added for. | `src/ui/sheet.tsx`: a sheet is shown only while its screen is focused (`IsFocusedContext`, which includes the parents' focus; `true` outside a navigator, so the root's backup sheets are unchanged). It closes as its screen is covered (holding the sheet gate as any closing sheet does) and rises again on return. Verified: the same steps leave Settings clear, and closing Settings brings the goals sheet back. No pure part to test. |

### Not reproduced / not reached

- A crash of any kind, idle or navigating, in Release or dev. The owner's phone may differ by: being signed in (backup, social sync and the Supabase token refresh run; here signed out), real notifications and push, a real share sheet, an older or fuller phone (less memory), a larger history.
- **Ask the owner for**: Settings → About → "Last error" (the app's own note of the last JavaScript error, fatal or caught: present means a JS throw, with its route and stack; absent means native or memory), and any `JetsamEvent-*.ips` or `Hudhud-*.ips` from Analytics Data around the time of each crash.
- Taps on rows inside sheets, the recite flow to completion and the moments were not walked here (one tap costs 20 s through the driver); earlier walks in this file covered them.

### Notes for the next walk

- The Expo MCP tunnel connects (`EXPO_UNSTABLE_MCP_SERVER=1` with `npx expo start`), but its automation refuses to pick a device while more than one iOS simulator is booted and falls back to Android. Its bundled XCUITest driver works directly: `new AutomationIos({ appId, deviceId })` from `node_modules/expo-mcp/dist/automation/AutomationIos.js` (`tapAsync`, `tapByTestIDAsync`, `takeFullScreenshotAsync`), about 20 s a call.
- `simctl openurl` while the app is in the foreground opens the route with no "Open in Hudhud?" prompt; from the background it asks.
- Midway the shared `node_modules` changed under the worktree (`expo-sqlite/ios/NativeDatabase.swift` at 22:17, another agent) and the native Release build stopped compiling (`cannot find 'exsqlite3_exec'`). The fixed JavaScript was checked by exporting the bundle (`npx expo export:embed`), compiling it with the Pods' `hermesc` and swapping it into the earlier `.app`.

## 2026-11-17 (night): tab switching and sheets on 1.0.4

The owner, on 1.0.4: "clicking from tab to tab freezes sometimes and crashes", then "drawers are also lagging". Walked on a Release build (`c140def`) on the iPhone SE (3rd generation) simulator, iOS 26.2, with a database written by hand: Juz 21–30 memorized (2851 ayahs, strengths 0.6–1.0, reviewed 1–40 days ago), 318 log rows over 120 days, signed out. A temporary probe (removed) recorded every `requestAnimationFrame` gap and, for the second after each tab change, the longest gap and the time lost to frames over 20 ms, and drove the tabs from inside the app (`router.navigate` round the four tabs) so hundreds of switches cost seconds, not the driver's 20 s a tap. JS bundles for each variant were swapped into the one `.app` (`expo export:embed`, Pods' `hermesc`).

| Variant | 60 switches, 1.2 s apart: longest gap per switch (median / p90 / worst) | 600 switches, 120 ms apart: wall time (JS cost per switch over the timer) | Footprint during the 600 |
| --- | --- | --- | --- |
| Before: overlays dropped the moment a tab is hidden | 20 / 25 / 59 ms | 81.4 s (15.6 ms) | 111 → 176 MB, flat |
| Overlays never dropped while hidden (test only) | 19 / 23 / 40 ms | — | 112 → 174 MB (1.2 s run) |
| **After: dropped after 30 s hidden, or at once on a memory warning** | 18 / 27 / 54 ms | **75.2 s (5.3 ms)** | 111 → 237 MB, flat |

**No crash and no freeze reproduced**: no `Hudhud-*.ips`, the pid never changed over 1,320 switches, never a frame gap over 100 ms but one. On the Mac's simulator a 768-px frame decodes in a few milliseconds, so what is a 40–60 ms hitch here is several times that on a phone.

**Fixed**: `src/ui/hudhud.tsx`. Since `cc55921` a Hudhud out of view dropped his twenty overlay frames at once, so every tab switch unmounted them on the tab left and mounted and decoded them again on the tab returned to: two thirds of the JS work of a switch (15.6 → 5.3 ms) and the main-thread decodes behind the worst hitches. Now he keeps them for `OVERLAY_HOLD_MS` (30 s) out of view and drops them then, or at once on iOS's memory warning (`AppState` `memoryWarning`), so a quick round of the tabs holds about 60 MB more (frames of the hidden tabs' birds) and a long stay elsewhere is as lean as before.

Checked and left: the tab bar's highlight springs on the native driver, one `GlassView` that is not re-created on a press, `navigateToTab` unguarded (a tab press is never dropped or doubled; the nav guard only wraps `router.push/navigate/replace`); no tab screen recomputes on focus except the social reads, cached 30 s and idle signed out.

**Sheets: not measured.** The probe timed each `Sheet` from `visible` to mounted and its slide, but the expo-mcp XCUITest driver's taps did not reach the Release app this time (they returned at once and left an "◀ Expo Go" back link), and the common sheets cannot be opened by a link. From the code: a closed `Sheet` renders nothing (its `Modal` is not shown and its children are not rendered); with no sheet closing the gate adds one `setTimeout(0)` before mounting; the 600 ms fallback only frees a gate iOS never reported dismissed; no common sheet carries Hudhud (only `recite`, `read` and `art.tsx` pass a bird `priority`). Next walk: time Why?, the goals add flow and the focus picker on a phone, where `whyOf`, `previewGoal` and `summarizePlan` run as they open.

## 2026-11-17 (late night): the bird's taps

The owner believes "the bird animation, clicking it and all" crashes and freezes the app. Walked on a Release build of `redesign/reference` (`1ca99f7`) on the iPhone SE (3rd generation) simulator, iOS 26.2, with the database from the tab walk above (Today, Hudhud tappable). A temporary probe (removed) called the tappable Hudhud's own `onPressIn` / `onPressOut` / `onPress` directly (UI taps do not reach the Release app): 10 s idle, then 10 taps a second for 60 s, then 30 bursts of six taps 25 ms apart, one a second; each second it wrote the longest `requestAnimationFrame` gap, the frames over 50 ms and the Hermes heap to a file in Documents; `footprint` every 5 s on the host; the process's system log and DiagnosticReports watched.

| Build | Footprint over the run | Hermes heap | Longest frame gap (median / worst) | Exceptions, `Hudhud-*.ips` |
| --- | --- | --- | --- | --- |
| Before, run 1 | 95 → 150 MB (+50 MB in the first seconds of taps, then flat) | 16.8 → 21 MB | not measurable: from the 3rd second of taps the JS thread ran rAF callbacks ~100,000 times a second (spinning) until the end | none |
| Before, run 2 | (same order) | 16.8 → 25.2 → 21 MB | 18 / 21 ms | none |
| **After, two runs** | **94 → 100 MB** | **16.8 → 16.8 MB** | **18 / 19 ms** | none |

**No crash and no exception reproduced** (no `Hudhud-*.ips`, no Animated or native-animated message in the log, the pid never changed over about 1,250 taps a run). What was found:

- **Every tap changed his pose.** `tapReaction` paired most movements with a mood (laugh, proud, surprised on the third tap), set as an override 100–200 ms into the movement and cleared 1.5–1.9 s later. Each change mounted a pose picture not on screen before, swapped his overlay set (idle's five face frames and the ruffle unmounted and mounted again on the way back) and rebuilt every opacity node: two changes of pose per tap, each with main-thread decodes. That is the +50 MB step before, absent after.
- **Taps were never absorbed.** `onPressIn` stopped whatever was running on every touch (including during the startled rest, when `onPress` was ignored), reset the frames and started a new spring, so a run of taps cut movements short at 10 a second; with the pose overrides racing their own clearing timers.
- **Animated nodes built in render.** The four transform layers, the cross-fade opacities and each overlay's `opacity × body` were new `Animated.add` / `multiply` / `interpolate` nodes on every render, so every render (each tap's pose change, each frame loading) detached and re-attached the native graph under running animations.
- `later()` kept every timer id it ever made (cleared on unmount, but the array only grew); `ready` remembered frames that had been unmounted, so one mounted again was stepped to before it had drawn.
- The spinning JS thread of before's first run was not seen again in its second run and never after; its cause was not pinned down. It began on the first startled jump (the third quick tap: a `surprised` pose with a bounce loop).

**Fixed** (`src/lib/bird-director.ts`, `src/ui/hudhud.tsx`): a tap never changes his pose (`TapReaction` is a gesture only: hop, shake, twirl, puff, bounce, nod; the third quick tap a startled jump); one tap reaction at a time (a running one, kind `tap`, and the startled rest absorb both press-in and press), ending in a blink; under Reduce Motion a tap is a blink; the transform layers, cross-fades and overlay opacities are memoised on what they read; `later()` timers remove themselves as they fire and the rest are cleared on unmount; a frame let go is forgotten as loaded. Director events (`useBirdEvent`, `useBird().gesture`) still change poses as before: those are moments, not taps, and they cut a running tap reaction short.

Not measured: a real phone (the simulator decodes a frame in a few milliseconds); flights between places under taps (no stage handover can be driven from the probe without UI taps).

## 2026-11-18: image memory

The bundled art is 268 PNGs that decode to about 305 MB if all were shown at full size (Hudhud's 54 frames at 768 px: 122 MB; 114 emblems: 56 MB). React Native's `Image` decodes a bundled PNG at its full size whatever it is drawn at (a 768-px frame is 2.3 MB at 40 pt), and almost everything used it.

**Changed.**
- All of the owner's bundled art is drawn through `Picture` (`src/ui/picture.tsx`, `expo-image` from SDK 58), which decodes at the drawn size (`allowDownscaling`): `Art`, `Emblem` (its locked tint resolved through `usePalette()`, since expo-image reads `tintColor` only as a prop and as a plain string), `Avatar`'s drawn avatars, `PathNode`, the catalogue art, the onboarding tiles, `MedalArt` and Hudhud's frames. Hudhud's frames sit in an `Animated.View` that carries the native-driven opacity and transform, with the `Picture` inside (expo-image's `Image` is a class component; a host view is the safe target for the native driver). Left on React Native's `Image`: the wordmark and lockup (small; tinted by a dynamic colour in the style) and the app-error screen.
- Cache policy `disk` (no memory cache), measured: with `memory-disk` the walk below ended 36 MB higher (405 against 369 MB; peak 437 against 407), the cache holding every drawn size of every frame and emblem.
- Collection's 114-emblem grid is a `FlatList` (4 columns), so only the rows near the screen are mounted.
- `scripts/build-image-sizes.py` writes smaller copies from the originals kept in `assets-src/` (never required, so never bundled), each at most 3x its largest drawn size: path nodes 600 -> 384 px, avatars 448 -> 320, juz badges 512 -> 288, section icons 512 -> 192, league shields 512 -> 256, empty-state scenes 768 -> 672. Hudhud's frames (drawn up to about 270 pt), the heroes (330 pt on Today), the emblems and medals (202 pt on a share card captured at 3x) and the onboarding tiles (220 pt) are already within 3x and stay as delivered. PNG kept: all have transparency, and decoded memory is set by the drawn size, not the file.
- Tabs were already lazy (JS bottom tabs default); a visited tab stays mounted (unchanged; `freezeOnBlur` is another branch's). Today's carousel was not touched (being rebuilt elsewhere): each page's `Art` now decodes at its drawn size, so no `Art` prop was needed for current ±1.

**Measured** on a Release build (iPhone SE 3rd generation simulator, iOS 27.2, a database with Juz 21-30 memorized and 360 log rows), one JS bundle and asset set swapped into the same `.app` for each. `footprint` after: launch (12 s); the four tabs by deep link; Collection; Juz 30's path; then three rounds of 28 deep links (stack routes pile up, so it only grows); then 10 s idle.

| | launch | tabs | Collection | Juz 30 | walk 1 | walk 3 | settled | peak |
|---|---|---|---|---|---|---|---|---|
| before (`f875238`) | 113 MB | 162 | 242 | 277 | 417 | 435 | 417 | 446 |
| after, `memory-disk` | 110 | 149 | 209 | 246 | 374 | 405 | 403 | 437 |
| after (`disk`, as committed) | 64 | 103 | 120 | 155 | 325 | 385 | 369 | 407 |

Before, `vmmap` put 186 MB in "Image IO" (full-size decodes); after, "CG Raster Data" is 155 MB in 682 regions (downscaled bitmaps held by the mounted screens of the walk's growing stack); "CoreAnimation" is 73 MB in both. A first "before" run read 113 MB flat until its last round (the links did not navigate until then); it is not used. `npx expo export --platform ios`: assets 28.4 -> 26.2 MB, 293 files either way; the `.app` 95 -> 92 MB.

Quality: Collection, Juz 30 and Today looked at on the SE (2x) after the change; emblems, shields, badges, path nodes and Hudhud sharp. Not seen: a 3x phone, dark mode, the share cards' images, a real phone (where decoded images count against the app's limit as they do here).

**Left.** The walk still grows with the navigation stack (each deep link pushes a screen that stays mounted with its images); a real phone's jetsam limit and whether the owner's crashes are memory are not confirmed. WebP was not tried.

## 2026-11-18 (afternoon): taps on the juz path where Hudhud stands

The owner, on 1.0.6/1.0.7 (iPhone 17 Pro Max, iOS 27): on the juz where Hudhud stands on the next node, "I start clicking things: the app starts to lag and crash. Doesn't happen if the bird isn't there." No `Hudhud-*.ips` and no "Last error" on the phone.

Walked on a Release build of `redesign/reference` (`2f50898`) on an iPhone 17 Pro Max simulator (iOS 27.2), signed out, with a database written by hand: Juz 21–30 memorized except An-Naba (2811 ayahs, strengths 0.6–1.0, reviewed 1–40 days ago), 360 log rows. Today's plan was one old review from Al-Ankaboot 64, so Hudhud stood on Juz 21's fourth node (`/juz/21`). A temporary probe (removed) opened the route at launch from a file in Documents (a link from `simctl openurl` raises "Open in Hudhud?" every time on iOS 27.2), and wrote each second: the longest `requestAnimationFrame` gap, frames over 50 ms, time lost to frames over 20 ms, the Hermes heap, and how many times the juz screen and Hudhud rendered and his frames loaded. It drove the screen from inside: `setSelected` cycling the node he stands on, its neighbours and both ends (10 s idle, 60 s at 8 a second, 60 s at 1 a second, 60 s of six-tap bursts, 60 s at 15 a second), or the store's `markRanges` then `undoEdit` on his node every 1.2 s (he hops to the next node and back). The same runs with `nobird=1` (his node drawn without him) are the comparison. Real taps (the expo-mcp XCUITest driver, about 7 s a tap) on his node, on him, on the neighbours, the dock's Update and a choice in its sheet checked the touch path. `footprint` and `ps` CPU every 3 s; the process log and DiagnosticReports watched.

**No crash and no freeze reproduced**: the pid never changed, no `Hudhud-*.ips`, the log quiet, footprint flat (155–177 MB in every run, before and after).

| Run (Release, 4 min each) | Hudhud renders | Frame loads | Frames > 50 ms | Lost to frames > 20 ms | CPU mean | Footprint |
| --- | --- | --- | --- | --- | --- | --- |
| Taps, him on the node, before | 1,815 (one per tap) | 35 | 3 | 375 ms | 19.2% | 172–177 MB |
| Taps, his node without him | — | — | 5 | 565 ms | 12.5% | 155–160 MB |
| **Taps, him on the node, after** | **87** (his own fidgets) | 62 | **0** | **34 ms** | 18.2% | 172–176 MB |
| Mark/undo (92 hops), before | 3,770 | 2,965 | 109 | 11.1 s | 23.8% | 172–177 MB |
| Mark/undo, his node without him | — | — | 109 | 9.9 s | 7.2% | 157–161 MB |
| **Mark/undo, after** | **1,979** | 2,972 | 81 | **7.5 s** | 22.2% | 172–174 MB |

What was found (`src/ui/bird.tsx`, `src/ui/hudhud.tsx`, `src/app/juz/[juz].tsx`):

- **Every tap rendered him again.** He stands inside the node's `Pressable` function children (`juz/[juz].tsx`, the `isCurrent` branch), so each press-in, press-out and selection re-rendered `Bird` and `Hudhud` (neither is compiled by the React Compiler: Hudhud's hook-rule suppressions and Bird both bail out), each render re-running his whole body: twenty-five layers, every overlay picture handed a fresh `onLoad`. Cheap on the Mac (no frame over 50 ms), but it is the one piece of work on that screen that exists only with him there.
- **Every hop remounted all his frames, and each loaded frame rendered him again.** When the next node changes (any Update, log, set aside or by-heart from the dock), he is a new `Bird` on another node: 27–32 frames decode, and each `onLoad` set `ready` on its own, rebuilding every opacity node and re-attaching the native graph under him, about 20 renders a hop. With him the process used three times the CPU of the same marks without him (23.8% against 7.2%); the JavaScript thread is busy with the store either way.
- Nothing grew: no heap or footprint climb per tap or per hop, no loop restarting per render, his frames never reloaded on a render (`birdLoads` 0 while tapping), no `requestAnimationFrame` re-measure loop running (the handover's measuring only runs on a change of owner). The node's press scale is on the platform, not around him.

**Fixed**: `Bird` is `memo`ised, so a parent's render (a press state, a selection) never renders him unless his own props change; Hudhud gathers his frames' loads and applies them once a frame, with one stable `onLoad` per frame. Taps: 1,815 → 87 renders and frames over 50 ms 3 → 0; hops: renders nearly halved, time lost to long frames down a third.

**Not proven.** No crash was seen, so the fix answers the extra work only he brings to that screen, not a known cause. On a phone the per-hop work (decodes on the main thread, the native graph rebuilt) is several times the Mac's. Left as they were: a hop still remounts him and decodes his frames (by design, one `Bird` per slot); the current node's row is taller by his height, so the path below shifts when he moves. Ask the owner which buttons were pressed before a crash, and for any `JetsamEvent-*.ips` from Analytics Data.

## 2026-11-18 (evening): signed in, the app "just closes" (1.0.8)

The 1.0.4 report (the only TestFlight crash; none since) is `EXC_CRASH` from `couldNotInstantiate` inside `-[NSURLRequest mutableCopyWithZone:]` as a POST started: an allocation failed, so the app was out of memory. A memory kill by iOS (jetsam) leaves no crash report and no "Last error", which fits every later "it just closes".

Not a request loop in our code: a copy of the signed-in harness (`state/signed-in.test.tsx`: real store, account, backup and social providers) sat 40 minutes on Today with five trips to the background and three recitations and made 24 calls, 3 backups (under 3 KB each for a small reciter). supabase-js resolves `fetch` at each call; no realtime channel or interval runs while signed in. A signed-in Release run on the simulator was not possible (this Mac has no Simulator app to sign in with).

**Added**: the flight recorder (`lib/flight.ts`), so the owner's phone says what grew before the next close: About shows the last session (how it ended, JS heap first → last and peak, requests and KB sent, memory warnings, the slowest moment and its screen, the busiest request paths, and a trail of samples). Checked on a Release bundle on the iPhone 17 Pro Max simulator: a sample every 10 s, the session before kept at relaunch. Next: read the owner's About after a close.

**Found (same evening), from the owner's About on 1.0.9**: two sessions closed by iOS after 3 and 5 minutes, signed in, the JS heap at 1.3–1.5 GB, 38–51 memory warnings, and 62–64 thousand requests, all but a few to Expo's `getExpoPushToken` (plus 1,051 `register_push_device`). `PushSync` registered the token at launch and again from `addPushTokenListener`. But `getExpoPushTokenAsync` calls `getDevicePushTokenAsync`, which calls `registerForRemoteNotifications`, and expo-notifications announces every token iOS hands out to the push token listeners (`PushTokenModule.didRegister` → `onDevicePushToken`). So each registration started the next, about 200 a second, for as long as the app was signed in with notifications allowed. Signed out, or without the permission, nothing ran: hence "only when logged in", and the Google/Apple difference was whichever account had notifications on.

**Fixed** (`lib/push-register.ts`, `state/push.tsx`): the listener registers the device token it is given (`getExpoPushTokenAsync({ devicePushToken })`, which asks iOS nothing); a device token is sent once per sign-in; one registration at a time. The harness's fake notifications now announce a token on every ask, as iOS does: the old code asks 365,002 times in five idle minutes there, the new one once.
