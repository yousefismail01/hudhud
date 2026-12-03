# End-to-end flows

Maestro-format YAML, run by agent-device's Maestro engine against Expo Go on an iOS simulator (Maestro itself is not
installed). Flows use dev benches and previews (`/dev/*`, `?preview=`), never real data, and never the hosted project.

```
npx expo start                     # the dev server on 8081
agent-device test e2e/flows --maestro --platform ios --device "iPhone 17 Pro"
```

- `common/open-project.yaml` loads the project into Expo Go and waits for the tab bar; every flow starts with it.
- Text targets match VoiceOver labels (regex): a combined label needs a pattern ("Weekly insights.*").
- A device another agent-device session holds refuses the run: `agent-device close` first.
- Artifacts land in `.agent-device/` (ignored).

| Flow | Journey (`docs/quality/JOURNEYS.md`) | Covers |
|---|---|---|
| `weekly-insights.yaml` | weekly insights | opens on a made-up week; previous week, Go to this week |
