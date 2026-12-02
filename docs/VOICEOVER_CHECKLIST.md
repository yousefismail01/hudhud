# VoiceOver checklist

A pass to run on a real iPhone (VoiceOver is not reliable in the Simulator) before a release that changes a screen. Turn VoiceOver on (Settings → Accessibility → VoiceOver, or triple-click the side button), use a real account with some progress, and do it once in Light and once in Dark. Note each step that fails with the screen, what was said, and what should have been.

1. **Today, the summary and the lists.** The large title is the first heading. The summary says the count and the minutes in words ("1 of 3 done, about 18 minutes left") and "collapsed"; double-tap: it says "expanded" and the day's lines follow, one stop each. Each row of Up next says its kind, what it covers and its minutes in words ("Recent review, Al-Waaqia to Al-Hadid, 11 minutes"); Completed says how many and whether it is open.
2. **Today, the featured card.** Swipe to the card: its kind, what it covers, the amount, page reference, minutes and noor are read once, in order, then Start, then its marks. The ⋯ button (before the card) says "More" and opens Not today / Why this? / Done it already?. The art is not read; Hudhud says only his name.
3. **Today, after a skip.** Choose Not today: the result is announced, and Undo is reachable after the card. Undo announces "Brought back."
4. **Recite.** Start a task. The timer, the passage and the rating buttons are read in that order; each rating says its word and "button"; the chosen one says "selected". Finishing announces the result screen's heading.
5. **Mushaf, the actions rotor.** Open the Quran tab and a page. Focus an ayah, then swipe up/down: the actions (play, bookmark, highlight, the ayah's sheet) are offered, each named. Double-tap one and check it happened.
6. **Mushaf, the page strip.** Focus the page strip at the foot: it is one adjustable element. Swipe up and down: the page changes one at a time and the new page number is read. Hidden controls (when the chrome is hidden) are not focusable.
7. **Ayah sheet.** Open an ayah's sheet. Its heading (surah and ayah) is read first; the tabs say "tab", "1 of N" and "selected"; the one action for the ayah's state names what it will do. Two-finger scrub closes the sheet and focus returns to the ayah.
8. **Memorized, the picker.** Open What you've memorized → edit. Each surah row says its name, how much is kept and its checkbox state as "selected" / "not selected" (never "checkbox"). Search field is labelled; Apply says how many ayahs change.
9. **Memorized sheet's quick fix.** Mark a range and use Undo: the change and the undo are each announced.
10. **Khatm.** Open Reading: the round, the progress (as a percentage or "N of 604 pages") and the week strip are read; each day says its name and whether it was read. Log a reading: the result is announced.
11. **Streak and Weekly insights.** Each day in the week strip says its day name and "kept", "covered by a freeze", "lighter day", "rest day" or "No recitation" (never "missed"). In Weekly insights each day is a button that opens History.
12. **You.** The three stat tiles each read as one element ("12 Day streak", button). Level reads as one line. Achievements' tiles say their title and detail ("Best streak, 21 days").
13. **Sheets in general.** Open any sheet (reminders, a goal): focus moves into it, its heading is read first, and nothing behind it is reachable until it closes.
14. **Large text with VoiceOver.** Set Larger Text to the largest accessibility size and repeat steps 1, 5 and 12: nothing is cut off, and every control is still reachable by swiping.

## History and Weekly insights (manual, 2026-12-02: not yet run with VoiceOver)

1. History: swipe through the header (Back, Log a session, History heading, Week/Month/All as tabs with the selected one said), the period's dates and Previous/Next; the label says the period.
2. Each calendar day says its date, "today" where it is, and its state (recited, kept by a freeze, rest day, no recitation, upcoming, not tracked); a double tap narrows the list and VoiceOver announces "<day>: N sessions"; again: "The whole period again".
3. The search field is named "Search sessions"; typing narrows the list; the line under it says "N of M sessions shown" and Show all is its own stop and clears day, search and filters.
4. Filter: the sheet's rows are buttons with their selected state; Done and Reset are reachable; closing returns focus to the Filter button.
5. A session row says its title, kind, how it went, Noor and time as one stop; its rotor action "Delete session" asks before deleting.
6. Weekly insights: the heading says "Your week, <dates>, this week so far"; Previous/Next week announce the new week; the ring and its sentence are one stop; each day says its state and "Opens this day in History".
7. Activity rows say kind, sessions and amount; Recitation quality and Retention bars are one stop each with their counts; retention groups say expanded or collapsed.
8. Progress over time: the measure control is a tab list; each bar says its week, value and "so far" for this week.
9. With text at the largest accessibility size, nothing is cut off on the iPhone SE.
