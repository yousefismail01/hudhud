---
name: hudhud-device-qa
description: Drive and inspect the running Hudhud app on the iOS simulators (Expo Go, deep links, dev benches, agent-device taps/scrolls/accessibility tree, screenshots, dark mode, large text, Maestro-format e2e flows). Use whenever a Hudhud task needs evidence from the running app rather than the code: verifying a fix, auditing a screen, walking a journey, running e2e flows.
---

# Hudhud on the simulator

Evidence from the running app, verified to work on 2026-12-02. Never test against real user data you could lose, never against the hosted Supabase project.

## The setup

- Dev server: `npx expo start` on port 8081 (check with `lsof -i :8081`). The app runs in **Expo Go** (`host.exp.Exponent`), not a dev build: no push, no Universal Links, no share sheet, the `hudhud` scheme is not owned.
- Booted simulators (UDIDs never collide; names can):
  - iPhone SE (3rd generation), iOS 17.5: `B8990B0B-EED7-4093-8ABA-46C8DB4F1C4C` (the smallest phone)
  - iPhone 17 Pro, iOS 26.2: `C9D57F5D-482B-4CA7-9458-3B5291DE471D` (a large phone, Liquid Glass)
  - Each simulator's Expo Go has its own app data: the Pro's is the owner's test data, treat it as real.
- **One driver per simulator.** Two agents driving the same simulator see each other's screens. The lead assigns devices.

## Getting to a screen

- Deep link: `xcrun simctl openurl <udid> "exp://127.0.0.1:8081/--/<route>"` then wait ~8 s (`sleep` inside the same command is fine for screenshots). Routes are the files under `src/app/` (`/week`, `/review`, `/history`, `/khatm`, `/plan`, `/goals`, `/log-session?kind=read`, `/juz/30`, `/mushaf`, …).
- **Dev benches never touch real data**, but they run on made-up stores: `/dev/today?state=<name>` (list at `/dev/today`; `&open=old|new|memorize|log|minutes`, `&expand=summary|completed`, `&below=1` or `&below=<points>` to open scrolled), `/dev/recite`, `/dev/backup?show=partial`, `/dev/goals`, `/dev/moments`, `/dev/cards`, `/dev/bird`, `/dev/entries`, `/dev/up-next`, `/dev/arabic`, `/dev/invite`, `/dev/perf`; `?preview=` on `/review` (`mixed|review|reading|past|perfect|one`), on social screens and `/account`.
- **Trap:** a bench sits on top of the real app. Navigating *out* of a bench (a card, a row) opens the real screen with the real store, so the two can disagree (the Today bench's 45-minute plan beside the real 30-minute Week ahead). Note which store a screenshot shows. To get back to the real tabs: close the bench, or relaunch Expo Go (`xcrun simctl openurl <udid> exp://127.0.0.1:8081`).

## Looking

- Screenshot: `xcrun simctl io <udid> screenshot <scratchpad>/name.png`, then Read the png. Capture both phones.
- Appearance: `xcrun simctl ui <udid> appearance dark` / `light`.
- Text size: `xcrun simctl ui <udid> content_size accessibility-extra-extra-extra-large` (back with `large`).
- Reduce Motion and VoiceOver by ear need Settings or hardware: report them as not checked unless done.

## Acting (agent-device 0.21.46)

```
agent-device open "Expo Go" "exp://127.0.0.1:8081/--/week" --platform ios --device "iPhone 17 Pro" --foreground --timeout 60000
agent-device snapshot -i                  # the accessibility tree with @refs: labels are what VoiceOver says
agent-device press @e7 --settle           # or press 'label="Week ahead…"' --settle
agent-device scroll down 900 --settle
agent-device back --settle
agent-device fill @e3 "Al-Mulk" --settle
agent-device close                        # always, so the device is free
```

- The accessibility tree is evidence in itself: labels with stray characters (U+2060 word joiners), wrong plurals ("1 minutes"), double full stops, missing labels.
- Known limit: `scroll`/`gesture fling` did not move Today on the iPhone SE (iOS 17.5) runner; they work on the iPhone 17 Pro. On the SE, open screens scrolled with a bench's `below=<points>` instead.
- Refs go stale after a change: take the next target from the diff a `--settle` prints, or `snapshot -i` again.

## End-to-end flows

Maestro-format YAML in `e2e/flows/`, run by agent-device's Maestro engine (Maestro itself is not installed):

```
agent-device test e2e/flows --maestro --platform ios --device "iPhone 17 Pro"
```

Flows open benches or previews, never real data; see `e2e/README.md` for what each covers and its limits.
