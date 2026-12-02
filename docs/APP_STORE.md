# App Store submission

Everything to paste or answer in App Store Connect for Hudhud 1.0.0 (`com.hudhudapp.ios`), written against the branch as merged on 17 November 2026 (slug, scheme and EAS project are `hudhud`; a first production build, 1.0.0 build 1, has been made and uploaded; App Store Connect app id 6835509723). Lines marked **check** were not verified and need the owner's eye before they are relied on.

Apple facts below were read from Apple's pages on 16 November 2026: [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/), [age ratings](https://developer.apple.com/help/app-store-connect/reference/age-ratings-values-and-definitions), [app privacy details](https://developer.apple.com/app-store/app-privacy-details/), [review guidelines](https://developer.apple.com/app-store/review/guidelines/).

## 0. What the audit changed and found

Fixed in the repo:

| What | Why |
|---|---|
| `expo-asset` installed | `expo-doctor` failed: a peer of `expo-audio`, "may crash outside Expo Go" without it (since added on `redesign/reference` too). |
| `ios.supportsTablet: false` | iPhone only for 1.0. No iPad screenshots are needed. Reviewers may still run it on an iPad in iPhone mode: **check** it once in TestFlight. |
| `ios.privacyManifests` | Required-reason APIs used by the installed modules (their own `PrivacyInfo.xcprivacy` files): UserDefaults `CA92.1`; file timestamp `C617.1`, `0A2A.1`, `3B52.1`; disk space `E174.1`, `85F4.1`; boot time `35F9.1`. `NSPrivacyTracking` false. |
| `NSPhotoLibraryAddUsageDescription` | The streak card is shared as an image; "Save Image" in the share sheet crashes an app without this string. |
| `expo-router` `sitemap: false`, `src/app/+not-found.tsx` | The router's built-in `/_sitemap` page listed every route, and an unknown link showed its "Unmatched Route" page. Both now open Today. |
| `src/app/dev/_layout.tsx` | `/dev/bird` and `/dev/arabic` had no release guard and could be opened by `hudhud://dev/bird`. All of `/dev` now redirects to Today in a release build. |

Confirmed, no change needed:

- Icon is 1024 × 1024 with no alpha. Splash is set for light and dark.
- `usesNonExemptEncryption: false` is right: the app only uses HTTPS and the system's SHA-256 (PKCE and the Apple nonce, `src/lib/supabase.ts`).
- `usesAppleSignIn: true` gives the Sign in with Apple entitlement. No background modes. Push is now on (`enableRemoteNotifications: true`), so the build carries the `aps-environment` entitlement, and `associatedDomains` (`applinks:hudhudhifz.com`) for invite links: both arrived by merge and were not re-inspected in a generated project (**check**).
- Generated Info.plist has one purpose string (photo library add, for saving the streak card; the photo library read string went with profile photos and `expo-image-picker`), no camera or microphone, portrait only, ATS with arbitrary loads off, URL schemes `hudhud` and `com.hudhudapp.ios` (as generated before the scheme was renamed from `hifzapp`; **check** build 2).
- `eas.json`: `appVersionSource: remote` with `autoIncrement` on production. EAS keeps and raises the build number; the version shown to people stays `expo.version` in `app.json` (1.0.0). **check** this reading in the first build's output.
- `?preview=` on the social routes and `/account` is behind `__DEV__` (`src/state/social-screen.tsx`, `src/app/account.tsx`).
- `npx expo export --platform ios` succeeds. Typecheck, lint and tests pass.

Still open, for the owner:

1. **Build 1 does not have this branch's fixes.** It was made from `redesign/reference` before the privacy manifest, the Save Image purpose string, the `/dev` guard and the sitemap switch were merged. Apple usually emails about missing required-reason declarations (ITMS-91053) after upload. Make build 2 once this branch is merged, and submit that one for review.
2. **Revoking Sign in with Apple needs the `apple-token` function deployed.** `deleteAccount()` (`src/state/account.tsx`) deletes the Supabase user and all its data, and first asks the `apple-token` Edge Function to revoke the person's Apple token, as Apple's account deletion page asks of apps with Sign in with Apple. Until the function and its secrets are deployed (`supabase/functions/README.md`) that call does nothing; deletion still works.
3. **No age question at sign-up.** The terms say 13+; the app does not ask. See section 3.
4. **Anonymous ratings are now built** (Settings > Help improve Hudhud, off by default; `src/lib/pooled.ts`). The App Privacy rows for them are in section 2 under "Anonymous ratings"; the server half (`supabase/migrations/20261116300000_pooled_ratings.sql`) must be applied in the SQL editor before the switch is shown to anyone in a release, or sends are refused and retried.

## 1. Listing text

### Name and subtitle (30 characters each)

"Hudhud" alone may be taken. Try in this order:

| Name | Subtitle |
|---|---|
| Hudhud: Quran Hifz Planner | Memorize, review and read |
| Hudhud Hifz: Memorize Quran | A daily plan that fits you |
| Hudhud - Quran Hifz & Review | Plan, recite, keep it |

### Promotional text (170)

> Tell Hudhud what you know and how many minutes you have. It plans each day: what to review, what to learn next, and what to read. Recite from the app's mushaf or your own.

### Description

> Hudhud plans and tracks your Quran memorization, review and reading.
>
> Tell it what you have memorized, how well you hold it, and how many minutes you have on which days. Each day it gives you a short list: recent review, older review, and new lines. You recite from the app's mushaf or your own, then say how it went: solid, shaky or forgot. The plan adjusts.
>
> Hudhud has a full mushaf to read and listen to, with a translation and tafsir. It does not check your recitation.
>
> What it does
>
> • A daily plan sized to your minutes, with review paid first
> • Review that comes round on a schedule: weak sections sooner, strong ones less often
> • The whole Quran by juz, hizb and section, with what you keep and what is slipping
> • Forgotten material relearned before anything new
> • A reading plan (khatm) beside memorization, by finish date or daily amount
> • A recitation timer that learns your pace
> • Streaks, streak freezes, and an emblem for each surah you memorize
> • The week ahead, your history and a weekly review
> • Page numbers that match the mushaf in the app
> • Dated goals: a surah, juz or amount to have memorized by a day
> • Local reminders at the time you choose
> • Light and dark themes
>
> With an account (optional)
>
> • Your progress is backed up and restored on a new phone
> • Friends: add by handle or code, and see each other's progress if you both share
> • Accountability partners: a friend you agree to keep going with, each with your own weekly aim
> • Recent activity: friends' milestones (a surah, a juz, a streak) with a MashaAllah
> • Groups: private by code or public, with a board, announcements from the admins, and a shared khatm
> • Classes: a teacher sets assignments and records checks for students
> • Invite links for friends, groups and classes
> • Notifications for announcements, friend requests and assignments (you choose which)
>
> The app works fully without an account, and then nothing leaves your phone. With an account, friends, groups and classes see only a summary of your progress; you choose what each sees and can turn sharing off. There is no chat, no ads and no tracking. Accounts are for ages 13 and over.
>
> Quran structure data from Tanzil.net (CC BY 3.0).

### Keywords (100 bytes)

Do not repeat words that are in the chosen name. For the first name ("Hudhud: Quran Hifz Planner"):

```
memorize,memorization,review,murajaah,tahfiz,khatm,juz,surah,tracker,streak,islam,muslim,koran,hafiz
```

If the name does not contain "planner", swap `koran` for `planner`.

### Other fields

| Field | Value |
|---|---|
| Primary category | Education |
| Secondary category | Reference (**check**: Lifestyle is the common alternative for Quran apps; Productivity also fits) |
| Copyright | `2026 <owner's legal name>` (no © sign: Apple adds it) |
| Support URL | https://hudhudhifz.com/support |
| Marketing URL | https://hudhudhifz.com |
| Privacy Policy URL | https://hudhudhifz.com/privacy |
| Price | Free. No in-app purchases. |
| Sign-in | Optional in the app. In App Review Information still tick "Sign-in required" so the demo account fields appear (section 5). |
| Content rights | "Contains third-party content": Yes, with the rights to use it. Tanzil metadata (CC BY 3.0), surah name artwork (CC BY 4.0), similar-verse data (CC0), page tables from DigitalKhatt (MIT), Lucide symbols (ISC), fonts (OFL), all credited at https://hudhudhifz.com/credits. |

### TestFlight (external testing)

**Beta App Description** (App Store Connect > TestFlight > Test Information; up to 4000 characters):

> Hudhud is a daily planner for memorizing the Quran (hifz), keeping what you have memorized, and reading it through.
>
> Tell it what you already know and how many minutes you have each day. It gives you a short plan: review first, then new lines to memorize. You recite from the app's mushaf or your own, then tap how it went: solid, shaky or forgot. The plan adjusts to how you are holding each part.
>
> The app has a mushaf with recitation audio, a translation and tafsir. It does not listen to your recitation.
>
> You can also plan a khatm (reading the whole Quran) by a finish date or a daily amount, set dated goals ("Al-Kahf in 3 weeks"), take lighter days when travelling or ill, and keep a streak.
>
> Everything works without an account. Signing in is optional and adds a backup of your progress, friends, groups and classes.
>
> This is a test version: things may change, and your feedback shapes what comes next.

**What to Test** (per build; edit each time):

> Thank you for testing Hudhud.
>
> Please try:
> • Setting up: tell it what you have memorized and your daily minutes. Does the first day's plan make sense?
> • A few days of use: recite, rate each task, and see whether the next days feel right (not too much, not too little).
> • Memorize now: start new lines whenever you want, even before review is done.
> • Goals: You > Goals, or a juz's page > Set a goal.
> • Lighter days: Settings > Your plan > Lighter days.
> • Anything that freezes, crashes, or does something twice when tapped.
>
> To send feedback, take a screenshot in the app and tap Share Beta Feedback, or open TestFlight > Hudhud > Send Beta Feedback. Tell us what you tapped just before anything went wrong.

**Feedback email**: support@hudhudhifz.com. **Marketing URL / Privacy Policy URL**: as above. External testers need the first build reviewed by Apple (usually within a day); the review uses the demo accounts and notes below.

## 2. App Privacy answers

**Do you or your third-party partners collect data from this app?** Yes.

Apple's "collect" means data sent off the device and kept. Without an account nothing is sent. Everything below is collected only for signed-in people, is **linked to the user**, is **not used for tracking**, and has one purpose: **App Functionality**.

| Apple data type | What it is here | Proof |
|---|---|---|
| Contact Info → Email Address | The sign-in email (typed, or from Apple or Google) | `src/state/account.tsx` (`signUpWithEmail`, `signInWithApple`, `signInWithGoogle`) |
| Contact Info → Name | Display name on the profile | `src/state/account.tsx` (`updateProfile`), `supabase/migrations/20261116000000_profiles.sql` |
| Identifiers → User ID | Account id and the chosen handle | same files (`checkHandle`, `profiles.handle`) |
| User Content → Other User Content | Group and class names and descriptions, announcements, teachers' assignment and check notes, reports sent to us (also emailed to support by the `report-alert` function); accountability partners' words of encouragement (one of four fixed phrases, never free text) | `src/lib/social/api.ts` (`createGroup`, `updateGroup`, `postAnnouncement`, `createAssignment`, `recordCheck`, `report`, `cheerPartner`) |
| Identifiers → Device ID | The Expo push token of a signed-in phone, kept so the server can send the notifications listed in the description; sent through Expo's push service | `supabase/migrations/20261116250000_push.sql` (`push_devices`, `register_push_device`); **check**: declared on the cautious reading that a push token is a device-level id |
| Usage Data → Product Interaction | (a) The backup: what is memorized and how strong, the recitation and reading log, plan settings, reading position, pace. (b) While sharing is on (the default once signed in; off in Settings > Sharing): the progress summary and one activity row a day. (c) Which announcements were opened. (d) Accountability partners: who partners with whom and each one's aim in days a week; a partner reads the other's recited days of the last week from (b). (e) Milestones the server notes from (b) (a surah, juz, section count, streak or khatm reached, with its day; kept 60 days) and friends' reactions to them, one of three fixed words. | `src/lib/backup.ts`, `src/state/backup.tsx`; `src/lib/social/summary.ts`, `src/lib/social/uploader.ts`; `api.ts` (`markAnnouncementsRead`, `invitePartner`, `setPartnerAim`, `reactMilestone`, `setFeed`), `supabase/migrations/20261201100000_partners.sql`, `20261201110000_activity.sql` |

Photos or Videos is **no longer collected**: profile photos were removed from the app (2026-11-18), nothing picks or uploads a photo. Untick User Content → Photos or Videos in App Store Connect with the first build without them. Every photo uploaded by earlier builds was deleted from the server on 2026-11-18 (bucket emptied, `…20261118100000_remove_photos.sql`), and the server refuses new ones.

For each type App Store Connect asks the same three things. Answer: purpose **App Functionality** only; linked to identity **Yes**; tracking **No**.

**check**, two judgement calls:

- *Product Interaction* is the nearest Apple type for learning progress ("saved place in a game… or other information about how the user interacts with the app"). *Other Usage Data* would be the fallback. Apple gives no example for this kind of data.
- *Device ID*: the backup carries a random id made by the app for each install (`newDevice()` in `src/state/backup.tsx`), so the app can tell which phone last wrote. It is not a device-level or advertising id and changes on reinstall. Device ID is declared anyway for the push token (table above), which covers this too.
- *Device ID (activity, 2026-12-02)*: while sharing is on, each phone sends a random per-install id (`lib/social/ledger.ts`, localStorage `hudhud.activity`) and the time each day's figures last changed, with that day's activity (`put_activity`, `activity_devices`), so a deletion or correction reaches friends and an out-of-date phone cannot undo it. Linked to the account, App Functionality, not tracking; covered by the Device ID row already declared (linked) for the push token. Deleted with sharing off or the account.

### Crash reporting (everyone, signed in or not; not linked to identity)

`expo-observe` (EAS Observe, Expo's own crash and error reporting) is in preview and production builds; the one switch is `CRASH_REPORTING` in `src/lib/crash-report.ts`. It sends to Expo, with no account needed and nothing that says who the reciter is. For each row answer: linked to identity **No**; tracking **No**.

| Apple data type | What it is here | Purpose | Proof |
|---|---|---|---|
| Diagnostics → Crash Data | Native crash reports (from iOS MetricKit) and JavaScript errors: the error's kind, its words with emails, handles, ids and long numbers removed, the stack, device model, iOS and app version | App Functionality | `src/lib/crash-report.ts` (`reportOf`, `scrubText`), `src/lib/error-log.ts` |
| Diagnostics → Performance Data | App start timings the package always records, when the app became usable (`markInteractive`), and how long each screen took to draw, tagged with the route's pattern only (every parameter filtered: `FILTERED_ROUTE_PARAMS`) | App Functionality | `expo-observe`, `src/lib/crash-reporter.ts` (`startCrashReporting`, `markInteractive`); no network traces |
| Diagnostics → Other Diagnostic Data | Session and launch ids, Expo SDK and update details | App Functionality | `expo-observe` |
| Identifiers → Device ID | A random id the package makes for the install (not the IDFA or IDFV; gone on reinstall). **check**: Device ID is already declared, linked, for the push token, and App Store Connect takes one answer per data type, so keep the stricter **linked** answer and add the purpose Analytics | App Functionality, Analytics | `expo-observe` |
| Location → Coarse Location | Expo keeps the IP address a report came from and the country derived from it; the app never reads location | Analytics | Expo's "Store privacy declarations" page for Observe |
| Usage Data → Product Interaction | The trail of screens before a crash, as route patterns only ("/juz/3", "/join/[code]": no query, codes or handles). Already declared (linked) for the backup, which is the stricter answer | Analytics (add to the existing App Functionality) | `src/lib/crash-reporter.ts` (`trailRoute`), `scrubRoute` |

Never sent: account id, email, name, handle, progress, plan, ratings, anything typed, screenshots, session replay, view hierarchy, console logs, network requests. Expo keeps records about 90 days. These answers follow https://docs.expo.dev/eas/observe/reference/store-privacy-declarations/ ; if `CRASH_REPORTING` is turned off and `expo-observe` uninstalled for the store release, delete this subsection's rows and Coarse Location again.

### Anonymous ratings (opt-in, signed in or not; not linked to identity)

Off by default; one switch, Settings > Help improve Hudhud. While on, once a week, one record per passage recited goes to Supabase, always without the account's token (a signed-out client; the server lets only the signed-out role write). A record is exactly: passage number, kind (new / review / relearn), days since last recited (6 bands), strength before (5 bands), rating, seconds a line (19 bands, once per timed recitation), app version. The server stamps the week; the client sends no time. With it goes a random install key made for this alone (not the account id, not the backup's install id), replaced yearly; only its SHA-256 is kept. Readable back only as totals per cell, and only cells 20 or more phones made. For each row answer: linked to identity **No**; tracking **No**.

| Apple data type | What it is here | Purpose | Proof |
|---|---|---|---|
| Usage Data → Product Interaction | The ratings records above. Already declared (linked) for the backup, which is the stricter answer; add the purpose Analytics | Analytics, Product Personalization (**check**: only once `USE_POOLED_PRIORS` is turned on; until then Analytics alone) | `src/lib/pooled.ts` (`recordsOf`, `PooledRecord`), `src/state/pooled.tsx`, `…300000_pooled_ratings.sql` |
| Identifiers → Device ID | The random install key (its fingerprint), replaced yearly and gone on reinstall. Already declared (linked) for the push token, the stricter answer; add the purpose Analytics | Analytics | `newKey()` in `src/state/pooled.tsx`, `withKeys` in `src/lib/pooled.ts` |

**check**: Apple's "linked to the user" asks whether data is tied to an identity; these records are not, by construction, but App Store Connect takes one linked/not-linked answer per data type, and both types above are already declared linked for other features. Keep **linked** for both and add the purpose. If the owner prefers, this feature's rows alone would be "Data Not Linked to You". Supabase sees the IP address of each request, as for every request; it is not stored with the ratings. Raw rows are kept 730 days.

Third parties that receive data: **Supabase** (accounts, backup, sharing), **Apple / Google** (sign-in), **Expo** (push delivery; crash and error reports).

Not collected (verified against `package.json`: no analytics or ads package; the network clients are `@supabase/supabase-js`, `expo-observe` and the mushaf's downloads):

- No advertising data, no analytics beyond the crash reporter's rows and the opt-in anonymous ratings above.
- No precise location (and no location permission), Contacts, Health, Financial Info, Purchases, Browsing or Search History, Audio.
- No Sensitive Info: the app never asks for or stores a statement of belief. (**check**: Apple lists "religious or philosophical beliefs" under Sensitive Info; using a Quran app is not that, and comparable apps do not declare it.)
- No Customer Support data: "Report a problem" opens the phone's mail app (`src/lib/support.ts`); the app sends nothing itself.
- Passwords go to Supabase Auth and are stored hashed; Apple has no data type for them.
- The mushaf (all plain GETs of public resources; no identifier, account, progress or anything typed is sent; each service sees the IP address as for any download; nothing is collected in Apple's sense; listed on the privacy page):
  - page fonts (QPC V4 woff2) from `static.qurancdn.com` (plain, ~15 MB for 604) or `verses.quran.foundation` (tajweed light/dark, ~60 MB each), downloaded in the background once the reader opens and kept in Documents (`src/lib/qcf-fonts.ts`);
  - recitation audio streamed a surah at a time from `audio-cdn.tarteel.ai` or `download.quranicaudio.com`, or an ayah at a time from `audio-cdn.tarteel.ai` or `verses.quran.com` for the two mujawwad recitations (QUL's surah-by-surah recitations, `src/lib/recitations.ts`, `src/lib/ayah-player.ts`), only when the reciter presses Play, or a surah's file downloaded from there and kept when the reciter chooses a reciter for it (`src/lib/surah-audio.ts`);
  - the translation (Saheeh International) and the tafsir (Ibn Kathir), both from QUL, are bundled: nothing is fetched for them.
- Reminders are local notifications. Push goes through Expo's push service, which receives the token and the notification's text to deliver it; it is a processor, not a tracker.

**Tracking:** No. `NSPrivacyTracking` is false in the privacy manifest.

## 3. Age rating

Apple's current questionnaire (the 4+ / 9+ / 13+ / 16+ / 18+ system). Its exact answer labels were not visible on Apple's reference page: **check** them on screen.

| Question | Answer |
|---|---|
| **In-app controls** | |
| Parental Controls | No |
| Age Assurance | No |
| **Capabilities** | |
| Unrestricted Web Access | No (links open only Hudhud's own pages) |
| User-Generated Content | **Yes** (names, handles, group names and descriptions, announcements) |
| Social Media | No (no feed, likes, comments or shares) |
| Messaging and Chat | No. Members cannot write to each other; only a group's admins and a class's teachers post announcements. **check**: Apple's definition includes "public posting". Answering Yes does not change the rating (both sit in 4+). |
| Advertising | No |
| **Mature themes** | |
| Profanity or Crude Humor | None |
| Horror/Fear Themes | None |
| Alcohol, Tobacco, or Drug Use or References | None |
| **Medical or wellness** | |
| Medical or Treatment Information | None |
| Health or Wellness Topics | No |
| **Sexuality or nudity** | |
| Mature or Suggestive Themes | None |
| Sexual Content or Nudity | None |
| Graphic Sexual Content and Nudity | None |
| **Violence** | |
| Cartoon or Fantasy Violence | None |
| Realistic Violence | None |
| Prolonged Graphic or Sadistic Realistic Violence | None |
| Guns or Other Weapons | None |
| **Chance-based activities** | |
| Gambling | No |
| Simulated Gambling | None |
| Contests | Infrequent (friend and group leaderboards rank people by points or progress; no prizes). **check** |
| Loot Boxes | No |

**Expect 4+.** User-generated content and infrequent contests are both inside Apple's 4+ tier; moderation does not change the rating (it is guideline 1.2, not the questionnaire).

**The app's own minimum.** The terms set 13+ for accounts, and the app does not ask for age when an account is made. Under "Age Categories and Override" Apple offers "Override to Higher Age Rating" for an app whose terms carry an age requirement. Recommended: **override to 13+**, because every feature with other people's content sits behind an account that is 13+ by the terms. The alternative is to leave it at 4+ on the ground that the app is fully usable without an account; then expect a reviewer to ask how under-13s are kept out of accounts. Either way the 13+ rule stays in the terms (`site/terms.html`, "Accounts") and the privacy policy ("Children").

## 4. Review notes

Paste into "Notes" (under 4000 bytes). Fill in the bracketed parts.

```
Hudhud plans and tracks Quran memorization, review and reading. It has a
mushaf to read (with a translation and tafsir) and recitation audio to listen
to: people recite from it or from their own printed mushaf and then rate how
it went. The app does not listen to or check recitation.

NO ACCOUNT NEEDED
All planning and tracking works without signing in, and then no data leaves
the device. On first launch, answer the setup questions (any answers work) to
reach the Today tab.

SIGNING IN (optional)
You tab > Sign in. Options: Sign in with Apple, Google, or email and password
(guideline 4.8: Sign in with Apple is offered beside Google).

Demo accounts (email and password):
  Account A (teacher, group owner): [email A] / [password A]
  Account B (friend, student):      [email B] / [password B]
Signing in on a fresh install asks "Restore your progress?": tap Restore.

WHAT AN ACCOUNT ADDS (Community tab)
- Friends: Account B is A's friend. Tap them to see their progress.
- Groups: "[private group name]" has an announcement and a shared khatm.
  "[public group name]" is public: Community > Find a group lists it.
- Classes: "[class name]". A is the teacher (New assignment, Record a check,
  This week);
  B is the student and sees the assignment under To do.
- Backup: progress is saved to the account and restored on a new phone.
While signed in, friends, groups and classes see a summary of progress (per-juz
totals, streak, noor), never the history. The person chooses what each
audience sees, or turns it off: Community > the eye icon, or Settings > Sharing.

USER-GENERATED CONTENT (guideline 1.2)
There is no chat. The only user content is names, handles, group names and
descriptions, and short announcements posted by a group's
admins or a class's teachers.
- Filter: names, group names, descriptions, notes and announcements are
  checked for blocked words, links and contact details before they are saved,
  on the device and again on the server.
- Report: a person (their page > More > Report), a group or class (More >
  Report group), a public group in Find a group, an announcement (tap it >
  Report). Reports come to us and we act on them within 24 hours.
- Block: a person's page > More > Block. Blocked people are listed under
  Community > Blocked.
- Group owners can remove and ban members.
- Contact: support@hudhudhifz.com, https://hudhudhifz.com/support,
  rules at https://hudhudhifz.com/rules.

ACCOUNT DELETION (guideline 5.1.1(v))
You tab > the account row > Delete account. It deletes the account, profile,
backup, and everything shared, at once, and revokes the Sign in with
Apple token.

PERMISSIONS
Notifications: asked only when the person chooses to turn reminders or
notifications on. Reminders are local. Signed-in people can also get a push for
a new announcement, a friend request, an assignment or a check; never
marketing.

The app is iPhone only.
```

**check** before pasting: the "within 24 hours" promise is the owner's to make; and that the account still has a backup when the reviewer signs in.

## 5. Demo accounts

The owner makes these on the live project, in the TestFlight build, on one phone (sign out between accounts) or two. Use two addresses whose mail you can read; the sign-up code arrives by email.

**Quicker, with no mail needed:** Supabase dashboard > Authentication > Users > Add user > Create new user, with the email and password, and **Auto Confirm User** ticked. Then in steps 1 and 10 sign *in* (not up) with those details; the profile is made on the first sign-in. Suggested addresses: `appreview-a@hudhudhifz.com` and `appreview-b@hudhudhifz.com`. The passwords are kept outside the repository (never commit them).

1. **Account A.** Finish setup with a few juz marked as memorized. You > Sign in > sign up by email. Enter the emailed code. Set a name and handle (You > account row).
2. Recite one task on Today, so there is a streak and a history.
3. Open Community. Sharing is on by default once signed in; leave it on (the eye icon shows what each audience sees).
4. **Private group.** Community > New group > name it, leave it private > Create group. Open it; note the invite code.
5. In the group: post an announcement (Announcements > new > Post). Start a khatm ("Start a khatm"), tap a juz > "I'll read it".
6. **Public group.** Community > New group > name it, add a one-line description > Create group. Group settings > Public on.
7. **Class.** Community > Start a class > name it > Start class. Note the class code.
8. Community > Add a friend: note "Your code".
9. Sign out (Settings > Log out). Progress stays on the phone, so before making B either use a second phone or Settings > Start over.
10. **Account B.** Finish setup with different answers. Sign up with the second address. Leave sharing on.
11. Community > Add a friend > "Their code" > A's code. Join the private group with its code (Join a group) and the class with its code (Join a class). Take a juz in the group's khatm.
12. Sign back in as **A** ("Restore your progress?" > Restore). Accept the friend request if one is waiting. Open the class > New assignment > pick a range for B > Assign. Open B in the class > Record a check.
13. Sign in once more as B and confirm the assignment shows under To do. Leave both accounts signed out.
14. Put both emails and passwords in the review notes. Do not turn on two-factor or change the passwords during review.

**check**: the exact button names in steps 5 and 6 (the group screen's khatm and announcement entry points) against the build; they were read from code, not tapped through.

## 6. Screenshots

Apple's current rules: 1 to 10 per size, PNG or JPEG, no alpha. For an iPhone-only app one set is enough if it is the large Dynamic Island class: **1320 × 2868** (iPhone 18 Pro Max and other 6.9-inch phones; 1290 × 2796 and 1260 × 2736 are also accepted). Apple scales it down for smaller phones. Apple's page contradicts itself on whether the medium class (1206 × 2622) is the required one: **check** what App Store Connect asks for when uploading; if it wants the medium size too, retake the same screens on an iPhone 18 Pro.

No iPad set is needed while `supportsTablet` is false.

Plan, in order, light theme, status bar at 9:41:

| # | Screen | Caption |
|---|---|---|
| 1 | Today, with the day's tasks | Your day, planned for you |
| 2 | Plan summary (finish date and curve) | A plan that fits your minutes |
| 3 | Recite: the passage step with the timer | Recite, then say how it went |
| 4 | "How did it go?" ratings | Say how it went |
| 5 | Quran tab: the 30 juz | See all you keep |
| 6 | A juz path | Section by section |
| 7 | Community: friends, groups and classes | Friends, groups and classes |
| 8 | Streak or the completion moment | Keep your streak |

**Captured so far: one draft.** `docs/app-store/screenshots/draft-02-plan-summary.png` (1320 × 2868, no alpha, Expo Go on an iPhone 18 Pro Max simulator, iOS 27.2). The other seven were not captured cleanly: see `docs/app-store/screenshots/README.md` for why and how to take them. Take the final set from the TestFlight build, with the demo accounts for the Community screen.

## 7. Submission checklist

Run commands from the repo root. Only what is still to do is listed.

**Build 2** (build 1 exists and is uploaded; `eas init`, the Supabase keys in `eas.json` and `ascAppId` are done)

- [ ] 1. Merge this branch into `redesign/reference`.
- [ ] 2. `npx eas-cli@latest build --platform ios --profile production` — signs in with the Apple ID if the session lapsed; say yes if it offers to set up Push Notifications or regenerate the provisioning profile (push and associated domains change the app id's capabilities). The build number rises to 2 by itself.
- [ ] 3. `npx eas-cli@latest submit --platform ios --latest` — uploads it to app 6835509723.
- [ ] 4. Wait for the "build processed" email. If Apple emails about a missing privacy-manifest reason (ITMS-91053), add the reason it names to `ios.privacyManifests` in `app.json` and rebuild.
- [ ] 5. Export compliance: nothing to answer if the build shows no warning (`ITSAppUsesNonExemptEncryption` is false). If asked: "None of the algorithms mentioned above".

**Supabase, before any outside tester signs in**

- [ ] 10. Auth > URL Configuration > Redirect URLs: `hudhud://auth/callback` is present (the scheme changed from `hifzapp`; drop the old entry once no build uses it).
- [ ] 11. Same list: remove `exp://**` (it is for Expo Go only).
- [ ] 12. Auth > Providers > Apple: Client IDs include `com.hudhudapp.ios` (native sign-in uses the bundle id). Remove `host.exp.Exponent` if it was added for Expo Go.
- [ ] 13. Auth > Providers > Google: on, with its client id and secret; the Google console lists the Supabase callback URL.
- [ ] 14. Auth > SMTP: a real sender on the hudhudhifz.com domain (the built-in sender is rate-limited and for testing only).
- [ ] 15. Auth > Email templates: the confirmation email carries the code; the reset email links to `https://hudhudhifz.com/reset`.
- [ ] 16. All migrations in `supabase/migrations/` are applied to the live project, in order.
- [ ] 16a. Everything in `supabase/functions/README.md` is done: `apple-token` (revokes Sign in with Apple on deletion), `report-alert` (emails reports to support), and push (the APNs key on EAS, the push function and its secrets).
- [ ] 16b. Invite links: `https://hudhudhifz.com/.well-known/apple-app-site-association` is served and names the app id, so `/join/…` and `/add/…` open the app.
- [ ] 17. The site is live: `/privacy`, `/terms`, `/rules`, `/support`, `/credits`, `/reset` all load.

**TestFlight**

- [ ] 18. Add yourself as an internal tester; install from TestFlight.
- [ ] 19. On a real iPhone: setup, a timed recitation, a reading session, reminders on (the system prompt appears), a reminder arrives.
- [ ] 20. Sign in with Apple, with Google, and by email (code arrives; reset link opens the app). Sign out.
- [ ] 21. Streak > share the card > Save Image (must not crash).
- [ ] 22. Backup: sign in on a second install and restore.
- [ ] 23. Community: friend by code, group, announcement, report, block.
- [ ] 24. Delete account (one made with Sign in with Apple): the account and its data are gone in the Supabase dashboard, and Hudhud is gone from iPhone Settings > Apple Account > Sign in with Apple.
- [ ] 25. Open `hudhud://dev/bird` from Notes or Safari: it must land on Today.
- [ ] 26. Run it once on an iPad (iPhone mode) to see nothing is cut off.
- [ ] 27. Make the two demo accounts (section 5).

**The listing**

- [ ] 28. Name, subtitle, promotional text, description, keywords, URLs, copyright, categories (section 1).
- [ ] 29. Screenshots from the TestFlight build (section 6).
- [ ] 30. App Privacy answers (section 2); publish them.
- [ ] 31. Age rating answers and the override decision (section 3).
- [ ] 32. Content rights: third-party content, with rights (section 1).
- [ ] 33. Pricing: free; availability: the countries you want.
- [ ] 34. App Review Information: your name, phone in +international form, email; sign-in required: tick it and give Account A; paste the notes (section 4).
- [ ] 35. Select the build. Release: manual, so nothing goes live before you say.
- [ ] 36. Submit for review.
