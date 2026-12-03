/**
 * Asking natively, the pure side. A yes/no or a destructive step is an Alert
 * with one cancel word, "Cancel", everywhere; a short list of actions on a
 * thing is the native action menu (iOS's action sheet). These lay the buttons
 * out; `ui/confirm.ts` and `ui/action-menu.ts` show them. The words of each
 * confirmation live beside the screen's other words (`social/words.ts`,
 * `pause.ts`, `memorized.ts`, `account.ts`). Pure.
 */

/** The one cancel word of every confirmation and menu. */
export const CANCEL = 'Cancel';
/** Android's Alert holds three buttons at most: a longer menu goes on in pages behind this. */
export const MORE = 'More';
/** The one button of a plain notice. */
export const OK = 'OK';

/** A confirmation: title 1–4 words, at most one short line, a 1–3 word button. */
export type Ask = { title: string; message?: string; confirm: string; destructive?: boolean; /** In place of "Cancel", when staying is said as an action ("Keep choosing"). */ cancel?: string };

/** One action in a menu. */
export type MenuItem<K extends string = string> = { key: K; label: string; destructive?: boolean };

/** A menu's head: a title and at most one short line. */
export type MenuHead = { title?: string; message?: string };

export type AlertButton = { text: string; style: 'cancel' | 'default' | 'destructive' };

/** Cancel first (iOS puts it where it belongs), then the one confirming button. */
export function confirmButtons(ask: Ask): AlertButton[] {
  return [
    { text: ask.cancel ?? CANCEL, style: 'cancel' },
    { text: ask.confirm, style: ask.destructive ? 'destructive' : 'default' },
  ];
}

/** The items that apply: a list may be written with `cond && item`. */
export function menuItems<K extends string>(items: readonly (MenuItem<K> | false | null | undefined)[]): MenuItem<K>[] {
  return items.filter((item): item is MenuItem<K> => !!item);
}

/** iOS's action sheet: the items, then "Cancel" last; the destructive ones marked. */
export function sheetLayout(items: readonly MenuItem[]): { options: string[]; cancelButtonIndex: number; destructiveButtonIndex: number[] } {
  return {
    options: [...items.map((item) => item.label), CANCEL],
    cancelButtonIndex: items.length,
    destructiveButtonIndex: items.flatMap((item, i) => (item.destructive ? [i] : [])),
  };
}

/** The key of the item at the button the action sheet answered; null for Cancel or anything else. */
export function pickedAt<K extends string>(items: readonly MenuItem<K>[], index: number): K | null {
  return Number.isInteger(index) && index >= 0 && index < items.length ? items[index].key : null;
}

/**
 * Android's fallback, an Alert of at most three buttons: two items and "More"
 * while more than two are left, then the rest and "Cancel". Every item is on
 * exactly one page, in order.
 */
export function androidPages<K extends string>(items: readonly MenuItem<K>[]): MenuItem<K>[][] {
  const pages: MenuItem<K>[][] = [];
  let rest = [...items];
  while (rest.length > 2) {
    pages.push(rest.slice(0, 2));
    rest = rest.slice(2);
  }
  if (rest.length || pages.length === 0) pages.push(rest);
  return pages;
}
