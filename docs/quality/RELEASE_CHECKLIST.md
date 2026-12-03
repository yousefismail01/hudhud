# Release readiness

Before `npm run release:ios` (internal TestFlight); a public App Store submission needs the owner's explicit yes.

## Automated (all must pass, real output recorded)

- [ ] `npm run typecheck`, `npx expo lint` clean
- [ ] `npm test`, `npm run test:long` (engine changes), `npm run bench`
- [ ] A release with scheduling changes: `docs/quality/SCHEDULING_CHECKLIST.md` done for each, and `docs/SCHEDULING_CONTRACTS.md` §9 (open items) current
- [ ] `perf-identity` passes; any re-record has a stated behaviour change in the commit
- [ ] `npm run test:sql`, `npm run test:integration` when SQL or the social client changed (local Postgres only)
- [ ] `agent-device test e2e/flows --maestro --platform ios` passes (`e2e/README.md`)

## On the simulator (`.claude/skills/hudhud-device-qa`)

- [ ] Each changed screen seen on the iPhone SE and a large iPhone, light and dark, and at a large text size
- [ ] The critical journeys touched by the release walked (`docs/quality/JOURNEYS.md`)
- [ ] No P0 or P1 open in `docs/quality/BACKLOG.md`; every P2 open is written down as known

## Data and server

- [ ] Migrations are new files, RLS on, attacked in `supabase/tests/`; the app tolerates a server without them (`PGRST202`)
- [ ] Backup round trip unchanged or `BACKUP_VERSION` raised with older versions still read
- [ ] Anything newly sent off the phone is in `docs/APP_STORE.md` and `site/privacy.html`

## Words

- [ ] New and changed strings follow `docs/CONTENT_STYLE_GUIDE.md` (including "Saying less"); `voice.test.ts`, `terms.test.ts` pass

## Needs a phone or a person (say what was and was not done)

- [ ] Push, Universal Links, the share sheet, lock screen audio, real haptics, Sign in with Apple
- [ ] VoiceOver by ear, Reduce Motion
- [ ] The TestFlight acceptance checklist for the release
