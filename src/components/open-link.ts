import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';

import { APP, DEVICE } from '@/constants/app';
import { SUPPORT_EMAIL } from '@/constants/links';
import { reportMailUrl } from '@/lib/support';

/** Opens one of the site's pages in the in-app browser, or the phone's browser if that fails. Never throws. */
export async function openPage(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await Linking.openURL(url).catch(() => {});
  }
}

/**
 * Starts an email to support with the version and the phone filled in (lib/support).
 * Resolves false when no mail app took it, so the screen can show the address instead.
 */
export async function openReport(): Promise<boolean> {
  try {
    await Linking.openURL(reportMailUrl(SUPPORT_EMAIL, APP, DEVICE));
    return true;
  } catch {
    return false;
  }
}
