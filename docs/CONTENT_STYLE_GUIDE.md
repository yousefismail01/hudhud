# Hudhud content style guide

How Hudhud writes: every heading, button, line, notification, error and accessibility label. `src/lib/voice.test.ts` and `src/lib/terms.test.ts` scan the app for the patterns and retired names below, so a slip fails the tests.

## Voice

Natural, concise, warm, calm, encouraging, respectful, mature and spiritually mindful. Hudhud sounds like a thoughtful person, not an advertisement.

- **Say something useful.** A line tells the reciter what is true or what to do next. If it does neither, cut it.
- **Be direct and affirmative.** "Review 5 ayahs each day." Not a contrast ("consistency, not perfection"), not a slogan ("Small steps. Big rewards."), not a rhetorical question ("Ready to take the next step?").
- **Keep encouragement in proportion.** Praise what happened: "You reached your daily goal." A week of recitation earns a warm line; one tap does not.
- **Never pressure, shame or compare.** No "missed", "failed", "behind your friends", no zero dressed as news ("0 day streak"). A day with nothing recited is "No recitation". Absence is welcomed back plainly.
- **Be accurate about religion.** Use terms correctly and respectfully. Never invent a quotation, a ruling or a promise of reward. Noor is the app's activity score and is never described as reward or standing. Quranic text, Arabic spelling, translations and attributed quotations are never edited for style.

## Rules

| Rule | Avoid | Prefer |
|---|---|---|
| No exclamation marks | Great work! | A full stop, or nothing. |
| No em dashes | Review — then new lines | A comma, a colon, or two sentences. |
| No stock phrases | Your journey starts here. Let's keep going! | Set your memorization goal. |
| No contrast formulas | It's about consistency, not perfection. | Build a daily habit. |
| No forced capitals | YOUR ACCOUNT | Sentence case everywhere, headings and buttons included. |
| No dot joining clauses | Welcome back · review first | Welcome back. Review first. |
| No filler subtitles | A heading with a line that repeats it | The heading alone. |
| Errors say what and how | Oops! Something went wrong. | Couldn't load this. Try again in a moment. |

**The middle dot (·)** is allowed only between two short facts in a metadata line, where it saves a row: "5 sections · 15 min · 80 noor". It never joins a clause, a call to action or a question, and it never follows a label with its count (write "Friends (2)"). When type can set two things apart (a bold place and its muted page reference), use type.

**Length.** Titles 1–4 words. One short supporting line at most. Buttons 1–3 words that say what happens ("Save", "Start review"). Reasons go behind "Why?" or ⓘ, not on the screen.

**Sentences.** Whole, plain sentences. No fragments stacked like a slogan. Contractions are fine. Numbers as digits. "min" for minutes in metadata, "minutes" in sentences and for VoiceOver.

**Accessibility labels** are words too: say the thing, then its state ("Maryam, recited today"), in the same voice. Spell out what the eye gets from layout ("3 of 5 days").

## Hudhud's own lines

Hudhud speaks one line at a time and says what the work is: "Time to review what you know." "These are slipping. Review them first." "Alhamdulillah. Today is done." Not "Let's…", not cheerleading.

## Glossary: one name per concept

| Concept | Name | Never |
|---|---|---|
| Leaving a task out of today | Skip for today (afterwards: Skipped for today; an extra: Remove this extra) | Not today; Set aside (the longer aside on the You tab) |
| Recording a task done away from the app | Mark as memorized / Mark as relearned / Mark as reviewed (opens Log a session, which asks how it went) | Done it already? |
| A ruku', the unit of work | section | passage (on screens) |
| What is memorized, and its editor | What you've memorized | Edit memorized, Check what you know |
| Ratings | Solid / Shaky / Forgot | Strong, Forgotten |
| The kinds of work | Old review, Recent review, New ayahs, Relearning (shown with review's coral, never as "New") | |
| The reciter's overall ambition (the *memorization intention*: the whole Quran, certain juz, keeping what is known) | What you're memorizing (a row: Memorizing) | Aim, Goal, Intention (the concept's name in code and docs, never on screen: it reads as niyyah) |
| A dated goal: a surah, juz or amount by a day | Goal | Target, Aim |
| A goal the plan lands after its day; one whose day has gone | Needs more time; Past its date | Behind, Late, Overdue |
| The schedule and workload | Plan (Your plan) | Schedule, Routine |
| One piece of the day's work | Task | Session (that is a logged one) |
| More recitation once the day's plan is done | Extra practice | Do more |
| When all of it is to be memorized | Finish date | Target date |
| A partner's days a week | Aim | Goal |
| The streak's number of days | Streak target | Streak goal |
| Reading cover to cover | khatm; "Start a khatm" | Begin a khatm |
| The rating's confirm | Save | Check |
| Reward points | Noor | points, XP |
| Easier days for travel or illness | Lighter days | pause, break |
| A day with nothing recited | No recitation | missed |
| Known so well it leaves review | By heart | |
| The Quran tab and reader | Quran, the mushaf | |
| People | friend, partner, group, class, teacher, student | follower, buddy |
| The friends' ranking | board ("Noor this week") | league |
| A friend's achievement in the feed | milestone | |
| Your own awards (the You tile, the screen, its section) | Badges | Achievements, Milestones |
| How memorized material is held (Weekly insights, Why, Week ahead) | Solid / Developing / Needs attention | Strong |
| A section memorized in full | memorized ("12 sections memorized") | kept |
| The order new ayahs are learned in (its screen and every link to it) | Learning order | Up next (that is Today's list of the day's remaining tasks) |
| Which way new memorization goes through the Quran (Your plan's row and sheet, `settings.direction`) | Direction | Order (it read as a second Learning order) |
| Streak freezes still available | held ("2 held") | left |
| Reward points, spelled | Noor (always capitalised) | noor |

Add a row when a new concept gets a name, and a pattern to `terms.test.ts` when a name is retired.

## Saying less (owner, 2026-12-02: "excessively wordy in several areas")

A rich, expressive app is not a wordy one. Hierarchy, layout and interaction say most things; words carry what only
words can. Secondary copy (a subtitle, caption, hint, helper paragraph, empty-state line, accessibility hint) earns its
place only if it does at least one of these:

- helps the reciter decide something now;
- prevents a realistic mistake (an irreversible action, a scheduling consequence, privacy, what is lost);
- explains something genuinely unexpected or unfamiliar in this app (a freeze, by heart, a section, Noor);
- says what is shown nowhere else on the screen.

Otherwise: **remove** it; **shorten** it; **merge** it with the label it repeats; **replace** it with clearer UI (a
better title, a state, a visible value); **move** it into the details the reciter opens (a sheet, Why this?); or move
it into optional help. Keep it, and say why, when it protects data, time, privacy or trust.

- A subtitle never restates its heading, a figure never gets a sentence saying what the figure says, a button never
  gets a line saying what tapping it does.
- No info icon beside every concept; no instructions for conventional iOS interactions (tap, swipe, pull to close).
- One label per piece of information: not a heading, a caption and an accessibility hint saying the same thing.
- Progressive disclosure for the complex (the plan's reasons, how retention is judged): the screen says the
  conclusion, the details say why.
- Explanations of irreversible actions, what a restore replaces, what is shared and with whom, and figures that are
  estimates stay, as short as they can be.
- Implementation never shows: no "the engine", "the forecast", "cache", "sync", setting keys or internal names.
- Accessibility hints only when the result of an action is not obvious from its label.

## Before shipping a string

1. Does it say something the screen does not already show?
2. Would a person say it this way out loud?
3. Is every term the glossary's?
4. Read it at the largest text size and with VoiceOver's ear.
