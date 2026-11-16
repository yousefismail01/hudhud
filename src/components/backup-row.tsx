/**
 * The backup's status as one row, for the Account screen:
 *
 *   Backup    Backed up · 2 min ago
 *   Backup    Sign in to back up
 *   Backup    No connection. Will retry.        Retry
 *   Backup    Paused. Choose which to keep.     Choose
 *
 * `BackupRow` reads the backup layer itself and needs no props; `onSignIn`
 * makes the signed-out row a button. `BackupRowView` is the same row from
 * plain props, for the dev preview.
 */
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';

import { agoText } from '@/lib/backup';
import { type BackupStatus, useBackup } from '@/state/backup';
import { useStore } from '@/state/store';
import { feel } from '@/ui/core';
import { color, outline, radius, space, usePalette } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** Said once where the reciter signs out. */
export const SIGN_OUT_NOTE = 'Your progress stays on this phone.';
/** Said where the reciter deletes the account. */
export const DELETE_ACCOUNT_NOTE = 'Your backup is deleted too. This phone keeps its progress.';

type ViewProps = {
  status: BackupStatus;
  lastBackupAt: number | null;
  error: string | null;
  now: number;
  /** Retry (error), choose (waiting) or sign in (off). Without it the row is not a button. */
  onPress?: () => void;
};

/** The row's line and the word for its action, if it has one. */
export function backupLine(status: BackupStatus, lastBackupAt: number | null, error: string | null, now: number): { line: string; action: string | null; bad: boolean } {
  switch (status) {
    case 'off':
      return { line: 'Sign in to back up', action: 'Sign in', bad: false };
    case 'saving':
      return { line: 'Backing up…', action: null, bad: false };
    case 'saved':
      return { line: lastBackupAt ? `Backed up · ${agoText(lastBackupAt, now)}` : 'Backed up', action: null, bad: false };
    case 'waiting':
      return { line: 'Paused. Choose which to keep.', action: 'Choose', bad: true };
    case 'error':
      return { line: error ?? 'Couldn’t back up.', action: 'Retry', bad: true };
    case 'idle':
      return { line: 'Backs up by itself', action: null, bad: false };
  }
}

export function BackupRowView({ status, lastBackupAt, error, now, onPress }: ViewProps) {
  const palette = usePalette();
  const { line, action, bad } = backupLine(status, lastBackupAt, error, now);
  const acts = !!onPress && !!action;
  const body = (
    <>
      <SymbolView
        accessible={false}
        name={status === 'saved' ? 'checkmark.icloud' : bad ? 'exclamationmark.icloud' : 'icloud'}
        size={24}
        tintColor={status === 'saved' ? palette.hue.emerald.text : bad ? palette.hue.coral.text : palette.color.muted}
      />
      <View style={styles.words}>
        <Txt variant="label">Backup</Txt>
        <Txt variant="caption" tone={bad ? 'coral' : 'muted'}>
          {line}
        </Txt>
      </View>
      {acts ? (
        <Txt variant="label" tone="emerald">
          {action}
        </Txt>
      ) : null}
    </>
  );
  if (!acts) {
    return (
      <View accessible accessibilityLabel={`Backup. ${line}`} style={styles.row}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Backup. ${line}`}
      accessibilityHint={action ?? undefined}
      onPress={() => {
        feel.select();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/** The backup's status line. `onSignIn`: where "Sign in to back up" goes when signed out (omit on a screen that already shows sign-in). */
export function BackupRow({ onSignIn }: { onSignIn?: () => void }) {
  const backup = useBackup();
  const { now } = useStore();
  const onPress = backup.status === 'off' ? onSignIn : backup.status === 'waiting' ? backup.review : backup.status === 'error' ? backup.backUpNow : undefined;
  return <BackupRowView status={backup.status} lastBackupAt={backup.lastBackupAt} error={backup.error} now={now} onPress={onPress} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    borderWidth: outline,
    borderColor: color.hairline,
    backgroundColor: color.raised,
  },
  words: { flex: 1, gap: 2 },
  pressed: { opacity: 0.6 },
});
