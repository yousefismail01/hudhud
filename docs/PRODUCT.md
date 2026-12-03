# Product

<!-- impeccable:product-schema 1 -->

## Platform

ios

## Users

Solo reciters first (owner, 2026-12-02): adults memorizing the Quran on their own, beside work or study, one reciter on one phone. Friends, groups, accountability partners and teacher-led classes are layers on top of the solo flow, never its premise; nothing depends on an account.

## Product Purpose

Hudhud plans and tracks Quran memorization (hifz), with reading cover to cover (khatm) beside it. The reciter says what they know, how many minutes they have and on which days; the app builds each day's plan, protecting what is memorized before adding new lines, and records how each recitation went. Success is a reciter who keeps what they have memorized while steadily adding to it, and who can trust every figure the app shows.

## Positioning

Three things the owner holds as never to be compromised (2026-12-02):

- **The planning engine.** A daily plan costed in minutes against the reciter's budget: spaced review first (recent, young, older material on its cycle), repair before new work, new lines with what is left. The plan is conservative and explains itself (Why this?).
- **Honest progress.** Every figure comes from what was actually recited and rated: no inflated percentages, a single rated session is said as one, current measures are never shown as historical, estimates are called estimates, and words never shame (no "missed", "behind" or "overdue" aimed at the reciter).
- **A full mushaf reader.** A complete, licensed Madinah mushaf (QPC V4 pages), Saheeh International translation, recitations ayah by ayah, tied to the plan (today's tasks on the page) without reading ever counting as memorizing.

## Operating Context

- Used daily, often at fixed times (after Fajr, before sleep), with the reciter reciting from memory and rating themselves Solid, Shaky or Forgot; or logging something recited away from the app.
- Days are the phone's calendar days; weeks run Monday to Sunday; the set days as they were on each date judge streaks and figures; travel across the date line is excused.
- A teacher may assign and check work in a class; checks apply only with the student's consent and are never the student's recitation.

## Capabilities and Constraints

- Expo / React Native, iOS first (HIG, SF Symbols, Liquid Glass where available); Android kept technically compatible, not a design target yet.
- Local SQLite is the source of truth; optional Supabase account for backup, friends, groups and classes; signed out, nothing leaves the phone.
- Terminology: juz, surah, ayah, section (a ruku' passage), mushaf, Noor, khatm, rescue; surah names are the owner's metadata (`name_simple`), earlier spellings kept for search. The glossary is `docs/CONTENT_STYLE_GUIDE.md`.
- No durations are recorded for hifz sessions; planned minutes are estimates.
- Detailed rules and invariants: `CLAUDE.md`; figures and their definitions: `docs/METRICS.md`.

## Brand Commitments

- Name: Hudhud (formerly Hifz); the hoopoe companion appears at most once per screen.
- Voice: warm, plain, short; no exclamation marks, slogans, em dashes or guilt (`docs/CONTENT_STYLE_GUIDE.md`).
- Art is the owner's; no people, Prophets or angels in any artwork or symbol; no Quranic text as decoration.
- Visual reference: the Brilliant iOS app (`docs/REFERENCE_BRILLIANT.md`); standards in `docs/DESIGN_STANDARDS.md` and the docs it names.

## Evidence on Hand

Real data only: every screen reads the reciter's own log, plan and settings. There are no testimonials, user counts or benchmarks to cite; none may be invented. Dev benches (`/dev/*`, `?preview=`) are made-up states for development and never ship.

## Product Principles

1. Keep before adding: review and repair are paid first; new work gets what is left.
2. Say only what the data supports, in the unit it was measured in.
3. Encourage in proportion to what happened; never pressure or shame.
4. Reading sits beside hifz and never counts as memorizing.
5. Polish what exists before adding features (owner, 2026-11-18).

## Accessibility & Inclusion

VoiceOver, Dynamic Type, Reduce Motion and 44 pt targets on every screen; Arabic text labelled in Arabic. English interface only for now (no right-to-left layout yet).

---

The sections below describe the app as built on 2026-11-15 and are kept as history; much has changed since (the mushaf, accounts, Community, settings, history, backup). Trust `CLAUDE.md` over them.

## Route map

```
Root layout      SQLite → Store → Gate
│                Gate shows Onboarding until setup is finished
├── (tabs)       floating pill tab bar, icons only
│   ├── Today        (tabs)/index
│   ├── Journey      (tabs)/journey
│   └── Awards       (tabs)/awards     heading reads "Milestones"
├── juz/[juz]    page grid for one juz          push
├── collection   surah emblems (?surah=N)       push
├── streak       streak detail and calendar     slides up
├── begin        choose what to recite          fade, no swipe-back
└── recite       recite, rate, reward (?task=)  fade, no swipe-back
```

Onboarding is not a route; it replaces the whole stack until finished. There are no modals, no settings screen and no not-found screen. Every screen draws its own close or back control.

## Journey 1: first run (onboarding)

A single step machine in `src/components/onboarding.tsx`. Steps appear or are skipped depending on earlier answers.

| # | Step | What it asks or shows | Notes |
|---|---|---|---|
| 1 | Front | "Memorize the Quran. Keep it for life." | Drifting blobs of surah names |
| 2 | Goal | Whole Quran / Certain juz / Keep what I have memorized | Default: whole Quran |
| 3 | Goal juz | Which of the 30 juz | Only for "Certain juz"; at least one required |
| 4 | Motives | Seven optional reasons | Saved but never used |
| 5 | Track | "Review is what keeps you on track", animated chart | Information only |
| 6 | Why | Three cards on why the plan works | Information only |
| 7 | Know intro | "Now let's talk about what you know" | Information only |
| 8 | Start | Just starting / some / most | Skipped for "Keep" |
| 9 | Memorized | Pick by juz or by surah | Shown if anything is known; the only place Arabic surah names appear |
| 10 | Strength | Strong / Shaky / Forgotten per part | "Forgotten" goes to the relearn queue |
| 11 | Reviewed | This week / This month / Longer | Mapped to 3, 15, 60 days ago |
| 12 | Fact | "Got it. We will keep it safe" | Information only |
| 13 | Order | From the end / From the beginning | Skipped for "Keep" |
| 14 | Schedule | Weekdays and minutes (15 to 90) | At least one day must stay on |
| 15 | Target | No date, or 1 to 10 years | Skipped for "Keep" |
| 16 | Building | Four-stage progress animation, about 3.6 s | Automatic |
| 17 | Summary | Projected finish, progress chart, adjustable minutes | "Commit to my plan" |

Back is available on every step except the first and "Building", and Android's back button follows the same path. A progress bar shows on every question step; the information-only steps have none.

On commit, the answers become progress rows and plan settings, saved together in one transaction, and the Gate reveals the tabs. If the save fails, nothing is written, a message appears, and the button becomes "Try again".

## Journey 2: the daily loop

1. **Today.** A week strip, a headline that changes with time of day, the daily ring (one segment per core task), the streak pill, and the task list. Tasks are up to four kinds:

   | Kind | Meaning | Icon | Base noor |
   |---|---|---|---|
   | Old review | Older material, cycling every 7 to 30 days | clock | 80 |
   | Recent review | Everything from the last 14 days | circular arrows | 40 |
   | New | Today's new lines | leaf | 60 |
   | Rescue | The weakest slipping page | drop | 60 |

2. **Begin** (from the ring). Each remaining task is a glowing ball. "Tap the one you are about to recite. Review comes before new." Tapping one swells it to fill the screen and opens Recite. Tapping a row on Today skips this step.
3. **Recite.** A breathing arch, "I am memorizing / reviewing / rescuing", the range as text (for example "Al-Mulk 1–5", "Page 562"), and the instruction "Recite from memory with your mushaf closed, then check yourself." A timer runs silently from when the screen opens.
4. **Rate.** Solid / Shaky / Forgot.
   - Strength updates for every ayah in the task.
   - Noor is the task's base noor × 1.0, 0.6 or 0.3.
   - If the recitation took at least 20 seconds, the plan's assumed pace is nudged towards the real pace. The reciter is not told.
5. **Reward.** "+N noor", the streak, a level bar, and a "New emblem" card for any surah just completed.
6. **Streak celebration** on the first recitation of the day, and once, a prompt to choose a streak goal (7, 14, 30 or 50 days).
7. **Next or Done.** "Next: …" goes straight to the next task; "Done" returns to Today, where the ring segment fills.

## Journey 3: seeing and correcting progress

- **Journey tab.** A winding path of 30 juz in the reciter's chosen order. Each node is done, current ("You are here") or ahead; an amber dot marks a juz with slipping pages. Tapping the current node starts a recitation if one is pending; any other node opens that juz.
- **Juz screen.** A grid of pages coloured solid, shaky, weak or not memorized. Tapping a page, or "Set the whole juz", offers: Memorized solid / shaky / weak / Not memorized. Applied immediately, with no confirmation or undo.

## Journey 4: rewards

- **Awards tab.** Streak and badge heroes, longest streak, a carousel of personal records (including level), a grid of 12 badges with progress, the emblem collection row, the plan card, and "Start over".
- **Streak screen.** The count, a month calendar of recited days, days recited and longest streak.
- **Collection.** The 58 drawn surah emblems, with tier and the next step for the selected one.

### How the rewards work

| Reward | Rule |
|---|---|
| Noor | Sum of noor earned from every recitation |
| Level | One level per 500 noor |
| Streak | Consecutive active days with a recitation; rest days are skipped, and today is not counted as lost until it ends |
| Badges | Five streak lengths (3, 7, 40, 100, 365), first recitation, first juz, five juz, a solid juz, first rescue, 50 solid recitations, whole Quran |
| Emblem | Earned when a surah is fully memorized |
| Emblem tier | Time the surah has been held solid: Seed, Bronze 7 days, Silver 30, Gold 90, Radiant 365. The clock starts when average strength reaches 0.75 and resets only if the surah stops being complete. A slipping emblem dims but keeps its tier |

## Changing things after setup

| Setting | Can it be changed? |
|---|---|
| Daily minutes | Yes, on the plan card in Awards (10 to 300) |
| Target date | Can only be dropped, and only when it is unreachable |
| Streak goal | Set once, after the first streak |
| Recitation days | No |
| Goal, goal juz | No |
| Memorization order | No |
| What is memorized | Yes, by page or whole juz (iOS only) |
| Everything | "Start over" wipes all data and reruns onboarding |

A settings change replans today only if nothing has been recited yet; otherwise it takes effect tomorrow.

## Voice and terminology

- **Tone:** warm, plain, second person, short sentences. "Less, kept daily, beats more that slips." "Be honest. The plan repairs what is shaky and brings back what is forgotten." "A later date would be kinder."
- **Vocabulary:** juz, surah, ayah, mushaf, noor, rescue. The traditional terms sabaq, sabqi and manzil are not used.
- **Language:** English only, strings written inline. Spelling mixes British ("colour") and American ("memorize").
- **Surah names:** English transliterations from the data file, with spellings that differ from some hard-coded copy.
- **Naming mismatch:** the tab is "Awards" in copy that refers to it, but its heading is "Milestones".

## Removed: the Garden

A tab that showed progress as a garden (trees for juz, flowers for surahs, birds for awards, weather for the streak). It was taken out on 2026-11-15 and deleted on 2026-11-17; it is in git history.

## Product gaps and problems

### Things that behave wrongly

1. **Editing a page resets today.** Marking progress on the Juz screen after reciting clears the day's completed tasks and lets them earn noor again.
2. **Streak badges ignore rest days.** A reciter who rests on any weekday can never earn the 7-day badge or longer, and "Longest streak" can be smaller than the current streak.
3. **A new emblem for surahs 2 to 57 opens the wrong surah**, and those 56 surahs never appear in the Collection.
4. **Tapping "New emblem" skips the streak celebration** and the streak goal prompt.
5. *(Withdrawn on review, 2026-11-15.)* An earlier draft said the streak celebration could show without the streak growing. The first recitation of any day, including a rest day, always adds one to the streak, so the celebration is correct.
6. **The ring says "Done" with a rescue task still pending**, yet still opens Begin.
7. **The Journey "current" node ignores a "Certain juz" goal** (it marks the first incomplete juz in travel order), and while a task is pending its page grid cannot be opened.
8. **Android:** the Juz screen's page editor does not work, and icons have no fallback.

### Decisions worth revisiting

9. **"Forgot" on a new portion still marks it memorized** (at low strength). It returns as review, not as new material.
10. **Two meanings of "weak".** "Forgotten" in onboarding goes to the relearn queue; "Memorized, weak" on the Juz screen stays memorized at low strength.
11. **Rest days offer nothing.** There is no way to recite optionally on a rest day or to do extra once the day is finished.
12. **"Review before new" is advice only.** Nothing orders or enforces it.
13. **No undo or re-rate** after a rating, and closing Recite discards the session silently.
14. **Pace tuning is invisible**, and the timer starts when the screen opens, not when recitation starts.

### Things a reciter will look for and not find

15. Quran text, a mushaf page view, or audio.
16. A settings screen (days, goal, order, target date, streak goal).
17. Recitation history.
18. Backup, export or moving to a new phone.
19. Reminders.
20. Total noor, and an explanation of what noor is.
21. Editing by surah or ayah after onboarding.
22. Any use of the motives they chose (one is "Keep up with a teacher").
23. Arabic interface or right-to-left layout.
24. Loading and error states: the app has none beyond the splash screen.

### Stated intent found in the repository

- `plan.ts:10-11`: the pace and threshold numbers "should be reviewed by a hifz teacher".
- `glyphs.tsx:5-6`: symbol choices "should be reviewed by someone knowledgeable before release".
- `design/emblem-brief.md`: 114 struck-medallion emblems, "serious and restrained … nothing cute", no depiction of people, Prophets or angels. It treats all 58 existing glyphs as placeholders to redraw and lists the 56 outstanding.
