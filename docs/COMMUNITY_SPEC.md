# Community experience redesign: the owner's spec (2026-12-01)

The owner's direction for Community as a digital halaqah: companionship, accountability, consistency and growth together. It is a direction, not a checklist: simplicity and meaningful interaction come before feature density. It applies with `CLAUDE.md` (privacy by audience, no chat, nothing fabricated, push only for listed events, every server change in a new migration with RLS and SQL attack tests, `api.ts` in `integration/contract.test.ts`) and `docs/DESIGN_STANDARDS.md`.

## Goals

- **A reason to visit daily:** consistency in memorizing and revising, supported by gentle social accountability.
- **Belonging and shared accomplishment,** with a warm, premium feel that keeps Hudhud's brand, mascot and art.
- **Quran first:** Quran-related interactions over generic social mechanics.
- **No pressure:** no excess gamification, competition or clutter.

## Structure

- **Tabs:** Friends, Groups and Classes. Each has its own purpose, contextual actions and hierarchy.
- **Navigation:** keep the bottom navigation, with no extra layers, and use progressive disclosure.

## Friends (in this order)

1. **Overview.** A compact, personal summary built only from real data: friends who practised today, the week's shared activity, shared milestones, contextual encouragement. Hudhud where it helps; no big banners.
2. **Accountability partners.**
   - Invite a partner, agree a daily or weekly commitment, and set individual memorization and revision goals.
   - See each other's goal completion and a shared weekly consistency calendar.
   - Send encouragement, celebrate milestones, set reminder preferences, and manage or end the partnership.
   - Works across different abilities and schedules.
   - No guilt, no public failure markers, no notification spam.
3. **Your circle.**
   - Consistent avatars, names, optional "practised today" markers, and profile navigation.
   - An accessible add-friend action, plus a friends management screen for search, accept and remove.
   - Works with 1 friend or hundreds.
4. **Recent activity.**
   - Meaningful events only: surahs completed, memorization, revision and consistency milestones, goals met, shared commitments completed, group achievements.
   - Predefined positive reactions only (e.g. MashaAllah, encouragement). Repetitive events are grouped.
   - No messaging, comments or general feed.
5. **Weekly leaderboard.** Kept, but secondary to collaboration.
   - Metrics: Noor, Streak, Sections, Days, chosen through a compact control.
   - Clear period label, consistent rows, prominent numbers, the current user subtly highlighted, rank markers.
   - A full leaderboard screen. A podium only when there are enough people; a compact list otherwise.
   - No discouraging public messages ("0 day streak", "Not yet today").
   - Noor is an app activity score, never spiritual reward or standing.
   - Participation is optional.

## Groups

- **Your groups:** compact cards showing name and identity, member avatars and count, shared goal, collective progress, recent activity, and your role when relevant. Admin detail stays out of the way.
- **Shared group goals:** memorize a surah, a revision cycle, daily consistency, a collective khatm, or a time-bound challenge. Progress indicators and milestone celebrations, with how collective progress is calculated defined and shown.
- **Group detail:** overview, shared goals, members, activity, leaderboard (if enabled), and settings and management. Admin controls only for authorized users.
- **Discovery:** kept apart from memberships. Explore public groups, join by code, create a group, manage invitations; not every action as an equal settings row.

## Classes

- **Students:** current classes, teacher, memorization and revision assignments, deadlines, submitted work and feedback, individual progress, upcoming sessions where supported.
- **Teachers:** class management according to their permissions.
- **No classes:** a Hudhud empty state with a short explanation and a prominent "Join a class". Teacher class creation stays secondary.

## Challenges

- **Kinds:** an extensible system for 7-day consistency, 30 Days with the Quran, Ramadan memorization, surah memorization, revision, and collaborative khatm challenges.
- **Cards:** objective, duration, personal progress, participation, completion criteria, and a join/continue action.
- **Spirit:** participation and personal improvement over ranking, placed in context rather than as a permanent new navigation item.

## Visual, interaction and accessibility

- **Look:** strong hierarchy, deliberate whitespace, soft layered surfaces, few borders and shadows, consistent type and icons, purposeful illustration, one clear primary action. Flat where possible; elevated or tinted surfaces only for genuinely distinct content.
- **Avoid:** cards in cards, oversized headers, dashboard look, pill overload, gradients, uppercase labels.
- **Motion:** smooth segment transitions, haptics, animated progress, light celebrations, pressed states, optimistic updates, skeletons and pull-to-refresh. All respect Reduce Motion.
- **Accessibility:** 44-pt targets, AA contrast, VoiceOver and TalkBack, Dynamic Type, logical focus, small and large phones, long names, Arabic and RTL, safe areas, bottom padding clear of the tab pill, accessible progress, and never colour alone.
- **States:** no friends, no partner, no activity, no groups, no classes, no challenges, pending invitations, private profiles, restricted permissions, slow network, offline, failed requests, partially loaded data, and large lists.
  - Never stack empty cards.
  - New users get a welcome; established users see their activity, commitments and progress.

## Privacy and Islamic considerations

- **Visibility controls:** granular and opt-in for memorization progress, revision activity, streaks, Noor, daily goal completion, the activity feed, and leaderboard participation. Users can benefit from Community while keeping progress private.
- **Tone:** no showing off, religious comparison, guilt or embarrassment. Encouragement, sincerity, consistency and companionship instead.
- **Safety first:** blocking, reporting, invitation controls and moderation must exist before any broader public interaction.

## Technical approach

1. **Audit first:** screens, components, navigation, services (`src/lib/social/*`, `src/state/social*.tsx`), data models and API contracts.
2. **Then plan:** list what can be reused, what needs backend changes, and the phases.
3. **While building:**
   - Keep working features; strict types; logic out of screens; reusable components; virtualized long lists; no redundant requests.
   - Respect auth boundaries, and add tests for interactions, permissions, calculations and state transitions.
   - Fabricate nothing. Features without backend support are either built properly (migrations, RLS, attacks, contract tests) or kept out of production.

## Phases

1. **Foundation** (client only, 2026-12-01).
   - **Done:** the three tabs; Friends as requests → overview (Hudhud, who recited today) → circle (every friend, virtualized, a check for "recited today") → the board's top with the viewer's place; `/leaderboard` (podium from `PODIUM_FROM` people, every place virtualized, the noor note); `/friends` (search, requests, sent, blocked, virtualized); a group's board under the same rules; Groups and Classes empty states with one primary action each.
   - **Board rules:** zeros are not listed and private figures are counted, never ranked (`lib/social/hub.ts`, tested). People lists never say "0 day streak" or "Not yet today" (`summaryLine`, the friend page). Being on a board is the viewer's choice through the existing `SHOW` bits, and the board links to Sharing.
   - **Not built (no data):** a period selector (each board has one fixed period), group goal progress on cards (it would take one read per group), and collective weekly activity among friends.
2. **Social interaction.**
   - **Accountability partners: built (2026-12-01).** `20261201100000_partners.sql` (SQL attacks in `partners_test.sql`), `lib/social/partners.ts`, the Partners section on the Friends tab, `/partner` (the partnership, or choosing a friend), "Invite as partner" on a friend's page. Each partner sets an aim (days a week); both see the last 7 days and one word of encouragement a day from a fixed list. Migration applied to the hosted project 2026-12-01. Not built: reminder preferences (no push event for partners; the owner decides whether to add one).
   - **Activity feed and reactions: built (2026-12-01).** `20261201110000_activity.sql` (`activity_test.sql`), `lib/social/activity.ts`, Recent activity on the Friends tab (3, then `/activity`), the Milestones switch in Sharing. Migration applied to the hosted project 2026-12-01. Milestones are noted by the server from summary changes; reactions are MashaAllah, BarakAllah or Keep going. Not built: group achievements and completed shared commitments in the feed.
   - The rest **needs backend**; nothing is shown until it exists. Each item needs a new migration with RLS, SQL attacks in `supabase/tests/`, `api.ts` + `decode.ts`, `integration/contract.test.ts`, App Privacy and the site's privacy page:
   - **Privacy:** new `SHOW` bits (feed, board participation). Turning on adds a bit, never undoes a `sharing_off` choice.
3. **Collaborative learning.** **Needs backend**:
   - **Group goals:** the `goal_*` columns and `GroupKhatm` that exist today, extended to kinds (surah, revision cycle, consistency) with how progress counts said on screen.
   - **Challenges:** `challenges` + `challenge_members`, progress from the shared summary only.
   - **Classes:** sessions; submitted work and feedback beyond checks.

After each phase: a full UI/UX review from five points of view (first-time user, established memorizer, group admin, student, teacher), resolving inconsistencies before calling it done.
