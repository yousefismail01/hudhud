import { Alert } from 'react-native';

import { type Ask, confirmButtons, OK } from '@/lib/menu';

/**
 * A confirmation as iOS draws it: the title, at most one line, "Cancel" and
 * the confirming button (destructive in red when it deletes, removes, ends or
 * leaves). Resolves true only for the confirming button. The words come from
 * the screen's words module (lib/menu `Ask`). Alerts open in their own window,
 * so one may follow a closing sheet or action menu at once.
 */
export function confirm(ask: Ask): Promise<boolean> {
  return new Promise((resolve) => {
    const [cancel, yes] = confirmButtons(ask);
    Alert.alert(
      ask.title,
      ask.message,
      [
        { text: cancel.text, style: cancel.style, onPress: () => resolve(false) },
        { text: yes.text, style: yes.style, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** A plain notice with one "OK": that something was done, or why it was not. */
export function tell(title: string, message?: string): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: OK, onPress: () => resolve() }], { cancelable: true, onDismiss: () => resolve() });
  });
}
