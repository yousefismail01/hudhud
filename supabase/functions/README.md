# Edge Functions

Three functions, deployed by hand with the Supabase CLI. Until they are deployed
and their secrets set, the app behaves exactly as before: sign-in works,
accounts delete, reports are saved. Nothing here is needed for the app to run.

| Function | What it does | Called by |
|---|---|---|
| `apple-token` | After an Apple sign-in, exchanges the one-time code for Apple's refresh token and keeps it (`apple_tokens`, readable by no one but the function). Before an account is deleted, revokes it at Apple (App Store Review Guideline 5.1.1(v)). | The app, signed in |
| `report-alert` | Emails `support@hudhudhifz.com` the reports not yet told about: one plain-text email, at most one every 5 minutes, at most 50 reports each. | The database (a trigger on `reports`, and a sweep every 5 minutes) |
| `push-send` | Sends the push notifications the database queued (an announcement, a friend request, class work, a khatm juz) through Expo's push service, each at most once. See **Push notifications** at the end. | The database (a trigger on `push_outbox`, and a sweep every 5 minutes) |

The logic is in `_shared/apple.ts`, `_shared/reports.ts` and `_shared/push.ts`
and is tested by the app's Jest (`src/lib/server-functions.test.ts`,
`src/lib/push.test.ts`, with fetch and the database stood in for). `index.ts` and `_shared/deno.ts` are the Deno wiring.

Never put a key or secret in this repo. `*.p8` is git-ignored; keep the key
file outside the project folder anyway.

## 1. The two migrations

In the Supabase dashboard → SQL Editor, run each file whole, in this order
(both are safe to run again):

1. `supabase/migrations/20261116210000_apple_tokens.sql`
2. `supabase/migrations/20261116220000_report_alerts.sql`

The second one turns on `pg_net` and `pg_cron` and schedules the sweep itself.
Check it did: `select jobname, schedule from cron.job;` should list
`report-alert-sweep`. If it lists nothing, turn on **pg_cron** and **pg_net**
under Database → Extensions and run the file again.

## 2. The CLI

Needs Node 20 or later. No install: every command is `npx supabase …`, run
from the project folder.

```bash
npx supabase login                              # opens the browser
npx supabase link --project-ref <project-ref>   # the ref is in the dashboard URL: supabase.com/dashboard/project/<project-ref>
```

`link` may show differences between `supabase/config.toml` and the hosted
project's settings. Ignore them, and never run `supabase config push` or
`supabase db push`: the config file here holds only the two functions'
settings, and migrations are run by hand as above.

## 3. Apple: the key and three ids

In the Apple Developer portal (Account Holder or Admin), at
developer.apple.com/account:

1. **Team ID**: Membership details → Team ID (10 characters). → `APPLE_TEAM_ID`
2. **The App ID has Sign in with Apple on**: Certificates, Identifiers &
   Profiles → Identifiers → `com.hudhudapp.ios` → Sign in with Apple is ticked
   (it is, or sign-in would not work today).
3. **Create the key**: Certificates, Identifiers & Profiles → Keys → the add
   button (+). Key Name: `Hudhud Sign in with Apple`. Tick **Sign in with
   Apple**, click **Configure** beside it, choose `com.hudhudapp.ios` as the
   Primary App ID, Save. Continue → Confirm (Register).
4. **Download** the `.p8` file. It can be downloaded once only: Apple does not
   keep it. Store it in your password manager.
5. **Key ID**: shown on the key's page under Keys (10 characters, also in the
   file's name, `AuthKey_<KEYID>.p8`). → `APPLE_KEY_ID`

If Supabase's Apple provider already has a key from this team for the same App
ID, you may use that same `.p8` and Key ID instead of making a new one (Apple
allows two keys per primary App ID).

Set the four secrets (the key straight from the file, so it never passes
through the clipboard):

```bash
npx supabase secrets set APPLE_TEAM_ID=XXXXXXXXXX
npx supabase secrets set APPLE_KEY_ID=XXXXXXXXXX
npx supabase secrets set APPLE_CLIENT_ID=com.hudhudapp.ios
npx supabase secrets set APPLE_PRIVATE_KEY="$(cat ~/Downloads/AuthKey_XXXXXXXXXX.p8)"
```

`APPLE_CLIENT_ID` is the app's bundle id, not a Services ID: the app signs in
natively.

## 4. Report alerts: three secrets and two Vault entries

1. In Resend → API Keys, create a key with **Sending access** only, for the
   domain hudhudhifz.com. → `RESEND_API_KEY`
2. Make a long random secret that the database and the function share:

```bash
openssl rand -hex 32
```

```bash
npx supabase secrets set RESEND_API_KEY=re_...
npx supabase secrets set REPORT_ALERT_SECRET=<the random value>
```

3. Tell the database where the function is and the same secret. SQL Editor,
   once:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/report-alert', 'report_alert_url');
select vault.create_secret('<the same random value>', 'report_alert_secret');
```

(To change one later: `select vault.update_secret((select id from vault.secrets where name = 'report_alert_secret'), '<new value>');`)

Optional: `REPORT_ALERT_TO` and `REPORT_ALERT_FROM` override
`support@hudhudhifz.com` and `Hudhud <noreply@hudhudhifz.com>`. There is no
dashboard webhook to create: the trigger and the sweep are in the migration.

## 5. Deploy

```bash
npx supabase functions deploy apple-token
npx supabase functions deploy report-alert
npx supabase secrets list        # names only: the seven above
```

If deploy stops because Docker is not running, see `npx supabase functions
deploy --help` for the flag that bundles without it (`--use-api`). After
changing a function's code, deploy it again; after changing a secret, nothing
needs redeploying.

## 6. Check each piece

**Report alerts** (sends one real email to support@hudhudhifz.com):

```sql
insert into public.reports (reason, note, target_name) values ('other', 'test of the alert', 'Test');
```

The email arrives within a minute. Then:

```sql
select created_at, notified_at from public.reports where note = 'test of the alert';   -- notified_at is set
select status_code, content::text from net._http_response order by created desc limit 3;  -- 200 {"sent":1,...}
delete from public.reports where note = 'test of the alert';
```

If nothing arrives: `select public.report_alert_kick();` says why
(`not set up` = the Vault entries or pg_net are missing; `resting` = an email
went within 5 minutes, wait; `asked` = the function was called, so look at
Edge Functions → report-alert → Logs, and at the status code above: 401 = the
two secrets differ, 503 = `REPORT_ALERT_SECRET` not set, 502 = Resend refused).
Reports that were already in the table before this was set up go out in the
first emails.

**Apple revocation**, safely, with an Apple ID you do not mind using for a
test (it must be a development or TestFlight build: in Expo Go Apple signs in
as Expo's app, not ours, so nothing is kept, by design):

1. Sign in with Apple in the app. Then in the SQL Editor:
   `select user_id, client_id, updated_at from public.apple_tokens;` shows one
   new row, `client_id` = `com.hudhudapp.ios`. (No row: Edge Functions →
   apple-token → Logs says why, e.g. "Apple refused the code (400
   invalid_client)" = a wrong Team ID, Key ID, key or client id.)
2. On the iPhone: Settings → your name → Sign-In & Security → Sign in with
   Apple. Hudhud is listed.
3. In the app: Account → Delete account.
4. Back in iPhone Settings, Hudhud is gone from that list, and the row is gone
   from `apple_tokens`. Signing in again shows Apple's first-time sheet (share
   or hide email), which is the sign that the authorisation was revoked.

Accounts that signed in with Apple **before** this was deployed have no token
kept. One is kept the next time they sign in with Apple; until then deleting
their account works but revokes nothing.

## What cannot go wrong for the person

- Sign-in never waits for `apple-token` and never fails because of it.
- Deleting an account asks `apple-token` to revoke first, waits at most 12
  seconds, and deletes whatever it answered: no function deployed, no secrets,
  Apple down, no token kept, a Google or email account. What Apple refused or
  could not be reached for is one line in the function's log.
- A report is saved whatever happens to the email.

## Push notifications

Do sections 1, 2 and 4 above first: `push-send` is asked to look the same way
`report-alert` is, and uses its secret and Vault entries. Nothing new goes in
Vault.

Pushes go through **Expo's push service** (the app registers an Expo push
token; Expo holds the APNs key and talks to Apple). Push cannot be tried in
Expo Go or on a simulator: it needs a development or TestFlight build on a
real iPhone.

1. **The migration.** SQL Editor, whole file:
   `supabase/migrations/20261116250000_push.sql`. Then
   `select jobname from cron.job;` also lists `push-send-sweep`.
2. **An EAS project id.** `app.json` has none yet, and without it the app
   registers nothing. From the project folder:

   ```bash
   npx eas-cli@latest init
   ```

   It writes `extra.eas.projectId` into `app.json`. Commit that.
3. **The APNs key.** Either let the next `eas build` for iOS ask ("set up Push
   Notifications" → yes, generate a new Apple Push Notifications service key),
   or do it now:

   ```bash
   npx eas-cli@latest credentials     # iOS → production → Push Notifications: Manage your Apple Push Notifications Key → set up
   ```

   EAS keeps the key; nothing about it goes into Supabase or this repo.
4. **A new build.** `app.json` now turns remote notifications on (the
   `aps-environment` entitlement), so this needs a new native build, not an
   update: `npx eas-cli@latest build --platform ios --profile development`
   (or `preview` / `production`).
5. **Recommended: lock the sending.** On expo.dev, in the account's Access
   tokens settings, turn on **Enhanced Security for Push
   Notifications** and create an access token, then:

   ```bash
   npx supabase secrets set EXPO_ACCESS_TOKEN=<the token>
   ```

   Without it anyone who learned a device's push token could send to it;
   with it only this function can. (Skip it and pushes still work.)
6. **Deploy.** `npx supabase functions deploy push-send`

**Check it, with two accounts and one real iPhone:**

1. On the iPhone (the new build), sign in as account A and turn Reminders on
   (Settings → Reminders), allowing notifications. Then
   `select platform, app_version, updated_at from public.push_devices;` shows a
   row. (No row: the build has no EAS project id, or notifications are not
   allowed, or it is Expo Go or a simulator.)
2. Put the app in the background. As account B (another phone, or Expo Go),
   send A a friend request. The push "Friend request" arrives in a few seconds;
   tapping it opens Community.
3. `select kind, state, created_at from public.push_outbox order by created_at desc limit 5;`
   shows it `sent`. If it says `pending`: `select public.push_kick();` says why
   (as for report alerts), and Edge Functions → push-send → Logs has a line for
   anything Expo refused. `dropped` means it was not allowed at send time
   (blocked, switched off, no longer a member, more than 20 in the hour, or
   older than an hour).
4. Settings → Reminders → "From your groups" → Friends off, then another
   request from B: nothing arrives, and its row says `dropped` or is absent.

**The privacy page needs one more line** (not edited here; `site/privacy.html`):

> If you allow notifications and are signed in, we store a push token for your
> device so we can tell you about announcements, friend requests, class work
> and group khatms. Notifications are delivered through Expo's push service
> (Expo, 650 Industries, Inc.) and Apple or Google, which receive that token
> and the notification's text. The token is deleted when you sign out or
> delete your account.
