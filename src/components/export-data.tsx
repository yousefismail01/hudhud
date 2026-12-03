import * as Device from 'expo-device';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Platform } from 'react-native';

import { APP } from '@/constants/app';
import { buildExport, exportFileName, exportText } from '@/lib/export';
import { useStore } from '@/state/store';
import { feel } from '@/ui/core';
import { ListRow } from '@/ui/list';

/**
 * On an iOS Simulator the share sheet is not opened. On this project's
 * simulators (iOS 17.5 on a newer macOS) the system's sharing service hangs as
 * it starts, and any share sheet then freezes the whole app for good: found by
 * sampling the frozen app (waiting on the service) and the service itself
 * (stuck before it ever answers), in every booted simulator. A real phone is
 * never a simulator, so nothing changes there; here the file is still written.
 */
const NO_SHARE_SHEET = Platform.OS === 'ios' && !Device.isDevice;

/**
 * "Export your data": the reciter's progress, log and every saved setting as a
 * readable JSON file (lib/export), written to the cache and handed to the
 * system share sheet. Read through the store's `exportData()`, the same read
 * the backup uses; nothing is sent anywhere by the app.
 */
export function ExportRow() {
  const { exportData } = useStore();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const now = Date.now();
      const text = exportText(buildExport(await exportData(), now, APP.version));
      const file = new File(Paths.cache, exportFileName(now));
      file.create({ overwrite: true });
      await file.write(text);
      if (NO_SHARE_SHEET) {
        setNote(`Simulator: ${file.name} is in the app’s cache. Sharing needs a phone.`);
        return;
      }
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Export your data' });
    } catch {
      feel.error();
      setNote('Could not make the file. Try again.');
    } finally {
      setBusy(false);
    }
  };

  // One row of a GroupedList: what happened is said under its title (the error or the simulator's note).
  return <ListRow title="Export your data" subtitle={note ?? undefined} busy={busy} accessibilityHint="Makes a file of your progress to save or share" onPress={() => void run()} />;
}
