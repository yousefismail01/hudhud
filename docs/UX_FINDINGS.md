# UX findings: hands-on test, 16 November 2026

Tester: independent UX pass on the iPhone 15 Pro Max simulator (Expo Go), branch `redesign/reference`, dev server on 8081. Times are the simulator's local time (EST) when the screen was seen; the build changed under the test many times (merges at 01:14, 01:21, 01:48, 02:02, 02:04 and later), so an older finding may already be fixed.

Screenshots: `/private/tmp/claude-501/-Users-yousef-Projects-hifz-app/ce86571f-d926-4572-a9ab-fb7574a35096/scratchpad/ux/` (referred to below as `ux/`).

Severity: **blocks** the flow / **misleads** / **slows** / **cosmetic**.

## Date changes: how they were simulated

The simulator clock follows the Mac's clock, and changing that would affect the other three simulators, so the device date was **not** changed. Instead, with the app closed, every stored date in the app's own database on my simulator (review log, ayah progress timestamps, saved day plans, emblem holds, freeze state, target date) was moved back N days, which the app cannot tell apart from N days passing. Limitation: the weekday is always the real one (Monday 16 November), so "tomorrow" is shown as Monday again and the reciter's first day becomes Sunday (a rest day in persona 1).

## Verdicts per flow (round 1, 01:05 to 02:20)

- **Persona 1, beginner, 15 min, weekdays.** Completed onboarding, day 1, and a simulated day 2. The core loop (Today → Start → recite → rate → reward → streak) is clear and pleasant. What breaks trust: the first day asks for 24 minutes on a 15-minute budget, page counts disagree between screens, and the reciter is never shown the text they are asked to "learn a line at a time".
- **Persona 2 and 3.** Not reached in round 1.

## Verdicts per flow (round 2, 03:15 to 04:40)

- **Persona 1, later days.** Rest days and the streak behave correctly. But one "Forgot" on new lines quietly paused all new work for days, with the reason shown only in Settings, and coming back after 11 days gets no acknowledgement on Today.
- **Persona 2 (Juz 30 strong, half of 29 shaky, 30 min, certain juz).** The rebuilt onboarding is clearer and the section picker is excellent. Day 1 is sensible (15-minute review plus 2 new ayahs). Problems: the shaky half-juz is filed as "Old review" rather than repair, the Quran tab still counts sections as pages, and the order and target steps do not fit someone part-way through.
- **Persona 3 (most of the Quran, teacher, 60 min).** The plan's size is believable (about a juz of review a day, everything round in 28 days). But a forgotten juz is presented as "New lines/New ayahs", relearning seems to skip the start of Juz 3, the teacher motive does nothing, and the Collection shows none of the surahs this person knows.
- **Not completed:** the weekly review story (pages flashed past), Reduce Motion (could not judge), date changes beyond the data-shift method (see above), and the routes `focus`, `field`, `review`, `friend`, which I did not find from the tabs or did not reach.

## Broken

1. **Juz page counts are wrong on the Quran tab.** (01:51, persona 1) Quran tab → "Juz 30 · 1/39 pages", "Juz 29 · 0/22 pages". Juz 30 has 23 pages (582–604) and Juz 29 has 20; the Juz 30 screen itself says "1/23 pages kept". Inferred: the tab counts passages (ruku') and labels them pages. Expected the same number on both screens. `ux/p1_38_quran_tab.png`, `ux/p1_39_juz30.png`. **Misleads.**
2. **"Pages kept" disagrees on three screens.** (01:51–01:53) Quran tab header "0 of 604 pages kept in all"; the Juz 30 card and screen "1 page kept"; You tab "0 Pages kept". `ux/p1_38_quran_tab.png`, `ux/p1_40_you.png`. **Misleads.**
3. **Day 1 plan is over budget.** (01:31) 15 minutes chosen; Today shows "New, 6 ayahs · About 24 min"; the week ahead shows Today 24 min, Thursday 20 min. Onboarding had promised "About 4 new lines a day" (An-Naas is more than that). After raising to 30 minutes (02:09) days still came to 31. `ux/p1_15_after_commit.png`, `ux/p1_31_week.png`. **Misleads.**
4. **Two birds on screen at once.** (01:41) Rating screen after tapping Check: the bird at the top and a second bird in the feedback banner. `ux/p1_26_after_check.png`. **Cosmetic** (but breaks the stated one-bird rule).
5. **Merge conflict shipped to the device.** (02:01) Red "Failed to compile … `<<<<<<< HEAD` … onboarding.tsx", "This error cannot be dismissed." Resolved by 02:02:30. Dev-only, but the app was unusable while it lasted. `ux/p1_47_settings.png` (red screen captured there). **Blocks** (transient).
6. **"Where are you starting?" pre-selects "I have memorized some".** (01:18) Tapping Next without choosing sent a beginner to "What have you memorized?". The selection is shown only by a yellow fill; VoiceOver gets no selected state. `ux/p1_06b.png`. **Misleads.**

## Confusing

7. **New lines are never shown.** (01:33) New task for a beginner: "Learn it a line at a time until you can say it without looking, then recite it whole." and Lock in: "Recite it from memory, again and again." The app has no text or audio, so a reciter who does not know An-Naas has nothing to learn from and must find their own mushaf. Say so ("open your mushaf at page 604"), or show it. `ux/p1_17_recite.png`, `ux/p1_20_lockin.png`. **Misleads.**
8. **"See everything for today" opens a ball picker, not an overview.** (01:32) The grid button on Today opens "Tap what you will recite right now" with one ball. `ux/p1_16_everything.png`. **Slows.**
9. **"Set up my days" leads to "Which order will you memorize in?"**, and only the step after asks about days. (01:24) `ux/p1_09.png`, `ux/p1_10.png`. **Slows.**
10. **"It only changes when this comes round again."** (01:40) Rating screen subtitle; unclear what "it" is. "Check" as the confirm label reads like "check my answer". `ux/p1_24_rate.png`. **Slows.**
11. **"Solid! That one is holding well." on lines learned minutes ago.** (01:41) And "Recitation complete!" plus "Today is done" after rating brand-new lines **Forgot** (02:17); the forgotten new lines then appear only as a 4-minute review tomorrow (not as relearn). `ux/p1_26_after_check.png`, `ux/p1_67_after_forgot.png`. **Misleads.**
12. **Two different "minutes needed" in one summary.** (01:29) "About 45 minutes a day reaches the end" and, right under it, "About 90 minutes a day would get you there" (target Nov 2029). At 02:00 the same screen in Milestones/Settings said 80. The headline "A plan you can grow into" sits above a chart reaching only 191 pages in 10 years. `ux/p1_14b_summary.png`, `ux/p1_45_milestones2.png`. **Misleads.**
13. **"1 section", "3 sections".** (02:11) Review tasks are counted in "sections", a word the app never explains. `ux/p1_60_day2.png`. **Slows.**
14. **Progress bar on the recite screen.** (01:33, 02:15) 25% → 60% → 100% is progress through one task, but VoiceOver reads "0 of 1 other tasks done today" next to it. **Cosmetic.**
15. **Badge names collide with features.** (02:00) Badge "Locked in" vs the "Lock in" repetition counter; badge "Steadfast" (40 days) vs streak goal "50-day streak, Steadfast"; badge "No days off" (365) in an app that promises rest days never break a streak. `ux/p1_45b_badges.png`. **Slows.**
16. **"∞" for All time** in History's period switch (W / M / ∞). `ux/p1_35_history.png`. **Cosmetic.**
17. **The surah chip on the recite screen did nothing** (An-Naas), while the "Page 604" chip opened Juz 30. (01:34) `ux/p1_18_surahchip.png`, `ux/p1_19_pagechip.png`. **Slows.**

## Inconsistent

18. **Three icons for the streak**: a feather on the celebration, a flame in Milestones, a lightning bolt on the You tab. (01:43–02:00) `ux/p1_28.png`, `ux/p1_41_you2.png`, `ux/p1_44_milestones.png`. **Cosmetic.**
19. **"Qur'an" on the welcome screen, "Quran" everywhere else.** (01:10) `ux/p1_00_welcome.png`. **Cosmetic.**
20. **Plan settings live in Milestones and in Settings.** (02:00) Milestones ends with "Your plan" and "Start over". **Slows.**
21. **Lock in is a dark screen** in an otherwise light app. (01:35) May be intended. **Cosmetic.**
22. **"1 days"** on the You tab's History row. (01:53) **Cosmetic.**
23. **Welcome page 2 week strip has six days** (M T W T F S, no Sunday). (01:10) `ux/p1_00b_welcome2.png`. **Cosmetic.**

## Missing

24. **Settings cannot change days, goal, order, target date or reminders.** (02:06) Only minutes. The You tab row promises "Your plan, reminders, start over"; there are no reminders. Tapping "5 days a week" does nothing. `ux/p1_51_tap_days.png`. **Blocks** changing your schedule without Start over.
25. **No skip on the streak goal prompt.** (01:44) "Commit to this goal" is the only way on. `ux/p1_29.png`. **Slows.**
26. **Nothing to do once the day is done.** (02:10) "Today is done" offers only the week ahead and History; no way to do extra review or new lines. **Missing.**
27. **Onboarding answers are not kept if the app restarts** (seen on every reload: back to the welcome screen). Dev reloads only, but a real app kill mid-onboarding would do the same (inferred). **Slows.**
28. **Pace tuning is silent.** After one recitation the stored speed changed to 0.85 (seen in the database); the reciter is not told. **Missing.**

## Accessibility (VoiceOver tree, round 1)

29. Onboarding option rows (goal, motives, starting point, order, target) are plain elements, not buttons, with no selected or checked state; only the days and minutes pickers announce state. (01:13–01:27) **Misleads** for VoiceOver users.
30. Decorative icons are announced: "syncing", "clock", "Flame", "rosette", "sparkle", "verified". (01:17, 01:57) **Slows.**
31. The streak celebration week strip announces six of seven days. (01:43) **Cosmetic.**

## Round 2 (03:15 onward): later days, persona 2, rebuilt screens

### Persona 1, later days (03:17–03:28)

32. **One "Forgot" on new lines pauses all new work, and Today never says why.** (03:19) After rating Al-Falaq to Al-Ikhlaas "Forgot", the next days hold only a 4-minute review on a 30-minute budget, no new lines and no relearn of what was forgotten. The reason appears only in Settings: "New memorization is paused. More than half of what you know needs repair. Review it first; new lines start by themselves." For a beginner with three short surahs, one bad day is "more than half". A teacher would have the student relearn Al-Falaq tomorrow, not wait. `ux/p1_70_plus3.png`, `ux/p1_72_week_plus3.png`, `ux/r2_settings.png`. **Misleads.**
33. **Coming back after 11 days: no acknowledgement.** (03:22) Today shows the same "Recent review" (now 11 days old, so not recent) with a silent "0" streak pill; no "welcome back", no catch-up plan. The streak screen itself handles it well ("Begin again. Recite today and a new streak starts."). No freeze was used although the freeze card explains them. `ux/p1_73_plus8.png`, `ux/p1_74_streak_after_miss.png`. **Misleads.**
34. **Rest-day weekends worked**: with Sat and Sun off, a Friday recitation followed by Monday kept the streak at 2. (03:19) **Works well.**
35. **Expo's tools button sits on the streak pill** at the top right of Today; tapping the pill opened the developer menu. Dev-only; I turned the tools button off from 03:25. **Cosmetic.**

### Persona 2, onboarding re-walk on the rebuilt flow (03:29–03:50)

36. **The new first screen forces a choice that the next screen asks again.** (03:29) "I'm starting to memorize" / "I'm keeping what I know", then "What is your main goal?" offers "Keep what I have memorized" again. Someone who knows 1.5 juz and wants two more is neither "starting" nor only "keeping"; I hesitated. `ux/p2_01_welcome.png`, `ux/p2_03.png`. **Slows.**
37. **"About 1.1 juz chosen" for exactly Juz 30.** (03:36) With only Juz 30 ticked the count reads 1.1; with half of Juz 29 added, 1.6. Inferred: measured in lines, and Juz 30 is longer than average. A reciter reads it as an error. `ux/p2_11.png`, `ux/p2_17.png`. **Misleads.**
38. **Progress bar goes backwards** from 50% to 42% when "Part of a juz? Choose sections" is tapped. (03:37) **Cosmetic.**
39. **The section picker is good**: per-hizb quarters, "Whole quarter" / "Clear quarter", "12 of 22 sections", surah and ayah names with page numbers. (03:38–03:41) `ux/p2_14_juz29_sections.png`. **Works well.**
40. **"Which order": "From the end. Start at An-Naas"** is asked of someone who has already memorized Juz 30 and half of 29. Nothing says where they will actually start (Nooh, it turned out). (03:45) `ux/p2_21.png`. **Slows.**
41. **"Set up my days" still leads to the order question, then a mushaf question, then days.** (03:44) Finding 9 persists. **Slows.**
42. **Target choices are 1 to 10 years for a 2-juz goal.** (03:48) "In 1 year. Intensive" is the shortest option, yet the summary says the goal is reached by March 2027 (four months). **Slows.**
43. **Going back keeps answers.** Four steps back and forward again, all strength and last-reviewed choices were kept. (03:47) **Works well.**
44. **The summary is clear**: "Finish around March 2027", "Today, 1.6 juz → March 2027, 3.1 juz", "About 2 new lines a day. Halved for now, because a good part of what you know is shaky." (03:50) `ux/p2_26_summary.png`. **Works well.**

### Persona 2, day 1 (03:50–04:01)

45. **Shaky Juz 29 is planned as "Old review", not repair.** (03:50) "Old review · Al-Jinn 1 to Al-Muddaththir 47 · 6 sections · About 15 min". The reciter said it was shaky; nothing on Today says "these need fixing". `ux/p2_27_today.png`. **Misleads.**
46. **"Similar verses to watch" cannot be used without the text.** (03:52) "Al-Muzzammil 73:8 resembles Al-Insaan 76:25" gives numbers only; the reciter must look both up. Good idea, half delivered. `ux/p2_29_old_recite.png`. **Slows.**
47. **Fixed since round 1:** only one bird on the rating screen now, and "Done for now" sits beside Continue (03:53, `ux/p2_30_solid.png`); "Where are you starting?" no longer pre-selects (03:35).
48. **Still no skip on the streak goal** (03:55) and the recite screen's "X" closes without a word (fine, nothing is lost). 
49. **Juz cards on the Quran tab still count sections as pages**: "Juz 30 … 39 of 39 pages kept", "Juz 29 … shaky, 12 of 22 pages kept", while the header and You tab say "33 pages kept" (correct). (03:57) `ux/p2_35_quran.png`. **Misleads.**
50. **The Juz screen still speaks in pages** ("Page 570 · up next", "Set how well I know this page") while tasks are now named by surah and ayah ("Nooh 1–2"). (03:58) `ux/p2_36_juz29.png`. **Inconsistent.**
51. **History (rebuilt) works well**: Week / Month / All, a month calendar with a legend (Recited, Missed, Freeze, Rest), "How it went" Solid/Shaky/Forgot counts, a weekly bar chart, and the day's recitations. The chart's x-axis (13, 20, 27, 4, 11 …) gives week-start dates with no month. (04:00) `ux/p2_38_history.png`, `ux/p2_39_history2.png`. **Works well / cosmetic.**

### Persona 2, weekly review (04:02–04:08)

52. **The weekly review story could not be read.** (04:02) "Dive in" lands on "That is it for this week. Keep reciting to see how next week compares" with the progress bar already at the last of four pages; on a second try the first three pages passed before any screenshot could be taken (the simulator takes about a second per capture). Either the pages auto-advance very fast, or they are empty in a first week and skipped (not verified). `ux/p2_40_weekly_dive.png`, `ux/p2_42_w1.png`. **Slows** (unverified).

### Persona 3, keep most of the Quran, teacher, 60 min (04:10–04:27)

53. **Choosing the first screen's "I'm keeping what I know" pre-selects "Keep what I have memorized" on the goal step.** Good, but the step is then redundant. (04:11) `ux/p3_02.png`. **Slows.**
54. **No "select all" for a hafiz.** (04:13) Choosing 25 juz takes 25 taps, then a strength and a last-reviewed choice per juz (the "All of it" row helps). **Slows.**
55. **"Keep up with a teacher" changes nothing.** (04:12) No question about lessons with the teacher, no way to mark what the teacher heard. Inferred from the flow and plan; the motive is not mentioned again. **Missing.**
56. **A forgotten juz comes back labelled "New lines".** (04:27) Juz 3 marked "Forgotten" in onboarding; the summary promised "About 15 lines to relearn a day. What you have forgotten comes back first. It goes faster than new." But Today shows "New lines · Aal-i-Imraan 1–9 · 9 ayahs · About 30 min", in the yellow "new" colour. For a hafiz, being told "new lines" for something they once knew is wrong; and 30 minutes for 9 ayahs of relearning contradicts "goes faster than new". `ux/p3_08_summary.png`, `ux/p3_10_week.png`, `ux/p3_12_after.png`. **Misleads.**
57. **Relearning Juz 3 starts at Aal-i-Imraan 1**, but Juz 3 begins at Al-Baqara 253. The 34 ayahs from Al-Baqara 253 to 286 were not in the first three days of the week ahead. Inferred that they come later or were missed; not verified further. `ux/p3_10_week.png`. **Misleads** (unverified).
58. **"Finish around December 2026. That is a few weeks from now" on a "keep" plan.** (04:21) Finish what? (Inferred: the relearning of Juz 3.) A reciter who chose "keep" reads "finish" as the end of the plan. `ux/p3_08_summary.png`. **Misleads.**
59. **Plan for a hafiz is believable**: 60 minutes = old review of about one juz a day (Al-Faatiha 1 to Al-Baqara 129, 29 min) plus relearning, everything round every 28 days. A teacher would likely want the shaky Juz 2 sooner than day three. (04:22) **Works well, mostly.**
60. **No building animation** was seen in round 2 (summary appears straight away). (03:49, 04:21) Not a problem; noted because PRODUCT.md lists it.

### Dynamic Type at the largest accessibility size (04:24–04:27)

61. **Text scales and mostly fits**, but on the recite screen "I've recited it" wraps to two lines inside its pill, the range chip "Al-Faatiha 1 to Al-Baqara 129" runs to the card's edge, and the title breaks as "Al- / Baqara 129". `ux/a11y_03_recite_xxxl.png`. **Cosmetic.**
62. Today, You and the rating screen remain usable at the largest size; the tab bar covers the "Rewards" heading on You until scrolled. `ux/a11y_01_you_xxxl.png`, `ux/a11y_02_today_xxxl.png`, `ux/a11y_04_rate_xxxl.png`, `ux/a11y_05_feedback_xxxl.png`. **Works well.**

### After the 04:32 reload: Today with "Why this?" and "Not today" (04:32–04:39)

63. **Today now says "New ayahs · Relearn what slipped".** (04:32) Same task, two labels that contradict each other; the next card's label peeks in clipped at the right edge ("RECITE…"). `ux/rm_1.png`. **Misleads.**
64. **"Why this?" says what, not why.** (04:33) "Relearns what slipped, from Aal-i-Imraan. Begins Aal-i-Imraan · Length 30 min · Stops Ends with its section." Nothing about why this passage or why today. `ux/p3_13_why.png`. **Slows.**
65. **"Not today" skips at once and the day turns into a celebration.** (04:34) No confirm; "Today is done +48 NOOR", "All done today!" and "All done for today." (the same line twice). The undo, "Bring back", exists but is on the second carousel card where nobody will look. `ux/p3_14_not_today.png`, `ux/p3_15_skipped_card.png`. **Misleads.**
66. **The You tab now says "433 Sections kept"** (it said "481 Pages kept" at 04:24 for the same data). (04:36) Units change between builds and screens. **Inconsistent.**
67. **Collection hides a hafiz's surahs.** (04:37) With Juz 1–25 memorized, the Collection shows only Al-Faatiha (Seed) and 16+ unearned short surahs; Al-Baqara to Al-Hadid do not appear at all (matches PRODUCT.md gap 3: only 58 of 114 emblems are drawn). For persona 3 the rewards screen looks empty. `ux/r_collection.png`, `ux/r_collection_bottom.png`. **Misleads.**
68. **Collection uses a green "‹ Back" text link**; every other screen uses a black chevron. (04:37) **Cosmetic.**
69. **Friends explains itself twice**: "Nothing is uploaded; there is no account and no server." and, below, "Updates travel only as links you send. Nothing is uploaded." (04:39) `ux/r_friends.png`. **Cosmetic** (wordy).

### Reduce Motion (04:30)

70. Turned on via the simulator's accessibility defaults and relaunched. Two frames of Today one second apart were identical, but the simulator was too slow (about a minute per capture at times) to judge animations reliably. **Not verified.**

## Wordiness: text that is more than the reciter needs

Quoted as seen (times 01:16–04:27). Each could be one short line.

- Week ahead header: "Later days assume each day before goes to plan, and that each review goes one step better: forgotten pages come back shaky, shaky ones solid. If a day goes differently, the days after it change." (`ux/p1_31_week.png`) Suggest: "Later days are a guess. They change as you go."
- Plan card (summary, Settings, Milestones): "Everything comes round every 7 days. Review comes first each day. Weaker pages come round twice as often. Pages you keep solid rest for longer." Suggest: "Everything is reviewed every 7 days."
- Plan card: "Review will fill your day before you finish. The more you memorize, the more there is to keep. About 45 minutes a day reaches the end." next to "Your target of November 2029 needs more time. About 90 minutes a day would get you there." Two numbers for one question.
- Rating: "Check yourself against the mushaf, then be honest. It only changes when this comes round again." Suggest: "Check with your mushaf. Be honest."
- New lines: "Learn it a line at a time until you can say it without looking, then recite it whole."
- Lock in: "Recite it from memory, again and again. Tap the screen each time you finish a repetition." Suggest: "Tap after each repetition."
- Streak freezes: "7 more days of reciting earns the next. A freeze covers a planned day you miss: the streak holds, but that day does not add to it." (`ux/p1_74_streak_after_miss.png`)
- Settings: "New memorization is paused. More than half of what you know needs repair. Review it first; new lines start by themselves." (Useful, but in the wrong place: it belongs on Today, shorter.)
- Similar verses: "Easily mixed up with verses elsewhere. Tap one to open its juz." plus "You have memorized this one" on every row.
- Summary: "About 2 new lines a day. Halved for now, because a good part of what you know is shaky." and "About 15 lines to relearn a day. What you have forgotten comes back first. It goes faster than new."
- Rest day card: "A rest day. Nothing to recite, and your streak is safe." (fine; kept as a model of the right length)

## Works well

- Welcome carousel, onboarding tone and pacing; the review-vs-left-alone chart explains the idea in one look. (01:16)
- The schedule step: days and minutes announce their state, and "5 days a week. The others are rest days." updates live. (01:26)
- The summary is honest about targets ("Your target of November 2029 needs more time") and the minutes stepper updates the chart live. (01:29)
- Lock in: a clear repetition counter with undo, pause and a confirm before ending ("End this session? Your repetitions will not be saved."). (01:37)
- Rating feedback is short and kind: "Kept. Plus 24 noor. A little shaky, so it will come round again soon." (02:14)
- After one task, the next one opens directly; "Today is done" is clear. (02:15)
- The week ahead: per-day minutes, named surahs, rest days stated ("A rest day. Nothing to recite, and your streak is safe."), and a "Needs attention" list. (01:45)
- The Juz screen lists surahs with correct Arabic names and a page path. (01:34)
- History with a breakdown chart and per-day list. (01:49)
