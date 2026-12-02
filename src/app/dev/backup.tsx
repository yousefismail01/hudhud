/**
 * Review gallery for backup: not linked from the app, development only.
 * Open at hudhud:///dev/backup (Expo Go: exp://127.0.0.1:<port>/--/dev/backup).
 * Every state of the row, and the two sheets from fixtures, so they can be
 * seen without an account or a server. `?show=restore|conflict|newer|busy|error|partial|partial-all`
 * opens a sheet at once. Nothing here uploads, restores or changes anything.
 */
import { Redirect, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackupRow, BackupRowView, DELETE_ACCOUNT_NOTE, SIGN_OUT_NOTE } from '@/components/backup-row';
import { ConflictSheet, PartialSheet, RestoreSheet } from '@/components/backup-sheets';
import { type Losses, NO_LOSSES } from '@/lib/backup';
import { BACKUP_MESSAGES, type Prompt } from '@/lib/backup-engine';
import { useBackup } from '@/state/backup';
import { useStore } from '@/state/store';
import { Button, NavBar } from '@/ui/core';
import { color, margin, space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

type Show = 'restore' | 'conflict' | 'newer' | 'busy' | 'error' | 'partial' | 'partial-all' | null;

/** A few entries damaged; and the worst that can still be restored (the whole log, settings, progress unknown). */
const SOME: Losses = { ...NO_LOSSES, ayahs: 12, sessions: 3, unlinked: 41, plans: 1 };
const MOST: Losses = { ...NO_LOSSES, runs: 2, history: true, edits: 2, settings: 3, plans: 2, unlinked: 5 };

const HOUR = 3_600_000;

export default function BackupGallery() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ show?: string }>();
  const { now } = useStore();
  const live = useBackup();
  const [show, setShow] = useState<Show>((params.show as Show) ?? null);
  if (!__DEV__) return <Redirect href="/" />;

  const prompt = (kind: Prompt['kind'], why: Prompt['why']): Prompt => ({
    kind,
    why,
    local: kind === 'restore' ? { sections: 0, streak: 0, lastDay: null } : { sections: 12, streak: 3, lastDay: '2026-11-16' },
    remote: { sections: 214, streak: 46, lastDay: '2026-11-14' },
    remoteAt: now - 49 * HOUR,
    rev: 7,
  });
  const close = () => setShow(null);
  const conflict = show === 'conflict' || show === 'newer' || show === 'busy' || show === 'error';

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <NavBar title="Backup" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}>
        <Txt variant="micro" tone="muted">
          THE ROW, EVERY STATE
        </Txt>
        <BackupRowView status="off" lastBackupAt={null} error={null} now={now} onPress={() => {}} />
        <BackupRowView status="idle" lastBackupAt={null} error={null} now={now} />
        <BackupRowView status="saving" lastBackupAt={now - 5 * HOUR} error={null} now={now} />
        <BackupRowView status="saved" lastBackupAt={now - 20_000} error={null} now={now} />
        <BackupRowView status="saved" lastBackupAt={now - 2 * 60_000} error={null} now={now} />
        <BackupRowView status="saved" lastBackupAt={now - 26 * HOUR} error={null} now={now} />
        <BackupRowView status="error" lastBackupAt={now - 5 * HOUR} error={BACKUP_MESSAGES.offline} now={now} onPress={() => {}} />
        <BackupRowView status="error" lastBackupAt={null} error={BACKUP_MESSAGES.tooBig} now={now} onPress={() => {}} />
        <BackupRowView status="waiting" lastBackupAt={now - 5 * HOUR} error={null} now={now} onPress={() => setShow('conflict')} />
        <BackupRowView status="waiting" kind="partial" lastBackupAt={null} error={null} now={now} onPress={() => setShow('partial')} />
        <BackupRowView status="held" lastBackupAt={now - 5 * HOUR} error={null} now={now} onPress={() => {}} />

        <Txt variant="micro" tone="muted" style={styles.gap}>
          THE REAL ONE, AS THIS PHONE IS NOW ({live.status})
        </Txt>
        <BackupRow />

        <Txt variant="micro" tone="muted" style={styles.gap}>
          THE SHEETS
        </Txt>
        <Button kind="outline" label="Restore offer" onPress={() => setShow('restore')} />
        <Button kind="outline" label="Conflict: first sign-in" onPress={() => setShow('conflict')} />
        <Button kind="outline" label="Conflict: another phone" onPress={() => setShow('newer')} />
        <Button kind="outline" label="Conflict: working" onPress={() => setShow('busy')} />
        <Button kind="outline" label="Conflict: failed" onPress={() => setShow('error')} />
        <Button kind="outline" label="Damaged: a few entries" onPress={() => setShow('partial')} />
        <Button kind="outline" label="Damaged: most of it" onPress={() => setShow('partial-all')} />

        <Txt variant="micro" tone="muted" style={styles.gap}>
          LINES FOR THE ACCOUNT SCREEN
        </Txt>
        <Txt variant="caption">{SIGN_OUT_NOTE}</Txt>
        <Txt variant="caption">{DELETE_ACCOUNT_NOTE}</Txt>
      </ScrollView>

      <RestoreSheet visible={show === 'restore'} prompt={show === 'restore' ? prompt('restore', 'different') : null} now={now} onRestore={close} onLater={close} />
      <ConflictSheet
        visible={conflict}
        prompt={conflict ? prompt('conflict', show === 'newer' ? 'newer' : 'different') : null}
        now={now}
        busy={show === 'busy'}
        error={show === 'error' ? BACKUP_MESSAGES.offline : null}
        onKeepPhone={close}
        onUseAccount={close}
        onLater={close}
      />
      <PartialSheet
        visible={show === 'partial' || show === 'partial-all'}
        prompt={show === 'partial' || show === 'partial-all' ? { ...prompt('partial', 'different'), losses: show === 'partial' ? SOME : MOST } : null}
        onRestore={close}
        onLater={close}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.canvas },
  content: { paddingHorizontal: margin.screen, gap: space.m },
  gap: { marginTop: space.l },
});
