/**
 * The backup's status as one row, for the Account screen:
 *
 *   Backup    Backed up 2 min ago
 *   Backup    Sign in to back up
 *   Backup    No connection. Will retry.        Retry
 *   Backup    Paused. Choose which to keep.     Choose
 *   Backup    Paused. Part of your backup is damaged.   Review
 *   Backup    Paused. Your account keeps the damaged backup.   Replace
 *
 * `BackupRow` reads the backup layer itself and needs no props; `onSignIn`
 * makes the signed-out row a button. `BackupRowView` is the same row from
 * plain props, for the dev preview.
 */
import { SymbolView } from 'expo-symbols';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { agoText } from '@/lib/backup';
import type { Prompt } from '@/lib/backup-engine';
import { type BackupStatus, useBackup } from '@/state/backup';
import { useStore } from '@/state/store';
import { feel } from '@/ui/core';
import { space, usePalette, opacity } from '@/ui/tokens';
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
  /** The open question's kind, while `waiting`. */
  kind?: Prompt['kind'];
  /** Retry (error), choose (waiting), replace (held) or sign in (off). Without it the row is not a button. */
  onPress?: () => void;
};

/** The confirmation before the account's damaged backup is replaced (after a partial restore). */
export const REPLACE_WORDS = {
  title: 'Replace the backup?',
  message: 'This replaces the damaged backup on your account with this phone’s progress. It can’t be undone.',
  confirm: 'Replace',
  failed: 'Couldn’t replace the backup',
} as const;

/** The row's line and the word for its action, if it has one. */
export function backupLine(
  status: BackupStatus,
  lastBackupAt: number | null,
  error: string | null,
  now: number,
  kind?: Prompt['kind'],
): { line: string; action: string | null; bad: boolean } {
  switch (status) {
    case 'off':
      return { line: 'Sign in to back up', action: 'Sign in', bad: false };
    case 'saving':
      return { line: 'Backing up…', action: null, bad: false };
    case 'saved':
      return { line: lastBackupAt ? `Backed up ${agoText(lastBackupAt, now)}` : 'Backed up', action: null, bad: false };
    case 'waiting':
      return kind === 'partial'
        ? { line: 'Paused. Part of your backup is damaged.', action: 'Review', bad: true }
        : { line: 'Paused. Choose which to keep.', action: 'Choose', bad: true };
    case 'held':
      return { line: 'Paused. Your account keeps the damaged backup.', action: 'Replace', bad: true };
    case 'error':
      return { line: error ?? 'Couldn’t back up.', action: 'Retry', bad: true };
    case 'idle':
      return { line: 'On', action: null, bad: false };
  }
}

export function BackupRowView({ status, lastBackupAt, error, now, kind, onPress }: ViewProps) {
  const palette = usePalette();
  const { line, action, bad } = backupLine(status, lastBackupAt, error, now, kind);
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
  // Replacing the damaged original is the reciter's choice alone, and cannot be undone: asked first.
  const replace = () =>
    Alert.alert(REPLACE_WORDS.title, REPLACE_WORDS.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: REPLACE_WORDS.confirm,
        style: 'destructive',
        onPress: () =>
          void backup.replace().then((result) => {
            if (!result.ok) Alert.alert(REPLACE_WORDS.failed, result.message);
          }),
      },
    ]);
  const onPress =
    backup.status === 'off'
      ? onSignIn
      : backup.status === 'waiting'
        ? backup.review
        : backup.status === 'held'
          ? backup.busy
            ? undefined
            : replace
          : backup.status === 'error'
            ? backup.backUpNow
            : undefined;
  return <BackupRowView status={backup.status} lastBackupAt={backup.lastBackupAt} error={backup.error} now={now} kind={backup.prompt?.kind} onPress={onPress} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    // A plain status line like the rows around it, not a card: there is nothing to press while it is working.
    paddingHorizontal: space.l,
    paddingVertical: space.m,
  },
  words: { flex: 1, gap: 2 },
  pressed: { opacity: opacity.pressedFace },
});
