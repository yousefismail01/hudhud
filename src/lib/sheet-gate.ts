/**
 * One sheet on screen at a time, in order. A `Sheet` (ui/sheet) is a native modal;
 * iOS refuses to present a modal while another is still being presented or
 * dismissed, and React Native never retries: the second sheet stays "open" in
 * state but never appears. That is what happened when a choice in one sheet
 * opened the next (the goals add flow: "I make a selection, then nothing
 * happens"). So a sheet that closes holds the gate until its modal is gone, and a
 * sheet asked to open while the gate is held waits for it, then rises.
 *
 * Pure (no React Native): the component subscribes; the rule is tested here.
 */
export type SheetGate = {
  /** Sheet `id` has begun closing: others wait until `closed(id)`. */
  closing: (id: number) => void;
  /** Sheet `id` is gone (dismissed, reopened, or unmounted). Idempotent. */
  closed: (id: number) => void;
  /** Some sheet is still closing: a sheet asked to open now waits. */
  busy: () => boolean;
  /** Called whenever `busy()` may have changed; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
};

export function createSheetGate(): SheetGate {
  const held = new Set<number>();
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  return {
    closing: (id) => {
      if (held.has(id)) return;
      held.add(id);
      tell();
    },
    closed: (id) => {
      if (!held.delete(id)) return;
      tell();
    },
    busy: () => held.size > 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app's one gate, shared by every `Sheet`. */
export const sheetGate = createSheetGate();

let next = 0;
/** A fresh id for a sheet. */
export const sheetId = () => ++next;
