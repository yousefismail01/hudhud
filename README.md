# Hudhud

An app that plans and tracks Quran memorization. The reciter says what they already know and how much time they have each day; the app builds a daily plan that protects what is memorized before adding anything new, and rewards consistency.

Hudhud is offline-only. Everything is stored on the device in SQLite. The app does not show or play the Quran: the reciter recites from memory with their own mushaf closed, then rates how it went.

Built with Expo SDK 58, React Native, Expo Router and TypeScript. iOS is the primary platform.

## Running it

```bash
npm install
npx expo start        # then press i for the iOS simulator
```

## Checks

```bash
npm test              # unit tests for the planning and progress logic
npm run typecheck
npx expo lint
```

Run all three before calling a change done.

## Where things are

| Path | What it holds |
|---|---|
| `src/app/` | Screens and routes (Expo Router). Routes only. |
| `src/components/` | Shared UI: text, cards, buttons, motion, onboarding. |
| `src/lib/` | The logic: plan engine, memory model, database, rewards. |
| `src/state/store.tsx` | The store. The only code that writes progress. |
| `src/data/` | The structure of the Quran: surah, page and juz boundaries. |
| `src/emblems/` | Surah emblems and their tiers. |
| `docs/` | Audit, product description, design system, roadmap, milestone plans. |

`CLAUDE.md` describes the architecture and conventions in detail. `docs/ROADMAP.md` lists planned work.
