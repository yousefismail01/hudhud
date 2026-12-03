import type { Task } from '@/lib/plan';
import { Button } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import type { HueName } from '@/ui/tokens';

/**
 * One skip for Today and Recite (Q-037): the menu's word for it, and the question asked before a skip that
 * leaves the day with nothing recited, in one wording wherever it is asked.
 */
export const SKIP_ALL = { title: 'Skip everything?', message: 'Your streak needs one recitation a day.' } as const;

/** An extra is removed, not skipped: there is nothing to undo (Extra practice offers it again). */
export function skipLabel(task: Pick<Task, 'extra'>): string {
  return task.extra ? 'Remove this extra' : 'Skip for today';
}

/** The question before the day's last skip: Keep it, or Skip anyway. */
export function SkipAllSheet({ visible, kicker, onKeep, onSkip, onClose }: { visible: boolean; kicker?: { label: string; tone: HueName }; onKeep: () => void; onSkip: () => void; onClose: () => void }) {
  return (
    <Sheet visible={visible} title={SKIP_ALL.title} message={SKIP_ALL.message} kicker={kicker} onClose={onClose}>
      <Button label="Keep it" onPress={onKeep} />
      <Button label="Skip anyway" kind="text" onPress={onSkip} />
    </Sheet>
  );
}
