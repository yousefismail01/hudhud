import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { androidPages, CANCEL, type MenuHead, type MenuItem, menuItems, MORE, pickedAt, sheetLayout } from '@/lib/menu';
import type { ReportReason } from '@/lib/social/types';
import { REPORT_CHOICES, REPORT_LINE, REPORT_WORD, REPORTED, reportTitle } from '@/lib/social/words';
import { tell } from '@/ui/confirm';
import { feel } from '@/ui/core';

/**
 * A short list of actions on a thing, as iOS draws it: the native action sheet
 * with the items, the destructive ones in red, and "Cancel". Resolves the key
 * of the item chosen, or null. Only the items that apply are passed (`cond &&
 * item` is dropped); with none, nothing opens and it resolves null at once, so
 * a menu is never empty. Android falls back to an Alert, two items at a time
 * behind "More" (lib/menu `androidPages`).
 */
export function actionMenu<K extends string>(list: readonly (MenuItem<K> | false | null | undefined)[], head: MenuHead = {}): Promise<K | null> {
  const items = menuItems(list);
  if (items.length === 0) return Promise.resolve(null);
  const picked = (key: K | null) => {
    if (key !== null) feel.select();
    return key;
  };
  if (Platform.OS === 'ios') {
    return new Promise((resolve) => {
      ActionSheetIOS.showActionSheetWithOptions({ ...sheetLayout(items), title: head.title, message: head.message }, (index) => resolve(picked(pickedAt(items, index))));
    });
  }
  const pages = androidPages(items);
  return new Promise((resolve) => {
    const page = (n: number) => {
      const last = n === pages.length - 1;
      Alert.alert(
        head.title ?? '',
        head.message,
        [
          ...pages[n].map((item) => ({ text: item.label, style: item.destructive ? ('destructive' as const) : ('default' as const), onPress: () => resolve(picked(item.key)) })),
          last ? { text: CANCEL, style: 'cancel' as const, onPress: () => resolve(null) } : { text: MORE, onPress: () => page(n + 1) },
        ],
        { cancelable: true, onDismiss: () => resolve(null) },
      );
    };
    page(0);
  });
}

/**
 * Report something: the reasons as one menu (the same six everywhere,
 * `REPORT_CHOICES`), sent only once one is chosen, then a short "Reported".
 * `send` resolves whether it went through; when it did not, the screen has
 * already said why.
 */
export async function reportMenu(what: string, send: (reason: ReportReason) => Promise<boolean>): Promise<void> {
  const reason = await actionMenu(
    REPORT_CHOICES.map((key) => ({ key, label: REPORT_WORD[key] })),
    { title: reportTitle(what), message: REPORT_LINE },
  );
  if (reason && (await send(reason))) await tell(REPORTED.title, REPORTED.message);
}
