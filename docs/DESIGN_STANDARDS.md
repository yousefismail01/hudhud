# Hudhud: global UI/UX design standards

The owner's standards (2026-12-01) for every interface: new screens, redesigns, code reviews and refactors. They sit beside the rules in `CLAUDE.md` (UI section) and the visual reference in `REFERENCE_BRILLIANT.md`. Where a request conflicts with these standards, the conflict is explained before any new pattern is introduced; where an existing screen falls short, the gap is named and a fix proposed rather than silently left.

Known tensions with earlier owner decisions, to raise rather than resolve alone:

- Section 1 names How We Feel as an inspiration beside Brilliant; on 2026-11-15 the owner made Brilliant the one visual reference (it replaced How We Feel). Read How We Feel here as interaction thinking only.
- Section 15 limits the mascot to meaningful moments; `CLAUDE.md` puts Hudhud on Today's every page and keeps him moving (never still, except under Reduce Motion). Both hold: Today is "daily learning encouragement".
- Section 10 asks every sheet to expand when its content needs room; `ui/sheet.tsx` supports it opt-in (`onExpand`), used by the memorization sheet so far.

## 1. Design philosophy

Hudhud is a premium Quran memorization, reading and revision application. Every interface must reflect intentional design, exceptional usability, visual consistency, and respect for the Quran.

The application should feel premium and refined; calm and spiritually grounded; modern and approachable; intuitive and predictable; purposeful and uncluttered; encouraging without feeling childish; engaging without becoming distracting.

Draw on Brilliant's visual polish, How We Feel's thoughtful interaction design, and native iOS usability conventions while keeping Hudhud's own identity. Every interface should meet production quality.

## 2. Non-negotiable principles

- **Visual hierarchy**: the most important information is immediately recognizable.
- **Consistency**: similar functionality looks and behaves the same everywhere.
- **Progressive disclosure**: complexity only when needed.
- **Recognition over recall**: available actions are discoverable.
- **Cognitive load**: as few decisions as possible at each step.
- **User control**: predictable navigation, dismissal, cancellation and undo.
- **Immediate feedback** for every meaningful interaction.
- **Error prevention**: invalid actions are prevented before they happen.
- **Accessibility** for different abilities, screen sizes and text preferences.
- **Efficiency**: no unnecessary taps, scrolling or navigation.

Every visual element must serve a purpose.

## 3. Centralized design system

One source of truth for the visual language (`src/ui/tokens.ts`, `src/ui/type.tsx`, `src/ui/core.tsx`). Semantic tokens for backgrounds, surfaces, primary and secondary text, accents, selected and disabled states, borders and separators, success / warning / error, typography, spacing, radii, elevation, animation durations, component dimensions and icon sizes.

No arbitrary colors, spacing, font sizes or radii in a screen when a token exists. A new token is weighed for the global system first. Light and dark through semantic tokens.

## 4. Typography

| Role | Size |
|---|---|
| Display heading | 32–36 pt |
| Page heading | 24–28 pt |
| Section heading | 18–20 pt |
| Card heading | 16–18 pt |
| Body | 15–16 pt |
| Secondary | 13–14 pt |
| Caption | 12–13 pt |
| Button label | 15–16 pt |

Weights used intentionally; no excess bold, needless uppercase or inconsistent heading sizes. Arabic with enough line height, correct shaping and right-to-left. Quranic text only in verified Quran fonts and rendering. System font scaling without clipping, truncating essential information or breaking layouts.

## 5. Spacing and layout

Four-point scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.

- Screen horizontal padding 16–20 pt; related elements 8–12; components 12–16; sections 24–32.
- Primary button at least 52–56 pt tall; interactive rows 48–64 pt minimum, expandable.
- Touch targets at least 44 × 44 pt (iOS), 48 × 48 dp (Android).

Whitespace communicates grouping. No excess empty space, cramped layouts, arbitrary alignment or needlessly tall components. Layouts adapt to small and large phones, tablets where supported, safe areas and the keyboard.

## 6. Component consistency

Shared components for recurring patterns: primary, secondary, tertiary and destructive buttons; icon buttons; page headers; navigation and tab bars; segmented controls; cards and grouped lists; selection tiles; checkboxes and radios; switches; progress indicators; search fields; form inputs; bottom sheets; dialogs; toasts and banners; empty, loading and error states; skeletons; sticky action footers; achievement components.

Inspect the library before creating a component. No visually or functionally equivalent components built separately per screen; variants over screen-specific exceptions.

## 7. Buttons and actions

- **Primary**: the accent treatment, for the main action of a screen or context. Never two competing primaries.
- **Secondary**: neutral or outlined.
- **Tertiary**: text.
- **Destructive**: destructive styling with confirmation or undo.

Every interactive component has its states: default, pressed, selected where relevant, disabled, loading, focused where relevant. Labels say what happens ("Apply selection", "Start review", "Save changes"). No duplicate submissions while an action is in flight.

## 8. Cards and surfaces

Cards only when information is genuinely a distinct group; grouped lists for repetitive settings, selection rows and structured information. Avoid nested cards, excess rounded containers, heavy shadows, excess borders, needless gradients, competing surface colors and oversized pills. Elevation and surface contrast carry hierarchy.

## 9. Navigation

Consistent patterns: predictable back and dismiss; state and scroll position preserved where it helps; shallow depth; consistent tabs; the current context always clear; no accidental loss of unsaved changes; native gestures. Bottom sheets for contextual selections, filters and light actions; dedicated screens for complex workflows. No nested modals or sheets where avoidable.

## 10. Bottom sheets and dialogs

Every sheet: a drag handle where appropriate, a clear title, an optional line, scrollable content, an accessible dismiss, a persistent primary action when one is needed, bottom safe-area padding, expansion when content needs room. Fixed headers and footers never cover scrolling content.

Dialogs carry one decision or important message. No needless confirmations; undo for reversible destructive actions where practical.

## 11. Information hierarchy and density

Every screen says where the user is, what matters, what can be done, and what to do next. The most relevant content above the fold. No redundant information, repeated labels, duplicate progress indicators, needless explanation or decoration that gets in the way. Density follows purpose: data entry and settings favor efficiency; learning, onboarding and achievements may be more expressive.

## 12. Loading, empty, error and offline states

Every data-driven screen handles initial loading, background refresh, empty, partial, network failure, offline, recoverable and unexpected errors, and success. Skeletons when the structure is known; never a whole-screen spinner for one section; existing content kept during background refresh. Errors say what happened and offer a recovery. Empty states say why and what to do next. No generic messages when better context exists.

## 13. Accessibility

Mandatory. WCAG 2.2 AA where applicable, native iOS and Android conventions:

- Text contrast at least 4.5:1 (large text 3:1); essential graphics and indicators sufficiently contrasted.
- Minimum touch targets.
- VoiceOver and TalkBack; meaningful labels, roles, hints and values; logical focus and reading order; announcements for meaningful state changes.
- System font scaling; reduced motion; right-to-left where applicable.
- Selection and status never by color alone.

Test the rendered interface; never assume compliance from tokens.

## 14. Motion and feedback

Motion communicates state, relationships and navigation: subtle, responsive, purposeful (selection, sheets, progress, expanding content, achievements, completion). No excess bounce, decorative loops, slow transitions or animation that delays action. Haptics for meaningful interactions only. Respect reduced motion and platform feedback settings.

## 15. Hudhud and illustrations

The mascot and illustrations for onboarding, daily encouragement, memorization milestones, review achievements, khatm completion, meaningful empty states and celebrations. Not as decoration in dense settings, data entry, selection or utility screens unless they guide. One illustration style, lighting, proportion and color language. No Prophets or angels; no decorative use of Quranic text.

## 16. The Quran

Quranic content is the focus wherever it appears: accurate text; verified ayah numbering; verified surah, juz, hizb and quarter boundaries; correct page references for the chosen mushaf; proper Arabic typography and right-to-left; diacritics and text integrity preserved; comfortable reading sizes and line spacing; minimal distraction while reading and reciting. Never alter Quranic text for looks; never fabricate religious content, references or Quran metadata.

Memorization coverage, retention strength, reading progress and review completion are distinct concepts, each derived from one canonical source.

## 17. Gamification

Achievements, milestones, streaks and progress encourage consistency and long-term engagement with the Quran. No manipulative patterns, excess notifications, shame, artificial urgency, punitive streaks or competitive pressure that undermines the purpose. Celebrate real progress; welcome people back after missed days without guilt; never imply that app metrics measure devotion or reward.

## 18. Performance

Smooth scrolling; virtualized long lists; few needless re-renders; optimized images; appropriate caching; responsive touches; non-blocking async work; stable layouts while loading; subscriptions and timers cleaned up. No expensive animation or dependencies for decoration. Judge on realistic, including lower-powered, devices.

## 19. Screens by purpose

- **Home**: clear daily priorities, meaningful progress, the next action at hand.
- **Memorization**: focused learning, minimal distraction.
- **Review**: efficient completion, actionable retention feedback.
- **Mushaf**: Quran first, unobtrusive controls.
- **Progress**: accurate, understandable metrics and visualizations.
- **Onboarding**: guided, encouraging, visually expressive.
- **Settings**: compact grouped lists, predictable controls.
- **Achievements**: expressive celebrations, meaningful milestones.
- **Profile**: clear account information, accessible preferences.

## 20. Workflow for every UI change

Before: inspect the screen and its purpose, the design system and reusable components; name the primary action; weigh hierarchy, efficiency, loading / empty / error / offline states, accessibility and responsiveness; preserve existing functionality and data.

During: shared components and semantic tokens; existing architecture; no competing patterns; scoped, maintainable changes.

After: typecheck, lint, tests; inspect the rendered interface; test interactions; small and large devices; accessibility; light and dark; fix inconsistencies; check for regressions. Compiling is not done.

## 21. Definition of done

A screen is done when its purpose is immediately clear; its primary action is obvious; its hierarchy is intentional; it follows the design system and matches the rest of Hudhud; all interaction states exist; accessibility is satisfied; responsive behavior is verified; Quranic content and metadata are accurate; existing functionality is intact; tests pass; and the rendered result has been looked at. Anything that could not be verified is reported.

## 22. Enforcement

These standards apply to all future UI work, redesigns, reviews and refactors. Existing violations are identified with a proposed remedy. A requested change that conflicts with the system is explained before a new pattern is introduced. No silent app-wide inconsistencies. Long-term consistency, usability, accessibility, maintainability and performance come first.
