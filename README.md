# Hudhud

[![CI](https://github.com/yousefismail01/hudhud/actions/workflows/ci.yml/badge.svg)](https://github.com/yousefismail01/hudhud/actions/workflows/ci.yml)

**A daily Quran memorization planner that helps reciters retain what they know while making steady progress toward new memorization.**

Hudhud builds a personalized daily plan from the reciter's existing memorization, available study time and schedule. Review is prioritized before new material, and the plan adapts to recitation feedback.

Built with React Native, Expo Router, TypeScript and SQLite, with iOS as the primary platform. This repository is in active development.

## Features

- Personalized planning for recent review, long-term review, new memorization and relearning.
- A memory-strength model that accounts for time since review and recitation performance.
- Completion tracking, progress projections, streaks and surah emblems.
- Persistent daily plans and on-device progress storage.

## Engineering

The planning and persistence layers are designed to keep progress consistent across recitations, plan rebuilds and app restarts.

| Component | Responsibility |
| --- | --- |
| `src/lib/plan.ts` | Allocates the daily time budget, prioritizes review and constructs tasks. |
| `src/lib/strength.ts` | Computes effective memory strength using exponential decay. |
| `src/lib/snapshot.ts` | Immutable in-memory read model using typed arrays indexed by ayah. |
| `src/lib/recitation.ts` | Pure recitation-result computation. |
| `src/lib/db.ts` | Durable SQLite storage, transactions and versioned schema migrations. |
| `src/state/store.tsx` | Centralized progress mutations and plan reconciliation. |

The Quran's 6,236 ayahs are modeled as contiguous global IDs, allowing surah, page and juz boundaries to be represented as ranges. Completing a recitation follows a compute → commit → publish sequence: persistent changes are committed in a transaction before in-memory progress is updated.

## Getting started

Install Node.js and npm. For the iOS simulator, install Xcode and its simulator tools.

```sh
npm ci
npm run ios
```

Alternatively, start the Expo development server with `npm start`.

## Quality checks

```sh
npm test
npm run typecheck
npm run lint
```

Jest covers the planning and progress logic, with a fixed timezone for deterministic date tests. GitHub Actions runs all three checks on every push to `main` and on every pull request.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/app/` | Expo Router screens and navigation |
| `src/components/` | Shared UI, onboarding and motion |
| `src/lib/` | Domain logic, persistence and rewards |
| `src/state/` | Application state and mutations |
| `src/data/` | Quran structure and metadata |
| `src/emblems/` | Surah achievement emblems |
| `docs/` | Product, design and engineering documentation |

See [CLAUDE.md](CLAUDE.md) for architecture and development conventions and [docs/ROADMAP.md](docs/ROADMAP.md) for planned work.

See [LICENSE](LICENSE) for licensing terms.
