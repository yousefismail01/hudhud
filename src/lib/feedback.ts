/**
 * The reciter's feedback preferences: interface sounds and haptics, both on unless turned off.
 * Saved as JSON in the `feedback` setting, beside the plan settings rather than in them, so
 * switching one never replans the day.
 */
export type Feedback = { sounds: boolean; haptics: boolean };

export const FEEDBACK_KEY = 'feedback';
export const DEFAULT_FEEDBACK: Feedback = { sounds: true, haptics: true };

/** Reads the saved preferences. Anything missing or unreadable is on. */
export function readFeedback(text: string | null): Feedback {
  if (!text) return DEFAULT_FEEDBACK;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object') return DEFAULT_FEEDBACK;
    const { sounds, haptics } = value as Record<string, unknown>;
    return { sounds: sounds !== false, haptics: haptics !== false };
  } catch {
    return DEFAULT_FEEDBACK;
  }
}
