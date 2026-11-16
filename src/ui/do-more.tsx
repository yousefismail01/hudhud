import { useState } from 'react';

import { type ExtraKind, MAX_EXTRAS } from '@/lib/extra';
import type { Task } from '@/lib/plan';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { Choice, Sheet } from '@/ui/sheet';

/** "6 ayahs · 9 min": what an extra asks for. */
const sizeOf = (task: Task) => [task.subtitle, `${Math.max(1, Math.round(task.minutes ?? 0))} min`].filter(Boolean).join(' · ');

/**
 * "Do more", once the day is done (lib/extra): a button that opens a small
 * sheet with what can be added, each choice saying what it is and how long.
 * Nothing at all when nothing can be added (the day not done, the day's extras used).
 * `onAdded` gets the new task's id, to start it.
 */
export function DoMore({ onAdded, kind = 'outline', label = 'Do more' }: { onAdded: (id: string) => void; kind?: 'outline' | 'text' | 'primary'; label?: string }) {
  const { extras, doMore } = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!extras.new && !extras.review) return null;
  const choose = async (which: ExtraKind) => {
    if (busy) return;
    setBusy(true);
    try {
      const id = await doMore(which);
      setOpen(false);
      if (id) onAdded(id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button kind={kind} label={label} accessibilityHint="Adds one more for today" onPress={() => setOpen(true)} />
      <Sheet visible={open} title="Do more" message={`Up to ${MAX_EXTRAS} extra a day.`} onClose={() => setOpen(false)}>
        {extras.new ? <Choice label="More new lines" hint={sizeOf(extras.new)} disabled={busy} onPress={() => void choose('new')} /> : null}
        {extras.review ? <Choice label="More review" hint={sizeOf(extras.review)} disabled={busy} onPress={() => void choose('review')} /> : null}
      </Sheet>
    </>
  );
}
