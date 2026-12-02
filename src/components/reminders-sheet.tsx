import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { SegmentedControl } from '@/ui/controls';
import { TimeSteppers } from '@/components/time-steppers';
import { DAY_PARTS, type DayPart, PART_ORDER, readReminders, readTimeOfDay, type ReminderSettings, type TimeOfDay } from '@/lib/reminders';
import { PUSH_SWITCHES } from '@/lib/push';
import { usePushSettings } from '@/state/push';
import { type Permission, scheduleTestReminder } from '@/state/reminders';
import { useStore } from '@/state/store';
import { Button } from '@/ui/core';
import { SwitchRow } from '@/ui/rows';
import { Notice } from '@/ui/states';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/tokens';
import { Txt } from '@/ui/type';

const SHORT: Record<DayPart, string> = { fajr: 'Fajr', midday: 'Midday', evening: 'Evening', other: 'Other' };

/**
 * Settings → Reminders: on or off, the time of day (four named
 * parts of the day, each with its time), and the evening streak reminder. Follows
 * the system permission: when it is refused, says so and opens iOS Settings.
 */
export function RemindersSheet({
  visible,
  permission,
  onClose,
}: {
  visible: boolean;
  permission: { status: Permission | null; ask: () => Promise<Permission> };
  onClose: () => void;
}) {
  const { settings, updateSettings, plan } = useStore();
  const [test, setTest] = useState<string | null>(null);
  // What happens elsewhere (an announcement, a friend request): signed in and allowed only; kept on the server.
  const push = usePushSettings(visible && permission.status === 'granted');
  const switches = readReminders(settings.reminders);
  const time: TimeOfDay = readTimeOfDay(settings.timeOfDay) ?? { part: 'evening', minutes: DAY_PARTS.evening.minutes };
  const denied = permission.status === 'denied';
  const on = switches.on && !denied;

  const [failed, setFailed] = useState<string | null>(null);
  const save = (next: { reminders?: ReminderSettings; timeOfDay?: TimeOfDay }) => {
    setFailed(null);
    void updateSettings({ ...settings, reminders: switches, timeOfDay: time, ...next }).catch(() => setFailed('Couldn’t save. Please try again.'));
  };

  const turn = async (want: boolean) => {
    if (want && permission.status !== 'granted') {
      // The switch is the reciter's own ask: the system prompt follows it, once.
      const answer = permission.status === 'undetermined' ? await permission.ask() : permission.status;
      // Said, not swallowed: the switch stays off and the "Open Settings" line appears.
      if (answer !== 'granted') {
        setFailed('Notifications are off for Hudhud. Turn them on in Settings.');
        return;
      }
    }
    save({ reminders: { ...switches, on: want } });
  };

  return (
    <Sheet visible={visible} title="Reminders" message={on ? 'On your days, never on rest days.' : undefined} onClose={onClose}>
      {denied ? (
        <View style={styles.blocked}>
          <Txt variant="body" tone="muted">
            Notifications are off for Hudhud.
          </Txt>
          <Button kind="outline" label="Open Settings" onPress={() => void Linking.openSettings()} />
        </View>
      ) : null}
      <Notice text={failed} />
      <SwitchRow label="Reminders" value={on} disabled={denied} onChange={(next) => void turn(next)} />
      {on ? (
        <>
          <SegmentedControl
            accessibilityLabel="Time of day"
            options={PART_ORDER.map((part) => ({ value: part, label: SHORT[part] }))}
            value={time.part}
            onChange={(part) => save({ timeOfDay: { part, minutes: part === time.part ? time.minutes : DAY_PARTS[part].minutes } })}
          />
          <TimeSteppers compact minutes={time.minutes} onChange={(minutes) => save({ timeOfDay: { ...time, minutes } })} />
          <SwitchRow
            label="Streak reminder"
            hint="In the evening, if nothing is recited"
            value={switches.streak}
            onChange={(streak) => save({ reminders: { ...switches, streak } })}
          />
        </>
      ) : null}
      {push.settings ? (
        <>
          <Txt variant="caption" style={styles.heading}>
            From your groups
          </Txt>
          {PUSH_SWITCHES.map((row) => (
            <SwitchRow
              key={row.key}
              label={row.label}
              hint={row.hint}
              value={push.settings![row.key]}
              onChange={(next) => push.set(row.key, next)}
            />
          ))}
        </>
      ) : null}
      {__DEV__ && on ? (
        <>
          <Button
            kind="text"
            label="Test in 1 minute"
            onPress={() =>
              void scheduleTestReminder(plan, 60)
                .then(() => setTest('Coming in a minute. Go to the home screen.'))
                .catch(() => setTest('Could not schedule it.'))
            }
          />
          {test ? (
            <Txt variant="caption" center>
              {test}
            </Txt>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  blocked: { gap: space.s },
  heading: { marginTop: space.m },
});
