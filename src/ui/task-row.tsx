import { counted, spokenText, taskPlace, unbroken } from '@/lib/labels';
import type { Task } from '@/lib/plan';
import { KindTile, ListRow } from '@/ui/list';
import { lookOf, mainRanges, mainTitle, symbolOf } from '@/ui/task-look';

const RATING_WORD = { solid: 'Solid', shaky: 'Shaky', weak: 'Forgot' } as const;

export type TaskRowState = 'pending' | 'skipped' | 'done';

/**
 * A task as a row of a grouped list, the one row for Today (Up next, Skipped, Completed) and Week ahead (Q-036):
 * its kind on a tinted tile, the kind's name, what it covers (as the featured card names it),
 * and its minutes (or how it went). `about` marks a forecast day's minutes as an estimate; `goal` adds the
 * goal it serves under the place. Today's rows open the task's sheet; a later day's opens where the work is.
 */
export function TaskRow({
  task,
  state = 'pending',
  about,
  goal,
  accessibilityHint,
  onPress,
}: {
  task: Task;
  state?: TaskRowState;
  about?: boolean;
  goal?: string | null;
  accessibilityHint?: string;
  onPress: () => void;
}) {
  const look = lookOf(task);
  const minutes = Math.max(1, Math.round(task.minutes ?? 0));
  const amount = about ? `about ${minutes} min` : `${minutes} min`;
  const detail = state === 'done' ? (task.rating ? RATING_WORD[task.rating] : 'Done') : state === 'skipped' ? undefined : amount;
  const title = task.extra && !task.logged ? `${look.label}, extra` : task.logged ? `${look.label}, logged` : look.label;
  // The featured card's own words on one line (lib/labels `taskPlace`): a task reads the same wherever it is named.
  const place = unbroken(taskPlace(mainTitle(task), mainRanges(task)));
  const quiet = state !== 'pending';
  return (
    <ListRow
      strong
      quiet={quiet}
      leading={<KindTile tone={look.tone} symbol={symbolOf(task)} quiet={quiet} />}
      title={title}
      subtitle={goal ? `${place}\n${goal}` : place}
      detail={detail}
      spoken={spokenText(
        [title, place, state === 'done' ? detail : state === 'skipped' ? 'skipped' : `${about ? 'about ' : ''}${counted(minutes, 'minute')}`, goal]
          .filter(Boolean)
          .join(', '),
      )}
      accessibilityHint={accessibilityHint ?? (state === 'done' ? 'Opens how it went' : state === 'skipped' ? 'Opens it, to bring it back' : 'Opens it, to start or skip')}
      onPress={onPress}
    />
  );
}
