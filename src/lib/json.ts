/** Parses saved JSON, returning `fallback` for anything unreadable instead of throwing. */
export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    const value = JSON.parse(text) as T;
    return value === null || value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}
