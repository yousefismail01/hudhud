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
