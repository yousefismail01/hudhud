/**
 * The reciter's feedback preferences: interface sounds, haptics and the recitation timer ("Time my
 * recitations": off, Begin on the recite screen goes straight to the rating), all on unless turned off.
 * Saved as JSON in the `feedback` setting, beside the plan settings rather than in them, so
 * switching one never replans the day.
 */
export type Feedback = { sounds: boolean; haptics: boolean; timer: boolean };

export const FEEDBACK_KEY = 'feedback';
export const DEFAULT_FEEDBACK: Feedback = { sounds: true, haptics: true, timer: true };

/** Reads the saved preferences. Anything missing or unreadable is on. */
export function readFeedback(text: string | null): Feedback {
  if (!text) return DEFAULT_FEEDBACK;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object') return DEFAULT_FEEDBACK;
    const { sounds, haptics, timer } = value as Record<string, unknown>;
    return { sounds: sounds !== false, haptics: haptics !== false, timer: timer !== false };
  } catch {
    return DEFAULT_FEEDBACK;
  }
}
