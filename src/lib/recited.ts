/**
 * A recitation, told to whoever listens once it is saved: the store emits it
 * after the commit and publish (src/state/store.tsx), and only pooled ratings
 * (src/state/pooled.tsx) listens. A listener cannot change or fail the
 * recitation: it is told after, and anything it throws is swallowed.
 */
import type { Task } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import type { Confidence } from '@/lib/strength';

export type Recited = {
  /** The task as it was planned (before it was marked done). */
  task: Task;
  /** Progress just before the recitation. */
  snapshot: Snapshot;
  /** When it was recited (ms). */
  now: number;
  /** Active seconds, or null when untimed. */
  seconds: number | null;
  rating: Confidence;
};

const listeners = new Set<(r: Recited) => void>();

export function onRecited(listener: (r: Recited) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitRecited(r: Recited): void {
  for (const listener of listeners) {
    try {
      listener(r);
    } catch {
      // Never the recitation's problem.
    }
  }
}
