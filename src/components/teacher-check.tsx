/**
 * A teacher's new check, offered to the student's own plan (lib/checks): "Your teacher checked
 * Al-Mulk: Shaky", Apply / Not now. One at a time, oldest first, with how many more
 * wait. On the Community tab and on the class page (`classId`: that class's only). Nothing is
 * applied without the tap, unless "Apply teacher checks automatically" is on (then no card shows).
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { titleOf } from '@/lib/labels';
import { CHECK_WORD } from '@/lib/checks';
import type { Check } from '@/lib/social/assignments';
import type { SocialValue } from '@/state/social';
import { useStore } from '@/state/store';
import { Button, Card } from '@/ui/core';
import { ratingHue, space } from '@/ui/tokens';
import { face, Txt } from '@/ui/type';
import { useAnnounce } from '@/ui/states';

/** The words on the card: the check's title and rating. */
export function checkLine(check: Pick<Check, 'range' | 'rating'>): string {
  return `Your teacher checked ${titleOf(check.range)}: ${CHECK_WORD[check.rating]}`;
}

export function CheckCard({
  check,
  more,
  busy,
  onApply,
  onLater,
}: {
  check: Pick<Check, 'range' | 'rating' | 'note'>;
  /** Further checks waiting after this one. */
  more: number;
  busy: boolean;
  onApply: () => void;
  onLater: () => void;
}) {
  const tone = ratingHue[check.rating];
  return (
    <Card tint={tone} style={styles.card} accessibilityRole="summary">
      <Txt variant="label" style={styles.bold}>
        {checkLine(check)}
      </Txt>
      {check.note || more > 0 ? (
        <Txt variant="caption">{[check.note, more > 0 ? `${more} more waiting` : null].filter(Boolean).join(' · ')}</Txt>
      ) : null}
      <View style={styles.actions}>
        <Button kind="outline" small label="Not now" disabled={busy} onPress={onLater} />
        <Button small label="Apply" busy={busy} onPress={onApply} style={styles.flex} />
      </View>
    </Card>
  );
}

/** The first new check (of `classId`, or of every class), or nothing. */
export function NewChecks({ social, classId }: { social: Pick<SocialValue, 'newChecks' | 'answerCheck'>; classId?: string }) {
  const { newChecks, answerCheck } = social;
  const { settings } = useStore();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useAnnounce(failed ? 'That did not save. Try again.' : null);
  const list = classId ? newChecks.filter((c) => c.classId === classId) : newChecks;
  if (settings.hifz === false || list.length === 0) return null;
  const check = list[0];
  const answer = async (apply: boolean) => {
    setBusy(true);
    setFailed(false);
    const ok = await answerCheck(check, apply);
    setBusy(false);
    if (!ok) setFailed(true);
  };
  return (
    <View style={styles.wrap}>
      <CheckCard check={check} more={list.length - 1} busy={busy} onApply={() => void answer(true)} onLater={() => void answer(false)} />
      {failed ? (
        <Txt variant="caption" tone="coral" accessibilityRole="alert">
          That did not save. Try again.
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  card: { gap: space.s },
  bold: { fontFamily: face.bold },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.xs },
  flex: { flex: 1 },
});
