# App Store screenshots

Drafts only. The plan and captions are in `docs/APP_STORE.md`, section 6.

| File | Screen | State |
|---|---|---|
| `draft-02-plan-summary.png` | Plan summary at the end of setup (5 juz known, 45 minutes a day) | Draft: clean, 1320 × 2868, no alpha, light theme, 9:41. Taken in Expo Go, so retake from the real build. |

Not captured: Today, Recite, the rating step, the Quran tab, a juz path, Community, Streak or the completion moment.

## Why the rest is missing

They were tried three times on an iPhone 18 Pro Max simulator (iOS 27.2) in Expo Go and every frame was unusable:

- `simctl openurl` raises "Open in Expo Go?" and, once it is tapped through, leaves Expo Go behind the home screen for a while, so the first pass photographed the home screen.
- Bringing Expo Go forward with `simctl launch` opens Expo Go's developer menu over the app, so the next two passes photographed that sheet. The screens underneath were the right ones (the links and the `?preview=full` fixtures work).

Expo Go's developer menu has a "Tools button" switch; nothing in it hides the menu itself when the app is brought forward this way. Crop is not acceptable for store screenshots, so none of those frames were kept.

## Taking the final set

From the TestFlight build (1.0.0), on an iPhone 18 Pro Max or any 6.9-inch iPhone, light theme:

1. Sign in as demo Account A (section 5 of the doc), so Community has real content.
2. Take the eight screens in the order of section 6. On a phone: side button + volume up. They come out at 1320 × 2868.
3. For a clean status bar on a simulator build instead: `xcrun simctl status_bar <udid> override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`, then `xcrun simctl io <udid> screenshot --type=png out.png`.
4. Simulator PNGs carry an alpha channel, which App Store Connect refuses. Flatten them first, for example with Preview (Export, untick Alpha).
