/**
 * The two questions backup may ask, as sheets:
 *
 *  - `RestoreSheet`: nothing recited on this phone and a backup on the
 *    account. "Restore your progress?" with what it holds.
 *  - `ConflictSheet`: this phone and the account hold different things. Which
 *    to keep, each described by the same three facts; choosing is two taps
 *    (pick, then confirm), since either way something is replaced.
 *
 * Both are plain views of their props (the dev preview at /dev/backup gives
 * them fixtures). `BackupPrompts`, mounted once at the root, shows whichever
 * the backup layer asks for over the screen that is up.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { agoText, dayText, type Facts } from '@/lib/backup';
import type { Prompt } from '@/lib/backup-engine';
import { useBackup } from '@/state/backup';
import { useStore } from '@/state/store';
import { Button, PressCard } from '@/ui/core';
import { Sheet } from '@/ui/sheet';
import { color, outline, radius, space, useLines } from '@/ui/tokens';
import { Txt } from '@/ui/type';

/** The three facts, as short phrases: "40 sections", "12-day streak", "Last recited 16 Nov". */
export function factLines(facts: Facts, now: number): [string, string, string] {
  return [
    `${facts.sections} ${facts.sections === 1 ? 'section' : 'sections'}`,
    facts.streak > 0 ? `${facts.streak}-day streak` : 'No streak',
    facts.lastDay ? `Last recited ${dayText(facts.lastDay, now)}` : 'Nothing recited',
  ];
}

/** What a side holds, in three lines. */
export function FactsList({ facts, now, tone }: { facts: Facts; now: number; tone?: 'emerald' | 'muted' }) {
  const [sections, streak, last] = factLines(facts, now);
  return (
    <View style={styles.facts}>
      <Txt variant="label" tone={tone === 'emerald' ? 'emerald' : 'text'}>
        {sections}
      </Txt>
      <Txt variant="caption" tone={tone === 'emerald' ? 'emerald' : 'muted'}>
        {streak} · {last}
      </Txt>
    </View>
  );
}

/** The restore offer's body, without a sheet around it: onboarding's sign-in shows it in its own page. */
export function RestoreBody({
  prompt,
  now,
  busy,
  error,
  onRestore,
  onLater,
}: {
  prompt: Prompt;
  now: number;
  busy?: boolean;
  error?: string | null;
  onRestore: () => void;
  onLater: () => void;
}) {
  const lines = useLines();
  return (
    <View style={styles.body}>
      <View style={[styles.card, { borderColor: lines.hairline }]}>
        <Txt variant="micro" tone="muted">
          BACKED UP {agoText(prompt.remoteAt, now).toUpperCase()}
        </Txt>
        <FactsList facts={prompt.remote} now={now} />
      </View>
      {error ? (
        <Txt variant="caption" tone="coral" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
      <Button label="Restore" onPress={onRestore} busy={busy} />
      <Button kind="text" label="Not now" onPress={onLater} disabled={busy} />
    </View>
  );
}

type RestoreProps = { visible: boolean; prompt: Prompt | null; now: number; busy?: boolean; error?: string | null; onRestore: () => void; onLater: () => void };

export function RestoreSheet({ visible, prompt, now, busy, error, onRestore, onLater }: RestoreProps) {
  // The last prompt stays drawn while the sheet slides away.
  const [last, setLast] = useState(prompt);
  if (prompt && prompt !== last) setLast(prompt);
  const shown = prompt ?? last;
  return (
    <Sheet visible={visible && !!prompt} title="Restore your progress?" message="Your account has a backup." onClose={onLater}>
      {shown ? <RestoreBody prompt={shown} now={now} busy={busy} error={error} onRestore={onRestore} onLater={onLater} /> : null}
    </Sheet>
  );
}

type ConflictProps = {
  visible: boolean;
  prompt: Prompt | null;
  now: number;
  busy?: boolean;
  error?: string | null;
  onKeepPhone: () => void;
  onUseAccount: () => void;
  onLater: () => void;
};

export function ConflictSheet({ visible, prompt, now, busy, error, onKeepPhone, onUseAccount, onLater }: ConflictProps) {
  const [last, setLast] = useState(prompt);
  const [side, setSide] = useState<'phone' | 'account' | null>(null);
  if (prompt && prompt !== last) {
    setLast(prompt);
    // A new question starts unanswered.
    if (prompt.rev !== last?.rev) setSide(null);
  }
  const shown = prompt ?? last;
  return (
    <Sheet
      visible={visible && !!prompt}
      title="Which to keep?"
      message={shown?.why === 'newer' ? 'Another phone backed up since this one.' : 'This phone and your account differ.'}
      onClose={onLater}>
      {shown ? (
        <View style={styles.body}>
          <PressCard label="This phone" hint={factLines(shown.local, now).join(', ')} tint="emerald" selected={side === 'phone'} onPress={() => setSide('phone')} faceStyle={styles.side}>
            <Txt variant="micro" tone={side === 'phone' ? 'emerald' : 'muted'}>
              THIS PHONE
            </Txt>
            <FactsList facts={shown.local} now={now} tone={side === 'phone' ? 'emerald' : undefined} />
          </PressCard>
          <PressCard
            label="Your account"
            hint={`${factLines(shown.remote, now).join(', ')}, backed up ${agoText(shown.remoteAt, now)}`}
            tint="emerald"
            selected={side === 'account'}
            onPress={() => setSide('account')}
            faceStyle={styles.side}>
            <Txt variant="micro" tone={side === 'account' ? 'emerald' : 'muted'}>
              YOUR ACCOUNT · {agoText(shown.remoteAt, now).toUpperCase()}
            </Txt>
            <FactsList facts={shown.remote} now={now} tone={side === 'account' ? 'emerald' : undefined} />
          </PressCard>
          <Txt variant="caption" tone={error ? 'coral' : 'muted'} accessibilityLiveRegion="polite">
            {error ?? (side === 'phone' ? 'The account’s backup is replaced.' : side === 'account' ? 'This phone’s progress is replaced.' : 'The other one is replaced.')}
          </Txt>
          <Button
            label={side === 'account' ? 'Use account' : 'Keep this phone'}
            onPress={side === 'account' ? onUseAccount : onKeepPhone}
            disabled={!side}
            busy={busy}
          />
          <Button kind="text" label="Not now" onPress={onLater} disabled={busy} />
        </View>
      ) : null}
    </Sheet>
  );
}

/**
 * The backup layer's question, over whatever screen is up. Mounted once, at
 * the root inside `BackupProvider`; nothing else needs wiring for the restore
 * offer or the conflict question to appear after a sign-in.
 */
export function BackupPrompts() {
  const backup = useBackup();
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(backup.prompt);
  if (backup.prompt !== asked) {
    setAsked(backup.prompt);
    if (backup.prompt?.rev !== asked?.rev || backup.prompt?.kind !== asked?.kind) setError(null);
  }
  const visible = backup.open && !backup.held;
  // The store's clock: steady within a render, refreshed on return to the app.
  const { now } = useStore();
  const give = async (answer: 'phone' | 'account' | 'later') => {
    if (backup.busy) return;
    setError(null);
    const result = await backup.answer(answer);
    if (!result.ok) setError(result.message);
  };
  const prompt = backup.prompt;
  return (
    <>
      <RestoreSheet
        visible={visible && prompt?.kind === 'restore'}
        prompt={prompt?.kind === 'restore' ? prompt : null}
        now={now}
        busy={backup.busy}
        error={error}
        onRestore={() => void give('account')}
        onLater={() => void give('later')}
      />
      <ConflictSheet
        visible={visible && prompt?.kind === 'conflict'}
        prompt={prompt?.kind === 'conflict' ? prompt : null}
        now={now}
        busy={backup.busy}
        error={error}
        onKeepPhone={() => void give('phone')}
        onUseAccount={() => void give('account')}
        onLater={() => void give('later')}
      />
    </>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.m },
  facts: { gap: 2 },
  card: {
    gap: space.s,
    padding: space.l,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    borderWidth: outline,
    backgroundColor: color.raised,
  },
  side: { gap: space.s, padding: space.l },
});
