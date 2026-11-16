import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';

import { APP } from '@/constants/app';
import { buildExport, exportFileName, exportText } from '@/lib/export';
import { useStore } from '@/state/store';
import { feel } from '@/ui/core';
import { Footnote, Row } from '@/ui/rows';

/**
 * "Export your data": the reciter's settings, progress, log and khatm as a
 * JSON file (lib/export), written to the cache and handed to the system share
 * sheet. Read from the store's own values; nothing is sent anywhere by the app.
 */
export function ExportRow() {
  const { snapshot, settings, log, khatm } = useStore();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const now = Date.now();
      const text = exportText(buildExport({ snapshot, settings, log, khatm, now, appVersion: APP.version }));
      const file = new File(Paths.cache, exportFileName(now));
      file.create({ overwrite: true });
      await file.write(text);
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Export your data' });
    } catch {
      feel.error();
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Row label="Export your data" busy={busy} accessibilityHint="Makes a file of your progress to save or share" onPress={() => void run()} />
      {failed ? <Footnote>Could not make the file. Try again.</Footnote> : null}
    </>
  );
}
