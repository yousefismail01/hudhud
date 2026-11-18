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
