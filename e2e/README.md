# End-to-end flows

Maestro-format YAML, run by agent-device's Maestro engine against Expo Go on an iOS simulator (Maestro itself is not
installed). Flows use dev benches and previews (`/dev/*`, `?preview=`), never real data, and never the hosted project.

```
npx expo start                     # the dev server on 8081
agent-device test e2e/flows --maestro --platform ios --device "iPhone 17 Pro"
```

- `common/open-project.yaml` loads the project into Expo Go and waits until it is up; every flow starts with it.
  It accepts either a set-up app (the tab bar) or one not set up yet (the first setup screen, "Get started").
- **Precondition: a set-up app for real-route previews.** Before setup the root layout shows onboarding in place of
  every route except `/dev`, so flows on `/dev/*` benches run on a fresh Expo Go, while flows that open a real
  route's preview (`/review?preview=`, `/community?preview=`) need Expo Go set up once by hand on that simulator.
  Those flows run `common/require-onboarded.yaml` next, which fails at once, by name, on a not set-up app.
- Metro serves whichever checkout runs `npx expo start`: a bench changed in a worktree is not what the flow sees
  until it is merged there.
- iOS asks "Open in “Expo Go”?" for every `exp://` link on a simulator: each `openLink` is followed by
  `common/accept-open.yaml`, which taps Open when it is asked.
- Text targets match VoiceOver labels (regex): a combined label needs a pattern ("Weekly insights.*").
- A device another agent-device session holds refuses the run: `agent-device close` first.
- Artifacts land in `.agent-device/` (ignored).

| Flow | Journey (`docs/quality/JOURNEYS.md`) | Covers |
|---|---|---|
| `weekly-insights.yaml` | weekly insights | opens on a made-up week; previous week, Go to this week (needs a set-up app) |
| `today-skip-undo.yaml` | daily plan | `/dev/today?state=plan`: the featured card's More → Skip for today → Undo shows → Undo takes it back |
| `today-states.yaml` | daily plan | `/dev/today` finished, rest-new, nothing, all-skipped: only a finished day shows "Daily plan complete" |
| `recite-rate-save.yaml` | recite and rate | `/dev/recite?state=done-already`: Save is off until a rating; Solid → Save → the result's Continue |
| `history-delete-cancel.yaml` | correct a mistake | `/dev/entries?screen=history&entry=1`: Delete session → the alert → Cancel keeps the entry |
| `community-error.yaml` | community offline | `/community?preview=offline` and `preview=error`: the two error states and Try again (needs a set-up app) |
