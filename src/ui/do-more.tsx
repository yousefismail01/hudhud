import { useState } from 'react';

import { type ExtraKind, MAX_EXTRAS } from '@/lib/extra';
import type { Task } from '@/lib/plan';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';
import { Notice } from '@/ui/states';

/** "6 ayahs · 9 min": what an extra asks for. */
const sizeOf = (task: Task) => [task.subtitle, `${Math.max(1, Math.round(task.minutes ?? 0))} min`].filter(Boolean).join(' · ');

/**
 * "Do more", once the day is done (lib/extra): a button that opens a small
 * sheet with what can be added, each choice saying what it is and how long.
 * Nothing at all when nothing can be added (the day not done, the day's extras used).
 * On a day with nothing recited yet (nothing planned, a rest day) it is "Start a session":
 * the same choices, worded as a beginning. `onAdded` gets the new task's id, to start it.
 */
export function DoMore({ onAdded, kind = 'outline', label }: { onAdded: (id: string) => void; kind?: 'outline' | 'text' | 'primary'; label?: string }) {
  const { extras, doMore, plan } = useStore();
  const first = !plan.some((task) => task.done);
  // Once the day is done, more is an offer and is named for what it is (owner, 2026-12-02: "Extra practice", not "Do more").
  const title = first ? 'Start a session' : 'Extra practice';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (!extras.new && !extras.review) return null;
  const choose = async (which: ExtraKind) => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const id = await doMore(which);
      setOpen(false);
      if (id) onAdded(id);
    } catch {
      setFailed('Couldn’t add it. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button kind={kind} label={label ?? title} accessibilityHint={first ? 'Chooses what to recite now' : 'Adds one more for today'} onPress={() => setOpen(true)} />
      {/* Extra review has a daily count (MAX_EXTRAS); new lines have none, so the count is said only beside review. */}
      <Sheet visible={open} title={title} onClose={() => {
          setOpen(false);
          setFailed(null);
        }}>
        {extras.new ? <Choice label={first ? 'New lines' : 'More new lines'} hint={sizeOf(extras.new)} disabled={busy} onPress={() => void choose('new')} /> : null}
        {extras.review ? <Choice label={first ? 'Review' : 'More review'} hint={first ? sizeOf(extras.review) : `${sizeOf(extras.review)} · ${extras.left} of ${MAX_EXTRAS} left today`} disabled={busy} onPress={() => void choose('review')} /> : null}
        <Notice text={failed} />
      </Sheet>
    </>
  );
}
