/**
 * Settings → Help improve Hudhud: the one switch for pooled ratings
 * (state/pooled, lib/pooled), what one record is, and "Delete sent data".
 * Off until turned on here; nothing else in the app asks.
 */
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { EXAMPLE_RECORD, recordText } from '@/lib/pooled';
import { usePooled } from '@/state/pooled';
import { Button } from '@/ui/core';
import { confirm } from '@/ui/confirm';
import { SwitchRow } from '@/ui/list';
import { Sheet } from '@/ui/sheet';
import { color, radius, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

export const POOLED_LINE = 'Share anonymous ratings to improve everyone’s plan.';

export function PooledSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const pooled = usePooled();
  const [said, setSaid] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!(await confirm({ title: 'Delete what you sent?', message: 'Removed from the server for good.', confirm: 'Delete', destructive: true }))) return;
    setDeleting(true);
    void pooled.deleteSent().then((result) => {
      setDeleting(false);
      setSaid(result.ok ? 'Deleted.' : result.message);
    });
  };

  return (
    <Sheet visible={visible} title="Help improve Hudhud" message={POOLED_LINE} onClose={onClose}>
      <SwitchRow label="Share anonymous ratings" value={pooled.on} onChange={(on) => pooled.setOn(on)} />
      <Txt variant="caption">One record, as sent:</Txt>
      <View style={styles.record} accessible accessibilityLabel="Passage 556, review, 5 to 13 days since, strength fairly strong, solid, about 5 seconds a line, app version.">
        <Txt variant="caption" selectable style={styles.mono}>
          {recordText(EXAMPLE_RECORD)}
        </Txt>
      </View>
      <Txt variant="caption">Sent weekly, never with your account. No names, dates or titles.</Txt>
      {said ? <Txt variant="caption">{said}</Txt> : null}
      <Button label="Done" onPress={onClose} />
      {pooled.canDelete ? <Button kind="text" label="Delete sent data" busy={deleting} onPress={() => void confirmDelete()} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  record: { backgroundColor: color.well, borderRadius: radius.tile, padding: space.m },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), color: color.text },
});
