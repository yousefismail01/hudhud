import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { FadingScroll } from '@/components/onboarding-parts';
import { type Focus, focusOf } from '@/lib/focus';
import type { Agenda, PlanSettings } from '@/lib/plan';
import type { Snapshot } from '@/lib/snapshot';
import { FocusPicker } from '@/ui/focus-picker';
import { space } from '@/ui/tokens';

/**
 * Setup's "What matters more right now?" (lib/focus), asked only of someone
 * memorizing with half a juz or more already memorized (`focusOffered`): the
 * three choices and, under them, the plan the highlighted one gives on what
 * they said they know. Balanced is highlighted to begin with, and saved as
 * chosen, so Today does not announce a dial they have already been asked about.
 */
export function FocusStep({ snapshot, settings, now, agenda, onChange }: { snapshot: Snapshot; settings: PlanSettings; now: number; agenda?: Agenda; onChange: (focus: Focus) => void }) {
  const value = focusOf(settings);
  const unset = settings.focus === undefined;
  useEffect(() => {
    if (unset) onChange(value);
  }, [unset, value, onChange]);
  return (
    <FadingScroll contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <FocusPicker snapshot={snapshot} settings={settings} now={now} agenda={agenda} value={value} onChange={onChange} />
    </FadingScroll>
  );
}

const styles = StyleSheet.create({ scroll: { paddingBottom: space.l } });
