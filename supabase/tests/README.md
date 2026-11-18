# Tests of the server side

Two suites, both entirely local. Neither reads `.env.local`, and neither can reach the hosted project: each makes a throwaway Postgres in a temp directory on a free port of 127.0.0.1, and deletes it on the way out.

```bash
npm run test:sql            # the SQL attack tests (psql, as each role)
npm run test:integration    # the app's own client code against the real SQL, through PostgREST
```

Needs once: `brew install postgresql@16 postgrest` (no Docker, no Supabase CLI). Without them `test:integration` says it was skipped and passes; `HUDHUD_INTEGRATION_REQUIRED=1` makes that a failure. A Postgres already running on the machine (Homebrew's service on 5432, say) is never touched.

## What each one proves

**`test:sql`** (`with-postgres.sh run.sh`): the migrations themselves, attacked in psql as `anon` and `authenticated` with a faked `auth.uid()`: who may read and write what, each migration run twice, the upgrade of old rows. `run.sh` alone runs against a server you started yourself (`PGHOST` / `PGPORT` / `PGUSER`).

**`test:integration`** (`integration.sh`, tests in `/integration`, config `jest.integration.config.js`): that the app and the database fit. It applies the stubs and then every file in `supabase/migrations/` in order, once, starts PostgREST with a JWT secret made on the spot, and runs Jest with a real `@supabase/supabase-js` client per person (a signed token with their id, the `authenticated` role). The assertions go through the app's own functions, never raw SQL:

| File | What it drives |
| --- | --- |
| `contract.test.ts` | every function and column the app names, against `pg_proc` and the grants: exists once, takes the arguments sent, signed-in only; nothing in `public` open to `anon`; RLS on every table |
| `profiles.test.ts` | `lib/account-api` (what `state/account.tsx` calls): the sign-up trigger, handle rules on phone and server, edits, refusals in the screens' words, deleting the account |
| `sharing.test.ts` | the switch and each audience's bits; a real `buildSummary` through `syncOnce`; what a friend, group member, classmate, teacher, stranger and blocked person decode |
| `friends.test.ts` | by handle and by code, ask / accept / decline / cancel, remove, block, limits, the board |
| `groups.test.ts` | private and public groups, codes, caps, roles, settings, goals, leaving, banning, the directory |
| `classes.test.ts` | assistants, assignments, checks, `assignedWork()`, the weekly report |
| `announcements.test.ts` | post / read / unread / delete / report, limits, paging |
| `khatm.test.ts` | a group's khatm from start to completion, and what leaving does |
| `reports.test.ts` | every way of reporting with every reason; blocks wherever two people meet; the server-only tables |
| `push.test.ts` | registering this phone and the four switches (the calls `state/push.tsx` makes), what each trigger queues and for whom; every person in every other file has a phone registered, so all scenarios run with the push triggers queueing |
| `backup.test.ts` | the real engine (`lib/backup-engine`) on the real functions; a real document through jsonb |
| `scale.test.ts` | the hot views at their caps among thousands of other rows |

`harness.ts` makes people the way Supabase Auth does (a row in `auth.users`; the real trigger makes the profile). `admin()` is psql as the owner, for setting a scene the API cannot (moving a clock, seeding 200 members), never for an assertion about what someone may see.

One file: `npm run test:integration -- friends`. Jest runs in band; the run ends with the number of `expect`s that ran.

When the app gains a server call: add it to `api.ts` and `contract.test.ts` fails until it is listed there; then give it a scenario.

## How close this is to a hosted project

`auth_stub.sql` gives the roles (`anon`, `authenticated`, `service_role`, `authenticator`), Supabase's default grants, and `auth.uid()` / `auth.role()` / `auth.jwt()` as Supabase defines them (reading `request.jwt.claims`, which PostgREST sets from the token). `storage_stub.sql` gives Storage's two tables. PostgREST is the same server Supabase runs, configured the same way (`db-schemas = public`, `db-anon-role = anon`, at most 1000 rows an answer).

## What cannot be run here

These need a hosted project; a second, staging Supabase project with the same migrations would cover all of them.

- **Supabase Auth (GoTrue)**: sign-up and its emailed code, sign-in, password reset by link, Apple and Google, token refresh, the PKCE exchange, `updateUser`: everything in `state/account.tsx` that calls `client.auth.*`. Here a person is a row in `auth.users` and a token signed locally.
- **Storage itself** (legacy: the app no longer uploads photos, the server still keeps the bucket): uploading `avatars/<id>/photo.jpg`, the bucket's 200 KB and JPEG-only limits, reading the bytes under the storage policies (the policies are attacked in `photo_test.sql`; the file is stood in for by the row Storage would write).
- **The gateway**: the publishable key becoming the `anon` role, rate limits in front of PostgREST.
- **Edge Functions** (`apple-token`, `report-alert`, `push-send`): Deno, Apple's servers, Resend, Expo's push service and its receipts, Vault, `pg_net`, `pg_cron`. Whether a push arrives on a phone needs a device as well. Their pure parts are unit-tested (`src/lib/server-functions.test.ts`), their tables and claims in `server_test.sql`.
- **The `postgres` role as Supabase has it** (not a true superuser): the migrations are applied here by a superuser, so a statement needing more than Supabase's `postgres` may do would pass here and fail in the SQL editor.
